/**
 * The sounds of the user's own powers: large and unmistakable for the wrath, short and quiet for
 * the gentler acts. Each is made whole, with its own space round it.
 */
import { ERUPTION_BOOMS, METEOR_FALL, SMITE_STRIKE, TOLLS, WAVE } from '../shared/beats.ts';
import { add, between, brown, drift, filter, peakAt, pink, place, pluck, type Rand, room, shape, silence, soften, struck, sweep, swell, tone, white } from './dsp.ts';
import { chant, cough, crow } from './creatures.ts';
import { creak, rubble, splash, thunder } from './nature.ts';
import { bellAt, drumHit, hornNote } from './things.ts';

/** A blow felt in the chest: a falling low tone under a burst. */
function boom(r: Rand, long: number, pitch: number): Float32Array {
  const out = tone(long, (t) => pitch * (0.45 + 1.4 * Math.exp(-t / 0.18)), pluck(0.004, long / 4), [1, 0.35, 0.12]);
  add(out, shape(filter(brown(long, r), 'low', 380), pluck(0.006, long / 3.5)), 0, 1.4);
  add(out, shape(filter(white(0.6, r), 'low', 3200), pluck(0.001, 0.07)), 0, 0.8);
  return out;
}

/** Stones and clods raining back down. */
function debris(r: Rand, out: Float32Array[], from: number, span: number, n: number): void {
  const stones = [rubble(r), rubble(r), rubble(r), rubble(r)];
  for (let i = 0; i < n; i++) {
    const u = r() ** 1.5;
    place(out, stones[i % 4], from + u * span, 0.35 * (1 - u * 0.7), r() * 1.8 - 0.9);
  }
}

const finish = (channels: Float32Array[]) => peakAt(channels.map((c) => soften(c, 0.005, 0.4)), 0.92);
const pair = (seconds: number) => [silence(seconds), silence(seconds)];

export function meteor(r: Rand): Float32Array[] {
  const out = pair(7.5);
  // The sky tears before the ground is struck.
  const fall = sweep(pink(METEOR_FALL, r), 'band', (t) => 2600 * Math.pow(0.12, t / METEOR_FALL), 3);
  shape(fall, (t) => (t / METEOR_FALL) ** 2.2);
  const whistle = tone(METEOR_FALL, (t) => 1500 * Math.pow(0.18, t / METEOR_FALL), (t) => 0.12 * (t / METEOR_FALL) ** 2, [1, 0.3]);
  for (const side of out) {
    add(side, fall, 0, 1.1);
    add(side, whistle, 0);
    add(side, boom(r, 4, 55), METEOR_FALL, 1.2);
    const after = filter(brown(5.5, r), 'low', 150);
    const roll = drift(r, 4);
    add(side, shape(after, (t) => swell(0.1, 0.4, 4.8)(t) * (0.4 + roll(t))), METEOR_FALL + 0.05, 1.1);
    add(side, shape(filter(pink(3.5, r), 'low', 1400), pluck(0.05, 0.8)), METEOR_FALL, 0.45);
  }
  debris(r, out, 2.1, 3, 14);
  return finish(out);
}

export function supervolcano(r: Rand): Float32Array[] {
  const out = pair(9);
  for (const side of out) {
    const heave = drift(r, 3), jet = drift(r, 9);
    add(side, shape(filter(brown(9, r), 'low', 120), (t) => swell(1.2, 4.5, 3)(t) * (0.5 + heave(t))), 0, 1.3);
    add(side, shape(filter(pink(8, r), 'band', 520, 0.5), (t) => swell(0.5, 3, 4)(t) * (0.25 + jet(t) ** 2)), 0.9, 0.9);
    add(side, shape(filter(white(7, r), 'band', 3200, 0.6), swell(1.5, 2, 3.2)), 1.5, 0.1);
    for (const [i, size] of [1.1, 0.7, 0.9, 0.5].entries()) add(side, boom(r, 2.6, between(r, 42, 62)), ERUPTION_BOOMS[i] + r() * 0.03, size);
  }
  debris(r, out, 1.5, 5.5, 20);
  return finish(out);
}

