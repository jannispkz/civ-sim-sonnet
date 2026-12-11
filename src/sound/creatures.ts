/**
 * Everything with a throat: people talking and calling, the animals that are kept, and birds.
 * Voices are a buzzing source shaped by three resonances, which is how real ones work.
 */
import { add, between, drift, Filter, filter, pluck, type Rand, RATE, room, shape, silence, soften, swell, tone, white } from './dsp.ts';

type Formants = readonly [number, number, number];
const VOWELS: readonly Formants[] = [
  [780, 1200, 2700],
  [450, 1900, 2600],
  [320, 2250, 3000],
  [500, 880, 2600],
  [350, 750, 2500],
  [620, 1500, 2550],
];

interface Throat {
  /** Hz, given how far through the sound we are, 0 to 1. */
  pitch(u: number): number;
  formants(u: number): Formants;
  envelope(u: number): number;
  /** Share of breath in the source. */
  breath?: number;
  /** Cycle to cycle wobble of the pitch, as a share. */
  rough?: number;
  vibrato?: { rate: number; depth: number; swell?: number };
  /** How sharp the resonances are. */
  q?: number;
}

export function utter(seconds: number, throat: Throat, r: Rand): Float32Array {
  const out = silence(seconds);
  const q = throat.q ?? 8;
  const f0 = throat.formants(0);
  const bands = [new Filter('band', f0[0], q * 0.7), new Filter('band', f0[1], q), new Filter('band', f0[2], q * 1.2)];
  const body = new Filter('low', 900, 0.6);
  const breath = throat.breath ?? 0.08;
  let phase = r(), hz = throat.pitch(0), envelope = 0, wobble = 1;
  const wander = drift(r, 9);
  for (let i = 0; i < out.length; i++) {
    const u = i / out.length;
    if (i % 32 === 0) {
      const t = i / RATE;
      let shake = 1;
      const v = throat.vibrato;
      if (v) shake += Math.sin(t * v.rate * 6.2832) * v.depth * (v.swell ? Math.min(1, u / v.swell) : 1);
      hz = throat.pitch(u) * shake * (1 + (wander(t) - 0.5) * 0.03) * wobble;
      const f = throat.formants(u);
      bands[0].set(f[0], q * 0.7);
      bands[1].set(f[1], q);
      bands[2].set(f[2], q * 1.2);
      envelope = throat.envelope(u);
    }
    phase += hz / RATE;
    if (phase >= 1) {
      phase -= 1;
      wobble = 1 + (r() - 0.5) * 2 * (throat.rough ?? 0.01);
    }
    // A rounded pulse that opens slowly and snaps shut, with breath on it.
    const pulse = phase < 0.62 ? 0.5 - 0.5 * Math.cos((phase / 0.62) * Math.PI) : phase < 0.78 ? Math.cos(((phase - 0.62) / 0.16) * 1.5708) : 0;
    const source = (pulse - 0.36) * (1 - breath) + (r() - 0.5) * breath * (0.4 + pulse);
    const y = bands[0].run(source) * 1.6 + bands[1].run(source) * 1.1 + bands[2].run(source) * 0.7 + body.run(source) * 0.18;
    out[i] = y * envelope;
  }
  return soften(out, 0.006, 0.02);
}

const rise = (u: number, attack: number, release: number) => Math.min(1, u / attack, (1 - u) / release);

/** A run of made up syllables: someone talking, in no language. */
export function phrase(r: Rand, pitch: number, syllables: number, force = 1): Float32Array {
  const parts: { at: number; sound: Float32Array }[] = [];
  let at = 0;
  const tune = between(r, -0.08, 0.12);
  for (let i = 0; i < syllables; i++) {
    const long = between(r, 0.09, 0.22) * (i === syllables - 1 ? 1.5 : 1);
    const from = VOWELS[Math.floor(r() * VOWELS.length)];
    const to = VOWELS[Math.floor(r() * VOWELS.length)];
    const size = pitch > 250 ? 1.28 : pitch > 165 ? 1.14 : 1;
    // Sentences sink toward their end, with the odd lift for stress.
    const p = pitch * (1 + tune * (i / syllables) - 0.12 * (i / syllables) + (r() < 0.25 ? between(r, 0.08, 0.2) : 0));
    const sound = utter(long, {
      pitch: (u) => p * (1 + 0.06 * Math.sin(u * Math.PI) - 0.05 * u),
      formants: (u) => [0, 1, 2].map((k) => (from[k] + (to[k] - from[k]) * u * 0.6) * size) as unknown as Formants,
      envelope: (u) => rise(u, 0.18, 0.4),
      breath: 0.12,
    }, r);
    // A consonant leads many syllables.
    if (r() < 0.6) {
      const hiss = filter(white(between(r, 0.018, 0.05), r), 'band', between(r, 1500, 5200), 1.6);
      shape(hiss, pluck(0.004, 0.012));
      parts.push({ at, sound: hiss.map((x) => x * 0.18) as Float32Array });
      at += 0.02;
    }
    parts.push({ at, sound });
    at += long * between(r, 0.82, 1.15) + (r() < 0.14 ? between(r, 0.08, 0.22) : 0);
  }
  const out = silence(at + 0.1);
  for (const part of parts) add(out, part.sound, part.at, force);
  return out;
}

