/**
 * Plays a `Scape` through Web Audio. It works on a live context and on an offline one alike: it is
 * told the time, and books everything against that.
 *
 *   world (beds and single sounds, with the open air's echo) -> low cut -> water -> level -> duck -+
 *   the person followed (with a small room) --------------------------------------------------------+-> drive -> limiter -> guard -> volume
 *   the user's powers ------------------------------------------------------------------------------+
 *
 * All making louder comes before the limiter. After it the volume only ever turns down, so nothing
 * leaves above full scale.
 */
import { recipe, type SoundName } from './bank.ts';
import type { Buffers } from './buffers.ts';
import { type Rand, seeded } from './dsp.ts';
import type { Bed, Due, Emitter, Scape, Steps } from './scape.ts';

/** Seconds ahead that single sounds are booked, to ride over a late frame. */
const AHEAD = 0.3;
/** The most single sounds of the world, and of the person, playing at once. */
const MOST_WORLD = 26;
const MOST_PERSON = 8;
/** Under water nothing much above this is left. */
const DEEP = 430;
const OPEN = 20000;
/** How hard the whole is driven into the limiter. */
const DRIVE = 1.25;
/** How loud the one followed and the user's powers are beside the world, which is kept well under full. */
export const BUSES = { world: 0.7, person: 2.4, cues: 1.6 } as const;
/** What the guard lets through at most, of full scale. */
const TOP = 0.95;

/** The last guard: what comes in up to 0.6 goes out as it is, and above that is bent over so that it never reaches full scale. */
export const guarded = (x: number): number => {
  const a = Math.abs(x);
  return Math.sign(x) * (a < 0.6 ? a : 0.6 + (TOP - 0.6) * Math.tanh((a - 0.6) / (TOP - 0.6)));
};

/** The gain of the slider, 0 to 1. Loudness is heard by ratios, so it is squared. It never makes anything louder. */
export const volumeGain = (slider: number): number => Math.max(0, Math.min(1, slider)) ** 2;

interface Playing {
  source: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  echo: GainNode | null;
  level: number;
  side: number;
  phase: number;
  /** When it was last not wanted, or null while it is. */
  leaving: number | null;
}

type Bus = 'world' | 'person';

/** An echo: noise dying away, darker as it goes. */
function impulse(context: BaseAudioContext, seconds: number, r: Rand): AudioBuffer {
  const length = Math.ceil(context.sampleRate * seconds);
  const buffer = context.createBuffer(2, length, context.sampleRate);
  for (let side = 0; side < 2; side++) {
    const data = buffer.getChannelData(side);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const u = i / length;
      low += ((r() * 2 - 1) - low) * (0.75 - 0.6 * u);
      data[i] = low * Math.pow(1 - u, 3) * (i < 200 ? i / 200 : 1);
    }
  }
  return buffer;
}

export class Engine {
  private readonly world: GainNode;
  private readonly water: BiquadFilterNode[];
  private readonly level: GainNode;
  private readonly duck: GainNode;
  private readonly person: GainNode;
  private readonly cues: GainNode;
  private readonly volume: GainNode;
  private readonly echoes: Record<Bus, AudioNode>;
  private readonly beds = new Map<string, Playing>();
  private readonly timers = new Map<string, number>();
  /** Volleys already booked, and when each may be forgotten. */
  private readonly booked = new Map<number, number>();
  private busy: Record<Bus, number[]> = { world: [], person: [] };
  private readonly random = seeded(4271);
  private under = 0;
  private hush = 0;
  private lift = 1;
  private last: number | null = null;
  private cutoff = OPEN;
  private stepAt: number | null = null;
  private stepped = -1;
  private foot = 1;
  /** Single sounds and steps played so far, for measuring. */
  readonly played = { world: 0, person: 0, steps: 0, cues: 0, dropped: 0 };

