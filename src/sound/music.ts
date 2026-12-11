/**
 * The music of a feast, in five manners, and the rockets over it. Each tune is a loop of sixteen
 * beats whose notes wrap round its end, so it goes round without a seam.
 */
import { add, between, filter, pluck, type Rand, RATE, shape, silence, struck, swell, tone, white } from './dsp.ts';
import { drumHit } from './things.ts';

const BEAT = 0.4;
const LONG = BEAT * 16;
/** The five notes most peoples sing in, over two octaves. */
const SCALE = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5];

/** A tune of eight steps to a bar that wanders by small steps and comes home. */
function melody(r: Rand, beats: readonly number[]): { at: number; long: number; step: number }[] {
  let step = 0, at = 0, i = 0;
  const notes: { at: number; long: number; step: number }[] = [];
  while (at < 15.9) {
    const long = Math.min(16 - at, beats[i++ % beats.length]);
    notes.push({ at: at * BEAT, long: long * BEAT, step: at + long >= 16 ? 0 : step });
    at += long;
    step = Math.max(0, Math.min(SCALE.length - 1, step + Math.floor(r() * 5) - 2));
  }
  return notes;
}

/** Hand drums and a rattle, going round. */
export function feastDrums(r: Rand): Float32Array {
  const out = silence(LONG);
  const low = drumHit(r, between(r, 80, 100)), high = drumHit(r, between(r, 170, 210), 0.35);
  for (let beat = 0; beat < 16; beat++) {
    add(out, beat % 4 === 0 || beat % 4 === 3 ? low : high, beat * BEAT, beat % 4 === 0 ? 1 : 0.55, true);
    if (beat % 2) add(out, high, (beat + 0.5) * BEAT, 0.4, true);
    for (const half of [0, 0.5]) add(out, shape(filter(white(0.09, r), 'high', 4800), pluck(0.004, 0.02)), (beat + half) * BEAT, 0.16, true);
  }
  return out;
}

/** A reed pipe over a drone and a drum. */
export function feastPipes(r: Rand): Float32Array {
  const out = silence(LONG);
  const root = between(r, 390, 470);
  for (const { at, long, step } of melody(r, [1, 0.5, 0.5, 1, 2])) {
    const hz = root * SCALE[step];
    const note = tone(long + 0.04, (t) => hz * (1 + Math.sin(t * 34) * 0.006), swell(0.03, long - 0.05, 0.05), [0.6, 0.5, 0.32, 0.14, 0.08]);
    add(out, note, at, 0.5, true);
  }
  // The drone runs a whole number of waves, so that it meets itself.
  const drone = Math.round((root / 2) * LONG) / LONG;
  add(out, tone(LONG, () => drone, () => 1, [0.5, 0.3, 0.18]), 0, 0.16, true);
  const drum = drumHit(r, between(r, 90, 120));
  for (let beat = 0; beat < 16; beat += 2) add(out, drum, beat * BEAT, 0.6, true);
  return out;
}

/** Plucked strings, a tune over a slow bass. */
export function feastStrings(r: Rand): Float32Array {
  const out = silence(LONG);
  const root = between(r, 250, 310);
  const string = (hz: number, decay: number) => struck(decay * 5, [[hz, decay, 0.7], [hz * 2, decay * 0.7, 0.35], [hz * 3, decay * 0.45, 0.18], [hz * 4.01, decay * 0.3, 0.08]], r, 0.004);
  for (const { at, step } of melody(r, [0.5, 0.5, 1, 0.5, 0.5, 1])) add(out, string(root * SCALE[step], 0.28), at, between(r, 0.6, 0.9), true);
  for (let beat = 0; beat < 16; beat += 2) add(out, string((root / 2) * SCALE[beat % 8 === 4 ? 3 : 0], 0.5), beat * BEAT, 0.7, true);
  return out;
}

/** A band: horns in two parts, a bass and a side drum. */
export function feastBrass(r: Rand): Float32Array {
  const out = silence(LONG);
  const root = between(r, 290, 350);
  const horn = (hz: number, long: number) => tone(long, () => hz, swell(0.025, Math.max(0.02, long - 0.09), 0.06), [0.7, 0.55, 0.45, 0.3, 0.2, 0.12]);
  for (const { at, long, step } of melody(r, [1, 1, 0.5, 0.5, 1])) {
    add(out, horn(root * SCALE[step], long), at, 0.34, true);
    add(out, horn(root * SCALE[Math.max(0, step - 2)], long), at, 0.2, true);
  }
  const bass = drumHit(r, 62);
  const snare = shape(filter(white(0.14, r), 'band', 2400, 0.8), pluck(0.002, 0.035));
  for (let beat = 0; beat < 16; beat++) {
    add(out, horn((root / 2) * SCALE[beat % 4 < 2 ? 0 : 3], BEAT * 0.8), beat * BEAT, 0.22, true);
    add(out, beat % 2 ? snare : bass, beat * BEAT, beat % 2 ? 0.7 : 0.6, true);
    if (beat % 4 === 3) add(out, snare, (beat + 0.5) * BEAT, 0.5, true);
  }
  return out;
}

/** Many voices on long notes, never quite together. */
export function feastSong(r: Rand): Float32Array {
  const out = silence(LONG);
  const root = between(r, 190, 230);
  const notes = melody(r, [2, 1, 1, 2, 2]);
  for (let voice = 0; voice < 6; voice++) {
    const high = voice % 2 ? 2 : 1;
    const off = between(r, 0.993, 1.007), late = between(r, 0, 0.06), wobble = between(r, 26, 36);
    for (const { at, long, step } of notes) {
      const hz = root * high * SCALE[step] * off;
      add(out, tone(long + 0.12, (t) => hz * (1 + Math.sin(t * wobble) * 0.008), swell(0.1, long - 0.1, 0.12), [0.6, 0.45, 0.3, 0.08, 0.05]), at + late, 0.16, true);
    }
  }
  return filter(out, 'low', 2600);
}

/** A rocket's whistle, its bang and the crackle that follows. */
export function firework(r: Rand): Float32Array {
  const out = silence(2.4);
  const rise = between(r, 0.4, 0.7);
  add(out, tone(rise, (t) => 600 + (t / rise) * 900, swell(0.08, rise - 0.12, 0.04), [0.5, 0.1]), 0, 0.12);
  add(out, shape(filter(white(0.9, r), 'low', between(r, 500, 900)), pluck(0.003, 0.16)), rise, 1);
  for (let i = 0; i < 40; i++) {
    const at = rise + 0.15 + r() ** 1.5 * 1.1;
    if (at * RATE < out.length) add(out, shape(filter(white(0.03, r), 'high', 2500), pluck(0.001, 0.006)), at, between(r, 0.15, 0.4));
  }
  return out;
}