export const talk = (r: Rand) => {
  const pitch = r() < 0.5 ? between(r, 100, 145) : between(r, 180, 245);
  return phrase(r, pitch, 3 + Math.floor(r() * 7));
};
export const childTalk = (r: Rand) => phrase(r, between(r, 280, 370), 2 + Math.floor(r() * 5));

export function laugh(r: Rand, pitch = between(r, 170, 300)): Float32Array {
  const n = 3 + Math.floor(r() * 4);
  const out = silence(n * 0.17 + 0.2);
  for (let i = 0; i < n; i++) {
    const p = pitch * (1.25 - i * 0.06);
    add(
      out,
      utter(0.11, { pitch: (u) => p * (1.08 - 0.2 * u), formants: () => [820, 1350, 2800], envelope: (u) => rise(u, 0.15, 0.55), breath: 0.35 }, r),
      i * between(r, 0.13, 0.17),
      1 - i * 0.11,
    );
  }
  return out;
}

/** A seller's call: a few held notes, thrown to carry. */
export function vendor(r: Rand): Float32Array {
  const pitch = r() < 0.5 ? between(r, 140, 190) : between(r, 230, 300);
  const out = silence(1.8);
  let at = 0;
  const notes = 2 + Math.floor(r() * 3);
  for (let i = 0; i < notes; i++) {
    const p = pitch * [1, 1.19, 1.33, 1.5, 0.89][Math.floor(r() * 5)];
    const long = between(r, 0.2, i === notes - 1 ? 0.6 : 0.34);
    const vowel = VOWELS[Math.floor(r() * VOWELS.length)];
    add(out, utter(long, { pitch: (u) => p * (1 + 0.04 * u), formants: () => vowel, envelope: (u) => rise(u, 0.1, 0.3), breath: 0.08, vibrato: { rate: 5.5, depth: 0.02, swell: 0.7 } }, r), at);
    at += long * 0.9;
  }
  return out;
}

export function shout(r: Rand): Float32Array {
  const p = between(r, 190, 320);
  const vowel = VOWELS[r() < 0.6 ? 0 : 3];
  return room(utter(between(r, 0.3, 0.7), { pitch: (u) => p * (0.9 + 0.35 * Math.sin(u * 2.4)), formants: () => vowel, envelope: (u) => rise(u, 0.08, 0.35), breath: 0.25, rough: 0.05, q: 6 }, r), 0.5, 0.25)[0];
}

/** Many throats at once, taken up one after another: a war cry, or the shout of those who have won. */
export function cheer(r: Rand): Float32Array {
  const out = silence(2.6);
  for (let i = 0; i < 11; i++) add(out, shout(r), r() ** 1.4 * 1.3, between(r, 0.2, 0.55));
  return out;
}

/** A crowd taking up the same words: two short and one long, and again. */
export function rally(r: Rand): Float32Array {
  const out = silence(3.4);
  for (const [beat, force] of [[0, 0.8], [0.4, 0.8], [0.8, 1], [1.55, 0.8], [1.95, 0.8], [2.35, 1]]) {
    for (let i = 0; i < 6; i++) add(out, shout(r), beat + r() * 0.07, force * between(r, 0.12, 0.3));
  }
  return out;
}

export function cough(r: Rand): Float32Array {
  const out = silence(1.1);
  const n = 1 + Math.floor(r() * 3);
  const p = between(r, 120, 230);
  for (let i = 0; i < n; i++) {
    const burst = filter(white(0.17, r), 'band', between(r, 600, 1100), 1.4);
    shape(burst, pluck(0.006, 0.04));
    add(out, burst, i * 0.27, 1.5 - i * 0.2);
    add(out, utter(0.13, { pitch: (u) => p * (1.1 - 0.4 * u), formants: () => [600, 1100, 2400], envelope: (u) => rise(u, 0.1, 0.6), breath: 0.6, rough: 0.12, q: 5 }, r), i * 0.27 + 0.02, 0.8);
  }
  return out;
}

