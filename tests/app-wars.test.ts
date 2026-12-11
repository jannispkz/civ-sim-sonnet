import { describe, expect, test } from 'bun:test';
import { deadOf, fightDetail, fightsOf, greatTitle, groupWars, placeAt, span, verdict, warBetween, warsOf, type War } from '../src/app/wars.ts';
import { cellAt } from '../src/shared/grid.ts';
import { fallenOf } from '../src/shared/war.ts';
import type { Battle, CityInfo, PolityInfo, WarRecord } from '../src/shared/world.ts';

const polity = (id: number, atWarWith: number[] = []): PolityInfo => ({ id, name: `State ${id}`, hue: id * 40, government: 'kingdom', capital: 0, ruler: 'Ada', founded: 0, population: 1000, areaKm2: 1000, overlord: 0, atWarWith });

const record = (id: number, over: Partial<WarRecord> = {}): WarRecord => ({ id, sides: [1, 2], names: ['Old 1', 'Old 2'], hues: [10, 20], began: 100, cell: 5, taken: [0, 0], held: [0, 0], dead: [0, 0], ...over });

const war = (over: Partial<WarRecord> = {}): War => warsOf({ warLog: [record(1, over)], polities: [] })[0];

describe('the wars of a snapshot', () => {
  test('go by the names on the map while they are fought, and by their old ones once over', () => {
    const [on, off] = warsOf({ warLog: [record(1), record(2, { ended: 110 })], polities: [polity(1, [2]), polity(2, [1])] });
    expect(on.sides.map((s) => [s.name, s.hue])).toEqual([['State 1', 40], ['State 2', 80]]);
    expect(off.sides.map((s) => [s.name, s.hue])).toEqual([['Old 1', 10], ['Old 2', 20]]);
  });

  test('include those a world saved without a record is in the middle of, once each', () => {
    const polities = [polity(3, [4]), polity(4, [3, 9])];
    const wars = warsOf({ polities });
    expect(wars).toHaveLength(1);
    expect(wars[0]).toMatchObject({ recorded: false, cell: -1 });
    expect(wars[0].id).toBeLessThan(0);
    expect(wars[0].began).toBeUndefined();
    expect(warBetween({ polities }, 4, 3)?.id).toBe(wars[0].id);
    expect(verdict(wars[0]).side).toBeNull();
    expect(warsOf({ polities: [] })).toEqual([]);
  });

  test('find the war being fought between two states, not an old one', () => {
    const snapshot = { warLog: [record(1, { ended: 110 }), record(2, { sides: [2, 1] })], polities: [polity(1, [2]), polity(2, [1])] };
    expect(warBetween(snapshot, 1, 2)?.id).toBe(2);
    expect(warsOf(snapshot)).toHaveLength(2);
  });

  test('are put newest first while fought, and once over great wars first and then the latest', () => {
    const wars = warsOf({
      polities: [],
      warLog: [
        record(1, { began: 10, ended: 20 }),
        record(2, { began: 30, ended: 90 }),
        record(3, { began: 40, ended: 45, great: 1 }),
        record(4, { began: 40, ended: 50, great: 1 }),
        record(5, { began: 60 }),
        record(6, { began: 80 }),
        record(7, { began: 70, great: 2, ended: 75 }),
        record(8, { began: 70, great: 2 }),
      ],
    });
    const { fought, over } = groupWars(wars);
    expect(fought.map((g) => g.wars.map((w) => w.id))).toEqual([[6], [7, 8], [5]]);
    expect(over.map((g) => g.wars.map((w) => w.id))).toEqual([[3, 4], [2], [1]]);
    expect(over[0]).toMatchObject({ great: 1, began: 40, ended: 50 });
    expect([greatTitle(1), greatTitle(2), greatTitle(3)]).toEqual(['The Great War', 'The Second Great War', 'Great War number 3']);
  });
});

