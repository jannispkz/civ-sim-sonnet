/**
 * What hands and machines do: footsteps, tools, kitchens and desks, bells and drums, carts, engines
 * and war.
 */
import { add, between, brown, drift, filter, pink, place, pluck, type Rand, RATE, room, seamless, shape, silence, smooth, soften, struck, sweep, swell, tone, white } from './dsp.ts';
import { chant, phrase, vendor } from './creatures.ts';
import { creak, splash } from './nature.ts';

/** A short burst of noise through a filter: the stuff of taps, scrapes and puffs. */
function burst(r: Rand, kind: 'low' | 'high' | 'band', frequency: number, q: number, attack: number, decay: number, long = attack + decay * 6): Float32Array {
  return shape(filter(white(long, r), kind, frequency, q), pluck(attack, decay));
}

// ---------------------------------------------------------------- footsteps

type Tread = (r: Rand, out: Float32Array, at: number, force: number) => void;

/** A step is a heel and then, a moment later, the sole. */
function step(r: Rand, tread: Tread): Float32Array {
  const out = silence(0.42);
  tread(r, out, 0.004, 1);
  tread(r, out, between(r, 0.065, 0.095), 0.55);
  return soften(out, 0.002, 0.04);
}

export const stepEarth = (r: Rand) =>
  step(r, (r, out, at, f) => {
    add(out, burst(r, 'low', between(r, 180, 320), 0.9, 0.006, 0.022), at, 2.2 * f);
    add(out, burst(r, 'band', between(r, 900, 1800), 0.8, 0.008, 0.02), at + 0.004, 0.28 * f);
    for (let i = 0; i < 5; i++) add(out, burst(r, 'high', between(r, 2200, 4200), 0.7, 0.0005, 0.0018), at + r() * 0.06, 0.12 * f * r());
  });

export const stepStone = (r: Rand) =>
  step(r, (r, out, at, f) => {
    add(out, struck(0.08, [[between(r, 1100, 1500), 0.007, 0.5], [between(r, 2300, 3100), 0.004, 0.35], [between(r, 420, 560), 0.012, 0.6]], r), at, f);
    add(out, burst(r, 'band', between(r, 2500, 4000), 1, 0.0005, 0.006), at, 0.55 * f);
    add(out, burst(r, 'low', 260, 0.8, 0.003, 0.016), at, 1.1 * f);
  });

export const stepPaving = (r: Rand) =>
  step(r, (r, out, at, f) => {
    add(out, burst(r, 'band', between(r, 1500, 2100), 1.4, 0.001, 0.009), at, 0.9 * f);
    add(out, burst(r, 'low', between(r, 230, 300), 1, 0.002, 0.018), at, 1.6 * f);
    add(out, struck(0.05, [[between(r, 700, 900), 0.006, 0.35]], r), at, f);
  });

export const stepSnow = (r: Rand) => {
  const out = silence(0.42);
  // Packed snow gives way grain by grain.
  const press = between(r, 0.19, 0.27);
  for (let i = 0; i < 130; i++) {
    const u = r();
    add(out, burst(r, 'band', between(r, 1200, 4200), 1.2, 0.0004, between(r, 0.0008, 0.004)), u * press, Math.sin(u * Math.PI) * between(r, 0.2, 1));
  }
  add(out, burst(r, 'low', 420, 0.8, 0.03, 0.05), 0.01, 1);
  return soften(out, 0.004, 0.05);
};

export const stepPlanks = (r: Rand) => {
  const out = silence(0.6);
  const note = between(r, 0.9, 1.15);
  const tread: Tread = (r, o, at, f) => {
    add(o, struck(0.3, [[165 * note, 0.06, 1], [392 * note, 0.035, 0.6], [655 * note, 0.02, 0.35], [1180 * note, 0.008, 0.2]], r, 0.003), at, f);
    add(o, burst(r, 'band', 2200, 0.8, 0.0005, 0.005), at, 0.35 * f);
  };
  tread(r, out, 0.004, 1);
  tread(r, out, between(r, 0.07, 0.1), 0.5);
  if (r() < 0.35) add(out, creak(r).subarray(0, Math.round(0.25 * RATE)), 0.12, 0.12);
  return soften(out, 0.002, 0.08);
};

export const stepGrass = (r: Rand) =>
  step(r, (r, out, at, f) => {
    add(out, burst(r, 'band', between(r, 2600, 4800), 0.6, 0.022, 0.028), at, 0.55 * f);
    add(out, burst(r, 'low', 230, 0.8, 0.008, 0.02), at, 1.1 * f);
  });

export const stepMud = (r: Rand) =>
  step(r, (r, out, at, f) => {
    const wet = white(0.14, r);
    const from = between(r, 280, 480);
    sweep(wet, 'band', (t) => from + t * 5200, 3.2);
    add(out, shape(wet, pluck(0.015, 0.032)), at, 1.8 * f);
    add(out, burst(r, 'low', 200, 1, 0.006, 0.025), at, 1.8 * f);
  });

export const stepWater = (r: Rand) => {
  const out = silence(0.8);
  add(out, splash(r), 0, 0.7);
  return soften(out);
};

// ---------------------------------------------------------------- work and household

export function anvil(r: Rand): Float32Array {
  const out = silence(2.2);
  const f = between(r, 900, 1150);
  const ring: [number, number, number][] = [[f, 0.35, 0.7], [f * 2.76, 0.2, 0.5], [f * 5.4, 0.09, 0.3], [f * 1.51, 0.16, 0.25], [f * 8.9, 0.04, 0.15]];
  const strikes = 3 + Math.floor(r() * 2);
  let at = 0;
  for (let i = 0; i < strikes; i++) {
    add(out, struck(0.9, ring, r), at, between(r, 0.75, 1));
    add(out, burst(r, 'high', 3000, 0.8, 0.0003, 0.004), at, 0.5);
    // The hammer bounces once before it is lifted again.
    if (r() < 0.55) add(out, struck(0.4, ring, r), at + 0.16, 0.22);
    at += between(r, 0.4, 0.5);
  }
  return out;
}

const knock = (r: Rand, pitch: number) => {
  const out = struck(0.2, [[pitch, 0.028, 1], [pitch * 2.4, 0.016, 0.55], [pitch * 4.1, 0.008, 0.3]], r, 0.0008);
  add(out, burst(r, 'band', 1800, 0.9, 0.0004, 0.006), 0, 0.5);
  return out;
};

export function hammer(r: Rand): Float32Array {
  const out = silence(1.9);
  const pitch = between(r, 210, 340);
  let at = 0;
  const n = 3 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    add(out, knock(r, pitch * (1 + i * 0.015)), at, between(r, 0.65, 1));
    at += between(r, 0.24, 0.32);
  }
  return out;
}