/** Someone grieving, quietly: a few falling notes with the breath catching between them. */
export function lament(r: Rand): Float32Array {
  const out = silence(3.4);
  const p = between(r, 260, 340);
  let at = 0.05;
  for (let i = 0; i < 3; i++) {
    const long = between(r, 0.55, 0.85);
    const from = p * (1 - i * 0.09);
    add(out, utter(long, { pitch: (u) => from * (1.05 - 0.16 * u), formants: () => (i === 1 ? [500, 900, 2500] : [700, 1150, 2600]), envelope: (u) => rise(u, 0.3, 0.45), breath: 0.35, vibrato: { rate: between(r, 5, 6), depth: 0.018 }, q: 6 }, r), at, 1 - i * 0.2);
    at += long + between(r, 0.12, 0.3);
  }
  return room(out, 1.1, 0.35)[0];
}

/** Many voices held on a few notes: prayers, and a choir for great moments. */
export function chant(r: Rand, seconds: number, root = 130, voices = 5): Float32Array {
  const out = silence(seconds);
  for (let i = 0; i < voices; i++) {
    const p = root * [1, 1.003, 1.5, 0.997, 2.004, 1.498, 1.2][i % 7];
    const vowel = VOWELS[i % 2 ? 3 : 4];
    add(out, utter(seconds, { pitch: () => p, formants: (u) => (u < 0.5 ? vowel : VOWELS[3]), envelope: (u) => rise(u, 0.25, 0.3), breath: 0.1, vibrato: { rate: between(r, 4, 5.5), depth: 0.008 }, q: 7 }, r), 0, 1 / voices);
  }
  return out;
}

// ---------------------------------------------------------------- kept animals

export function sheep(r: Rand): Float32Array {
  const p = between(r, 220, 340);
  const long = between(r, 0.55, 1.05);
  return utter(long, {
    pitch: (u) => p * (1 + 0.08 * Math.sin(u * 3)),
    formants: (u) => [560 + 220 * Math.min(1, u * 4), 1250, 2650],
    envelope: (u) => rise(u, 0.07, 0.3) * (0.75 + 0.25 * Math.sin(u * long * 52)),
    vibrato: { rate: between(r, 7.5, 9.5), depth: 0.06 },
    breath: 0.14,
    rough: 0.03,
    q: 7,
  }, r);
}

export function cattle(r: Rand): Float32Array {
  const p = between(r, 85, 135);
  return utter(between(r, 1.2, 2.2), {
    pitch: (u) => p * (0.88 + 0.3 * Math.sin(Math.min(1, u * 1.15) * Math.PI)),
    // The mouth opens on the m and closes again.
    formants: (u) => [250 + 260 * Math.sin(u * Math.PI), 620 + 280 * Math.sin(u * Math.PI), 2300],
    envelope: (u) => rise(u, 0.18, 0.3),
    breath: 0.12,
    rough: 0.015,
    q: 6,
  }, r);
}

export function pig(r: Rand): Float32Array {
  const out = silence(1.5);
  if (r() < 0.15) {
    const p = between(r, 650, 950);
    add(out, utter(0.5, { pitch: (u) => p * (1 + 0.5 * Math.sin(u * 3)), formants: () => [900, 2100, 3300], envelope: (u) => rise(u, 0.1, 0.4), rough: 0.1, breath: 0.2 }, r), 0, 0.5);
    return out;
  }
  const n = 2 + Math.floor(r() * 4);
  let at = 0;
  for (let i = 0; i < n; i++) {
    const p = between(r, 75, 130);
    add(out, utter(between(r, 0.09, 0.2), { pitch: (u) => p * (1.2 - 0.5 * u), formants: () => [440, 1050, 2400], envelope: (u) => rise(u, 0.15, 0.5), rough: 0.18, breath: 0.45, q: 5 }, r), at);
    at += between(r, 0.16, 0.34);
  }
  return out;
}

/** A snort: breath blown through loose lips. */
export function snort(r: Rand): Float32Array {
  const out = filter(white(between(r, 0.45, 0.7), r), 'band', between(r, 500, 900), 0.8);
  const flap = between(r, 22, 32);
  return soften(shape(out, (t) => (0.25 + 0.75 * Math.max(0, Math.sin(t * flap * 6.2832))) * swell(0.04, 0.1, 0.4)(t)), 0.01, 0.05);
}

