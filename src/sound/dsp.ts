/**
 * The workbench of the synthesis: noise, filters, struck things, rooms and levels, all as plain
 * arrays of samples. Nothing here touches Web Audio, so every sound can be made and measured
 * anywhere.
 */

/** Samples per second of every buffer made here. */
export const RATE = 32000;

export type Rand = () => number;

/** A small seeded generator, so that a sound is the same every time it is made. */
export function seeded(seed: number): Rand {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const between = (r: Rand, low: number, high: number) => low + r() * (high - low);
export const silence = (seconds: number) => new Float32Array(Math.max(1, Math.round(seconds * RATE)));
export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export type FilterKind = 'low' | 'high' | 'band';

/** A second order filter. A band pass has unity gain at its centre. */
export class Filter {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(private readonly kind: FilterKind, frequency: number, q = 0.707) {
    this.set(frequency, q);
  }

  set(frequency: number, q: number): void {
    const w = (2 * Math.PI * Math.min(RATE * 0.45, Math.max(10, frequency))) / RATE;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * Math.max(0.05, q));
    const a0 = 1 + alpha;
    if (this.kind === 'low') {
      this.b0 = (1 - cos) / 2 / a0;
      this.b1 = (1 - cos) / a0;
      this.b2 = this.b0;
    } else if (this.kind === 'high') {
      this.b0 = (1 + cos) / 2 / a0;
      this.b1 = -(1 + cos) / a0;
      this.b2 = this.b0;
    } else {
      this.b0 = alpha / a0;
      this.b1 = 0;
      this.b2 = -alpha / a0;
    }
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = Math.abs(y) < 1e-20 ? 0 : y;
    return y;
  }
}

export function filter(buffer: Float32Array, kind: FilterKind, frequency: number, q = 0.707): Float32Array {
  const f = new Filter(kind, frequency, q);
  for (let i = 0; i < buffer.length; i++) buffer[i] = f.run(buffer[i]);
  return buffer;
}

/** A filter whose frequency moves. `frequency` is given the time in seconds. */
export function sweep(buffer: Float32Array, kind: FilterKind, frequency: (t: number) => number, q = 0.707): Float32Array {
  const f = new Filter(kind, frequency(0), q);
  for (let i = 0; i < buffer.length; i++) {
    if (i % 48 === 0) f.set(frequency(i / RATE), q);
    buffer[i] = f.run(buffer[i]);
  }
  return buffer;
}

export function white(seconds: number, r: Rand): Float32Array {
  const out = silence(seconds);
  for (let i = 0; i < out.length; i++) out[i] = r() * 2 - 1;
  return out;
}

/** Noise with equal weight in every octave, as wind and distance have. */
export function pink(seconds: number, r: Rand): Float32Array {
  const out = silence(seconds);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < out.length; i++) {
    const w = r() * 2 - 1;
    a = 0.99765 * a + w * 0.099046;
    b = 0.963 * b + w * 0.2965164;
    c = 0.57 * c + w * 1.0526913;
    out[i] = (a + b + c + w * 0.1848) * 0.25;
  }
  return out;
}

/** Deep noise, for rumbles. */
export function brown(seconds: number, r: Rand): Float32Array {
  const out = silence(seconds);
  let y = 0;
  for (let i = 0; i < out.length; i++) {
    y = (y + (r() * 2 - 1) * 0.02) / 1.002;
    out[i] = y * 3.2;
  }
  return out;
}

/** A slowly wandering value between 0 and 1: so many turns each second. */
export function drift(r: Rand, perSecond: number): (t: number) => number {
  const points: number[] = [];
  const at = (i: number) => (points[i] ??= r());
  return (t) => {
    const x = t * perSecond;
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return at(i) * (1 - s) + at(i + 1) * s;
  };
}

/** Multiplies a buffer by an envelope given as a function of seconds. */
export function shape(buffer: Float32Array, envelope: (t: number) => number): Float32Array {
  let gain = envelope(0);
  let next = gain;
  for (let i = 0; i < buffer.length; i++) {
    if (i % 32 === 0) {
      gain = next;
      next = envelope((i + 32) / RATE);
    }
    buffer[i] *= gain + (next - gain) * ((i % 32) / 32);
  }
  return buffer;
}

/** Up in `attack` seconds, then falling away with a time constant of `decay`. */
export const pluck = (attack: number, decay: number) => (t: number) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

/** Up, held and down again, with round shoulders. */
export const swell = (attack: number, hold: number, release: number) => (t: number) =>
  t < attack ? smooth(0, attack, t) : t < attack + hold ? 1 : 1 - smooth(attack + hold, attack + hold + release, t);

/** Adds one buffer into another from a time, past the end wrapping round when `wrap` is set. */
export function add(into: Float32Array, from: Float32Array, at = 0, gain = 1, wrap = false): Float32Array {
  const start = Math.round(at * RATE);
  for (let i = 0; i < from.length; i++) {
    let j = start + i;
    if (j >= into.length) {
      if (!wrap) break;
      j %= into.length;
    }
    if (j >= 0) into[j] += from[i] * gain;
  }
  return into;
}

/** The same into a pair of channels, at a place between left (-1) and right (1). */
export function place(out: Float32Array[], from: Float32Array, at: number, gain: number, pan: number, wrap = false): void {
  const a = ((pan + 1) * Math.PI) / 4;
  add(out[0], from, at, gain * Math.cos(a), wrap);
  add(out[1], from, at, gain * Math.sin(a), wrap);
}