export function saw(r: Rand): Float32Array {
  const out = silence(2.6);
  const stroke = between(r, 0.36, 0.46);
  for (let i = 0; i < 5; i++) {
    const push = i % 2 === 0;
    const s = filter(white(stroke, r), 'band', push ? 2100 : 1600, 1.3);
    const teeth = push ? between(r, 85, 110) : between(r, 65, 85);
    shape(s, (t) => Math.sin(Math.min(1, t / stroke) * Math.PI) ** 0.8);
    for (let k = 0; k < s.length; k++) s[k] *= 0.35 + 0.65 * ((k / RATE) * teeth % 1);
    add(out, s, i * (stroke + 0.04), push ? 1 : 0.6);
  }
  return out;
}

export function loom(r: Rand): Float32Array {
  const out = silence(2.4);
  const beat = between(r, 0.55, 0.65);
  for (let i = 0; i < 4; i++) {
    const at = i * beat;
    add(out, knock(r, between(r, 480, 560)), at, 0.6);
    add(out, shape(filter(white(0.18, r), 'band', 2800, 1.5), swell(0.04, 0.06, 0.07)), at + 0.13, 0.15);
    add(out, knock(r, between(r, 170, 210)), at + 0.34, 0.9);
  }
  return out;
}

export function pick(r: Rand): Float32Array {
  const out = silence(1.1);
  add(out, struck(0.25, [[between(r, 1400, 1900), 0.05, 0.7], [between(r, 3100, 3900), 0.025, 0.45], [420, 0.02, 0.7]], r), 0);
  add(out, burst(r, 'band', 2400, 0.7, 0.0005, 0.014), 0, 1);
  for (let i = 0; i < 7; i++) add(out, burst(r, 'band', between(r, 900, 3500), 4, 0.001, 0.006), 0.08 + r() * 0.5, r() * 0.4);
  return room(out, 0.8, 0.25)[0];
}

export function hoe(r: Rand): Float32Array {
  const out = silence(0.9);
  add(out, burst(r, 'low', 260, 0.9, 0.006, 0.05), 0, 2.4);
  add(out, burst(r, 'band', 1400, 0.7, 0.01, 0.045), 0.01, 0.7);
  add(out, shape(filter(white(0.4, r), 'band', between(r, 900, 1600), 1), swell(0.08, 0.1, 0.2)), 0.18, 0.35);
  for (let i = 0; i < 10; i++) add(out, burst(r, 'high', 2500, 0.7, 0.0005, 0.003), 0.3 + r() * 0.4, r() * 0.3);
  return out;
}

export function rustle(r: Rand): Float32Array {
  const long = between(r, 0.5, 1);
  const out = filter(white(long, r), 'band', between(r, 2500, 5000), 0.6);
  const move = drift(r, 22);
  return soften(shape(out, (t) => swell(0.1, long - 0.35, 0.25)(t) * move(t) ** 2), 0.01, 0.04);
}

export function cloth(r: Rand): Float32Array {
  const out = filter(pink(0.55, r), 'band', between(r, 900, 1700), 0.7);
  const move = drift(r, 11);
  return soften(shape(out, (t) => swell(0.12, 0.15, 0.28)(t) * (0.2 + move(t))), 0.01, 0.04);
}

export function sweepBroom(r: Rand): Float32Array {
  const out = silence(1.9);
  for (let i = 0; i < 3; i++) {
    const s = sweep(white(0.42, r), 'band', (t) => 1900 + 2400 * (t / 0.42), 0.8);
    add(out, shape(s, swell(0.1, 0.08, 0.2)), i * between(r, 0.55, 0.62), 1 - i * 0.12);
  }
  return out;
}

export function squish(r: Rand): Float32Array {
  const out = silence(0.8);
  for (let i = 0; i < 3; i++) {
    const wet = pink(0.22, r);
    const from = between(r, 350, 800);
    sweep(wet, 'band', (t) => from + Math.sin(t * 26) * from * 0.5, 3.5);
    add(out, shape(wet, swell(0.03, 0.07, 0.1)), i * between(r, 0.19, 0.25), 1);
  }
  return out;
}

export function scratch(r: Rand): Float32Array {
  const out = silence(1.4);
  let at = 0;
  while (at < 1.1) {
    const long = between(r, 0.04, 0.16);
    const s = filter(white(long, r), 'band', between(r, 3200, 5600), 1.8);
    const grain = drift(r, 70);
    add(out, shape(s, (t) => swell(0.01, long - 0.03, 0.02)(t) * (0.3 + grain(t))), at, between(r, 0.4, 1));
    at += long + between(r, 0.02, 0.2);
  }
  return out;
}

export function paper(r: Rand): Float32Array {
  const out = filter(white(0.5, r), 'high', 2200);
  const crackle = drift(r, 45);
  return soften(shape(out, (t) => swell(0.06, 0.12, 0.3)(t) * crackle(t) ** 3), 0.004, 0.04);
}

export function typing(r: Rand): Float32Array {
  const out = silence(2.2);
  let at = 0;
  while (at < 1.9) {
    add(out, burst(r, 'band', between(r, 1800, 3600), 1.6, 0.0006, 0.004), at, between(r, 0.5, 1));
    add(out, struck(0.03, [[between(r, 380, 620), 0.005, 0.4]], r), at);
    at += r() < 0.1 ? between(r, 0.25, 0.5) : between(r, 0.075, 0.17);
  }
  return out;
}

export function coins(r: Rand): Float32Array {
  const out = silence(0.8);
  const n = 2 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const f = between(r, 2800, 4200);
    add(out, struck(0.35, [[f, 0.06, 0.6], [f * 1.48, 0.045, 0.4], [f * 2.31, 0.02, 0.25]], r), i * between(r, 0.04, 0.12), between(r, 0.3, 0.9));
  }
  return out;
}

export function bowl(r: Rand): Float32Array {
  const out = silence(0.9);
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const f = between(r, 700, 1300);
    add(out, struck(0.4, [[f, 0.07, 0.7], [f * 2.32, 0.035, 0.35], [f * 3.9, 0.015, 0.2]], r), i * between(r, 0.1, 0.28), between(r, 0.35, 0.8));
    add(out, burst(r, 'band', 3000, 0.8, 0.0005, 0.004), i * 0.2, 0.15);
  }
  return out;
}

export function chew(r: Rand): Float32Array {
  const out = silence(1.7);
  const beat = between(r, 0.36, 0.46);
  for (let i = 0; i < 4; i++) {
    add(out, burst(r, 'low', between(r, 500, 900), 1.4, 0.02, 0.035), i * beat, 1.2);
    for (let k = 0; k < 7; k++) add(out, burst(r, 'band', between(r, 1300, 2800), 2, 0.001, 0.004), i * beat + r() * 0.15, r() * 0.35);
  }
  return out;
}

