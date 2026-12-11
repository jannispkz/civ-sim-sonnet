/**
 * Why things happen: what the engine says of its states and wars is what it really goes by, and
 * writing it down changes nothing.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { drift, pullLines, rulerTraits, steadiness } from '../src/app/affairs.ts';
import { beginning, ending, warsOf } from '../src/app/wars.ts';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { affairs, leanings } from '../src/history/polity.ts';
import { PULLS, type StateAffairs, type WarRecord } from '../src/shared/world.ts';

const earth = readEarth();

/** Everything the history writes down only to be looked at. */
function erase(engine: Engine): void {
  for (const pol of engine.world.s.polities) delete pol.jolts;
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
  kept.advanceTo(-2000);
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
      expect(record.why?.by).toBe('quarrel');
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
    const mine = () => engine.world.s.warLog!.at(-1)!;
    expect(mine().why).toEqual({ by: 'you' });
    expect(engine.act({ kind: 'truce', cell: a.capital }).ok).toBe(true);
    expect(mine().end).toEqual({ how: 'you' });
  });
});