export function earthquake(r: Rand): Float32Array[] {
  const out = pair(7);
  for (const side of out) {
    const jolt = drift(r, 7);
    const ground = filter(brown(7, r), 'low', 170);
    add(side, shape(ground, (t) => swell(1.3, 2.8, 2.6)(t) * (0.35 + 1.3 * jolt(t) ** 2)), 0, 1.5);
    add(side, tone(6.5, (t) => 38 + 9 * Math.sin(t * 6), (t) => swell(1.5, 2.5, 2.3)(t) * (0.35 + 0.25 * Math.sin(t * 29)), [1, 0.4]), 0.2);
  }
  for (let i = 0; i < 9; i++) place(out, creak(r), between(r, 0.5, 5), 0.5, r() * 1.8 - 0.9);
  for (let i = 0; i < 6; i++) {
    const crack = shape(filter(white(0.25, r), 'band', between(r, 600, 1800), 1.2), pluck(0.001, 0.03));
    place(out, crack, between(r, 0.9, 4.4), 1.1, r() * 1.4 - 0.7);
  }
  debris(r, out, 1.4, 4.4, 18);
  return finish(out);
}

export function deluge(r: Rand): Float32Array[] {
  const out = pair(8);
  for (const side of out) {
    const churn = drift(r, 5);
    const rush = sweep(pink(8, r), 'low', (t) => 200 + 3200 * swell(3, 1.4, 3.4)(t), 0.6);
    add(side, shape(rush, (t) => swell(2.8, 1.8, 3.4)(t) * (0.6 + 0.6 * churn(t))), 0, 1.3);
    add(side, shape(filter(brown(8, r), 'low', 130), swell(2, 2.5, 3.2)), 0, 0.7);
    add(side, shape(filter(white(6, r), 'high', 2500), swell(2.4, 0.8, 2.6)), 1, 0.12);
  }
  for (let i = 0; i < 26; i++) place(out, splash(r), between(r, 1.8, 6.4), between(r, 0.15, 0.5), r() * 2 - 1);
  for (const at of WAVE.crashes) {
    const crash = shape(filter(white(2.2, r), 'low', 2600), pluck(0.12, 0.45));
    place(out, crash, at, 0.9, r() - 0.5);
  }
  return finish(out);
}

export function plague(r: Rand): Float32Array[] {
  const out = pair(7);
  // Two low notes that grate against each other, flies, a bell and coughing.
  for (const [i, side] of out.entries()) {
    for (const f of [73.4, 77.8, 110]) add(side, tone(6.5, (t) => f * (1 + 0.004 * Math.sin(t * (2 + i))), swell(1.8, 2, 2.7), [1, 0.5, 0.33, 0.2, 0.1]), 0, 0.16);
    const flit = drift(r, 6), near = drift(r, 1.3);
    const fly = tone(6, (t) => 190 + 90 * flit(t), (t) => swell(1, 3, 1.8)(t) * near(t) ** 2, [1, 0.8, 0.6, 0.45, 0.3, 0.2]);
    add(side, filter(fly, 'high', 250), 0.5, 0.1);
  }
  const toll = bellAt(r, 196, 4.5);
  place(out, toll, TOLLS[0], 0.55, -0.2);
  place(out, toll, TOLLS[1], 0.45, -0.2);
  for (const at of [1.6, 3.7, 4.6]) place(out, room(cough(r), 0.9, 0.35)[0], at, 0.5, r() * 1.4 - 0.7);
  return finish(out);
}

export function smite(r: Rand): Float32Array[] {
  const out = pair(7);
  // A crack straight overhead, the roll after it, and then the town burning.
  for (const side of out) {
    const rip = shape(filter(white(0.9, r), 'high', 700), (t) => (t < 0.004 ? t / 0.004 : Math.exp(-t / 0.09) + (t > 0.12 ? 0.5 * Math.exp(-(t - 0.12) / 0.2) : 0)));
    add(side, rip, SMITE_STRIKE, 1.2);
    add(side, boom(r, 3, 58), SMITE_STRIKE + 0.01, 1);
    const lick = drift(r, 7);
    const blaze = filter(filter(pink(5.5, r), 'low', 1100), 'high', 80);
    add(side, shape(blaze, (t) => swell(0.7, 1.6, 3)(t) * (0.5 + 0.8 * lick(t))), 0.8, 0.8);
  }
  const roll = thunder(r);
  add(out[0], roll[0], 0.5, 0.9);
  add(out[1], roll[1], 0.5, 0.9);
  for (let i = 0; i < 90; i++) {
    const pop = shape(filter(white(0.03, r), 'high', between(r, 900, 3200)), pluck(0.0005, 0.004));
    place(out, pop, between(r, 0.9, 5.4), r() ** 2 * 0.9, r() * 1.6 - 0.8);
  }
  // A shimmer of the air going in before the stroke.
  const gather = sweep(pink(0.38, r), 'band', (t) => 600 + 6000 * (t / 0.38), 4);
  shape(gather, (t) => (t / 0.38) ** 2);
  place(out, gather, 0, 0.6, 0);
  return finish(out);
}