export function clink(r: Rand): Float32Array {
  const out = silence(0.8);
  for (let i = 0; i < 3; i++) {
    const f = between(r, 1700, 3200);
    add(out, struck(0.25, [[f, 0.035, 0.5], [f * 1.73, 0.022, 0.4], [f * 2.9, 0.012, 0.3]], r), r() * 0.4, between(r, 0.3, 0.8));
  }
  add(out, cloth(r), 0, 0.4);
  return out;
}

export function thud(r: Rand): Float32Array {
  const out = silence(1);
  add(out, burst(r, 'low', between(r, 110, 180), 1, 0.008, 0.07), 0, 3);
  add(out, knock(r, between(r, 120, 170)), 0, 0.5);
  add(out, burst(r, 'band', 900, 0.8, 0.005, 0.03), 0.01, 0.4);
  // And the breath of whoever carried it.
  add(out, shape(filter(white(0.35, r), 'band', 700, 1.2), swell(0.07, 0.07, 0.2)), 0.3, 0.2);
  return out;
}

/** Soft breath in and out, a few times over, for someone asleep. */
export function breathing(r: Rand): Float32Array[] {
  const each = 4.4;
  const out = silence(each * 3);
  for (let i = 0; i < 3; i++) {
    const inward = sweep(pink(1.6, r), 'band', (t) => 520 + 260 * (t / 1.6), 1.3);
    add(out, shape(inward, swell(0.9, 0.2, 0.5)), i * each, 0.8);
    const outward = sweep(pink(2.1, r), 'band', (t) => 560 - 280 * (t / 2.1), 1.1);
    add(out, shape(outward, swell(0.35, 0.3, 1.4)), i * each + 1.85, 1);
  }
  return [out];
}

export function tick(r: Rand): Float32Array[] {
  const out = silence(4);
  for (let i = 0; i < 4; i++) add(out, struck(0.07, [[i % 2 ? 2100 : 2600, 0.006, 1], [i % 2 ? 950 : 1200, 0.009, 0.5]], r), i + 0.05, 0.8);
  return [out];
}

export function beep(r: Rand): Float32Array {
  const f = r() < 0.5 ? 880 : 988;
  return soften(tone(0.14, () => f, swell(0.01, 0.07, 0.05), [1, 0.12]), 0.008, 0.03);
}

// ---------------------------------------------------------------- bells, drums, horns

/** A cast bell, with the partials a real one has. */
export function bellAt(r: Rand, prime: number, seconds: number): Float32Array {
  const parts: [number, number, number][] = [
    [0.5, 1.3, 0.35],
    [1, 1, 0.65],
    [1.19, 0.8, 0.5],
    [1.5, 0.55, 0.22],
    [2, 0.6, 0.6],
    [2.51, 0.3, 0.25],
    [2.66, 0.28, 0.2],
    [3.01, 0.2, 0.2],
    [4.1, 0.14, 0.15],
    [5.43, 0.08, 0.1],
  ];
  const decay = seconds / 4.5;
  const out = struck(seconds, parts.flatMap(([ratio, d, a]) => [[prime * ratio * between(r, 0.998, 1.002), decay * d, a * 0.6], [prime * ratio * 1.0025, decay * d, a * 0.4]] as [number, number, number][]), r, 0.004);
  add(out, burst(r, 'band', prime * 6, 0.8, 0.001, 0.008), 0, 0.35);
  return soften(out, 0.001, 0.4);
}

/** The temple bell: a few strokes. */
export function bell(r: Rand): Float32Array[] {
  const prime = between(r, 340, 470);
  const strokes = 2 + Math.floor(r() * 3);
  const gap = between(r, 1.2, 1.6);
  const out = silence(strokes * gap + 3.5);
  const one = bellAt(r, prime, 4.5);
  for (let i = 0; i < strokes; i++) add(out, one, i * gap, i === 0 ? 0.8 : 1);
  return room(out, 1.6, 0.25, 0.25);
}

export const tollBell = (r: Rand): Float32Array[] => room(bellAt(r, between(r, 220, 260), 5), 2, 0.3, 0.3);

/** Small hung chimes before a shrine. */
export function chime(r: Rand): Float32Array[] {
  const out = [silence(3), silence(3)];
  const notes = [1, 1.125, 1.265, 1.5, 1.687, 2];
  const n = 3 + Math.floor(r() * 5);
  const root = between(r, 900, 1200);
  let at = 0;
  for (let i = 0; i < n; i++) {
    const f = root * notes[Math.floor(r() * notes.length)];
    place(out, struck(1.6, [[f, 0.45, 0.6], [f * 2.76, 0.18, 0.25], [f * 5.4, 0.06, 0.12]], r, 0.002), at, between(r, 0.4, 0.9), r() * 1.2 - 0.6);
    at += between(r, 0.07, 0.32);
  }
  return out;
}

export function drumHit(r: Rand, pitch: number, long = 0.7): Float32Array {
  const out = tone(long, (t) => pitch * (1 + 0.9 * Math.exp(-t / 0.025)), pluck(0.002, long / 4.5), [1, 0.15]);
  add(out, burst(r, 'low', 900, 0.8, 0.001, 0.018), 0, 0.9);
  return soften(out, 0.001, 0.05);
}

/** A slow ritual drum, where there is no metal for a bell. */
export function templeDrum(r: Rand): Float32Array[] {
  const out = silence(3.4);
  const pitch = between(r, 85, 120);
  for (const [at, f] of [[0, 1], [0.75, 0.55], [1.5, 1], [2.25, 0.55], [2.62, 0.4]]) add(out, drumHit(r, pitch), at, f);
  return room(out, 1, 0.25);
}

export function warDrum(r: Rand): Float32Array[] {
  const out = silence(2.8);
  const pitch = between(r, 62, 82);
  for (const [at, f] of [[0, 1], [0.3, 0.6], [0.6, 1], [1.2, 1], [1.5, 0.6], [1.8, 1], [2.1, 0.7]]) add(out, drumHit(r, pitch, 0.6), at, f);
  return room(out, 1.2, 0.35, 0.5);
}

/** A brass or ox horn: a saw that opens up as it is blown harder. */
export function hornNote(r: Rand, pitch: number, long: number): Float32Array {
  const harmonics = Array.from({ length: 10 }, (_, i) => 1 / (i + 1));
  const out = tone(long, (t) => pitch * (1 - 0.06 * Math.exp(-t / 0.08)) * (1 + 0.004 * Math.sin(t * 31)), swell(0.22, long - 0.65, 0.4), harmonics);
  sweep(out, 'low', (t) => 400 + 1500 * swell(0.35, long - 0.75, 0.4)(t), 0.9);
  add(out, shape(filter(pink(long, r), 'band', pitch * 3, 2), swell(0.2, long - 0.6, 0.4)), 0, 0.1);
  return out;
}

