/** What each place sounds like, who is heard close, and that every sound can be made and played. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { Biome, BEASTS } from '../src/shared/earth.ts';
import { type PlaceContext, TECHNIQUES, type Technique } from '../src/shared/world.ts';
import { NOTHING } from '../src/sound/aloft.ts';
import { render, SOUNDS, type SoundName } from '../src/sound/bank.ts';
import { Buffers } from '../src/sound/buffers.ts';
import { Engine, guarded, volumeGain } from '../src/sound/engine.ts';
import { heard, soundscape, type View } from '../src/sound/mix.ts';
import { personSounds, underfoot } from '../src/sound/person.ts';
import type { Scape } from '../src/sound/scape.ts';
import { Sound } from '../src/sound/sound.ts';
import { townSources } from '../src/sound/town.ts';
import { position } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';
import { Siege } from '../src/street/siege.ts';
import type { WarAt } from '../src/street/warfare.ts';
import { armsOf } from '../src/shared/war.ts';
import { warShots } from '../src/sound/war.ts';

const earth = readEarth();

/** Sounds that need an engine, a motor or a factory. */
const ENGINES: SoundName[] = ['carPass', 'oldCar', 'electricCar', 'carHorn', 'traffic', 'cabin', 'railSteam', 'railElectric', 'whistle', 'stationChime', 'maglev', 'plane', 'drone', 'rocket', 'shipHorn', 'machines', 'steamWorks', 'gunfire'];

const upTo = (last: Technique): Technique[] => TECHNIQUES.slice(0, TECHNIQUES.indexOf(last) + 1);

function stageOf(index: number, change: Partial<PlaceContext> = {}, year?: number): Stage {
  const place = { ...examplePlace(index, year), ...change };
  return new Stage(place, earth, createRegister(place.seed) as StreetRegister);
}

/** Everything a town is heard to do over a whole day. */
function overADay(stage: Stage, paused = false): Set<SoundName> {
  const found = new Set<SoundName>();
  for (let minute = 0; minute < 1440; minute += 40) {
    for (const w of stage.walkers) position(w, minute, stage.ground);
    for (const source of townSources(stage, { minute, paused, lapse: false })) found.add(source.sound);
  }
  return found;
}

/** A medieval port: riding and the wheel, no gunpowder and no engines. */
const medieval = (change: Partial<PlaceContext> = {}) => stageOf(3, { techniques: upTo('compass'), has: { electricity: 0, car: 0, phone: 0, internet: 0 }, ...change }, 1200);

