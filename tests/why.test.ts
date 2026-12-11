/**
 * Why things happen: what the engine says of its states and wars is what it really goes by, and
 * writing it down changes nothing.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { breakLines, drift, fallLines, pullLines, rulerTraits, steadiness, troubleLines } from '../src/app/affairs.ts';
import { beginning, ending, warsOf } from '../src/app/wars.ts';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { affairs, leanings } from '../src/history/polity.ts';
import type { Scourge } from '../src/shared/scourge.ts';
import { formatYear } from '../src/shared/time.ts';
import { PULLS, Strife, type StateAffairs, type WarRecord } from '../src/shared/world.ts';

const earth = readEarth();

/** Everything the history writes down only to be looked at. */
function erase(engine: Engine): void {
  for (const pol of engine.world.s.polities) delete pol.jolts, delete pol.broke, delete pol.fall;
  for (const war of engine.world.s.warLog ?? []) delete war.why, delete war.end;
}

/** The state of a world but for those records. */
function bare(engine: Engine): string {
  const copy = createEngine(earth, engine.seed, engine.save());
  erase(copy);
  return JSON.stringify(copy.world.s);
}

let kept: Engine;

beforeAll(() => {
  kept = createEngine(earth, 'hearth');
  kept.advanceTo(-1000);
}, 120_000);

describe('what is written down', () => {
  test('changes nothing: a history that has it all rubbed out as it goes ends the same', () => {
    const rubbed = createEngine(earth, 'hearth');
    while (rubbed.year < kept.year) {
      rubbed.step();
      erase(rubbed);
    }
    expect(rubbed.hash()).toBe(kept.hash());
    expect(bare(rubbed)).toBe(bare(kept));
    expect(kept.world.s.polities.some((pol) => pol.jolts)).toBe(true);
    expect(kept.world.s.warLog!.some((war) => war.why && war.end)).toBe(true);
  }, 120_000);
});

describe('how steady a state is', () => {
  test('is told with the pulls the history adds up', () => {
    const w = kept.world;
    const states = kept.snapshot().polities;
    expect(states.length).toBeGreaterThan(10);
    for (const state of states) {
      const pol = w.polity(state.id)!;
      const told = state.affairs!;
      expect(told).toEqual(affairs(w, pol));
      expect(told.stability).toBeCloseTo(pol.stability, 2);
      const pulls = leanings(w, pol);
      const sum = PULLS.reduce((goal, pull) => goal + pulls[pull], 0.72);
      expect(told.heading).toBeCloseTo(Math.min(1, Math.max(0.02, sum)), 2);
      expect(told.pulls).toHaveLength(PULLS.length);
      expect(told.traits).toEqual([pol.martial, pol.admin, pol.zeal, pol.curiosity].map((x) => Math.round(x * 100) / 100) as StateAffairs['traits']);
    }
    // Something is pulling somebody down, and the strain of distance is among it.
    expect(states.some((state) => state.affairs!.pulls[PULLS.indexOf('distance')] < 0)).toBe(true);
  });

  test('is put into plain words', () => {
    expect([0.9, 0.6, 0.45, 0.3, 0.1].map(steadiness)).toEqual(['Very steady', 'Steady', 'Uneasy', 'Shaky', 'Very shaky']);
    expect(drift({ stability: 0.3, heading: 0.6 })).toBe('growing steadier');
    expect(drift({ stability: 0.7, heading: 0.4 })).toBe('slipping');
    expect(drift({ stability: 0.5, heading: 0.52 })).toBe('holding');
    const told: StateAffairs = { stability: 0.3, heading: 0.2, pulls: [0.04, -0.2, 0, -0.07, -0.28, -0.1, 0.05, 0], far: 0.4, foreign: 0.47, age: 300, traits: [0.9, 0.1, 0.5, 0.5], culture: 1, faith: 0 };
    const lines = pullLines(told, { government: 'kingdom', ruler: 'Ada' }, 'Akkad');
    expect(lines.map((line) => [line.pull, line.up, line.weight])).toEqual([
      ['age', false, 'a lot'],
      ['distance', false, 'a lot'],
      ['hardship', false, 'somewhat'],
      ['strangers', false, 'somewhat'],
      ['faith', true, 'a little'],
      ['ruler', true, 'a little'],
    ]);
    expect(lines[0].text).toBe('Its ruling house has grown old, after 300 years');
    expect(lines[1].text).toBe('40% of its people live too far from the capital to be governed well');
    expect(lines[3].text).toBe('47% of its people are not Akkad, and mind being ruled by strangers');
    expect(pullLines(told, { government: 'republic', ruler: 'Ada' }, undefined)[0].text).toBe('Its institutions have grown old, after 300 years');
    expect(rulerTraits(told.traits).map((line) => line.split(':')[0])).toEqual(['Warlike', 'A poor administrator']);
    expect(rulerTraits([0.5, 0.5, 0.5, 0.5])).toEqual([]);
    expect(rulerTraits([0.1, 0.9, 0.61, 0.9]).map((line) => line.split(':')[0])).toEqual(['Peaceable', 'A capable administrator', 'Zealous', 'Curious']);
  });
});

