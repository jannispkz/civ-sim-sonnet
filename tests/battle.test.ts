/** Battles as stories: how they go, who falls, battles in the open, and what harm does to them. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { CELLS, cellIndex, cellX, cellY } from '../src/shared/grid.ts';
import type { Arms } from '../src/shared/war.ts';
import type { Battle, PolityInfo } from '../src/shared/world.ts';
import { warShots, warSources } from '../src/sound/war.ts';
import { examplePlace } from '../src/street/examples.ts';
import { Field } from '../src/street/field.ts';
import { Families } from '../src/street/lives.ts';
import { meetings } from '../src/street/meetings.ts';
import { enrol, ordain } from '../src/street/ranks.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Siege, strength } from '../src/street/siege.ts';
import { Stage } from '../src/street/stage.ts';
import { Stories } from '../src/street/stories.ts';
import { lengthOf, startOf, TAKEN } from '../src/street/story.ts';
import { type FieldAt, fieldAt, fieldLine, type WarAt, warAt, warLine } from '../src/street/warfare.ts';

const earth = readEarth();
const town = cellIndex(800, 300);
const east = cellIndex(cellX(town) + 2, cellY(town));
const open = cellIndex(cellX(town) + 1, cellY(town));
const ARMS: Arms[] = ['bronze', 'iron', 'powder', 'rifle', 'motor', 'drone'];

const state = (id: number, name: string, atWarWith: number[] = []) => ({ id, name, hue: id * 90, atWarWith }) as unknown as PolityInfo;

function world(owner: number, battles: Battle[]) {
  const polity = new Uint16Array(CELLS);
  polity[town] = owner;
  return { battles, polities: [state(1, 'Ost', [2]), state(2, 'Varn', [1])], cells: { polity } } as unknown as Parameters<typeof warAt>[0];
}

const fought = (year: number, change: Partial<Battle> = {}): Battle => ({ year, cell: town, from: east, winner: 2, loser: 1, dead: 0.02, ...change });

const place = examplePlace(2);
const stage = new Stage(place, earth, createRegister(place.seed) as StreetRegister);

const war = (change: Partial<WarAt> = {}): WarAt => ({
  mode: 'storm',
  end: 'taken',
  arms: 'iron',
  bearing: Math.PI / 2,
  foe: { id: 2, name: 'Varn', hue: 10 },
  own: { id: 1, name: 'Ost', hue: 200 },
  enemies: 1,
  frontKm: 30,
  key: 11,
  fought: 999,
  ...change,
});

const siege = (change: Partial<WarAt> = {}) => new Siege(war(change), stage.ground);

const field = (change: Partial<FieldAt> = {}) =>
  new Field(
    { kind: 'field', met: open, arms: 'iron', bearing: Math.PI / 2, foe: { id: 2, name: 'Varn', hue: 10 }, own: { id: 1, name: 'Ost', hue: 200 }, winner: 'foe', fought: 999, key: 5, ...change },
    () => change.kind === 'sea',
  );

const down = (battle: Siege | Field, side: 'foe' | 'own') => battle.roll.down(side, 200) / battle.troops[side].length;

describe('how the record goes into a town', () => {
  test('an attack beaten off leaves the town standing, and says who drove off whom', () => {
    const at = warAt(world(1, [fought(999, { repelled: true })]), town, 1000, [])!;
    expect(at.mode).toBe('storm');
    expect(at.end).toBe('repelled');
    expect(at.own.name).toBe('Ost');
    expect(warLine(at, { chapter: 'repulse' })).toBe('Ost drives off Varn');
    expect(warLine(at, { chapter: 'after' })).toBe('Ost drove off Varn');
  });

  test('a later attack beaten off does not undo a conquest', () => {
    // Varn took it, and Ost failed to take it back.
    const battles = [fought(995), fought(996, { winner: 1, loser: 2, repelled: true })];
    const at = warAt(world(2, battles), town, 1000, [])!;
    expect(at.mode).toBe('held');
    expect(at.foe.name).toBe('Varn');
  });

  test('an army beaten on the way never reaches the town, which stands on guard', () => {
    const battles = [fought(999, { repelled: true, met: open })];
    const at = warAt(world(1, battles), town, 1000, [])!;
    expect(at.mode).toBe('guard');
    expect(warLine(at)).toBe('On guard: Ost drove off Varn before they got here');
    const guard = new Siege(at, stage.ground);
    expect(guard.plot).toBeNull();
    expect(guard.units(10, 1).length).toBeGreaterThan(0);
    expect(guard.shots(0, 60)).toEqual([]);
  });

  test('the record says who fought where, and old records without it still do', () => {
    const rich = warAt(world(2, [fought(999, { arms: 'powder', men: 20000, foes: 900, leader: 4, lord: 5 })]), town, 1000, [])!;
    expect(rich).toMatchObject({ arms: 'powder', men: 20000, foes: 900, leader: true, lord: true });
    const old = warAt(world(2, [fought(999)]), town, 1000, ['iron'])!;
    expect(old.arms).toBe('iron');
    expect(() => new Siege(old, stage.ground).units(30, 1)).not.toThrow();
    const there = [...meetings([fought(999), fought(999, { met: open })], 1000).values()];
    expect(there).toHaveLength(1);
    const battle = fieldAt(world(2, []), there[0], false);
    expect(battle.winner).toBe('foe');
    expect(fieldAt(world(2, []), { ...there[0], repelled: true }, true).winner).toBe('own');
    expect(fieldLine(battle, { chapter: 'rout' })).toBe('Varn puts Ost to flight');
  });
});

describe('a battle as a story', () => {
  test('the army marches up, camps, and ends in the town or far from it', () => {
    for (const end of ['taken', 'repelled'] as const) {
      const battle = siege({ end });
      const far = (t: number) => {
        const men = battle.units(t, 1).filter((u) => u.side === 'foe' && u.index !== undefined && u.frame !== 6);
        return men.reduce((sum, u) => sum + Math.hypot(u.x, u.y), 0) / men.length;
      };
      expect(far(1)).toBeGreaterThan(far(20));
      expect(far(20)).toBeGreaterThan(far(50));
      if (end === 'taken') expect(far(80)).toBeLessThan(far(50));
      else expect(far(84)).toBeGreaterThan(far(50));
    }
  });

  test('walls give way only to an army that gets in, and the defenders give up', () => {
    const taken = siege();
    expect(taken.breached(50)).toHaveLength(0);
    expect(taken.breached(70).length).toBeGreaterThan(0);
    expect(siege({ end: 'repelled' }).breached(90)).toHaveLength(0);
    const yielding = taken.units(78, 1).filter((u) => u.side === 'own' && (u.frame === 3 || u.frame === 5));
    expect(yielding.length).toBeGreaterThan(5);
  });

  test('soldiers fall and stay lying, and the beaten side loses more', () => {
    for (const arms of ARMS) {
      const taken = siege({ arms }), held = siege({ arms, end: 'repelled' });
      expect(down(taken, 'own')).toBeGreaterThan(down(taken, 'foe') * 2);
      expect(down(held, 'foe')).toBeGreaterThan(down(held, 'own') * 2);
      expect(taken.roll.down('foe', 20)).toBe(0);
    }
    const battle = siege();
    const index = battle.troops.foe.findIndex((_, i) => battle.roll.fallsAt('foe', i) < 60);
    const falls = battle.roll.fallsAt('foe', index);
    const where = battle.stand('foe', index, falls + 1)!;
    expect(where.state).toBe('down');
    expect(battle.stand('foe', index, falls + 100)).toMatchObject({ state: 'down', u: where.u, v: where.v });
  });

  test('what becomes of one soldier can be settled', () => {
    const battle = siege();
    battle.roll.settle({ side: 'own', index: 3 }, 30);
    expect(battle.stand('own', 3, 29)!.state).toBe('up');
    expect(battle.stand('own', 3, 31)!.state).toBe('down');
    battle.roll.settle({ side: 'own', index: 3 }, null);
    expect(battle.roll.fallsAt('own', 3)).toBe(Infinity);
  });

  test('a bigger army is more soldiers, camp and engines', () => {
    expect(strength(100)).toBeLessThan(strength(10_000));
    const few = siege({ men: 200, foes: 80 }), host = siege({ men: 400_000, foes: 60_000 });
    expect(host.troops.foe.length).toBeGreaterThan(few.troops.foe.length * 2.5);
    expect(host.troops.own.length).toBeGreaterThan(few.troops.own.length * 2);
    expect(host.fixtures.filter((f) => f.kind === 'tent').length).toBeGreaterThan(few.fixtures.filter((f) => f.kind === 'tent').length);
    expect(host.units(30, 1).filter((u) => u.kind === 'catapult').length).toBeGreaterThan(few.units(30, 1).filter((u) => u.kind === 'catapult').length);
    expect(host.troops.foe.length).toBeLessThan(320);
  });

  test('a ruler there in person is seen with their side', () => {
    expect(siege().units(20, 1).some((u) => u.kind === 'chief')).toBe(false);
    const both = siege({ leader: true, lord: true }).units(20, 1).filter((u) => u.kind === 'chief');
    expect(both.map((u) => u.side).sort()).toEqual(['foe', 'own']);
  });

  test('the story starts on arrival, waits while time stands, and keeps up with racing years', () => {
    const stories = new Stories();
    const battle = siege();
    const frame = { clock: 100, dt: 0.5, moving: true, arrived: true, now: 0 };
    expect(stories.follow('a', battle, 1, frame).t).toBe(0);
    expect(stories.follow('a', battle, 1, { ...frame, arrived: false }).t).toBe(0);
    expect(stories.follow('a', battle, 1, { ...frame, moving: false }).t).toBe(0);
    expect(stories.follow('a', battle, 1, frame).t).toBe(0.5);
    expect(battle.since).toBe(99.5);
    // A year goes by in a frame.
    expect(stories.follow('a', battle, 2, frame).t).toBeCloseTo(0.5 + lengthOf(TAKEN) / 3);
    stories.again('a');
    expect(stories.get('a')!.t).toBe(0);
    // Long out of sight, it is told afresh.
    stories.follow('a', battle, 2, frame);
    expect(stories.follow('a', battle, 2, { ...frame, now: 60_000 }).t).toBe(0);
  });
});

describe('battles in the open', () => {
  test('two armies deploy, and one breaks and flees', () => {
    for (const winner of ['foe', 'own'] as const) {
      const battle = field({ winner });
      const loser = winner === 'foe' ? 'own' : 'foe';
      const standing = (t: number, side: string) => battle.units(t, 1).filter((u) => u.side === side && u.index !== undefined && u.frame !== 6).length;
      expect(standing(1, 'foe')).toBeGreaterThan(30);
      expect(standing(1, 'own')).toBeGreaterThan(30);
      expect(standing(70, loser)).toBe(0);
      expect(standing(70, winner)).toBeGreaterThan(20);
      expect(down(battle, loser)).toBeGreaterThan(down(battle, winner) * 2);
    }
  });

  test('fleets fight with the ships of their age, which burn and go down', () => {
    for (const arms of ARMS) {
      const battle = field({ kind: 'sea', arms, men: 5000, foes: 5000 });
      const ships = (t: number) => battle.units(t, 1).filter((u) => u.kind === 'ship');
      expect(ships(5).length).toBeGreaterThan(8);
      expect([24, 30, 36, 42, 48, 54].some((t) => ships(t).some((u) => (u.sunk ?? 0) > 0))).toBe(true);
      expect(ships(80).length).toBeLessThan(ships(5).length);
      expect(battle.fires(40).length).toBeGreaterThan(0);
      expect(battle.shots(0, 60).length).toBeGreaterThan(10);
    }
  });

  test('field and sea battles are heard', () => {
    const heard = (battle: Field) => {
      const found = new Set<string>();
      for (let t = 0; t < 70; t += 0.25) for (const shot of warShots(battle, { minute: 600, paused: false, lapse: false, warTime: t })) found.add(shot.sound);
      return found;
    };
    for (const sound of ['arrows', 'clash', 'warHorn', 'cheer']) expect(heard(field())).toContain(sound);
    for (const sound of ['arrows', 'crunch', 'sinking']) expect(heard(field({ kind: 'sea' }))).toContain(sound);
    expect(heard(field({ kind: 'sea', arms: 'powder' }))).toContain('cannon');
  });
});

describe('harm coming down on a battle', () => {
  test('those near are thrown or go down, and the fighting breaks off, heard and seen', () => {
    const battle = siege();
    const [x, y] = battle.front;
    battle.blow = { kind: 'meteor', at: 48, x, y };
    expect(battle.fighting(47)).toBe(true);
    expect(battle.fighting(49)).toBe(false);
    expect(battle.shots(49, 70)).toEqual([]);
    const lying = (t: number) => battle.units(t, 1).filter((u) => u.index !== undefined && u.frame === 6).length;
    expect(lying(52)).toBeGreaterThan(lying(47) * 3);
    expect(battle.breached(90)).toHaveLength(0);
    for (let t = 49; t < 80; t += 0.25) expect(warShots(battle, { minute: 600, paused: false, lapse: false, warTime: t })).toEqual([]);
    const after = warSources(battle, { minute: 600, paused: false, lapse: false, warTime: 52 }, { centre: [0, 0, 1], temples: [], electric: false, metal: true, day: 1 }).map((s) => s.sound);
    expect(after).toContain('shout');
    expect(after).not.toContain('alarmBell');
    expect(warLine(battle.war, { chapter: 'assault', broken: true })).toBe('The fighting is broken off');
  });

  test('the chapters follow the record', () => {
    const battle = siege();
    expect(battle.chapter(0)).toBe('march');
    expect(battle.chapter(startOf(TAKEN, 'surrender'))).toBe('surrender');
    expect(siege({ end: 'repelled' }).chapter(75)).toBe('withdraw');
  });
});

describe('real people in the ranks', () => {
  test('each is given a place whose fate in the picture is theirs, without changing the picture', () => {
    const battle = siege();
    for (const side of ['foe', 'own'] as const) {
      for (const falls of [true, false]) {
        const before = battle.roll.down(side, 200);
        const index = enrol(battle, side, 1234, falls)!;
        expect(battle.roll.fallsAt(side, index) < Infinity).toBe(falls);
        expect(enrol(battle, side, 1234, falls)).toBe(index);
        expect(battle.roll.down(side, 200)).toBe(before);
        // The fallen are lying there when it is over, and the rest never go down.
        expect(battle.stand(side, index, 75)?.state === 'down').toBe(falls);
      }
    }
  });

  test('one soldier can be given another fate, in the fighting and not before it', () => {
    const battle = field();
    const spared = Array.from(battle.troops.own, (_, i) => i).find((i) => battle.roll.fallsAt('own', i) === Infinity)!;
    ordain(battle, 'own', spared, 7, true);
    const at = battle.roll.fallsAt('own', spared);
    expect(at).toBeGreaterThan(startOf(battle.plot!, 'charge'));
    expect(at).toBeLessThan(startOf(battle.plot!, 'after'));
    ordain(battle, 'own', spared, 7, false);
    expect(battle.roll.fallsAt('own', spared)).toBe(Infinity);
  });

  test('the men of a district who went to a battle are found, each on their own side', () => {
    const f = new Families(place.seed, earth);
    const year = place.year + 5;
    const near = cellIndex(cellX(place.cell) + 1, cellY(place.cell));
    f.recall([], [], [{ year, from: place.cell, cell: near, winner: 2, loser: 1, dead: 0 }]);
    const men = f.levy(place, year, near, true);
    expect(men.length).toBeGreaterThan(3);
    for (const p of men) expect(p.served).toMatchObject({ from: year, cell: near, attacking: true });
    expect(men.some((p) => p.struck === 'battle')).toBe(true);
    expect(men.some((p) => p.struck !== 'battle')).toBe(true);
    expect(f.levy(place, year, near, false)).toEqual([]);
  });
});
