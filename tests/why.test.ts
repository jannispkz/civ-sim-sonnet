/**
 * Why things happen: what the engine says of its states and wars is what it really goes by, and
 * writing it down changes nothing.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { drift, pullLines, rulerTraits, steadiness } from '../src/app/affairs.ts';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { affairs, leanings } from '../src/history/polity.ts';
import { PULLS, type StateAffairs } from '../src/shared/world.ts';

const earth = readEarth();

/** Everything the history writes down only to be looked at. */
function erase(engine: Engine): void {
  for (const pol of engine.world.s.polities) delete pol.jolts;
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
