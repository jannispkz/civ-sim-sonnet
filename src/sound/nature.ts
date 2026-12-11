/**
 * Air, water, fire, weather and insects. Long sounds are made a little longer than they are kept
 * and then folded onto themselves, so that they loop without a join. The two channels are made
 * apart, which gives them their width.
 */
import { add, between, brown, drift, filter, pink, place, pluck, type Rand, room, seamless, shape, silence, soften, sweep, swell, tone, white } from './dsp.ts';

const OVERLAP = 1;
const stereo = (make: (side: number) => Float32Array): Float32Array[] => [seamless(make(0), OVERLAP), seamless(make(1), OVERLAP)];

export function wind(r: Rand): Float32Array[] {
  const long = 11 + OVERLAP;
  return stereo(() => {
    const gust = drift(r, 0.35), pitch = drift(r, 0.5);
    const out = sweep(pink(long, r), 'band', (t) => 220 + 420 * pitch(t) + 160 * gust(t), 0.75);
    shape(out, (t) => 0.35 + 0.9 * gust(t) ** 1.6);
    add(out, filter(brown(long, r), 'low', 240), 0, 0.35);
    return out;
  });
}

export function leaves(r: Rand): Float32Array[] {
  const long = 8 + OVERLAP;
  return stereo(() => {
    const gust = drift(r, 0.55), flutter = drift(r, 17);
    const out = filter(filter(white(long, r), 'high', 2200), 'low', 7500);
    return shape(out, (t) => gust(t) ** 2 * (0.4 + flutter(t)));
  });
}

/** A hot wind over dry ground: thin, with husks and grit ticking along in it. */
export function parched(r: Rand): Float32Array[] {
  const long = 12 + OVERLAP;
  return stereo(() => {
    const gust = drift(r, 0.22);
    const out = sweep(pink(long, r), 'band', (t) => 900 + 700 * gust(t), 0.6);
    shape(out, (t) => 0.08 + 0.7 * gust(t) ** 3);
    const husk = filter(white(0.02, r), 'band', 3600, 3);
    shape(husk, pluck(0.001, 0.004));
    for (let i = 0; i < 150; i++) {
      const at = r() * long;
      add(out, husk, at, gust(at) ** 2 * between(r, 0.2, 0.9));
    }
    return out;
  });
}

/** The air a long way up: soft and wide, with nothing near enough to rustle. */
export function altitude(r: Rand): Float32Array[] {
  const long = 14 + OVERLAP;
  return stereo(() => {
    const slow = drift(r, 0.11), high = drift(r, 0.17);
    const out = sweep(pink(long, r), 'band', (t) => 280 + 190 * slow(t), 0.55);
    shape(out, (t) => 0.7 + 0.3 * slow(t));
    add(out, shape(filter(pink(long, r), 'band', 1700, 1.1), (t) => 0.12 * high(t) ** 2), 0);
    return out;
  });
}

/** Rain over a wide country: a soft hiss with no single drop in it. */
export function farRain(r: Rand): Float32Array[] {
  const long = 9 + OVERLAP;
  return stereo(() => {
    const move = drift(r, 0.5);
    const out = filter(filter(pink(long, r), 'low', 3400), 'high', 350);
    add(out, filter(filter(white(long, r), 'low', 2600), 'high', 900), 0, 0.12);
    return shape(out, (t) => 0.75 + 0.25 * move(t));
  });
}

/** The hum of a lit country at a distance: engines and wires, none of them to be told apart. */
export function cityHum(r: Rand): Float32Array[] {
  const long = 12 + OVERLAP;
  return stereo(() => {
    const move = drift(r, 0.3), other = drift(r, 0.23);
    const out = shape(filter(pink(long, r), 'band', 190, 0.9), (t) => 0.7 + 0.3 * move(t));
    add(out, filter(brown(long, r), 'low', 150), 0, 0.3);
    add(out, shape(filter(pink(long, r), 'band', 520, 2), (t) => 0.2 * other(t) ** 2), 0);
    return out;
  });
}

