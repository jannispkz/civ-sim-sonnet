/** What moves in the streets and on the water, and that watched harm never outlives its moment. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import type { ActRecord, PlaceContext, Technique } from '../src/shared/world.ts';
import { TECHNIQUES } from '../src/shared/world.ts';
import { townSources } from '../src/sound/town.ts';
import { Disasters } from '../src/street/disaster.ts';
import { examplePlace } from '../src/street/examples.ts';
import { boats, craft, heat, herds, rigs } from '../src/street/moving.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth();
const upTo = (last: Technique): Technique[] => TECHNIQUES.slice(0, TECHNIQUES.indexOf(last) + 1);
const NOON = 720;

function stageOf(index: number, change: Partial<PlaceContext> = {}, year?: number): Stage {
  const place = { ...examplePlace(index, year), ...change };
  return new Stage(place, earth, createRegister(place.seed) as StreetRegister);
}

const medieval = (change: Partial<PlaceContext> = {}) =>
  stageOf(3, { techniques: upTo('compass'), has: { electricity: 0, car: 0, phone: 0, internet: 0 }, keeps: ['horse', 'cattle', 'sheep', 'chicken'], ...change }, 1200);
const rigsAt = (stage: Stage, minute = NOON) => rigs(stage.ground, stage.weather, minute);

describe('carts', () => {
  test('are drawn by what the place keeps, and by hand where it keeps nothing for it', () => {
    const drawn = rigsAt(medieval({ keeps: ['cattle', 'sheep'] }));
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.every((r) => r.kind === 'cart' && r.beast === 'cattle')).toBe(true);
    const pushed = rigsAt(medieval({ keeps: [] }));
    expect(pushed.length).toBeGreaterThan(0);
    expect(pushed.every((r) => r.kind === 'handcart' && r.beast === null)).toBe(true);
  });

  test('need the wheel, and are gone once there are motors', () => {
    expect(rigsAt(medieval({ techniques: upTo('plough'), keeps: ['cattle'] }))).toEqual([]);
    expect(rigsAt(medieval({ has: { electricity: 0, car: 0.1, phone: 0, internet: 0 } }))).toEqual([]);
    expect(rigsAt(medieval({ techniques: upTo('automobile') }))).toEqual([]);
    expect(rigsAt(stageOf(5))).toEqual([]);
  });

  test('move along the streets, and are heard from where they now are', () => {
    const stage = medieval();
    const then = rigsAt(stage, NOON), later = rigsAt(stage, NOON + 3);
    expect(later[0].x !== then[0].x || later[0].y !== then[0].y).toBe(true);
    const heardAt = (minute: number) =>
      townSources(stage, { minute, paused: false, lapse: false })
        .filter((s) => s.sound === 'cartHorse')
        .map((s) => JSON.stringify(s.at));
    expect(heardAt(NOON).length).toBeGreaterThan(0);
    expect(heardAt(NOON + 3)).not.toEqual(heardAt(NOON));
  });
});

describe('boats and herds', () => {
  test('boats are of their age', () => {
    expect(craft(medieval().place, true)).not.toContain('steamer');
    expect(craft(medieval().place, true)).not.toContain('launch');
    expect(craft(medieval({ techniques: upTo('boats') }).place, true)).toEqual(['canoe']);
    expect(craft(medieval({ techniques: upTo('wheel').filter((t) => t !== 'boats' && t !== 'sail') }).place, true)).toEqual([]);
    expect(craft(stageOf(5).place, true)).not.toContain('sail');
  });

  test('boats sail where there is water', () => {
    const stage = medieval();
    const then = boats(stage.ground, stage.weather, NOON);
    expect(then.length).toBeGreaterThan(0);
    const later = boats(stage.ground, stage.weather, NOON + 3);
    expect(later[0].x !== then[0].x || later[0].y !== then[0].y).toBe(true);
  });

  test('only the animals kept there wander, and none in a ruin', () => {
    const stage = medieval({ keeps: ['llama'] });
    const found = herds(stage.ground, stage.weather, NOON);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((a) => a.kind === 'llama')).toBe(true);
    const ruin = medieval({ settlement: { ...stage.place.settlement!, ruined: true }, population: 0 });
    expect(ruin.ground.ruined).toBe(true);
    expect(herds(ruin.ground, ruin.weather, NOON)).toEqual([]);
    expect(rigsAt(ruin)).toEqual([]);
    expect(boats(ruin.ground, ruin.weather, NOON)).toEqual([]);
  });

  test('hearths smoke more in the cold and at mealtimes', () => {
    const stage = medieval();
    const mild = { ...stage.weather, temperature: 22 }, cold = { ...stage.weather, temperature: -5 };
    expect(heat(stage.ground, cold, NOON).hearth).toBeGreaterThan(heat(stage.ground, mild, NOON).hearth);
    expect(heat(stage.ground, mild, 420).hearth).toBeGreaterThan(heat(stage.ground, mild, 180).hearth);
  });
});

describe('watched harm', () => {
  const act = { kind: 'smite', cell: 1000 } as const;
  const record: ActRecord = { act, year: 1200, step: 5, title: 'Fire on a town', result: '', event: 1 };
  const town = () => ({ cell: 1000, spot: { lon: 0, lat: 0 }, art: {} as never, stage: medieval() });
  const struck = () => {
    const disasters = new Disasters();
    disasters.brace(act, 1, null, [town()], () => [0, 0], () => 0, 1200, 0, 0);
    disasters.strike(record, 0);
    disasters.update(100, 1200, [record]);
    return disasters;
  };

  test('is watched while the moment lasts', () => {
    const disasters = struck();
    expect(disasters.watching?.kind).toBe('smite');
    disasters.update(120_000, 1200, [record]);
    expect(disasters.watching).toBeNull();
  });

  test('never runs before its blow, though a frame is stamped earlier than the strike', () => {
    const disasters = new Disasters();
    disasters.brace(act, 1, null, [town()], () => [0, 0], () => 0, 1200, 0, 0);
    disasters.strike(record, 1000);
    disasters.update(990, 1200, [record]);
    expect(disasters.watching?.t).toBe(0);
    disasters.update(1500, 1200, [record]);
    expect(disasters.watching?.t).toBe(0.5);
  });

  test('does not survive a rewind, an undo or time moving on', () => {
    for (const [year, acts] of [[1100, [record]], [1200, []], [1210, [record]]] as const) {
      const disasters = struck();
      disasters.update(200, year, acts);
      expect(disasters.watching).toBeNull();
      expect(disasters.held()).toEqual([]);
      expect(disasters.veil(1000)).toBeNull();
    }
  });

  test('gentle powers show nothing, and a refused one leaves nothing', () => {
    const disasters = new Disasters();
    disasters.brace({ kind: 'truce', cell: 1000 }, 1, null, [town()], () => [0, 0], () => 0, 1200, 0, 0);
    expect(disasters.watching).toBeNull();
    disasters.brace(act, 1, null, [town()], () => [0, 0], () => 0, 1200, 0, 0);
    expect(disasters.holds(1000)).toBe(true);
    disasters.end();
    expect(disasters.holds(1000)).toBe(false);
  });
});