export function horse(r: Rand): Float32Array {
  if (r() < 0.45) return snort(r);
  const p = between(r, 850, 1150);
  const long = between(r, 1.1, 1.6);
  const out = silence(long + 0.5);
  add(out, utter(long, {
    // A whinny starts high and falls away, shaking more as it goes.
    pitch: (u) => p * (u < 0.12 ? 0.75 + 2 * u : 1 - 0.58 * (u - 0.12)),
    formants: (u) => [850 - 300 * u, 1900 - 500 * u, 3200],
    envelope: (u) => rise(u, 0.06, 0.35),
    vibrato: { rate: between(r, 10, 13), depth: 0.13, swell: 0.5 },
    breath: 0.2,
    rough: 0.03,
    q: 4,
  }, r), 0);
  add(out, snort(r), long - 0.08, 0.25);
  return out;
}

export function donkey(r: Rand): Float32Array {
  const out = silence(2.8);
  let at = 0;
  const n = 2 + Math.floor(r() * 2);
  const base = between(r, 0.9, 1.12);
  for (let i = 0; i < n; i++) {
    add(out, utter(0.3, { pitch: (u) => base * (520 + 140 * u), formants: () => [700, 2000, 3100], envelope: (u) => rise(u, 0.2, 0.3), breath: 0.45, rough: 0.07, q: 5 }, r), at, 0.55);
    at += 0.28;
    add(out, utter(0.5, { pitch: (u) => base * (240 - 80 * u), formants: () => [620, 1100, 2500], envelope: (u) => rise(u, 0.08, 0.35), breath: 0.2, rough: 0.08, q: 5 }, r), at);
    at += 0.48;
  }
  return out;
}

export function camel(r: Rand): Float32Array {
  const p = between(r, 68, 100);
  const long = between(r, 1.1, 1.9);
  const gargle = between(r, 14, 24);
  return utter(long, {
    pitch: (u) => p * (1 + 0.25 * Math.sin(u * 4)),
    formants: (u) => [380 + 180 * Math.sin(u * 9), 900, 2100],
    envelope: (u) => rise(u, 0.15, 0.3) * (0.55 + 0.45 * Math.abs(Math.sin(u * long * gargle))),
    breath: 0.35,
    rough: 0.14,
    q: 5,
  }, r);
}

export function llama(r: Rand): Float32Array {
  const p = between(r, 230, 330);
  return utter(between(r, 0.6, 1.1), {
    pitch: (u) => p * (1 + 0.18 * u),
    formants: () => [300, 1000, 2200],
    envelope: (u) => rise(u, 0.2, 0.3),
    breath: 0.16,
    vibrato: { rate: 5, depth: 0.025 },
    q: 9,
  }, r);
}

export function chicken(r: Rand): Float32Array {
  const out = silence(1.7);
  const base = between(r, 380, 520);
  const n = 3 + Math.floor(r() * 5);
  let at = 0;
  for (let i = 0; i < n; i++) {
    const last = i === n - 1 && r() < 0.45;
    const long = last ? 0.3 : between(r, 0.055, 0.1);
    const p = base * between(r, 0.92, 1.1) * (last ? 1.25 : 1);
    add(out, utter(long, { pitch: (u) => p * (1 + (last ? 0.4 : 0.22) * Math.sin(u * Math.PI)), formants: () => [900, 1700, 3100], envelope: (u) => rise(u, 0.12, 0.45), breath: 0.18, rough: 0.05, q: 5 }, r), at, last ? 1 : 0.7);
    at += long + between(r, 0.05, 0.2);
    if (at > 1.35) break;
  }
  return out;
}

export function rooster(r: Rand): Float32Array {
  const base = between(r, 520, 650);
  const out = silence(2);
  const notes: [number, number, number, number][] = [[0, 0.16, 1, 1.15], [0.22, 0.14, 1.1, 1.25], [0.42, 0.22, 1.45, 1.55], [0.68, 0.85, 1.6, 1.05]];
  for (const [at, long, from, to] of notes) {
    add(out, utter(long, { pitch: (u) => base * (from + (to - from) * u * u), formants: () => [1100, 1900, 3300], envelope: (u) => rise(u, 0.08, 0.25), breath: 0.14, rough: 0.035, q: 5, vibrato: long > 0.5 ? { rate: 18, depth: 0.025 } : undefined }, r), at);
  }
  return out;
}

