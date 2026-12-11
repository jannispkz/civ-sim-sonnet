/** How states stand to one another: alliances, tribute and rivalries, and what comes of them in war. */
import { beforeAll, describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { callAllies } from '../src/history/coalitions.ts';
import { Court, allied, bind, faithless, neighbours, pairKey, sovereign, submit, tieBetween } from '../src/history/diplomacy.ts';
import { createEngine, type Engine } from '../src/history/engine.ts';
import { fighting, kin, makePeace, startWar } from '../src/history/polity.ts';
import type { Polity, World } from '../src/history/world.ts';
import { Cause } from '../src/shared/world.ts';

const earth = readEarth();

/** One world at 1 CE, which each test takes a fresh copy of. */
let saved: Uint8Array;
let first: Engine;
const copy = (): Engine => createEngine(earth, 'hearth', saved);

beforeAll(() => {
  first = createEngine(earth, 'hearth');
  first.advanceTo(1);
  saved = first.save();
}, 120_000);

/** Three states: `a` and `b` share a border, and `c` is a neighbour of `a` or `b` with nothing yet to do with either. */
function three(w: World): [Polity, Polity, Polity] {
  const next = neighbours(w);
  const usable = (pol: Polity) => sovereign(pol) && pol.wars.length === 0;
  for (const id of w.s.alive) {
    const a = w.s.polities[id - 1];
    if (!usable(a)) continue;
    for (const other of next.get(id) ?? []) {
      const b = w.s.polities[other - 1];
      if (!usable(b) || kin(a, b) || tieBetween(w, a.id, b.id)) continue;
      for (const third of [...(next.get(a.id) ?? []), ...(next.get(b.id) ?? [])]) {
        const c = w.s.polities[third - 1];
        if (c !== a && c !== b && usable(c) && !kin(a, c) && !kin(b, c) && !tieBetween(w, a.id, c.id) && !tieBetween(w, b.id, c.id)) return [a, b, c];
      }
    }
  }
  throw new Error('no three states to be found');
}

describe('relations', () => {
  test('have grown into alliances, tribute and rivalries by 1 CE, each for a reason', () => {
    const ties = first.world.s.ties!;
    for (const kind of ['alliance', 'tribute', 'rivalry'] as const) expect(ties.filter((tie) => tie.kind === kind).length).toBeGreaterThan(0);
    for (const tie of ties) {
      expect(tie.why).toBeGreaterThan(0);
      expect(first.world.s.polities[tie.a - 1].ended).toBe(0);
      expect(first.world.s.polities[tie.b - 1].ended).toBe(0);
    }
    const pairs = new Set(ties.map((tie) => pairKey(tie.a, tie.b)));
    expect(pairs.size).toBe(ties.length);
  });

  test('count a broken word against the two, and nothing that was never written, in years before the common era', () => {
    const w = copy().world;
    const [a, b] = three(w);
    w.s.year = -3000;
    delete w.s.marriages;
    delete w.s.grudges;
    w.s.truces = {};
    const court = new Court(w);
    const before = court.standing(a, b);
    expect(before.why & (Cause.Marriage | Cause.Betrayal | Cause.OldWar)).toBe(0);
    faithless(w, a.id, b.id);
    const after = court.standing(a, b);
    expect(after.why & Cause.Betrayal).toBeTruthy();
    expect(after.score).toBeLessThan(before.score);
  });

  test('travel with a snapshot', () => {
    const shown = first.snapshot().ties!;
    expect(shown).toEqual(first.world.s.ties!);
    expect(shown[0]).not.toBe(first.world.s.ties![0]);
  });
});

describe('war among friends', () => {
  /** The first year in which a friend asked to help does come: whether one comes is a matter of chance. */
  function helped(): { w: World; a: Polity; b: Polity; c: Polity } {
    for (let tries = 0; tries < 20; tries++) {
      const w = copy().world;
      w.s.step += tries;
      const [a, b, c] = three(w);
      bind(w, 'alliance', b.id, c.id, Cause.Marriage);
      c.exhaustion = 0;
      const war = startWar(w, a, b, 0, false)!;
      const answer = callAllies(w, war, a, b);
      if (answer.defenders.includes(c)) return { w, a, b, c };
    }
    throw new Error('no ally ever came');
  }

  test('an ally of the state attacked joins it, and goes home when its war is over', () => {
    const { w, a, b, c } = helped();
    expect(fighting(c, a)).toBe(true);
    const main = w.s.wars.find((war) => war.a === a.id && war.b === b.id)!;
    const aid = w.s.wars.find((war) => war.a === c.id && war.b === a.id)!;
    expect(aid.aid).toBe(main.id);
    expect(w.s.warLog!.find((entry) => entry.id === aid.id)!.aid).toBe(main.id);
    expect(tieBetween(w, b.id, c.id)!.why & Cause.Comrades).toBeTruthy();
    makePeace(w, b);
    expect(fighting(c, a)).toBe(false);
    expect(fighting(a, b)).toBe(false);
  });

  test('turning on an ally breaks the alliance and is remembered', () => {
    const w = copy().world;
    const [a, b] = three(w);
    bind(w, 'alliance', a.id, b.id, Cause.Faith);
    expect(allied(w, a.id, b.id)).toBe(true);
    startWar(w, a, b, 0, false);
    expect(tieBetween(w, a.id, b.id)).toBeUndefined();
    expect(w.s.grudges![pairKey(a.id, b.id)]).toBeGreaterThan(w.s.year);
  });

  test('a tributary and its master have one tie, and the master only one such master', () => {
    const w = copy().world;
    const [a, b, c] = three(w);
    submit(w, a, b, Cause.Might);
    submit(w, a, c, Cause.Might);
    expect(w.s.ties!.filter((tie) => tie.kind === 'tribute' && tie.b === a.id).map((tie) => tie.a)).toEqual([c.id]);
  });

  test('the card warns before one ally is set on another, and says whose friends may come', () => {
    const engine = copy();
    const w = engine.world;
    const [a, b, c] = three(w);
    bind(w, 'alliance', a.id, b.id, Cause.Faith);
    bind(w, 'alliance', b.id, c.id, Cause.Faith);
    const at = (pol: Polity) => w.cellOfProvince(pol.capital);
    const notes = engine.preview({ kind: 'war', cell: at(a), other: at(b) }).notes.join(' ');
    expect(notes).toContain('are allies');
    expect(notes).toContain(c.name);
  });
});

describe('determinism', () => {
  test('a saved world goes on as the one never saved does, treaties and all', () => {
    const one = createEngine(earth, 'hearth');
    one.advanceTo(-1200);
    const two = createEngine(earth, 'hearth', one.save());
    one.advanceTo(-600);
    two.advanceTo(-600);
    expect(two.hash()).toBe(one.hash());
    expect(two.world.s.ties).toEqual(one.world.s.ties);
    expect(two.world.s.marriages).toEqual(one.world.s.marriages);
    expect(two.world.s.grudges).toEqual(one.world.s.grudges);
  }, 60_000);

  test('a world saved before states had friends loads and makes some', () => {
    const old = copy();
    delete old.world.s.ties;
    delete old.world.s.marriages;
    delete old.world.s.grudges;
    for (const war of old.world.s.wars) delete war.aid;
    const back = createEngine(earth, 'hearth', old.save());
    expect(back.snapshot().ties).toBeUndefined();
    back.advanceTo(300);
    expect(back.world.s.ties!.length).toBeGreaterThan(0);
  }, 60_000);
});