describe('what a town sounds like', () => {
  test('nothing in 1200 sounds like an engine', () => {
    const sounds = overADay(medieval({ keeps: ['sheep', 'cattle', 'horse', 'chicken'] }));
    expect(ENGINES.filter((s) => sounds.has(s))).toEqual([]);
    for (const wanted of ['murmur', 'talk', 'market', 'anvil', 'cartHorse', 'rider', 'horse', 'sheep', 'cattle', 'chicken', 'rooster', 'bell', 'gull', 'harbour'] as const) expect(sounds).toContain(wanted);
  });

  test('horses are heard only where they are kept', () => {
    const without = overADay(medieval({ keeps: ['sheep', 'cattle'] }));
    for (const s of ['horse', 'cartHorse', 'rider'] as const) expect(without.has(s)).toBe(false);
    // Oxen draw the carts instead.
    expect(without).toContain('cartOx');
    const none = overADay(medieval({ keeps: [] }));
    for (const s of [...BEASTS, 'rooster', 'cartHorse', 'cartOx', 'rider'] as const) expect(none.has(s)).toBe(false);
    expect(none).toContain('handcart');
  });

  test('every animal a place keeps is heard, and no other', () => {
    for (const beast of BEASTS) {
      const sounds = overADay(medieval({ keeps: [beast] }));
      expect(BEASTS.filter((b) => sounds.has(b))).toEqual([beast]);
    }
  });

  test('no wheel, no carts', () => {
    const sounds = overADay(medieval({ techniques: upTo('plough'), keeps: ['cattle'] }));
    for (const s of ['cartHorse', 'cartOx', 'handcart', 'rider'] as const) expect(sounds.has(s)).toBe(false);
  });

  test('a modern city has cars, trains and planes, and no carts', () => {
    const sounds = overADay(stageOf(5));
    for (const wanted of ['traffic', 'carPass', 'railElectric', 'plane', 'murmur'] as const) expect(sounds).toContain(wanted);
    for (const s of ['cartHorse', 'cartOx', 'handcart', 'rider', 'anvil', 'railSteam'] as const) expect(sounds.has(s)).toBe(false);
  });

  test('steam comes before electricity', () => {
    const sounds = overADay(stageOf(4));
    expect(sounds).toContain('steamWorks');
    expect(sounds).toContain('railSteam');
    expect(sounds.has('carPass')).toBe(false);
  });

  test('a ruin is quiet and eerie', () => {
    const base = medieval();
    const ruin = stageOf(3, { techniques: upTo('compass'), settlement: { ...base.place.settlement!, ruined: true, population: 0 }, population: 40 }, 1200);
    const sounds = overADay(ruin);
    expect(sounds).toContain('hollow');
    expect(sounds).toContain('crow');
    for (const s of ['market', 'vendor', 'anvil', 'bell', 'cartHorse', 'laugh', 'sheep'] as const) expect(sounds.has(s)).toBe(false);
  });

  test('war sounds like the weapons of its age', () => {
    const war = { strife: { war: true, plague: false, famine: false } };
    /** The town with an army before it. */
    const besieged = (stage: Stage) => {
      const info: WarAt = { mode: 'storm', end: 'taken', arms: armsOf(stage.place.techniques), bearing: 1, foe: { id: 2, name: 'Foe', hue: 10 }, own: { id: 1, name: 'Own', hue: 200 }, enemies: 1, frontKm: 20, key: 7 };
      stage.war = new Siege(info, stage.ground);
      const sounds = new Set<SoundName>();
      for (let t = 0; t < 70; t += 0.25) for (const shot of warShots(stage.war, { minute: 600, paused: false, lapse: false, warTime: t })) sounds.add(shot.sound);
      // The town's own noise as the walls are being stormed.
      stage.war.since = -50;
      for (const sound of overADay(stage)) sounds.add(sound);
      return sounds;
    };
    const old = besieged(medieval(war));
    expect(old).toContain('warDrum');
    expect(old).toContain('clash');
    expect(old.has('cannon')).toBe(false);
    expect(besieged(medieval({ ...war, techniques: upTo('printing') }))).toContain('volley');
    const modern = besieged(stageOf(5, war));
    expect(modern).toContain('siren');
    expect(modern).toContain('gunfire');
    expect(modern.has('clash')).toBe(false);
  });

  test('while time stands still nothing works or travels', () => {
    const sounds = overADay(medieval({ keeps: ['horse'] }), true);
    for (const s of ['talk', 'anvil', 'cartHorse', 'vendor', 'stepStone', 'stepEarth', 'watermill'] as const) expect(sounds.has(s)).toBe(false);
  });
});

function viewOf(stage: Stage, change: Partial<View> = {}): View {
  for (const w of stage.walkers) position(w, 600, stage.ground);
  return {
    width: 1440,
    height: 860,
    focus: [720, 430],
    px: 20000,
    minute: 600,
    paused: false,
    lapse: false,
    towns: [{ stage, x: 720, y: 430, z: 20000 / 14000 }],
    weather: stage.weather,
    land: { biome: Biome.Forest, forest: 0.5, farmed: 0.3, river: null, shore: null, open: false },
    follow: null,
    ...change,
  };
}

/** Someone of the town, set down in the middle of a journey on foot. */
function traveller(stage: Stage) {
  const walker = stage.walkers.find((w) => w.plan.some((h) => h.kind === 'travel' && !h.ride))!;
  position(walker, walker.plan.find((h) => h.kind === 'travel' && !h.ride)!.start + 1, stage.ground);
  return walker;
}

const strength = (s: Scape, sound: SoundName) =>
  Math.max(0, ...s.beds.filter((b) => b.sound === sound).map((b) => b.gain), ...s.emitters.filter((e) => e.sound === sound).flatMap((e) => e.spots.map((p) => p.gain)));