describe('a war', () => {
  test('is written down with why it began and how it ended', () => {
    const snapshot = kept.snapshot();
    const log = snapshot.warLog!;
    for (const record of log) {
      // A war joined for a friend says so; every other began over a quarrel of its own.
      expect(record.why?.by).toBe(record.aid === undefined ? 'quarrel' : 'ally');
      expect(record.end === undefined).toBe(record.ended === undefined);
      // Only a war still being fought says how worn its sides are.
      expect(record.wear === undefined).toBe(record.ended !== undefined);
      if (record.wear) for (const share of record.wear) expect(share >= 0 && share <= 1).toBe(true);
    }
    for (const war of kept.world.s.wars) {
      const wear = log.find((record) => record.id === war.id)!.wear!;
      expect(wear[0]).toBeCloseTo(Math.min(1, war.wearA), 2);
      expect(wear[1]).toBeCloseTo(Math.min(1, war.wearB), 2);
    }
    // A side said to have been swallowed is gone, and the other stands in its land.
    const swallowed = log.find((record) => record.end?.how === 'swallowed')!;
    const end = swallowed.end as { side: 0 | 1 };
    expect(kept.world.s.alive).not.toContain(swallowed.sides[end.side]);
  });

  test('is told as what favoured the quarrel and how it finished', () => {
    const record: WarRecord = { id: 1, sides: [1, 2], names: ['Ur', 'Lagash'], hues: [0, 0], began: 10, cell: -1, taken: [0, 0], held: [0, 0], dead: [0, 0] };
    const told = (over: Partial<WarRecord>) => warsOf({ polities: [], warLog: [{ ...record, ...over }] })[0];
    expect(beginning(told({}))).toBeNull();
    expect(ending(told({ ended: 12 }))).toBe('');
    expect(beginning(told({ why: { by: 'quarrel', stronger: true, kin: true, shaky: true, martial: true, ruler: 'Ada' } }))).toEqual({
      text: 'Ur picked the quarrel.',
      favoured: ['Ur was the stronger where the two met', 'The people it wanted shared its culture', 'Lagash was unsteady at home', 'Ada of Ur was warlike'],
    });
    expect(beginning(told({ why: { by: 'quarrel' } }))!.favoured).toEqual(['Ur was nearly a match where the two met']);
    expect(beginning(told({ why: { by: 'quarrel', rivals: true, oversea: true, colony: true } }))!.favoured.slice(1)).toEqual([
      'Ur and Lagash were great powers, arming against each other',
      'Ur came with guns from over the ocean, against a people who had never met the like',
      'Ur was a colony, and wanted the whole country',
    ]);
    expect(breakLines({ year: 1900, why: 'vast' })[1]).toBe('It held more of mankind than one government could keep hold of.');
    expect(beginning(told({ why: { by: 'great' } }))!.text).toBe('Ur was drawn in against Lagash as one of the great powers.');
    expect(ending(told({ end: { how: 'worn', side: 1 } }))).toBe('It ended when Lagash, worn out, gave up.');
    expect(ending(told({ end: { how: 'swallowed', side: 0 } }))).toBe('It ended when Ur, worn out, gave up, and Lagash took all that was left of it.');
    expect(ending(told({ end: { how: 'broke', side: 1 } }))).toBe('It ended when Lagash broke apart.');
    expect(ending(told({ end: { how: 'you' } }))).toBe('It ended because you forced a peace.');
  });

  test('the user begins or ends is said to be theirs', () => {
    const engine = createEngine(earth, 'hearth', kept.save());
    const states = engine.snapshot().polities.filter((p) => p.government !== 'colony' && p.overlord === 0 && p.atWarWith.length === 0);
    const [a, b] = states.sort((x, y) => y.areaKm2 - x.areaKm2);
    expect(engine.act({ kind: 'war', cell: a.capital, other: b.capital }).ok).toBe(true);
    // Friends of either may join, and are written down after it.
    const mine = () => engine.world.s.warLog!.findLast((record) => record.sides[0] === a.id && record.sides[1] === b.id)!;
    expect(mine().why).toEqual({ by: 'you' });
    expect(engine.act({ kind: 'truce', cell: a.capital }).ok).toBe(true);
    expect(mine().end).toEqual({ how: 'you' });
  });
});