/** Wind finding its way through empty shells of houses. */
export function hollow(r: Rand): Float32Array[] {
  const long = 13 + OVERLAP;
  return stereo(() => {
    const out = silence(long);
    for (const [pitch, q, gain] of [[190, 18, 1], [311, 30, 0.6], [467, 45, 0.35]] as const) {
      const bend = drift(r, 0.3), gust = drift(r, 0.25);
      const voice = sweep(white(long, r), 'band', (t) => pitch * (0.86 + 0.28 * bend(t)), q);
      add(out, shape(voice, (t) => gust(t) ** 2.4), 0, gain);
    }
    add(out, filter(pink(long, r), 'low', 300), 0, 0.12);
    return out;
  });
}

/** One bubble: a small chirp that rises as it dies. Water is mostly thousands of these. */
function bubble(r: Rand, low: number, high: number): Float32Array {
  const f = low * Math.pow(high / low, r());
  const decay = between(r, 0.006, 0.028);
  return tone(decay * 4, (t) => f * (1 + t * between(r, 5, 14)), pluck(0.002, decay));
}

function babble(r: Rand, seconds: number, perSecond: number, low: number, high: number, swellBy?: (t: number) => number): Float32Array[] {
  const out = [silence(seconds), silence(seconds)];
  // A few hundred shapes, scattered many times over, cost far less than one each.
  const shapes = Array.from({ length: 70 }, () => bubble(r, low, high));
  const n = Math.round(seconds * perSecond);
  for (let i = 0; i < n; i++) {
    const at = r() * seconds;
    place(out, shapes[Math.floor(r() * shapes.length)], at, between(r, 0.15, 1) ** 2 * (swellBy ? swellBy(at) : 1), r() * 1.6 - 0.8, true);
  }
  return out;
}

export function river(r: Rand): Float32Array[] {
  const long = 7 + OVERLAP;
  const out = babble(r, long, 210, 320, 1900);
  for (const side of out) {
    const move = drift(r, 3);
    add(side, shape(filter(pink(long, r), 'band', 700, 0.5), (t) => 0.55 + 0.45 * move(t)), 0, 0.28);
  }
  return out.map((c) => seamless(c, OVERLAP));
}

export function fountain(r: Rand): Float32Array[] {
  const long = 6 + OVERLAP;
  const out = babble(r, long, 380, 700, 3800);
  for (const side of out) add(side, filter(filter(white(long, r), 'high', 1800), 'low', 7000), 0, 0.07);
  return out.map((c) => seamless(c, OVERLAP));
}

/** Waves that gather, break and run back. */
export function surf(r: Rand): Float32Array[] {
  const long = 17 + OVERLAP;
  const out = [silence(long), silence(long)];
  let at = 0;
  while (at < long) {
    const span = between(r, 4.5, 7);
    const wave = pink(span + 2, r);
    const crest = span * 0.45;
    sweep(wave, 'low', (t) => 350 + 2600 * Math.exp(-(((t - crest) / 1.1) ** 2)), 0.6);
    shape(wave, (t) => (t < crest ? (t / crest) ** 2.2 : Math.exp(-(t - crest) / 1.3)));
    const foam = filter(white(span, r), 'high', 2400);
    shape(foam, (t) => (t < crest ? 0 : Math.min(1, (t - crest) / 0.25) * Math.exp(-(t - crest) / 0.9)));
    const where = r() - 0.5;
    place(out, wave, at, 1, where, true);
    place(out, foam, at, 0.13, -where, true);
    at += span * 0.8;
  }
  for (const side of out) add(side, filter(brown(long, r), 'low', 320), 0, 0.22);
  return out.map((c) => seamless(c, OVERLAP));
}

/** Small water slapping hulls and piles, with a rope or a plank complaining. */
export function harbour(r: Rand): Float32Array[] {
  const long = 9 + OVERLAP;
  const out = babble(r, long, 12, 260, 900);
  for (let i = 0; i < 22; i++) {
    const slap = filter(white(0.4, r), 'low', between(r, 400, 1100));
    shape(slap, pluck(0.03, between(r, 0.05, 0.11)));
    place(out, slap, r() * long, between(r, 0.3, 1), r() * 2 - 1, true);
  }
  for (let i = 0; i < 4; i++) place(out, creak(r), r() * long, 0.18, r() * 2 - 1, true);
  return out.map((c) => seamless(c, OVERLAP));
}

