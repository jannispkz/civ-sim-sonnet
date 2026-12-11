/** The days a town keeps: which they are, what they make of a person's day, and what is seen and heard. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import type { PlaceContext } from '../src/shared/world.ts';
import { render } from '../src/sound/bank.ts';
import { townSources } from '../src/sound/town.ts';
import { ARRIVES, festivalRite, LEAVES } from '../src/street/civic.ts';
import { position } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { calendarOf, dayNumber, dayOfYear, feastOn, nextFeast } from '../src/street/feasts.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth();
const stageOf = (place: PlaceContext) => new Stage(place, earth, createRegister(place.seed) as StreetRegister);

/** Brings a town to its next day of a kind of feast, as its calendar has it. */
function onFeast(stage: Stage) {
  const next = nextFeast(stage.place, 1)!;
  stage.day = next.offset;
  stage.dawn();
  return next.feast;
}

describe('a town’s calendar', () => {
  test('is fixed by the seed, the people and the faith, and comes round each year', () => {
    for (let i = 0; i < 6; i++) {
      const place = examplePlace(i);
      const calendar = calendarOf(place);
      expect(calendar.length).toBeGreaterThanOrEqual(2);
      expect(calendarOf({ ...place })).toEqual(calendar);
      expect(new Set(calendar.map((f) => f.day)).size).toBe(calendar.length);
      const next = nextFeast(place, 0)!;
      const day = dayOfYear(dayNumber(place.year, next.offset));
      expect(calendar.map((f) => f.day)).toContain(day);
      expect(nextFeast(place, next.offset + 1)!.feast.key).not.toBe(next.feast.key);
      const later = Array.from({ length: 367 }, (_, n) => feastOn(place, next.offset + 1 + n)?.key);
      expect(later).toContain(next.feast.key);
    }
    const place = examplePlace(2);
    expect(calendarOf({ ...place, seed: 'other' }).map((f) => f.day)).not.toEqual(calendarOf(place).map((f) => f.day));
  });

  test('fits the crops, the herds and the age', () => {
    const village = examplePlace(1);
    expect(calendarOf(village).some((f) => f.kind === 'harvest' && f.name.toLowerCase().includes(village.grows[0]))).toBe(true);
    const band = { ...examplePlace(0), grows: [], keeps: [], faith: null };
    expect(calendarOf(band).map((f) => f.kind)).toContain('gathering');
    expect(calendarOf(band).every((f) => f.night !== 'fireworks' && (f.music === 'drums' || f.music === 'pipes' || f.music === 'singing'))).toBe(true);
    const temple = examplePlace(2);
    expect(calendarOf(temple)[0].of).toBe('faith');
  });

  test('is not kept in hunger, sickness or a rising', () => {
    const place = examplePlace(3);
    expect(nextFeast(place, 0)).not.toBeNull();
    expect(nextFeast({ ...place, strife: { ...place.strife, plague: true } }, 0)).toBeNull();
    expect(nextFeast({ ...place, strife: { ...place.strife, famine: true } }, 0)).toBeNull();
    expect(nextFeast({ ...place, strife: { ...place.strife, war: true } }, 0)).toBeNull();
  });
});

describe('a feast day', () => {
  test('changes the day: the good coat, the procession and the night out', () => {
    const stage = stageOf(examplePlace(2));
    const feast = onFeast(stage);
    const walking = stage.walkers.filter((w) => w.plan.some((h) => h.title === 'Walking in the procession'));
    expect(walking.length).toBeGreaterThan(stage.walkers.length * 0.3);
    expect(walking.every((w) => w.dress === 'festive')).toBe(true);
    expect(stage.walkers.some((w) => w.plan.some((h) => h.title === 'Watching the procession go by'))).toBe(true);
    for (const w of stage.walkers) expect(w.plan.every((h, i) => !i || h.start >= w.plan[i - 1].start)).toBe(true);

    const rite = festivalRite(stage.ground, feast);
    const one = walking[0];
    position(one, (LEAVES + ARRIVES) / 2, stage.ground);
    expect(one.plan[one.index].rite).toBe(rite);

    stage.day += 1;
    stage.dawn();
    expect(stage.walkers.some((w) => w.dress === 'festive')).toBe(false);
  });

  test('is heard', () => {
    const stage = stageOf(examplePlace(4));
    const feast = onFeast(stage);
    const sounds = (minute: number) => {
      stage.minute = minute;
      for (const w of stage.walkers) position(w, minute, stage.ground);
      return townSources(stage, { minute, paused: false, lapse: false }).map((s) => s.sound);
    };
    expect(sounds(LEAVES + 20).some((s) => s.startsWith('feast'))).toBe(true);
    expect(sounds(300).some((s) => s.startsWith('feast'))).toBe(false);
    if (feast.night === 'fireworks') expect(sounds(1200)).toContain('firework');
    for (const name of ['feastDrums', 'feastPipes', 'feastStrings', 'feastBrass', 'feastSong', 'firework'] as const) {
      expect(render(name)[0].some((v) => Math.abs(v) > 0.2)).toBe(true);
    }
  });
});

describe('a crowning', () => {
  const crowned = (index: number): PlaceContext => {
    const place = examplePlace(index);
    return { ...place, crowning: { year: place.year, ruler: 'Tessaly of Dunmar' } };
  };

  test('is celebrated on the day, even in war', () => {
    const place = crowned(3);
    expect(feastOn(place, 0)?.name).toBe('the Crowning of Tessaly');
    expect(feastOn(place, 1)?.kind).not.toBe('crowning');
    expect(feastOn({ ...place, strife: { ...place.strife, war: true } }, 0)?.kind).toBe('crowning');
    const stage = stageOf(place);
    expect(stage.walkers.some((w) => w.plan.some((h) => h.title === 'Watching the crown set on'))).toBe(true);
  });

  test('is written down by history and shown in the capital', () => {
    const engine = createEngine(earth, 'hearth');
    const w = engine.world;
    let seen: PlaceContext | null = null;
    while (!seen && w.s.year < -1000) {
      engine.step();
      for (const pol of w.s.polities) {
        if (pol.crowned === undefined || w.s.year - pol.crowned > 5) continue;
        const city = w.cityOf(pol.capital);
        const place = engine.place(city ? w.cityCell(city) : w.cellOfProvince(pol.capital));
        if (place.crowning) {
          seen = place;
          break;
        }
      }
    }
    expect(seen).not.toBeNull();
    expect(seen!.crowning!.ruler.length).toBeGreaterThan(0);
  }, 240_000);
});
