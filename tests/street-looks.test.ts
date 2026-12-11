/** How the towns look: their lights after dark, which way people face, and their houses. */
import { createCanvas } from '@napi-rs/canvas';
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { paintProp } from '../src/street/art.ts';
import { position } from '../src/street/day.ts';
import { type Brush, lamplight } from '../src/street/draw.ts';
import { examplePlace } from '../src/street/examples.ts';
import { walls } from '../src/street/houses.ts';
import { flamesOf, hoursOf, lampLevel, skyLight, usualHours } from '../src/street/lights.ts';
import type { Ground, Prop, Weather } from '../src/street/place.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth();
function stageOf(index: number): Stage {
  const place = examplePlace(index);
  return new Stage(place, earth, createRegister(place.seed) as StreetRegister);
}
const homes = new Set(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace']);

/** One thing painted by itself, as pixels. */
function picture(ground: Ground, weather: Weather, prop: Prop, lit?: (n: number) => boolean) {
  const c = createCanvas(160, 200).getContext('2d');
  const brush = c as unknown as Brush;
  c.translate(80, 150);
  let n = 0;
  if (lit) lamplight(brush, '#ffa845', () => lit(n++), () => paintProp(brush, ground, prop, weather));
  else paintProp(brush, ground, prop, weather);
  const data = c.getImageData(0, 0, 160, 200).data;
  let solid = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] > 200) solid++;
  return { data, solid };
}

describe('night and dusk', () => {
  const weather = { ...stageOf(2).weather, dawn: 330, dusk: 1110, sky: 'Clear' };

  test('the dark comes on after a warm hour, morning and evening', () => {
    expect(skyLight(720, weather)).toEqual({ night: 0, warm: 0 });
    for (const minute of [350, 1085]) {
      expect(skyLight(minute, weather).warm).toBeGreaterThan(0.2);
      expect(skyLight(minute, weather).night).toBeLessThan(0.2);
    }
    expect(skyLight(60, weather)).toEqual({ night: 0.67, warm: 0 });
    // Neither under a sun that never sets, nor at noon under cloud.
    expect(skyLight(1430, { ...weather, dawn: 0, dusk: 1440 }).warm).toBe(0);
    expect(skyLight(1085, { ...weather, sky: 'Rain' }).warm).toBeLessThan(skyLight(1085, weather).warm);
  });

  test('windows are dark by day, lit at dusk, and go out as each household goes to bed', () => {
    for (const index of [1, 2, 4, 5]) {
      const stage = stageOf(index), { ground } = stage;
      const day = { ...stage.weather, dawn: 330, dusk: 1110 };
      const hours = new Map<Prop, { wake: number; bed: number }>();
      for (const w of stage.walkers) {
        const house = ground.houseAt(w.home);
        const own = hoursOf(w), had = house && hours.get(house);
        if (house) hours.set(house, had ? { wake: Math.min(had.wake, own.wake), bed: Math.max(had.bed, own.bed) } : own);
      }
      const houses = ground.props.filter((p) => homes.has(p.kind) && !p.broken && !p.drowned);
      if (!houses.length) continue;
      const hoursFor = (p: Prop) => hours.get(p) ?? usualHours(p.key, ground.industrial, day);
      const lit = (minute: number) => houses.filter((p) => lampLevel(p, hoursFor(p), minute, day) > 0).length;
      expect(lit(720)).toBe(0);
      expect(lit(1175)).toBeGreaterThan(houses.length * 0.6);
      expect(lit(1439)).toBeLessThan(houses.length * 0.15);
      expect(lit(120)).toBeLessThan(houses.length * 0.15);
      // Not all at once.
      const evening = [1200, 1230, 1260, 1290, 1320].map(lit);
      expect(new Set(evening).size).toBeGreaterThan(2);
      expect(evening).toEqual([...evening].sort((a, b) => b - a));
      // A house with a light still burning past its bedtime is the odd one where somebody sits up.
      const late = houses.filter((p) => lampLevel(p, hoursFor(p), hoursFor(p).bed + 5, day) > 1);
      expect(late.filter((p) => hoursFor(p).bed > 1150)).toEqual([]);
    }
  });

  test('what is lit is the windows of the house, and nothing else of it', () => {
    for (const index of [0, 1, 2, 4]) {
      const { ground, weather } = stageOf(index);
      for (const prop of ground.props.filter((p) => homes.has(p.kind) && !p.drowned).slice(0, 12)) {
        const whole = picture(ground, weather, prop);
        const lamps = picture(ground, weather, prop, () => true);
        expect(picture(ground, weather, prop, () => false).solid).toBe(0);
        expect(lamps.solid).toBeLessThan(whole.solid * 0.3);
        for (let i = 0; i < lamps.data.length; i += 4) {
          if (lamps.data[i + 3] < 250) continue;
          // Within a step or two of the lamp's colour, as edges are rounded.
          expect(Math.abs(lamps.data[i] - 255) + Math.abs(lamps.data[i + 1] - 168) + Math.abs(lamps.data[i + 2] - 69)).toBeLessThan(8);
        }
      }
    }
  });

  test('torches burn before there is gas, and camp fires always', () => {
    expect(flamesOf(stageOf(0).ground).length).toBeGreaterThan(0);
    expect(flamesOf(stageOf(2).ground).length).toBeGreaterThan(6);
    expect(flamesOf(stageOf(4).ground)).toEqual([]);
    expect(flamesOf(stageOf(5).ground)).toEqual([]);
    expect(stageOf(4).ground.props.some((p) => p.kind === 'lamp')).toBe(true);
  });
});