describe('a fallen state', () => {
  test('is kept with how it fell, and those that still stand with nothing of the kind', () => {
    const s = kept.world.s;
    const fallen = s.polities.filter((pol) => !s.alive.includes(pol.id));
    expect(fallen.length).toBeGreaterThan(5);
    for (const pol of fallen) {
      const told = kept.obituary(pol.id)!;
      expect(told.ended).toBe(pol.ended);
      expect(told.fall).toBeDefined();
      if (told.fall!.into) expect(told.fall!.name).toBeTruthy();
    }
    const standing = kept.obituary(s.alive[0])!;
    expect(standing.ended).toBeUndefined();
    expect(standing.fall).toBeUndefined();
    expect(kept.obituary(s.polities.length + 1)).toBeNull();
  });

  test('that broke apart first says why it did', () => {
    const engine = createEngine(earth, 'hearth', kept.save());
    const big = engine.snapshot().polities.filter((p) => p.government !== 'colony').sort((a, b) => b.areaKm2 - a.areaKm2);
    const one = big.find((state) => engine.preview({ kind: 'breakup', cell: state.capital }).reason === null)!;
    expect(engine.act({ kind: 'breakup', cell: one.capital }).ok).toBe(true);
    expect(engine.obituary(one.id)!.broke).toMatchObject({ why: 'you', year: engine.year });
    expect(engine.snapshot().polities.find((p) => p.id === one.id)!.affairs!.broke!.why).toBe('you');
    const [a, b] = big.filter((state) => state.id !== one.id).flatMap((x) => big.map((y) => [x, y] as const)).find(([x, y]) => engine.preview({ kind: 'merge', cell: x.capital, other: y.capital }).reason === null)!;
    expect(engine.act({ kind: 'merge', cell: a.capital, other: b.capital }).ok).toBe(true);
    expect(engine.obituary(b.id)!.fall).toEqual({ how: 'merged', into: a.id, name: a.name });
  });

  test('is told in plain words', () => {
    expect(fallLines(undefined, -500)).toEqual(['Nobody wrote down how it ended.']);
    expect(fallLines({ how: 'conquered', into: 2, name: 'Ur', war: { began: -510, started: false } }, -500)).toEqual([`Ur took the last of its land in ${formatYear(-500)}.`, `Ur had begun the war in ${formatYear(-510)}.`]);
    expect(fallLines({ how: 'swallowed', name: 'Ur', war: { began: -510, started: true } }, -500)[1]).toBe(`It was a war of its own making, begun in ${formatYear(-510)}.`);
    expect(fallLines({ how: 'merged', name: 'Ur' }, 1200)).toEqual([`You joined it to Ur in ${formatYear(1200)}.`]);
    expect(breakLines({ year: 1200, why: 'unrest', drags: ['distance', 'age'] })).toEqual([
      `It broke apart in ${formatYear(1200)}, and what was left round its capital kept the name.`,
      'It had grown too unsteady to hold together.',
      'Weighing on it then: provinces too far away to govern and an old ruling order.',
    ]);
    expect(breakLines({ year: 1200 })).toHaveLength(1);
  });
});

describe('sickness and hunger in a place', () => {
  const plague: Scourge = { kind: 'plague', year: 1200, lasts: 2, cell: 0, km: 50, dead: 0.12, outbreak: 3, name: 'the Ur Pox' };
  const famine: Scourge = { kind: 'famine', year: 1190, lasts: 3, cell: 0, km: 50, dead: 0.004, outbreak: -7 };

  test('are named with their toll', () => {
    expect(troubleLines(Strife.War | Strife.Plague, { year: 1201, scourges: [famine, plague] })).toEqual([
      { now: true, text: 'War in this country' },
      { now: true, text: 'The Ur Pox is here, and kills about 12% of the people.' },
      { now: false, text: `Famine in ${formatYear(1190)} took under 1% of the people here.` },
    ]);
    expect(troubleLines(0, { year: 1210, scourges: [{ ...plague, sent: true }] })).toEqual([{ now: false, text: `The Ur Pox came through in ${formatYear(1200)} and took about 12% of the people here. You sent it.` }]);
  });

  test('keep the map\'s bare word where nothing was written down', () => {
    expect(troubleLines(Strife.Plague | Strife.Famine, null)).toEqual([{ now: true, text: 'Plague and Famine in this country' }]);
    expect(troubleLines(0, { year: 1200 })).toEqual([]);
  });
});