describe('the view', () => {
  test('what is left of the middle is heard on the left, and quieter', () => {
    const view = { width: 1440, height: 860, focus: [720, 430] as const };
    expect(heard(view, 200, 430).pan).toBeLessThan(-0.5);
    expect(heard(view, 1200, 430).pan).toBeGreaterThan(0.5);
    expect(heard(view, 200, 430).gain).toBeLessThan(heard(view, 600, 430).gain);
  });

  test('zooming out fades the town away to a soft wind', () => {
    const stage = medieval();
    let before = Infinity;
    for (const px of [40000, 12000, 6000, 4000, 2600]) {
      const level = strength(soundscape(viewOf(stage, { px, towns: [{ stage, x: 720, y: 430, z: px / 14000 }] })), 'market');
      expect(level).toBeLessThanOrEqual(before);
      before = level;
    }
    const high = soundscape(viewOf(stage, { px: 900, towns: [], weather: null, land: null }));
    expect(high.emitters).toEqual([]);
    expect(high.beds.map((b) => b.sound)).toEqual(['wind']);
    expect(high.beds[0].gain).toBeLessThan(0.15);
  });

  test('night in the country has crickets and owls and no songbirds', () => {
    const stage = medieval();
    const summer = { ...stage.weather, season: 'Summer', sky: 'Clear', temperature: 19, dawn: 300, dusk: 1200 };
    const night = soundscape(viewOf(stage, { towns: [], weather: summer, minute: 60 }));
    expect(strength(night, 'crickets')).toBeGreaterThan(0);
    expect(strength(night, 'owl')).toBeGreaterThan(0);
    expect(strength(night, 'songbird')).toBe(0);
    const day = soundscape(viewOf(stage, { towns: [], weather: summer, minute: 720 }));
    expect(strength(day, 'songbird')).toBeGreaterThan(0);
    expect(strength(day, 'crickets')).toBe(0);
  });

  test('rain is heard when it rains', () => {
    const stage = medieval();
    expect(strength(soundscape(viewOf(stage, { weather: { ...stage.weather, sky: 'Rain' } })), 'rain')).toBeGreaterThan(0.5);
    expect(soundscape(viewOf(stage, { weather: { ...stage.weather, sky: 'Snow' } })).hush).toBeGreaterThan(0.5);
  });

  test('following someone sinks the rest and puts their steps in front', () => {
    const stage = medieval();
    const view = viewOf(stage);
    const walker = traveller(stage);
    const walking = soundscape({ ...view, follow: { stage, walker, moving: true, paused: false } });
    expect(walking.under).toBe(1);
    expect(walking.person!.steps!.sound).toStartWith('step');
    expect(walking.person!.steps!.cadence).toBeGreaterThan(1.2);
    expect(walking.person!.steps!.cadence).toBeLessThan(2.6);
    expect(personSounds({ stage, walker, moving: false, paused: false }).steps).toBeNull();
    expect(personSounds({ stage, walker, moving: false, paused: true }).steps).toBeNull();
    expect(soundscape(viewOf(stage)).under).toBe(0);
  });

  test('the ground underfoot changes the step', () => {
    const stage = medieval();
    const clear = { ...stage.weather, sky: 'Clear', season: 'Summer', temperature: 18 };
    const inTown = (ground: Stage['ground']) =>
      ground.layout.streets.filter((s) => !s.bridge).flatMap((s) => s.points).find((p) => Math.hypot(p.u, p.v) < ground.radius - 2 && ground.depth(p.u, p.v) < -1)!;
    const street = inTown(stage.ground);
    expect(underfoot(stage.ground, { ...clear, sky: 'Snow' }, street.u, street.v)).toBe('stepSnow');
    expect(underfoot(stage.ground, clear, street.u, street.v)).toBe('stepStone');
    expect(underfoot(medieval({ techniques: upTo('iron'), transport: { road: false, rail: false, port: true, airport: false } }).ground, clear, street.u, street.v)).toBe('stepEarth');
    const modern = stageOf(5);
    const avenue = inTown(modern.ground);
    expect(underfoot(modern.ground, { ...modern.weather, sky: 'Clear', season: 'Summer' }, avenue.u, avenue.v)).toBe('stepPaving');
  });
});