// ---------------------------------------------------------------- wild birds

/** One song of a small bird: a handful of quick whistled figures. */
export function songbird(r: Rand): Float32Array {
  const out = silence(2.2);
  const home = between(r, 2600, 4800);
  let at = 0;
  const figures = 2 + Math.floor(r() * 3);
  for (let f = 0; f < figures; f++) {
    const from = home * between(r, 0.75, 1.35);
    const to = home * between(r, 0.7, 1.45);
    const long = between(r, 0.04, 0.16);
    const repeats = r() < 0.5 ? 1 : 2 + Math.floor(r() * 4);
    const warble = r() < 0.3 ? between(r, 25, 60) : 0;
    for (let i = 0; i < repeats && at < 1.9; i++) {
      add(out, tone(long, (t) => from + (to - from) * (t / long) + (warble ? Math.sin(t * warble * 6.2832) * home * 0.07 : 0), (t) => Math.sin(Math.min(1, t / long) * Math.PI) ** 1.5, [1, 0.12]), at, 0.8);
      at += long + between(r, 0.015, 0.05);
    }
    at += between(r, 0.05, 0.22);
  }
  return room(soften(out), 0.5, 0.18)[0];
}

/** A lark going on and on over open grass. */
export function lark(r: Rand): Float32Array {
  const long = between(r, 1.6, 2.6);
  const step = drift(r, 11);
  const out = tone(long, (t) => 3200 + 2300 * step(t) + Math.sin(t * 190) * 280, (t) => swell(0.15, long - 0.55, 0.4)(t) * Math.max(0, Math.sin(t * 15 * 6.2832)) ** 0.5, [1, 0.08]);
  return soften(out);
}

export function jungleBird(r: Rand): Float32Array {
  const out = silence(2);
  const base = between(r, 900, 2200);
  const up = r() < 0.5;
  const n = 2 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const long = between(r, 0.16, 0.32);
    add(out, tone(long, (t) => base * (up ? 1 + 0.8 * (t / long) ** 2 : 1.5 - 0.6 * (t / long)) * (1 + i * 0.03), (t) => Math.sin(Math.min(1, t / long) * Math.PI), [1, 0.25, 0.08]), i * 0.37, 0.7);
  }
  return room(out, 0.8, 0.3)[0];
}

export function owl(r: Rand): Float32Array {
  const p = between(r, 330, 430);
  const out = silence(2.3);
  const hoot = (at: number, long: number, gain: number) => {
    const t = tone(long, (s) => p * (1 + 0.035 * Math.sin((s / long) * Math.PI) - 0.03 * (s / long)) * (1 + 0.006 * Math.sin(s * 38)), (s) => swell(0.07, long - 0.2, 0.13)(s), [1, 0.1, 0.03]);
    const air = filter(white(long, r), 'band', p, 12);
    shape(air, swell(0.07, long - 0.2, 0.13));
    add(out, t, at, gain);
    add(out, air, at, gain * 0.5);
  };
  hoot(0, 0.42, 0.9);
  hoot(0.72, 0.17, 0.6);
  hoot(0.98, between(r, 0.6, 0.9), 1);
  return room(out, 1.1, 0.35)[0];
}

export function crow(r: Rand): Float32Array {
  const p = between(r, 480, 620);
  const out = silence(1.6);
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    add(out, utter(between(r, 0.2, 0.33), { pitch: (u) => p * (1.08 - 0.22 * u), formants: () => [1050, 1600, 2800], envelope: (u) => rise(u, 0.08, 0.35), breath: 0.4, rough: 0.16, q: 5 }, r), i * between(r, 0.38, 0.5), 1 - i * 0.15);
  }
  return room(out, 0.9, 0.3)[0];
}

export function gull(r: Rand): Float32Array {
  const p = between(r, 850, 1150);
  const out = silence(2.4);
  const n = 1 + Math.floor(r() * 5);
  let at = 0;
  for (let i = 0; i < n; i++) {
    const long = i === 0 ? between(r, 0.35, 0.6) : between(r, 0.16, 0.26);
    add(out, utter(long, { pitch: (u) => p * (0.88 + 0.42 * Math.sin(Math.min(1, u * 1.7) * 1.9) - 0.18 * u), formants: () => [1250, 2300, 3600], envelope: (u) => rise(u, 0.07, 0.35), breath: 0.12, rough: 0.025, q: 5 }, r), at, 1 - i * 0.09);
    at += long + between(r, 0.04, 0.1);
    if (at > 1.9) break;
  }
  return out;
}