/** Wood or rope under strain: a slow chatter of sticking and slipping. */
export function creak(r: Rand): Float32Array {
  const long = between(r, 0.5, 1.3);
  const out = silence(long);
  const rate = drift(r, 4);
  const start = between(r, 28, 70);
  let t = 0.01;
  while (t < long - 0.05) {
    const click = silence(0.012);
    click[0] = 1;
    click[1] = -0.6;
    add(out, click, t, between(r, 0.5, 1));
    t += 1 / (start * (0.6 + rate(t)));
  }
  const body = between(r, 380, 900);
  const a = filter(out.slice() as Float32Array, 'band', body, 14);
  add(a, filter(out, 'band', body * 2.37, 18), 0, 0.6);
  return soften(shape(a, swell(0.1, long - 0.35, 0.25)), 0.01, 0.05);
}

export function drip(r: Rand): Float32Array {
  const f = between(r, 700, 1700);
  const out = silence(0.2);
  add(out, tone(0.09, (t) => f * (1 + t * 9), pluck(0.002, 0.018)), 0);
  return room(out, 1.3, 0.55, 0.2)[0];
}

export function rain(r: Rand): Float32Array[] {
  const long = 7 + OVERLAP;
  return stereo(() => {
    const out = silence(long);
    // Near drops, each its own small tap.
    for (let i = 0; i < long * 700; i++) {
      const at = Math.floor(r() * (out.length - 40));
      const a = r() ** 4 * 1.4;
      const sharp = 0.5 + r() * 0.45;
      let y = a;
      for (let k = 0; k < 36; k++) {
        out[at + k] += y * (r() - 0.5);
        y *= sharp + 0.04;
      }
    }
    filter(out, 'high', 900);
    filter(out, 'low', 8000);
    // And the far hiss of all the others.
    add(out, filter(filter(white(long, r), 'low', 5200), 'high', 500), 0, 0.09);
    add(out, filter(pink(long, r), 'low', 900), 0, 0.14);
    return out;
  });
}

export function thunder(r: Rand): Float32Array[] {
  const long = 6;
  return [0, 1].map(() => {
    const roll = drift(r, 5);
    const out = filter(brown(long, r), 'low', 190);
    shape(out, (t) => swell(0.25, 0.5, 5)(t) * (0.35 + roll(t) * 1.2));
    const far = filter(pink(long, r), 'low', 600);
    add(out, shape(far, pluck(0.3, 1.1)), 0, 0.35);
    return soften(out, 0.05, 0.5);
  });
}

/** An open fire: a low breathing roar and sharp little pops. */
export function fire(r: Rand): Float32Array[] {
  const long = 8 + OVERLAP;
  const out = stereo(() => {
    const lick = drift(r, 6);
    const roar = filter(filter(brown(long, r), 'low', 520), 'high', 90);
    shape(roar, (t) => 0.4 + 0.6 * lick(t));
    const hiss = filter(white(long, r), 'band', 3800, 0.7);
    add(roar, shape(hiss, (t) => 0.5 * lick(t * 1.7) ** 3), 0, 0.12);
    return roar;
  });
  for (let i = 0; i < 110; i++) {
    const loud = r() ** 3;
    const pop = filter(white(0.03, r), 'high', between(r, 900, 3500));
    shape(pop, pluck(0.0005, between(r, 0.0012, 0.006) + loud * 0.004));
    place(out, pop, r() * (out[0].length / 32000), 0.2 + loud * 1.5, r() - 0.5, true);
  }
  return out;
}

/** What is left after a fire: sparse ticks, and a sigh of hot ash. */
export function embers(r: Rand): Float32Array[] {
  const long = 9 + OVERLAP;
  const out = stereo(() => {
    const sigh = drift(r, 0.6);
    return shape(filter(white(long, r), 'band', 5200, 0.8), (t) => 0.03 * sigh(t) ** 3);
  });
  for (let i = 0; i < 70; i++) {
    const tick = filter(white(0.02, r), 'band', between(r, 1200, 5000), 2.5);
    shape(tick, pluck(0.0005, between(r, 0.001, 0.005)));
    place(out, tick, r() * (out[0].length / 32000), r() ** 2, r() * 1.4 - 0.7, true);
  }
  return out;
}

export function rubble(r: Rand): Float32Array {
  const out = silence(1.2);
  const n = 4 + Math.floor(r() * 9);
  for (let i = 0; i < n; i++) {
    const knock = filter(white(0.09, r), 'band', between(r, 500, 2600), between(r, 2, 6));
    shape(knock, pluck(0.001, between(r, 0.006, 0.025)));
    add(out, knock, (i / n) ** 1.5 * 0.9 + r() * 0.08, between(r, 0.4, 1.2) * (1 - (i / n) * 0.6));
  }
  return room(out, 0.7, 0.25)[0];
}

