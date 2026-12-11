/**
 * What the history says of the Moon and Mars: the firsts in the chronicle, the facts the views
 * are built from, and that both survive saving and going on from a save.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { TODAY } from '../src/shared/time.ts';
import { settlements } from '../src/space/settlements.ts';

const earth = readEarth();
let engine: Engine;
/** The world just after the first people have stayed on the Moon. */
let midway: Uint8Array;

beforeAll(() => {
  engine = createEngine(earth, 'hearth');
  engine.advanceTo(TODAY);
  while (!engine.snapshot().future?.space?.moon?.since && engine.year < 2200) engine.step();
  midway = engine.save();
  engine.advanceTo(2140);
}, 600_000);

describe('history beyond the Earth', () => {
  test('tells of the first landings, stays and births, and says where', () => {
    const said = (words: string) => engine.events.find((e) => e.text.includes(words))!;
    expect(said('the first people on the Moon')).toMatchObject({ body: 'moon', cell: -1, importance: 3 });
    expect(said('the first person born on the Moon')).toMatchObject({ body: 'moon', importance: 3 });
    expect(said('the first people on Mars')).toMatchObject({ body: 'mars', importance: 3 });
    expect(said('land on Mars and name their dome')).toMatchObject({ body: 'mars' });
    for (const event of engine.events.filter((e) => e.body)) expect(event.kind).toBe('space');
  });

  test('keeps the years of them for the views, in order', () => {
    const space = engine.snapshot().future!.space!;
    for (const body of [space.moon!, space.mars!]) {
      expect(body.landed!).toBeLessThanOrEqual(body.since!);
      expect(body.since!).toBeLessThan(body.child!);
      expect(body.name).not.toBe('');
    }
    expect(space.ports).toBeGreaterThan(0);
    const future = engine.snapshot().future!;
    for (const body of ['moon', 'mars'] as const) {
      expect(settlements(body, 'hearth', future).reduce((sum, s) => sum + s.population, 0)).toBe(Math.round(future[body]));
    }
  });

  test('goes the same way again from a save', () => {
    const again = createEngine(earth, 'hearth', midway);
    expect(again.snapshot().future!.space!.moon!.since).toBeDefined();
    again.advanceTo(2140);
    expect(again.hash()).toBe(engine.hash());
    expect(again.snapshot().future!.space).toEqual(engine.snapshot().future!.space);
  }, 600_000);
});