export type Partial = readonly [frequency: number, decay: number, amplitude: number];

/** Something struck: ringing modes that each die away at their own pace. */
export function struck(seconds: number, partials: readonly Partial[], r: Rand, attack = 0.001): Float32Array {
  const out = silence(seconds);
  for (const [frequency, decay, amplitude] of partials) {
    if (frequency > RATE * 0.45) continue;
    const w = (2 * Math.PI * frequency) / RATE;
    const k = Math.exp(-1 / (decay * RATE));
    // A rotating pair is far cheaper than a sine for every sample.
    const phase = r() * 0.4;
    let re = Math.cos(phase), im = Math.sin(phase);
    const cos = Math.cos(w), sin = Math.sin(w);
    let a = amplitude;
    const rise = Math.max(1, attack * RATE);
    for (let i = 0; i < out.length && a > 1e-4; i++) {
      out[i] += im * a * (i < rise ? i / rise : 1);
      const x = re * cos - im * sin;
      im = re * sin + im * cos;
      re = x;
      a *= k;
    }
  }
  return out;
}

/** A tone whose pitch and loudness are functions of time, with a few harmonics. */
export function tone(seconds: number, pitch: (t: number) => number, envelope: (t: number) => number, harmonics: readonly number[] = [1]): Float32Array {
  const out = silence(seconds);
  let phase = 0;
  let hz = pitch(0);
  for (let i = 0; i < out.length; i++) {
    if (i % 16 === 0) hz = pitch(i / RATE);
    phase += (2 * Math.PI * hz) / RATE;
    let y = 0;
    for (let h = 0; h < harmonics.length; h++) if (hz * (h + 1) < RATE * 0.45) y += Math.sin(phase * (h + 1)) * harmonics[h];
    out[i] = y;
  }
  return shape(out, envelope);
}

/** Turns the loudest sample into `peak`. */
export function peakAt(channels: Float32Array[], peak: number): Float32Array[] {
  let top = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) top = Math.max(top, Math.abs(c[i]));
  if (top > 0) for (const c of channels) for (let i = 0; i < c.length; i++) c[i] *= peak / top;
  return channels;
}

export function rms(buffer: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) sum += buffer[i] * buffer[i];
  return Math.sqrt(sum / buffer.length);
}

/** Brings the average strength to `target`, rounding off any crest that would pass `ceiling`. */
export function strengthAt(channels: Float32Array[], target: number, ceiling = 0.9): Float32Array[] {
  const now = Math.sqrt(channels.reduce((sum, c) => sum + rms(c) ** 2, 0) / channels.length);
  if (now <= 0) return channels;
  const gain = target / now;
  const knee = ceiling * 0.6;
  for (const c of channels) {
    for (let i = 0; i < c.length; i++) {
      const x = c[i] * gain;
      const over = Math.abs(x) - knee;
      c[i] = over > 0 ? Math.sign(x) * (knee + (ceiling - knee) * Math.tanh(over / (ceiling - knee))) : x;
    }
  }
  return channels;
}

/** Folds the end of a buffer into its beginning, so that it loops without a join. */
export function seamless(buffer: Float32Array, overlap: number): Float32Array {
  const n = Math.min(buffer.length >> 1, Math.round(overlap * RATE));
  const out = buffer.slice(0, buffer.length - n);
  for (let i = 0; i < n; i++) {
    const t = (i / n) * (Math.PI / 2);
    // Equal power, since what is crossed is noise.
    out[i] = buffer[i] * Math.sin(t) + buffer[out.length + i] * Math.cos(t);
  }
  return out;
}

/** No click at either end. */
export function soften(buffer: Float32Array, attack = 0.003, release = 0.01): Float32Array {
  const a = Math.min(buffer.length, Math.round(attack * RATE));
  const b = Math.min(buffer.length, Math.round(release * RATE));
  for (let i = 0; i < a; i++) buffer[i] *= i / a;
  for (let i = 0; i < b; i++) buffer[buffer.length - 1 - i] *= i / b;
  return buffer;
}

/** A room of damped combs, returned as two channels with the dry sound in both. */
export function room(dry: Float32Array, seconds: number, wet: number, damp = 0.35): Float32Array[] {
  const length = dry.length + Math.round(seconds * RATE);
  return [0, 1].map((side) => {
    const out = new Float32Array(length);
    for (const base of [1117, 1356, 1491, 1617]) {
      const size = base + side * 37;
      const line = new Float32Array(size);
      const feedback = Math.pow(0.001, size / (seconds * RATE));
      let low = 0;
      for (let i = 0, at = 0; i < length; i++, at = (at + 1) % size) {
        const y = line[at];
        low = y * (1 - damp) + low * damp;
        line[at] = (i < dry.length ? dry[i] : 0) + low * feedback;
        out[i] += y * 0.25;
      }
    }
    // Two all passes spread the echoes.
    for (const size of [225 + side * 11, 341 + side * 7]) {
      const line = new Float32Array(size);
      for (let i = 0, at = 0; i < length; i++, at = (at + 1) % size) {
        const y = line[at];
        const x = out[i] + y * 0.5;
        line[at] = x;
        out[i] = y - x * 0.5;
      }
    }
    for (let i = 0; i < length; i++) out[i] = out[i] * wet + (i < dry.length ? dry[i] : 0);
    return soften(out, 0.001, Math.min(0.2, seconds / 3));
  });
}