describe('who has the upper hand', () => {
  test('goes by provinces taken', () => {
    expect(verdict(war({ taken: [5, 1] }))).toMatchObject({ side: 0, text: 'Old 1 has the upper hand: 5 provinces taken to 1.' });
    expect(verdict(war({ taken: [0, 1], ended: 104 })).text).toBe('Old 2 came out ahead: 1 province taken and none given up.');
    expect(verdict(war({ taken: [2, 6], ended: 104 })).text).toBe('Old 2 won: 6 provinces taken to 2.');
    expect(verdict(war({ taken: [4, 3], ended: 104 })).short).toBe('Old 1 came out ahead');
  });

  test('the dead are soldiers as well as townspeople, so a side that won lost some too', () => {
    const fought = war({ taken: [2, 0], dead: [0, 900], lost: [300, 700] });
    expect(fought.sides.map((side) => [side.soldiers, side.dead])).toEqual([[300, 0], [700, 900]]);
    expect(deadOf([fought])).toBe(1900);
    // More of the beaten side falls.
    expect(fallenOf({ men: 1000, foes: 1000 })).toEqual([200, 350]);
    expect(fallenOf({ men: 1000, foes: 1000, repelled: true })).toEqual([350, 200]);
    expect(verdict(war({ taken: [1, 1], lost: [4000, 100] })).side).toBe(1);
  });

  test('where those are level, by the dead and then by attacks beaten off', () => {
    expect(verdict(war({ taken: [2, 2], dead: [9000, 4000] })).text).toBe('Old 2 has a slight upper hand: 2 provinces each, but it has lost fewer people.');
    expect(verdict(war({ taken: [1, 1], dead: [1000, 1100], held: [3, 0] })).text).toBe('Old 1 has a slight upper hand: 1 province each, but it has beaten off more attacks.');
    expect(verdict(war({ taken: [1, 1], ended: 101 }))).toMatchObject({ side: null, text: 'It ended even: 1 province each.' });
  });

  test('says so when no province has changed hands', () => {
    expect(verdict(war()).text).toBe('Neither side is ahead: no province has changed hands yet.');
    expect(verdict(war({ held: [2, 0] }))).toMatchObject({ side: null, short: 'Neither ahead' });
    expect(verdict(war({ ended: 101 })).text).toBe('It ended before a province changed hands.');
  });
});

describe('the words for a war', () => {
  test('say when it began and how long it ran', () => {
    expect(span(1912, undefined, 1914.5)).toBe('Since 1912, 3 years so far');
    expect(span(1912, 1913, 2000)).toBe('1912 to 1913, 1 year');
    expect(span(1912.1, 1912.6, 2000)).toBe('1912, less than a year');
    expect(span(-2000, undefined, -2000)).toBe('Since 2,001 BCE, less than a year so far');
    expect(span(undefined, undefined, 1914)).toBe('Nobody wrote down when it began');
  });

  test('tell the battles newest first, and who attacked even where a colony took the land', () => {
    const battle = (year: number, winner: number, loser: number, id?: number): Battle => ({ year, from: 0, cell: 1, winner, loser, dead: 0.03, war: id });
    const fights = fightsOf([battle(1, 1, 2, 1), battle(2, 9, 1, 1), battle(3, 1, 2, 8), battle(4, 1, 2)], war());
    expect(fights.map((f) => [f.battle.year, f.attacker])).toEqual([[2, 1], [1, 0]]);
    expect(fightsOf(undefined, war())).toEqual([]);
  });

  test('say where the armies met and how many they were, as far as it is known', () => {
    const battle: Battle = { year: 1, from: 0, cell: 1, winner: 1, loser: 2, dead: 0 };
    expect(fightDetail(battle, false)).toBe('');
    expect(fightDetail({ ...battle, met: 7, men: 40_000, foes: 800 }, false)).toBe('The armies met first in the field. 40,000 attacked, 800 stood against them.');
    expect(fightDetail({ ...battle, met: 7 }, true)).toBe('The fleets met first at sea.');
  });

  test('name a place by its town, the nearest town, or where it is', () => {
    const city = { id: 1, name: 'Ur', cell: cellAt(10, 40) } as CityInfo;
    const cityAt = (cell: number) => (cell === city.cell ? city : undefined);
    expect(placeAt(city.cell, cityAt, [city])).toBe('Ur');
    expect(placeAt(cellAt(10.6, 40), cityAt, [city])).toBe('the country near Ur');
    expect(placeAt(cellAt(30, 40), cityAt, [city])).toMatch(/^the country at (39|40)\.\d° N, 30\.\d° E$/);
  });
});