export function warHorn(r: Rand): Float32Array[] {
  const p = between(r, 120, 160);
  const out = silence(3.6);
  add(out, hornNote(r, p, 1.2), 0);
  add(out, hornNote(r, p * 1.5, 2.2), 1.15);
  return room(out, 1.8, 0.4, 0.4);
}

export function shipHorn(r: Rand): Float32Array[] {
  const p = between(r, 85, 115);
  const out = silence(3.2);
  add(out, hornNote(r, p, 3), 0, 0.6);
  add(out, hornNote(r, p * 1.26, 3), 0, 0.5);
  return room(out, 2.2, 0.35, 0.4);
}

export function carHorn(r: Rand): Float32Array {
  const p = between(r, 370, 470);
  const long = r() < 0.5 ? 0.22 : 0.45;
  const out = tone(long, () => p, swell(0.015, long - 0.05, 0.03), [1, 0.6, 0.4, 0.2]);
  add(out, tone(long, () => p * 1.26, swell(0.015, long - 0.05, 0.03), [1, 0.5, 0.3]), 0, 0.8);
  return soften(filter(out, 'low', 2600));
}

export function stationChime(r: Rand): Float32Array[] {
  const out = silence(1.8);
  for (const [at, f] of [[0, 659], [0.42, 523]]) add(out, struck(1.3, [[f, 0.35, 0.8], [f * 2, 0.2, 0.2], [f * 3, 0.1, 0.08]], r, 0.01), at);
  return room(out, 1.4, 0.35);
}

// ---------------------------------------------------------------- carts and vehicles

const hoof = (r: Rand, pitch: number) => {
  const out = struck(0.12, [[pitch, 0.016, 0.8], [pitch * 2.3, 0.008, 0.4]], r, 0.0008);
  add(out, burst(r, 'low', 320, 0.8, 0.003, 0.02), 0, 1.4);
  add(out, burst(r, 'band', 2400, 0.9, 0.0005, 0.004), 0, 0.35);
  return out;
};

/** Something going by: louder as it nears, from one side to the other. */
function passing(mono: Float32Array, long: number, from: number): Float32Array[] {
  const out = [silence(long), silence(long)];
  for (let i = 0; i < out[0].length; i++) {
    const u = i / out[0].length;
    const near = Math.sin(u * Math.PI) ** 1.8;
    const pan = from * (1 - 2 * u) * 0.8;
    const a = ((pan + 1) * Math.PI) / 4;
    const x = (mono[i] ?? 0) * near;
    out[0][i] = x * Math.cos(a);
    out[1][i] = x * Math.sin(a);
  }
  return out;
}

function wheels(r: Rand, long: number, creaks: number): Float32Array {
  const out = filter(brown(long, r), 'low', 300);
  const rough = drift(r, 13);
  shape(out, (t) => 0.2 + rough(t) * 0.8);
  // Iron or wooden rims knocking on ruts and stones.
  for (let t = r() * 0.3; t < long; t += between(r, 0.12, 0.45)) add(out, knock(r, between(r, 110, 260)), t, between(r, 0.05, 0.28));
  for (let i = 0; i < creaks; i++) add(out, creak(r), r() * (long - 1.3), 0.16);
  return out;
}