/** Enough of Web Audio for the engine to run against, counting what it holds on to. */
function standIn() {
  let live = 0;
  const param = () => ({ value: 0, setTargetAtTime() {} });
  const node = () => ({ connect() {}, disconnect() {}, gain: param(), pan: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
  const sources: { ends: number; onended: (() => void) | null }[] = [];
  const context = {
    currentTime: 0,
    sampleRate: 8000,
    destination: node(),
    createGain: node,
    createStereoPanner: node,
    createBiquadFilter: node,
    createDynamicsCompressor: node,
    createWaveShaper: node,
    createConvolver: node,
    createBuffer(channels: number, length: number, rate: number) {
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      return { numberOfChannels: channels, length, duration: length / rate, getChannelData: (i: number) => data[i] };
    },
    createBufferSource() {
      let loop = false;
      const source = {
        ...node(),
        buffer: null as { duration: number } | null,
        playbackRate: param(),
        onended: null as (() => void) | null,
        ends: Infinity,
        set loop(value: boolean) {
          loop = value;
        },
        start(when = 0) {
          live++;
          this.ends = loop ? Infinity : when + this.buffer!.duration;
          sources.push(this);
        },
        stop(when = 0) {
          this.ends = when;
        },
      };
      return source;
    },
  };
  return {
    context: context as unknown as BaseAudioContext,
    get live() {
      return live;
    },
    advance(now: number) {
      context.currentTime = now;
      for (let i = sources.length - 1; i >= 0; i--) {
        if (sources[i].ends > now) continue;
        sources[i].onended?.();
        sources.splice(i, 1);
        live--;
      }
    },
  };
}

describe('how loud it all is', () => {
  /** Follows what the engine wired up from the speakers back, noting what each step does to the level. */
  function wiring() {
    type Node = { kind: string; gain?: { value: number }; curve?: Float32Array | null; into: unknown[] };
    const nodes: Node[] = [];
    const { context } = standIn();
    const real = context as unknown as Record<string, unknown>;
    const watched = new Proxy(real, {
      get(target, key: string) {
        const made = target[key];
        if (!key.startsWith('create') || typeof made !== 'function' || key === 'createBuffer') return made;
        return (...args: unknown[]) => {
          const node = (made as (...a: unknown[]) => Node).apply(target, args);
          Object.assign(node, { kind: key.slice(6), into: [] as unknown[], connect: (to: unknown) => (node.into.push(to), to) });
          nodes.push(node);
          return node;
        };
      },
    }) as unknown as BaseAudioContext;
    const engine = new Engine(watched, new Buffers(watched));
    const into = (to: unknown) => nodes.filter((n) => n.into.includes(to));
    return { engine, into, speakers: context.destination };
  }

  test('nothing is made louder after the limiter', () => {
    const { into, speakers } = wiring();
    const [volume, ...more] = into(speakers);
    expect(more).toEqual([]);
    expect(volume.kind).toBe('Gain');
    const [guard, ...others] = into(volume);
    expect(others).toEqual([]);
    expect(guard.kind).toBe('WaveShaper');
    expect(Math.max(...guard.curve!)).toBeLessThan(1);
    expect(into(guard).map((n) => n.kind)).toEqual(['DynamicsCompressor']);
    // The boost stands before it.
    const [drive] = into(into(guard)[0]);
    expect(drive.gain!.value).toBeGreaterThan(1);
  });

  test('the slider only ever turns down, and the guard never lets full scale through', () => {
    for (const slider of [-1, 0, 0.3, 0.7, 1, 4]) expect(volumeGain(slider)).toBeLessThanOrEqual(1);
    expect(volumeGain(0)).toBe(0);
    expect(volumeGain(1)).toBe(1);
    let before = -1;
    for (let x = -20; x <= 20; x += 0.01) {
      const y = guarded(x);
      expect(Math.abs(y)).toBeLessThanOrEqual(0.95);
      expect(y).toBeGreaterThanOrEqual(before);
      before = y;
    }
    expect(guarded(0.5)).toBe(0.5);
  });

  /** A rough sum of what a scene puts into the limiter, in decibels. The true levels are measured in a browser. */
  const level = (s: Scape) => {
    const power = s.beds.reduce((sum, b) => sum + (b.gain * SOUNDS[b.sound].gain) ** 2, 0);
    return 10 * Math.log10(power * s.lift ** 2);
  };

  test('from far above it is softer than a town, but no longer lost beside it, and a battle stands above a market', () => {
    const stage = medieval();
    const town = soundscape(viewOf(stage));
    expect(town.lift).toBe(1);
    const aloft = { ...NOTHING, forest: 0.5, songbirds: 0.5, settled: 0.5, river: 0.4 };
    const far = { towns: [], weather: null, land: null, aloft };
    for (const px of [1500, 90]) {
      const high = soundscape(viewOf(stage, { ...far, px }));
      expect(high.lift).toBeGreaterThan(1.5);
      expect(level(high)).toBeLessThan(level(town));
      expect(level(high)).toBeGreaterThan(level(town) - 14);
    }
    const info: WarAt = { mode: 'storm', end: 'taken', arms: 'iron', bearing: 1, foe: { id: 2, name: 'Foe', hue: 10 }, own: { id: 1, name: 'Own', hue: 200 }, enemies: 1, frontKm: 20, key: 7 };
    stage.war = new Siege(info, stage.ground);
    stage.war.since = 0;
    expect(soundscape(viewOf(stage, { warTime: 30 })).lift).toBeGreaterThan(1.3);
    // Paused, or long over, it is a town like any other.
    expect(soundscape(viewOf(stage, { warTime: 30, paused: true })).lift).toBe(1);
    expect(soundscape(viewOf(stage, { warTime: 5000 })).lift).toBe(1);
  });
});

describe('the sounds themselves', () => {
  test('every one can be made: audible, finite and never past full scale', () => {
    for (const name of Object.keys(SOUNDS) as SoundName[]) {
      let peak = 0;
      let bad = 0;
      for (const channel of render(name)) {
        for (let i = 0; i < channel.length; i++) {
          if (!Number.isFinite(channel[i])) bad++;
          else peak = Math.max(peak, Math.abs(channel[i]));
        }
      }
      expect({ name, bad }).toEqual({ name, bad: 0 });
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThanOrEqual(1);
    }
  }, 60_000);

  test('a long run of changing scenes holds on to no more than a short one', () => {
    const audio = standIn();
    const engine = new Engine(audio.context, new Buffers(audio.context));
    const towns = [medieval({ keeps: ['horse', 'sheep'] }), stageOf(5)];
    const scenes = towns.map((stage) => soundscape(viewOf(stage)));
    const view = viewOf(towns[0]);
    scenes.push(soundscape({ ...view, follow: { stage: towns[0], walker: traveller(towns[0]), moving: true, paused: false } }));
    let most = 0;
    // Twenty minutes, a new scene every eight seconds.
    for (let now = 0; now < 1200; now += 0.07) {
      audio.advance(now);
      engine.update(scenes[Math.floor(now / 8) % scenes.length], now);
      most = Math.max(most, audio.live);
    }
    expect(most).toBeLessThan(80);
    expect(engine.stats.beds).toBeLessThan(40);
    expect(engine.stats.timers).toBeLessThan(40);
    expect(engine.stats.played.world).toBeGreaterThan(500);
    expect(engine.stats.played.steps).toBeGreaterThan(100);
  }, 60_000);

  test('where there is no Web Audio everything does nothing', () => {
    const sound = new Sound();
    expect(typeof AudioContext).toBe('undefined');
    sound.wake();
    sound.cue('meteor');
    sound.frame(1000, null);
    sound.toggle();
    expect(sound.muted).toBe(true);
    sound.setVolume(0.4);
    expect(sound.muted).toBe(false);
    expect(sound.stats).toBeNull();
    sound.dispose();
  });
});