export function sea(r: Rand): Float32Array[] {
  const out = pair(5);
  for (const side of out) {
    const rush = sweep(pink(5, r), 'low', (t) => 250 + 1500 * swell(2, 0.5, 2.5)(t), 0.8);
    add(side, shape(rush, swell(2, 0.5, 2.4)), 0, 1.2);
    add(side, shape(filter(brown(5, r), 'low', 120), swell(1.6, 1, 2.2)), 0, 0.6);
  }
  for (let i = 0; i < 10; i++) place(out, splash(r), between(r, 1.2, 3.8), 0.2, r() * 2 - 1);
  return finish(out);
}

const ding = (r: Rand, f: number, long = 1.8) => struck(long, [[f, long / 4, 0.7], [f * 2.0015, long / 7, 0.25], [f * 3.01, long / 12, 0.12], [f * 4.2, long / 22, 0.08]], r, 0.006);

/** A little figure of struck notes with a room round it. */
function figure(r: Rand, notes: readonly [at: number, pitch: number, gain: number][], long: number): Float32Array[] {
  const out = silence(long);
  for (const [at, pitch, gain] of notes) add(out, ding(r, pitch), at, gain);
  return peakAt(room(out, 1.6, 0.4, 0.2), 0.7);
}

export const teach = (r: Rand) => figure(r, [[0, 587, 0.7], [0.11, 740, 0.7], [0.22, 880, 0.8], [0.36, 1175, 1]], 2.2);

export function send(r: Rand): Float32Array[] {
  const voices = chant(r, 2.8, 196, 5);
  const out = silence(3);
  add(out, voices, 0, 2.2);
  add(out, ding(r, 784, 2), 0.7, 0.5);
  add(out, ding(r, 1175, 2), 0.95, 0.45);
  return peakAt(room(out, 1.8, 0.45, 0.3), 0.7);
}

export function war(r: Rand): Float32Array[] {
  const out = silence(2.8);
  add(out, hornNote(r, 131, 1.1), 0.3, 0.7);
  add(out, hornNote(r, 185, 1.6), 1.15, 0.7);
  for (const at of [0, 0.34, 0.68, 1.55, 2]) add(out, drumHit(r, 68, 0.7), at, 1);
  return peakAt(room(out, 1.4, 0.35, 0.5), 0.75);
}

export const truce = (r: Rand) => figure(r, [[0, 392, 0.8], [0.02, 494, 0.7], [0.5, 523, 0.8], [0.52, 392, 0.6], [0.54, 659, 0.6]], 2.6);

export function breakup(r: Rand): Float32Array[] {
  const out = silence(2.2);
  add(out, shape(filter(white(0.2, r), 'band', 1100, 1.4), pluck(0.001, 0.025)), 0, 1.4);
  add(out, creak(r), 0.03, 0.7);
  add(out, ding(r, 311, 1.6), 0.25, 0.6);
  add(out, ding(r, 220, 1.6), 0.55, 0.6);
  add(out, ding(r, 233, 1.6), 0.58, 0.4);
  return peakAt(room(out, 1.2, 0.35), 0.7);
}

export const merge = (r: Rand) => figure(r, [[0, 330, 0.8], [0.02, 494, 0.7], [0.4, 392, 0.9], [0.42, 392, 0.6], [0.8, 587, 0.5]], 2.6);

export const bless = (r: Rand) => figure(r, [[0, 784, 0.5], [0.09, 988, 0.55], [0.18, 1175, 0.6], [0.27, 1319, 0.65], [0.36, 1568, 0.7]], 2.2);

export function curse(r: Rand): Float32Array[] {
  const out = silence(2.4);
  for (const [at, f, g] of [[0, 622, 0.5], [0.16, 466, 0.6], [0.32, 330, 0.7], [0.5, 233, 0.8], [0.52, 247, 0.5]]) add(out, ding(r, f), at, g);
  add(out, crow(r), 0.8, 0.12);
  return peakAt(room(out, 1.7, 0.45, 0.5), 0.7);
}