export function crickets(r: Rand): Float32Array[] {
  const long = 7 + OVERLAP;
  const out = [silence(long), silence(long)];
  for (let c = 0; c < 7; c++) {
    const pitch = between(r, 3900, 5200);
    const pulses = 3 + Math.floor(r() * 3);
    const chirp = silence(pulses * 0.021 + 0.01);
    for (let i = 0; i < pulses; i++) add(chirp, tone(0.016, () => pitch, (t) => Math.sin(Math.min(1, t / 0.016) * Math.PI) ** 2), i * 0.021);
    const gap = between(r, 0.42, 0.95);
    const near = c < 2 ? between(r, 0.5, 0.9) : between(r, 0.1, 0.3);
    const where = r() * 2 - 1;
    for (let t = r() * gap; t < long; t += gap * between(r, 0.92, 1.1)) place(out, chirp, t, near, where, true);
  }
  for (const side of out) add(side, filter(white(long, r), 'band', 6400, 5), 0, 0.012);
  return out.map((c) => seamless(c, OVERLAP));
}

export function cicadas(r: Rand): Float32Array[] {
  const long = 10 + OVERLAP;
  return stereo(() => {
    const out = silence(long);
    for (let i = 0; i < 3; i++) {
      const wave = drift(r, 0.4);
      const rate = between(r, 90, 160);
      const voice = filter(white(long, r), 'band', between(r, 3800, 6200), 6);
      add(out, shape(voice, (t) => wave(t) ** 2), 0, 0.6);
      for (let k = 0; k < out.length; k++) out[k] *= 0.8 + 0.2 * Math.sin((k / 32000) * rate * 6.2832);
    }
    return out;
  });
}

export function frogs(r: Rand): Float32Array[] {
  const long = 9 + OVERLAP;
  const out = [silence(long), silence(long)];
  for (let f = 0; f < 6; f++) {
    const pitch = between(r, 450, 1500);
    const rate = between(r, 35, 70);
    const span = between(r, 0.1, 0.28);
    const croak = tone(span, (t) => pitch * (1 + t * 0.4), (t) => swell(0.015, span - 0.05, 0.035)(t) * Math.max(0, Math.sin(t * rate * 6.2832)) ** 2, [1, 0.4, 0.2]);
    const where = r() * 2 - 1;
    const near = between(r, 0.15, 0.8);
    let t = r() * 1.5;
    while (t < long) {
      const calls = 1 + Math.floor(r() * 5);
      for (let i = 0; i < calls; i++) place(out, croak, t + i * span * 1.7, near, where, true);
      t += calls * span * 1.7 + between(r, 0.6, 2.8);
    }
  }
  return out.map((c) => seamless(c, OVERLAP));
}

/** The slow swell of open water far from any shore. */
export function openSea(r: Rand): Float32Array[] {
  const long = 12 + OVERLAP;
  return stereo(() => {
    const swellOf = drift(r, 0.22);
    return shape(filter(pink(long, r), 'low', 520), (t) => 0.4 + 0.6 * swellOf(t));
  });
}

export function splash(r: Rand): Float32Array {
  const out = silence(0.8);
  const body = filter(white(0.45, r), 'low', 2600);
  add(out, shape(body, pluck(0.012, 0.08)), 0);
  for (let i = 0; i < 28; i++) add(out, bubble(r, 400, 2200), 0.05 + r() ** 2 * 0.6, between(r, 0.1, 0.5));
  return out;
}

/** The well: the windlass groans, and the bucket meets the water far below. */
export function well(r: Rand): Float32Array {
  const out = silence(2.6);
  add(out, creak(r), 0, 0.35);
  add(out, creak(r), 0.7, 0.25);
  add(out, room(splash(r), 0.8, 0.6)[0], 1.35, 0.8);
  return out;
}

export function pour(r: Rand): Float32Array {
  const long = between(r, 0.8, 1.4);
  const out = babble(r, long, 140, 600, 2400, (t) => swell(0.1, long - 0.35, 0.25)(t))[0];
  const stream = sweep(white(long, r), 'band', (t) => 700 + 900 * (t / long), 3);
  add(out, shape(stream, swell(0.1, long - 0.35, 0.25)), 0, 0.25);
  return soften(out);
}