  constructor(readonly context: BaseAudioContext, readonly buffers: Buffers) {
    const c = context;
    const gain = (value: number, to: AudioNode) => {
      const node = c.createGain();
      node.gain.value = value;
      node.connect(to);
      return node;
    };
    this.volume = gain(1, c.destination);
    const guard = c.createWaveShaper();
    const curve = new Float32Array(2049);
    for (let i = 0; i < curve.length; i++) curve[i] = guarded((i / (curve.length - 1)) * 2 - 1);
    guard.curve = curve;
    guard.connect(this.volume);
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.28;
    limiter.connect(guard);
    const mix = gain(DRIVE, limiter);

    this.duck = gain(1, mix);
    this.level = gain(1, this.duck);
    this.water = [0, 1].map(() => {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = OPEN;
      // For a low pass this is in decibels: 0 is nearly flat.
      f.Q.value = -3;
      return f;
    });
    this.water[0].connect(this.water[1]);
    this.water[1].connect(this.level);
    // Many sounds at once pile up a deep rumble that only muddies headphones: it is cut from the
    // world, though not from the user's powers, which are meant to be felt.
    const lowCut = c.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 75;
    lowCut.Q.value = -3;
    lowCut.connect(this.water[0]);
    this.world = gain(BUSES.world, lowCut);
    this.person = gain(BUSES.person, mix);
    this.cues = gain(BUSES.cues, mix);

    const air = c.createConvolver();
    air.buffer = impulse(c, 1.7, seeded(11));
    air.connect(gain(0.9, this.world));
    const room = c.createConvolver();
    room.buffer = impulse(c, 0.35, seeded(12));
    room.connect(gain(0.7, this.person));
    this.echoes = { world: air, person: room };
  }

  /** The user's volume, 0 to 1, eased so that it never clicks. */
  setVolume(value: number, now = this.context.currentTime): void {
    this.volume.gain.setTargetAtTime(volumeGain(value), now, 0.04);
  }

  /** Brings what is playing into line with what should be heard from `now`. */
  update(scape: Scape, now: number): void {
    const dt = this.last === null ? 0 : Math.max(0, Math.min(0.5, now - this.last));
    const first = this.last === null;
    this.last = now;
    // Sinking and surfacing take a second or so.
    this.under += (scape.under - this.under) * (first ? 1 : 1 - Math.exp(-dt / 0.42));
    this.hush += (scape.hush - this.hush) * (first ? 1 : 1 - Math.exp(-dt / 1.2));
    const lift = this.lift + (scape.lift - this.lift) * (first ? 1 : 1 - Math.exp(-dt / 0.8));
    const cutoff = Math.min(OPEN * Math.pow(DEEP / OPEN, this.under), OPEN * Math.pow(4200 / OPEN, this.hush));
    if (first || Math.abs(cutoff - this.cutoff) > this.cutoff * 0.01 || Math.abs(lift - this.lift) > 0.002) {
      this.cutoff = cutoff;
      for (const f of this.water) f.frequency.setTargetAtTime(cutoff, now, 0.06);
      this.level.gain.setTargetAtTime((1 - 0.68 * this.under) * lift, now, 0.08);
    }
    this.lift = lift;

    const wanted = new Set<string>();
    for (const bed of scape.beds) this.sustain('world', bed, now, wanted);
    for (const bed of scape.person?.beds ?? []) this.sustain('person', bed, now, wanted);
    for (const [key, playing] of this.beds) {
      if (wanted.has(key)) continue;
      if (playing.leaving === null) {
        playing.leaving = now;
        playing.level = 0;
        playing.gain.gain.setTargetAtTime(0, now, 0.35);
      } else if (now - playing.leaving > 2.2) {
        playing.source.stop(now);
        this.beds.delete(key);
      }
    }

    const live = new Set<string>();
    for (const e of scape.emitters) this.schedule('world', e, now, live);
    for (const e of scape.person?.emitters ?? []) this.schedule('person', e, now, live);
    for (const key of this.timers.keys()) if (!live.has(key)) this.timers.delete(key);

    for (const [key, until] of this.booked) if (until < now) this.booked.delete(key);
    for (const due of scape.shots ?? []) this.volley(due, now);

    this.walk(scape.person?.steps ?? null, now);
  }