export function cartHorse(r: Rand): Float32Array[] {
  const long = between(r, 5.5, 7);
  const out = wheels(r, long, 3);
  // A walking horse: four even beats to a stride.
  const beat = between(r, 0.24, 0.29);
  const pitch = between(r, 620, 880);
  let i = 0;
  for (let t = 0.1; t < long - 0.2; t += beat * between(r, 0.93, 1.07)) add(out, hoof(r, pitch * (i++ % 2 ? 1.16 : 1)), t, between(r, 0.55, 0.8));
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

export function cartOx(r: Rand): Float32Array[] {
  const long = between(r, 6, 8);
  const out = wheels(r, long, 5);
  for (let t = 0.2; t < long - 0.3; t += between(r, 0.46, 0.58)) add(out, hoof(r, between(r, 230, 300)), t, 0.7);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

export function handcart(r: Rand): Float32Array[] {
  const long = between(r, 4, 5.5);
  return passing(wheels(r, long, 5), long, r() < 0.5 ? 1 : -1);
}

export function rider(r: Rand): Float32Array[] {
  const long = between(r, 3.6, 4.6);
  const out = silence(long);
  const stride = between(r, 0.34, 0.4);
  const pitch = between(r, 640, 900);
  for (let t = 0.05; t < long - 0.4; t += stride) {
    // A trot falls in pairs.
    add(out, hoof(r, pitch), t, 0.9);
    add(out, hoof(r, pitch * 1.2), t + stride * 0.12, 0.7);
    if (r() < 0.2) add(out, clink(r), t + 0.1, 0.1);
  }
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

/** An engine as a train of soft explosions, with the pitch sliding as it passes. */
function engine(r: Rand, long: number, fire: number, bright: number): Float32Array {
  const out = tone(long, (t) => fire * (1.07 - 0.14 / (1 + Math.exp(-(t - long / 2) * 5))), () => 1, [1, 0.8, 0.5, 0.45, 0.25, 0.15, 0.1]);
  const rough = drift(r, 40);
  shape(out, (t) => 0.7 + rough(t) * 0.5);
  return filter(out, 'low', bright);
}

export function carPass(r: Rand): Float32Array[] {
  const long = between(r, 3, 4.2);
  const out = engine(r, long, between(r, 62, 105), 700);
  add(out, filter(filter(pink(long, r), 'low', 1700), 'high', 200), 0, 1.5);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

/** An early motor, coughing along one cylinder at a time. */
export function oldCar(r: Rand): Float32Array[] {
  const long = between(r, 4.5, 6);
  const out = silence(long);
  const gap = between(r, 0.07, 0.1);
  for (let t = 0; t < long - 0.1; t += gap * between(r, 0.9, 1.1)) {
    add(out, burst(r, 'low', between(r, 260, 460), 1.8, 0.004, 0.016), t, between(r, 0.8, 1.4));
    add(out, drumHit(r, 75, 0.1), t, 0.2);
  }
  add(out, wheels(r, long, 1), 0, 0.2);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

export function electricCar(r: Rand): Float32Array[] {
  const long = between(r, 2.8, 3.8);
  const out = filter(filter(pink(long, r), 'low', 2200), 'high', 300);
  add(out, tone(long, (t) => 620 * (1.06 - 0.12 * (t / long)), () => 1, [1, 0.2]), 0, 0.045);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

/** The roar of a city's traffic, heard all at once. */
export function traffic(r: Rand): Float32Array[] {
  const long = 9 + 1;
  return [0, 1].map(() => {
    const move = drift(r, 0.7);
    const out = filter(pink(long, r), 'low', 480);
    shape(out, (t) => 0.55 + 0.45 * move(t));
    add(out, filter(brown(long, r), 'low', 140), 0, 0.35);
    const tyres = drift(r, 0.9);
    add(out, shape(filter(white(long, r), 'band', 1100, 0.6), (t) => 0.07 * tyres(t) ** 2), 0);
    return seamless(out, 1);
  });
}

/** Wheels over rail joints: two pairs, then a gap. */
function clacks(r: Rand, out: Float32Array, every: number, gain: number): void {
  const long = out.length / RATE;
  for (let t = 0; t < long; t += every) {
    for (const [at, f] of [[0, 1], [0.11, 0.8], [0.36, 0.9], [0.47, 0.7]]) {
      const c = knock(r, between(r, 150, 190));
      add(c, struck(0.15, [[between(r, 1500, 1900), 0.018, 0.25]], r), 0);
      add(out, c, t + at, f * gain, true);
    }
  }
}

export function railSteam(r: Rand): Float32Array[] {
  const long = 5.6;
  return [0, 1].map((side) => {
    const out = filter(brown(long, r), 'low', 220);
    // Four chuffs to a turn of the wheel, the first leaning heaviest.
    for (let i = 0; i < 20; i++) add(out, shape(filter(pink(0.24, r), 'band', i % 4 === 0 ? 750 : 950, 0.8), pluck(0.02, 0.055)), i * 0.28 + side * 0.004, i % 4 === 0 ? 2.4 : 1.4, true);
    clacks(r, out, 1.4, 0.3);
    add(out, filter(white(long, r), 'band', 4200, 0.7), 0, 0.025);
    return out;
  });
}

export function railElectric(r: Rand): Float32Array[] {
  const long = 5.6;
  return [0, 1].map(() => {
    const out = filter(pink(long, r), 'low', 600);
    add(out, filter(brown(long, r), 'low', 150), 0, 0.5);
    add(out, tone(long, (t) => 410 + 14 * Math.sin(t * 2.2436), () => 0.06, [1, 0.5, 0.2]), 0);
    add(out, tone(long, () => 100, () => 0.1, [1, 0.4, 0.3]), 0);
    clacks(r, out, 1.4, 0.35);
    return out;
  });
}

export function steamWhistle(r: Rand): Float32Array[] {
  const out = silence(2.4);
  for (const f of [587, 698, 880]) add(out, tone(2.2, (t) => f * (0.95 + 0.05 * Math.min(1, t / 0.2)) * (1 + 0.004 * Math.sin(t * 40)), swell(0.15, 1.3, 0.6), [1, 0.2]), 0, 0.3);
  add(out, shape(filter(white(2.2, r), 'band', 1500, 1), swell(0.1, 1.3, 0.7)), 0, 0.15);
  return room(out, 2, 0.4, 0.3);
}

export function maglevPass(r: Rand): Float32Array[] {
  const long = 3;
  const out = sweep(pink(long, r), 'band', (t) => 500 + 1800 * Math.sin((t / long) * Math.PI) ** 2, 0.9);
  add(out, tone(long, (t) => 1250 * (1.12 - 0.24 * (t / long)), () => 0.04, [1, 0.3]), 0);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

export function planePass(r: Rand): Float32Array[] {
  const long = 11;
  const out = sweep(pink(long, r), 'low', (t) => 260 + 700 * Math.sin((t / long) * Math.PI) ** 3, 0.7);
  add(out, filter(brown(long, r), 'low', 180), 0, 0.5);
  add(out, tone(long, (t) => 190 * (1.1 - 0.2 / (1 + Math.exp(-(t - long / 2)))), () => 0.05, [1, 0.5]), 0);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

export function droneBuzz(r: Rand): Float32Array[] {
  const long = between(r, 2, 3);
  const p = between(r, 170, 240);
  const wob = drift(r, 5);
  const out = tone(long, (t) => p * (0.95 + 0.12 * wob(t)), () => 1, [0.4, 1, 0.3, 0.5, 0.2, 0.2]);
  add(out, tone(long, (t) => p * 1.012 * (0.95 + 0.12 * wob(t)), () => 1, [0.3, 0.7, 0.2, 0.3]), 0, 0.8);
  filter(out, 'low', 2400);
  return passing(out, long, r() < 0.5 ? 1 : -1);
}

export function rocket(r: Rand): Float32Array[] {
  const long = 10;
  return [0, 1].map(() => {
    const crackle = drift(r, 26);
    const out = filter(brown(long, r), 'low', 520);
    add(out, shape(filter(pink(long, r), 'band', 900, 0.6), (t) => crackle(t) ** 3), 0, 0.9);
    return soften(shape(out, swell(1.8, 2.5, 5.5)), 0.05, 0.5);
  });
}

/** Inside a car or a bus: the engine under the floor and the road going by. */
export function cabin(r: Rand): Float32Array[] {
  const long = 6 + 1;
  return [0, 1].map(() => {
    const load = drift(r, 0.5);
    const out = filter(pink(long, r), 'low', 380);
    add(out, tone(long, (t) => 58 + 7 * load(t), () => 0.16, [1, 0.7, 0.35, 0.2]), 0);
    for (let t = r(); t < long; t += between(r, 0.8, 2.4)) add(out, drumHit(r, 55, 0.15), t, 0.2);
    return seamless(out, 1);
  });
}

// ---------------------------------------------------------------- works

export function kiln(r: Rand): Float32Array[] {
  const long = 7 + 1;
  return [0, 1].map(() => {
    const breath = drift(r, 1.6);
    const out = filter(brown(long, r), 'low', 380);
    shape(out, (t) => 0.55 + 0.45 * breath(t));
    add(out, shape(filter(pink(long, r), 'band', 1300, 0.7), (t) => 0.12 * breath(t * 2.3) ** 2), 0);
    for (let i = 0; i < 16; i++) add(out, burst(r, 'high', between(r, 1500, 3500), 0.8, 0.0005, 0.003), r() * long, r() ** 2 * 0.6);
    return seamless(out, 1);
  });
}

export function machines(r: Rand): Float32Array[] {
  const long = 4.8;
  return [0, 1].map(() => {
    const out = silence(long);
    add(out, tone(long, () => 100, () => 0.12, [1, 0.7, 0.35, 0.25, 0.15]), 0);
    add(out, filter(pink(long, r), 'low', 900), 0, 0.35);
    // The frames throw their shuttles back and forth, never quite together.
    for (const every of [0.3, 0.4]) {
      const offset = r() * every;
      for (let t = offset; t < long; t += every) {
        add(out, knock(r, between(r, 240, 300)), t, 0.22, true);
        add(out, burst(r, 'band', 2800, 1.2, 0.002, 0.012), t + every / 2, 0.16, true);
      }
    }
    return out;
  });
}

export function steamWorks(r: Rand): Float32Array[] {
  const long = 4.8;
  return [0, 1].map(() => {
    const out = filter(brown(long, r), 'low', 200);
    for (let i = 0; i < 6; i++) {
      add(out, shape(filter(pink(0.55, r), 'band', 1100, 0.7), swell(0.05, 0.08, 0.4)), i * 0.8, 0.9, true);
      add(out, struck(0.5, [[190, 0.08, 0.8], [517, 0.05, 0.4], [1230, 0.03, 0.2]], r, 0.002), i * 0.8 + 0.4, 0.7, true);
    }
    add(out, filter(white(long, r), 'band', 5200, 1), 0, 0.02);
    return out;
  });
}

/** Wings of a wheel dipping one after another, and the shaft groaning round. */
export function watermill(r: Rand): Float32Array[] {
  const long = 6.4;
  const out = [silence(long), silence(long)];
  for (let i = 0; i < 8; i++) {
    place(out, splash(r), i * 0.8, 0.55, -0.2 + r() * 0.4, true);
    place(out, knock(r, between(r, 100, 130)), i * 0.8 + 0.4, 0.7, 0.2, true);
  }
  for (let i = 0; i < 3; i++) place(out, creak(r), i * 2.13, 0.35, 0.1, true);
  for (const side of out) add(side, filter(pink(long, r), 'band', 600, 0.6), 0, 0.22);
  return out;
}

/** A market: many people haggling close together, with goods being set down. */
export function market(r: Rand): Float32Array[] {
  const out = crowd(r, 11, 26, 2200);
  const long = out[0].length / RATE;
  for (let i = 0; i < 7; i++) place(out, bowl(r), r() * long, 0.12, r() * 1.6 - 0.8, true);
  for (let i = 0; i < 6; i++) place(out, coins(r), r() * long, 0.07, r() * 1.6 - 0.8, true);
  for (let i = 0; i < 5; i++) place(out, knock(r, between(r, 150, 350)), r() * long, 0.08, r() * 1.6 - 0.8, true);
  for (let i = 0; i < 3; i++) place(out, vendor(r), r() * long, 0.18, r() * 1.8 - 0.9, true);
  return out;
}

/** A hubbub: voices at all distances, none of them quite to be made out. */
export function crowd(r: Rand, long: number, voices: number, bright = 1500): Float32Array[] {
  const out = [silence(long), silence(long)];
  const said = Array.from({ length: 14 }, (_, i) => {
    const pitch = i % 3 === 0 ? between(r, 200, 260) : i % 7 === 5 ? between(r, 290, 340) : between(r, 100, 180);
    return phrase(r, pitch, 5 + Math.floor(r() * 6));
  });
  for (let i = 0; i < voices * 3; i++) {
    const near = r() ** 2;
    place(out, said[Math.floor(r() * said.length)], r() * long, 0.12 + near * 0.55, r() * 1.8 - 0.9, true);
  }
  return out.map((side) => {
    filter(side, 'low', bright, 0.5);
    filter(side, 'high', 140);
    return side;
  });
}

export const murmur = (r: Rand) => crowd(r, 9, 9, 1300);

/** Peopled country from a height: a far voice or two, and now and then something knocked or set down. */
export function hamlets(r: Rand): Float32Array[] {
  const out = crowd(r, 13, 5, 700);
  const long = out[0].length / RATE;
  for (let i = 0; i < 9; i++) place(out, knock(r, between(r, 190, 420)), r() * long, between(r, 0.05, 0.16), r() * 1.8 - 0.9, true);
  return out.map((side) => filter(side, 'low', 900, 0.5));
}
export const unrest = (r: Rand) => {
  const out = crowd(r, 8, 14, 1100);
  for (let i = 0; i < 8; i++) place(out, clink(r), r() * 8, 0.12, r() * 2 - 1, true);
  return out;
};
export const prayer = (r: Rand): Float32Array[] => room(chant(r, 5.5, between(r, 115, 150)), 1.8, 0.45, 0.4);

// ---------------------------------------------------------------- war

export function clash(r: Rand): Float32Array {
  const out = silence(1.3);
  const n = 2 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) {
    const f = between(r, 900, 2400);
    const at = i * between(r, 0.1, 0.3);
    add(out, struck(0.5, [[f, 0.09, 0.6], [f * 1.67, 0.06, 0.5], [f * 2.83, 0.04, 0.35], [f * 4.2, 0.02, 0.2]], r), at, between(r, 0.4, 1));
    add(out, burst(r, 'high', 2500, 0.8, 0.0004, 0.008), at, 0.6);
  }
  return room(out, 0.8, 0.3)[0];
}

function report(r: Rand, size: number): Float32Array {
  const out = silence(1.6);
  add(out, burst(r, 'low', 3500 / size, 0.7, 0.001, 0.03 * size), 0, 1.5);
  add(out, drumHit(r, 75 / size, 0.5 + size * 0.2), 0, 0.8);
  add(out, shape(filter(brown(1.4, r), 'low', 500), pluck(0.02, 0.25)), 0.01, 0.8);
  return out;
}

export function musket(r: Rand): Float32Array[] {
  const out = silence(2.4);
  const n = 1 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) add(out, report(r, 1), r() * 0.7, between(r, 0.4, 1));
  return room(out, 1.6, 0.35, 0.55);
}

export const cannon = (r: Rand): Float32Array[] => room(report(r, between(r, 2.2, 3.2)), 2.4, 0.45, 0.6);

export function gunfire(r: Rand): Float32Array[] {
  const out = silence(1.8);
  const gap = between(r, 0.085, 0.12);
  const n = 3 + Math.floor(r() * 9);
  const one = report(r, 0.7);
  for (let i = 0; i < n; i++) add(out, one, i * gap, 0.45);
  return room(out, 1.4, 0.3, 0.55);
}

// ---------------------------------------------------------------- a town at war

/** Nothing below this: many blows together would otherwise pile up into a rumble. */
const lean = (buffer: Float32Array) => filter(buffer, 'high', 85);

/** The great bell rung as fast as an arm can pull it. */
export function alarmBell(r: Rand): Float32Array[] {
  const out = silence(3.4);
  const f = between(r, 560, 660);
  for (let i = 0; i < 11; i++) {
    const at = i * 0.24 + r() * 0.012;
    add(out, struck(0.8, [[f, 0.28, 0.8], [f * 2.01, 0.16, 0.5], [f * 2.76, 0.1, 0.4], [f * 5.4, 0.04, 0.2]], r), at, i % 2 ? 0.75 : 1);
    add(out, burst(r, 'band', 2600, 0.9, 0.0005, 0.006), at, 0.25);
  }
  return room(out, 1.4, 0.3, 0.4);
}

/** A siren winding up and down. */
export function siren(r: Rand): Float32Array[] {
  const long = 7;
  const top = between(r, 560, 620);
  const wail = (t: number) => 290 + (top - 290) * (0.5 - 0.5 * Math.cos((t / 3.4) * Math.PI * 2)) ** 0.6;
  const out = tone(long, wail, swell(0.9, long - 2.2, 1.3), [1, 0.5, 0.28, 0.14, 0.07]);
  add(out, tone(long, (t) => wail(t) * 1.19, swell(0.9, long - 2.2, 1.3), [0.5, 0.2]), 0, 0.5);
  return room(filter(out, 'low', 2800), 1.6, 0.3, 0.4);
}

/** A flight of arrows: the strings together, the rush of them, and the patter where they land. */
export function arrows(r: Rand): Float32Array[] {
  const out = silence(2.4);
  for (let i = 0; i < 7; i++) {
    const f = between(r, 170, 260);
    add(out, struck(0.2, [[f, 0.035, 0.7], [f * 2.3, 0.02, 0.4], [f * 3.9, 0.012, 0.25]], r), r() * 0.14, 0.5);
  }
  for (let i = 0; i < 12; i++) {
    const long = between(r, 0.4, 0.65);
    const from = between(r, 2600, 4200);
    const s = sweep(white(long, r), 'band', (t) => from - (t / long) * from * 0.55, 3);
    add(out, shape(s, swell(long * 0.45, 0.02, long * 0.5)), 0.08 + r() * 0.75, between(r, 0.18, 0.34));
  }
  for (let i = 0; i < 10; i++) {
    const at = between(r, 1.3, 1.85);
    add(out, struck(0.12, [[between(r, 320, 520), 0.016, 0.8], [between(r, 900, 1400), 0.008, 0.4]], r), at, between(r, 0.2, 0.55));
    add(out, burst(r, 'band', 2200, 0.8, 0.0005, 0.006), at, 0.2);
  }
  return room(out, 0.9, 0.2, 0.4);
}

/** The arm of an engine coming up against its stop. */
export function catapult(r: Rand): Float32Array[] {
  const out = silence(1);
  add(out, creak(r).subarray(0, Math.round(0.2 * RATE)), 0, 0.5);
  add(out, struck(0.4, [[105, 0.07, 1], [233, 0.045, 0.7], [520, 0.02, 0.4]], r, 0.002), 0.16, 1);
  add(out, burst(r, 'low', 700, 0.8, 0.002, 0.03), 0.16, 1.2);
  return room(lean(out), 0.9, 0.25, 0.5);
}

/** Stone into masonry, and what it brings down. */
export function stoneHit(r: Rand): Float32Array[] {
  const out = silence(1.8);
  add(out, burst(r, 'low', 900, 0.8, 0.001, 0.07), 0, 2);
  add(out, drumHit(r, 98, 0.5), 0, 0.7);
  for (let i = 0; i < 26; i++) add(out, burst(r, 'band', between(r, 700, 3200), 3, 0.0008, between(r, 0.004, 0.02)), 0.03 + r() ** 2 * 1.1, between(r, 0.1, 0.55));
  return room(lean(out), 1.2, 0.3, 0.5);
}

/** The ram against the gate. */
export function ramHit(r: Rand): Float32Array[] {
  const out = silence(1.2);
  const f = between(r, 92, 108);
  add(out, struck(0.8, [[f, 0.16, 1], [f * 2.2, 0.09, 0.65], [f * 3.7, 0.05, 0.4], [f * 6.3, 0.025, 0.25]], r, 0.002), 0, 1);
  add(out, burst(r, 'low', 1100, 0.8, 0.001, 0.04), 0, 1.4);
  for (let i = 0; i < 6; i++) add(out, burst(r, 'band', between(r, 1500, 3500), 3, 0.0005, 0.006), 0.02 + r() * 0.2, r() * 0.4);
  return room(lean(out), 1.4, 0.35, 0.45);
}

/** Timber giving way: one hull driven into another. */
export function crunch(r: Rand): Float32Array[] {
  const out = silence(1.8);
  add(out, burst(r, 'low', 900, 0.7, 0.002, 0.09), 0, 1.5);
  for (let i = 0; i < 16; i++) add(out, burst(r, 'band', between(r, 700, 3200), 3, 0.0006, between(r, 0.006, 0.025)), r() ** 1.6 * 0.8, between(r, 0.25, 0.9));
  add(out, creak(r), 0.15, 0.7);
  return room(lean(out), 1.2, 0.3, 0.45);
}

/** A ship going under: the groan of her, and the water closing over. */
export function sinking(r: Rand): Float32Array {
  const out = silence(3.4);
  add(out, creak(r), 0, 0.55);
  for (let i = 0; i < 5; i++) add(out, splash(r), 0.3 + i * between(r, 0.35, 0.55), 0.8 - i * 0.1);
  add(out, shape(filter(brown(3, r), 'low', 260), swell(1, 1.4, 0.6)), 0.3, 0.9);
  return out;
}

/** A rank firing on the word. */
export function volley(r: Rand): Float32Array[] {
  const out = silence(2.2);
  for (let i = 0; i < 9; i++) add(out, report(r, between(r, 0.85, 1.15)), r() ** 2 * 0.22, between(r, 0.35, 0.8));
  return room(lean(out), 1.6, 0.35, 0.55);
}

export function rifleShot(r: Rand): Float32Array[] {
  const out = silence(1.7);
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const at = i * between(r, 0.14, 0.4);
    add(out, report(r, 0.6), at, between(r, 0.45, 0.8));
    add(out, burst(r, 'high', 2600, 0.7, 0.0004, 0.012), at, 0.8);
  }
  return room(lean(out), 1.5, 0.32, 0.5);
}

export function tankShot(r: Rand): Float32Array[] {
  const out = report(r, between(r, 1.4, 1.8));
  add(out, burst(r, 'band', 1900, 0.8, 0.0006, 0.03), 0, 1.4);
  add(out, struck(0.5, [[310, 0.09, 0.4], [742, 0.05, 0.25]], r), 0.01, 0.5);
  return room(lean(out), 1.6, 0.35, 0.55);
}

/** Something bursting where it fell. */
export function blast(r: Rand): Float32Array[] {
  const out = silence(2);
  add(out, report(r, between(r, 1.5, 2)), 0, 1);
  for (let i = 0; i < 18; i++) add(out, burst(r, 'band', between(r, 800, 3600), 2.5, 0.001, between(r, 0.004, 0.025)), 0.08 + r() * 0.9, between(r, 0.08, 0.35));
  return room(lean(out), 1.8, 0.38, 0.55);
}

/** The shriek of a shell coming down, and then the shell. */
export function shellFall(r: Rand): Float32Array[] {
  const out = silence(3);
  const high = between(r, 1700, 2300);
  const fall = (t: number) => high - (high - 750) * (t / 0.9) ** 1.4;
  add(out, tone(0.92, fall, (t) => smooth(0, 0.85, t) ** 1.5 * (t < 0.9 ? 1 : 0), [1, 0.12]), 0, 0.2);
  add(out, shape(sweep(white(0.92, r), 'band', fall, 9), (t) => smooth(0, 0.85, t)), 0, 0.5);
  add(out, report(r, between(r, 1.5, 2.1)), 0.9, 1);
  for (let i = 0; i < 16; i++) add(out, burst(r, 'band', between(r, 800, 3600), 2.5, 0.001, between(r, 0.004, 0.025)), 1 + r() * 0.9, between(r, 0.08, 0.3));
  return room(lean(out), 1.8, 0.36, 0.55);
}

/** A discharge from a weapon of an age to come. */
export function zap(r: Rand): Float32Array[] {
  const out = silence(0.5);
  const from = between(r, 1500, 2400);
  add(out, tone(0.22, (t) => from * Math.exp(-t / 0.07) + 180, pluck(0.002, 0.055), [1, 0.4, 0.2]), 0, 0.8);
  add(out, burst(r, 'high', 3200, 0.8, 0.0005, 0.02), 0, 0.5);
  add(out, burst(r, 'band', 900, 2, 0.002, 0.05), 0.12, 0.4);
  return room(out, 0.8, 0.25, 0.4);
}

/** A column on the road: many boots coming down nearly together, and their gear. */
export function marching(r: Rand): Float32Array {
  const out = silence(4);
  for (let step = 0; step < 8; step++) {
    for (let man = 0; man < 9; man++) {
      const at = step * 0.5 + r() * 0.05;
      add(out, burst(r, 'low', between(r, 240, 520), 0.9, 0.006, 0.03), at, between(r, 0.5, 1.2), true);
      add(out, burst(r, 'band', between(r, 1200, 2600), 0.8, 0.004, 0.018), at + 0.008, between(r, 0.1, 0.3), true);
    }
    for (let i = 0; i < 2; i++) add(out, struck(0.12, [[between(r, 1800, 3400), 0.018, 0.5]], r), step * 0.5 + 0.05 + r() * 0.3, between(r, 0.05, 0.14), true);
  }
  return lean(out);
}

/** The drum that keeps the step, with its rolls. */
export function marchDrum(r: Rand): Float32Array[] {
  const out = silence(4.2);
  const hit = (at: number, force: number) => {
    add(out, drumHit(r, 165, 0.3), at, 0.6 * force);
    add(out, shape(filter(white(0.14, r), 'band', 2400, 0.8), pluck(0.001, 0.035)), at, 0.7 * force);
  };
  for (const [at, f] of [[0, 1], [0.5, 0.8], [1, 1], [1.25, 0.5], [1.375, 0.55], [1.5, 0.9], [2, 1], [2.5, 0.8], [3, 1], [3.125, 0.45], [3.25, 0.5], [3.375, 0.55], [3.5, 0.65], [3.75, 1]]) hit(at, f);
  return room(out, 0.7, 0.18, 0.5);
}

/** Armour on the move: a diesel's growl and the clank of its tracks. */
export function tracks(r: Rand): Float32Array {
  const long = 3;
  const saw = Array.from({ length: 12 }, (_, i) => 1 / (i + 1));
  const out = filter(tone(long + 0.4, (t) => 94 + 6 * Math.sin(t * 2.1), (t) => 0.7 + 0.3 * Math.sin(t * 2 * Math.PI * 23.5), saw), 'low', 900);
  const grind = filter(pink(long + 0.4, r), 'band', 700, 0.8);
  add(out, grind, 0, 0.5);
  const joined = seamless(out, 0.4);
  for (let i = 0; i < 27; i++) add(joined, struck(0.1, [[between(r, 900, 1300), 0.014, 0.6], [between(r, 2100, 2900), 0.008, 0.35]], r), i * (long / 27) + r() * 0.015, between(r, 0.15, 0.4), true);
  return lean(joined);
}

/** Many small rotors at once. */
export function swarm(r: Rand): Float32Array {
  const long = 4;
  const out = silence(long + 0.5);
  for (let i = 0; i < 7; i++) {
    const f = between(r, 170, 330);
    const wander = drift(r, 1.4);
    const near = drift(r, 0.8);
    add(out, tone(long + 0.5, (t) => f * (0.94 + 0.12 * wander(t)), (t) => 0.25 + near(t) ** 2, [1, 0.55, 0.35, 0.2, 0.12]), 0, 0.2);
  }
  return seamless(filter(out, 'high', 150), 0.5);
}

/** Guns a long way off: only the dull end of them gets here. */
export function farGuns(r: Rand): Float32Array[] {
  const out = silence(4.2);
  const n = 3 + Math.floor(r() * 4);
  for (let i = 0; i < n; i++) add(out, report(r, between(r, 1.6, 2.2)), r() * 2.6, between(r, 0.4, 1));
  return room(lean(filter(filter(out, 'low', 320), 'low', 420)), 2.2, 0.55, 0.65);
}

/** The drums of an army still over the hill. */
export function farDrums(r: Rand): Float32Array[] {
  const out = silence(4);
  const pitch = between(r, 92, 112);
  for (const [at, f] of [[0, 1], [0.4, 0.6], [0.8, 1], [1.6, 1], [2, 0.6], [2.4, 1], [2.8, 0.7]]) add(out, drumHit(r, pitch, 0.6), at, f);
  return room(lean(filter(out, 'low', 360)), 2, 0.55, 0.65);
}

/** A wooden scoop going round the bottom of an empty bin. */
export function scoop(r: Rand): Float32Array {
  const out = silence(1.2);
  add(out, knock(r, between(r, 190, 250)), 0, 0.8);
  const drag = sweep(white(0.45, r), 'band', (t) => 700 + 900 * Math.sin((t / 0.45) * Math.PI), 2.2);
  add(out, shape(drag, swell(0.08, 0.2, 0.17)), 0.14, 0.7);
  add(out, knock(r, between(r, 150, 200)), between(r, 0.68, 0.8), 0.5);
  return out;
}

/** The two notes of an ambulance, some streets off. */
export function ambulance(r: Rand): Float32Array {
  const out = silence(3);
  const low = between(r, 420, 460);
  for (let i = 0; i < 5; i++) {
    add(out, tone(0.48, () => (i % 2 ? low : low * 1.33), swell(0.05, 0.36, 0.07), [1, 0.35, 0.18]), i * 0.5, 0.8 - Math.abs(i - 2) * 0.16);
  }
  return soften(room(filter(out, 'low', 1100), 0.9, 0.4)[0], 0.05, 0.3);
}