describe('houses', () => {
  /** What stands where, whatever its colours. */
  const outline = (data: Uint8ClampedArray) => {
    const solid: number[] = [];
    for (let i = 3; i < data.length; i += 4) solid.push(data[i] > 200 ? 1 : 0);
    return solid.join('');
  };

  test('along one street are not one house repeated', () => {
    for (const index of [0, 1, 2, 3, 4]) {
      const { ground, weather } = stageOf(index);
      const street = ground.props.filter((p) => homes.has(p.kind) && !p.drowned).slice(0, 24);
      expect(street.length).toBeGreaterThan(8);
      const pictures = street.map((prop) => picture(ground, weather, prop).data);
      expect(new Set(pictures.map((data) => data.join())).size).toBeGreaterThan(street.length * 0.75);
      expect(new Set(pictures.map(outline)).size).toBeGreaterThan(street.length * 0.5);
      // Some face one way and some the other.
      expect(new Set(street.map((prop) => walls(ground.style, prop).turned)).size).toBe(ground.style.family === 'round' ? 1 : 2);
    }
  });

  test('differ from one climate to the next', () => {
    const { ground, weather } = stageOf(2);
    const prop = ground.props.find((p) => homes.has(p.kind) && p.kind !== 'tent' && p.kind !== 'shack' && !p.drowned)!;
    const climates = (['mild', 'snow', 'desert', 'rainforest'] as const).map((climate) => {
      const stilts = climate === 'rainforest', pitch = climate === 'snow' ? 1.9 : climate === 'desert' ? 0.5 : 1;
      const there = Object.assign(Object.create(ground), { style: { ...ground.style, family: 'gable', climate, stilts, pitch } }) as Ground;
      return picture(there, weather, prop).data.join();
    });
    expect(new Set(climates).size).toBe(4);
  });
});

describe('walkers', () => {
  test('face the way they walk across the screen', () => {
    const stage = stageOf(3), { ground, walkers } = stage;
    let walked = 0, backwards = 0, leftward = 0;
    for (const minute of [480, 600, 990, 1060]) {
      for (const w of walkers) {
        position(w, minute, ground);
        const x = w.x, hour = w.plan[w.index];
        if (hour.kind !== 'travel' || w.ride) continue;
        position(w, minute + 0.2, ground);
        if (w.plan[w.index] !== hour || Math.abs(w.x - x) < 0.5) continue;
        walked++;
        if (w.left) leftward++;
        if (w.left !== w.x < x) backwards++;
      }
    }
    expect(walked).toBeGreaterThan(100);
    expect(leftward).toBeGreaterThan(walked * 0.25);
    expect(leftward).toBeLessThan(walked * 0.75);
    // But for the odd one just turning a corner.
    expect(backwards).toBeLessThan(walked * 0.05);
  });
});