  private sustain(bus: Bus, bed: Bed, now: number, wanted: Set<string>): void {
    const key = `${bus}|${bed.id}`;
    const what = recipe(bed.sound);
    let playing = this.beds.get(key);
    if (!playing) {
      if (bed.gain < 0.01) return;
      const buffer = this.buffers.get(bed.sound, 0);
      if (!buffer) return;
      const c = this.context;
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = c.createGain();
      gain.gain.value = 0;
      const pan = c.createStereoPanner();
      pan.pan.value = bed.pan;
      source.connect(gain);
      gain.connect(pan);
      pan.connect(bus === 'world' ? this.world : this.person);
      let echo: GainNode | null = null;
      if (what.echo) {
        echo = c.createGain();
        echo.gain.value = what.echo;
        pan.connect(echo);
        echo.connect(this.echoes[bus]);
      }
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        pan.disconnect();
        echo?.disconnect();
      };
      // Each starts somewhere of its own in the loop.
      source.start(now, this.random() * buffer.duration);
      playing = { source, gain, pan, echo, level: -1, side: bed.pan, phase: this.random() * 6.28, leaving: null };
      this.beds.set(key, playing);
    }
    wanted.add(key);
    playing.leaving = null;
    // A slow wavering of its own, so that no loop sounds the same twice.
    const waver = 1 + 0.13 * Math.sin(now * 0.37 + playing.phase) + 0.09 * Math.sin(now * 0.93 + playing.phase * 2.3);
    const level = bed.gain * what.gain * (bus === 'person' || bed.sound === 'tick' || bed.sound === 'breathing' ? 1 : waver);
    if (Math.abs(level - playing.level) > playing.level * 0.04 + 0.001) {
      playing.level = level;
      playing.gain.gain.setTargetAtTime(level, now, 0.28);
    }
    if (Math.abs(bed.pan - playing.side) > 0.02) {
      playing.side = bed.pan;
      playing.pan.pan.setTargetAtTime(bed.pan, now, 0.18);
    }
  }

  private schedule(bus: Bus, e: Emitter, now: number, live: Set<string>): void {
    const key = `${bus}|${e.id}`;
    live.add(key);
    // The person's doings begin at once; the rest of the world does not all speak together.
    let next = this.timers.get(key) ?? now + this.random() * Math.min(e.every, bus === 'person' ? 0.6 : e.every) * 0.9;
    // Something that has become much more frequent does not wait out its old, long pause.
    if (next > now + e.every * 3) next = now + this.random() * e.every;
    if (next < now - 1) next = now;
    while (next < now + AHEAD) {
      this.fire(bus, e, Math.max(now, next));
      next += e.steady ? e.every : Math.max(0.12, e.every * (0.35 - Math.log(1 - this.random() * 0.98) * 0.65));
    }
    this.timers.set(key, next);
  }

  private fire(bus: Bus, e: Emitter, when: number): void {
    const total = e.spots.reduce((sum, s) => sum + s.gain, 0);
    if (total <= 0) return;
    let pick = this.random() * total;
    let spot = e.spots[0];
    for (const s of e.spots) {
      spot = s;
      if ((pick -= s.gain) <= 0) break;
    }
    const voices = (this.busy[bus] = this.busy[bus].filter((end) => end > when));
    if (voices.length >= (bus === 'world' ? MOST_WORLD : MOST_PERSON)) {
      this.played.dropped++;
      return;
    }
    const what = recipe(e.sound);
    const pitch = 1 + (this.random() - 0.5) * 2 * (what.jitter ?? 0);
    const loudness = what.gain * spot.gain * (0.72 + this.random() * 0.28);
    const end = this.start(bus, e.sound, when, loudness, spot.pan, pitch, spot.gain);
    if (end === null) return;
    voices.push(end);
    this.played[bus]++;
  }

  /** A sound with a moment of its own: played once, however often it is asked for. */
  private volley(due: Due, now: number): void {
    if (this.booked.has(due.key)) return;
    const voices = (this.busy.world = this.busy.world.filter((end) => end > now));
    if (voices.length >= MOST_WORLD) {
      this.played.dropped++;
      return;
    }
    const what = recipe(due.sound);
    const pitch = 1 + (this.random() - 0.5) * 2 * (what.jitter ?? 0);
    const end = this.start('world', due.sound, now + due.in, what.gain * due.gain * (0.8 + this.random() * 0.2), due.pan, pitch, due.gain);
    if (end === null) return;
    this.booked.set(due.key, now + due.in + 2);
    voices.push(end);
    this.played.world++;
  }

  /** Plays one sound once. Returns when it will be over, or null if it is not made yet. */
  private start(bus: Bus, sound: SoundName, when: number, loudness: number, side: number, pitch: number, near: number): number | null {
    const buffer = this.buffers.get(sound, this.random());
    if (!buffer) return null;
    const c = this.context;
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = pitch;
    const gain = c.createGain();
    gain.gain.value = loudness;
    const pan = c.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, side));
    const nodes: AudioNode[] = [source, gain, pan];
    source.connect(gain);
    // What is far off has lost its edge on the way.
    if (bus === 'world' && near < 0.5) {
      const dull = c.createBiquadFilter();
      dull.type = 'lowpass';
      dull.frequency.value = 900 + near * near * 36000;
      dull.Q.value = -3;
      gain.connect(dull);
      dull.connect(pan);
      nodes.push(dull);
    } else gain.connect(pan);
    pan.connect(bus === 'world' ? this.world : this.person);
    const echo = recipe(sound).echo ?? 0;
    if (echo > 0.02) {
      const send = c.createGain();
      // Distance is mostly heard as more echo and less of the thing itself.
      send.gain.value = bus === 'world' ? echo * (1.6 - Math.min(1, near)) : echo * 0.8;
      pan.connect(send);
      send.connect(this.echoes[bus]);
      nodes.push(send);
    }
    source.onended = () => {
      for (const node of nodes) node.disconnect();
    };
    source.start(when);
    return when + buffer.duration / pitch;
  }

  private walk(steps: Steps | null, now: number): void {
    if (!steps) {
      this.stepAt = null;
      return;
    }
    const gap = 1 / steps.cadence;
    // Stopping for a moment and going on again keeps the beat.
    this.stepAt ??= Math.max(now + 0.02, this.stepped + gap);
    if (this.stepAt < now - 0.25) this.stepAt = now;
    while (this.stepAt < now + AHEAD) {
      const when = Math.max(now, this.stepAt);
      this.foot = -this.foot;
      const what = recipe(steps.sound);
      const pitch = (this.foot > 0 ? 1.02 : 0.97) + (this.random() - 0.5) * (what.jitter ?? 0);
      if (this.start('person', steps.sound, when, what.gain * steps.gain * (this.foot > 0 ? 1 : 0.86) * (0.9 + this.random() * 0.1), this.foot * 0.09, pitch, 1) !== null) this.played.steps++;
      this.stepped = when;
      this.stepAt += gap * (0.96 + this.random() * 0.08);
    }
  }

  /** One of the user's powers. The world holds its breath under the great ones. */
  cue(sound: SoundName, pitch = 1, now?: number): void {
    const asked = this.context.currentTime;
    this.buffers.when(sound, (buffer) => {
      // Too late to belong to what was done.
      if (now === undefined && this.context.currentTime - asked > 2) return;
      const at = now ?? this.context.currentTime + 0.02;
      const source = this.context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = pitch;
      const gain = this.context.createGain();
      gain.gain.value = recipe(sound).gain;
      source.connect(gain);
      gain.connect(this.cues);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.start(at);
      this.played.cues++;
      const weight = recipe(sound).gain;
      this.duck.gain.setTargetAtTime(1 - weight * 0.7, at, 0.12);
      this.duck.gain.setTargetAtTime(1, at + buffer.duration * 0.55, 1.1);
    });
  }

  /** How much is going on, for the tests of a long run. */
  get stats() {
    const now = this.last ?? 0;
    return {
      beds: this.beds.size,
      timers: this.timers.size,
      voices: this.busy.world.filter((end) => end > now).length + this.busy.person.filter((end) => end > now).length,
      under: this.under,
      cutoff: this.cutoff,
      bytes: this.buffers.size,
      played: { ...this.played },
    };
  }
}
