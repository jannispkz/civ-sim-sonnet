/**
 * Gifts and meddling: teaching, sending someone great, and setting states against each other,
 * making peace, breaking them up and joining them. Each is refused with a reason when it cannot
 * be done, does something that can be counted when it can, and is the same history when done
 * again or replayed.
 */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, replayActs, type Engine } from '../src/history/engine.ts';
import { teachChain } from '../src/history/gifts.ts';
import { startWar } from '../src/history/polity.ts';
import { T, TECHS } from '../src/history/techs.ts';
import type { Polity, World } from '../src/history/world.ts';
import { TEACH_ARTS } from '../src/shared/acts.ts';
import { cellAt } from '../src/shared/grid.ts';
import type { Act } from '../src/shared/world.ts';

const earth = readEarth();
const NOWHERE = cellAt(-123, -49);

const base = createEngine(earth, 'hearth');
base.advanceTo(1200);
const saved = base.save();
const fresh = (): Engine => createEngine(earth, 'hearth', saved);

const w0 = base.world;
const states = (w: World): Polity[] => w.s.alive.map((id) => w.s.polities[id - 1]).filter((pol) => !pol.ended && pol.provinces > 0);
const capitalCell = (w: World, pol: Polity): number => w.cellOfProvince(pol.capital);
const owned = (w: World, pol: Polity): number => {
  let n = 0;
  for (let p = 0; p < w.geo.P; p++) if (w.owner[p] === pol.id) n++;
  return n;
};
/** The largest town, and the province it stands in. */
const town = base
  .snapshot()
  .cities.filter((c) => !c.ruined)
  .sort((a, b) => b.population - a.population)[0];
const townProvince = w0.geo.prov[w0.geo.landOf[town.cell]];
/** The largest state, and a state whose land meets it. */
const big = states(w0).sort((a, b) => b.provinces - a.provinces || a.id - b.id)[0];
function neighbourOf(w: World, pol: Polity): Polity {
  for (let p = 0; p < w.geo.P; p++) {
    if (w.owner[p] !== pol.id) continue;
    for (let e = w.geo.edgeStart[p]; e < w.geo.edgeStart[p + 1]; e++) {
      const other = w.owner[w.geo.edgeTo[e]];
      if (other && other !== pol.id && w.geo.edgeKind[e] <= 2 && !w.s.polities[other - 1].ended && w.s.polities[other - 1].government !== 'colony' && w.s.polities[other - 1].overlord !== pol.id && pol.overlord !== other) return w.s.polities[other - 1];
    }
  }
  throw new Error('no neighbour');
}
const next = neighbourOf(w0, big);
/** A copy of the world with the largest state and its neighbour at war, whether or not anyone happens to be fighting in 1200. */
const atWar = (): Engine => {
  const engine = fresh();
  startWar(engine.world, engine.world.s.polities[big.id - 1], engine.world.s.polities[next.id - 1], 0, false);
  return engine;
};
/** A state far from the largest that does not touch it. */
const far = states(w0).find((pol) => pol.id !== big.id && w0.km(pol.capital, big.capital) > 6000)!;
const small = states(w0).find((pol) => pol.provinces < 4)!;

describe('teach', () => {
  test('the list says what each art takes, and which the world has never had', () => {
    const options = fresh().teachable(town.cell);
    expect(options.length).toBeGreaterThan(5);
    for (const option of options) expect(w0.has(townProvince, T[option.tech])).toBe(false);
    // Never made comes before known elsewhere, and the arts under each are listed in order.
    const never = options.filter((o) => o.status === 'never');
    expect(never.length).toBeGreaterThan(0);
    for (const option of options) {
      const chain = teachChain(w0, townProvince, T[option.tech]).map((t) => TECHS[t].name);
      expect(option.also).toEqual(chain.slice(0, -1));
      if (chain.length > TEACH_ARTS && chain.every((name) => T[name] < T.robotics)) expect(option.reason).toContain(`at most ${TEACH_ARTS}`);
    }
    expect(fresh().teachable(NOWHERE)).toEqual([]);
  });

  test('refuses what cannot be taught, with a reason, and changes nothing', () => {
    const engine = fresh();
    const hash = engine.hash();
    const known = TECHS.find((tech) => w0.has(townProvince, tech.index))!.name;
    const long = TECHS.find((tech) => teachChain(w0, townProvince, tech.index).length > TEACH_ARTS && tech.index < T.robotics)!.name;
    const cases: [Act, string][] = [
      [{ kind: 'teach', cell: NOWHERE, tech: 'writing' }, 'not land'],
      [{ kind: 'teach', cell: town.cell, tech: known }, 'already know'],
      [{ kind: 'teach', cell: town.cell, tech: long }, `at most ${TEACH_ARTS}`],
      // The future cannot be handed to the year 1200, however short the chain.
      [{ kind: 'teach', cell: town.cell, tech: 'fusion' }, ''],
    ];
    for (const [act, words] of cases) {
      const result = engine.act(act);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.reason.length).toBeGreaterThan(10);
        expect(result.reason).toContain(words);
      }
      expect(engine.preview(act).reason).toBe(result.ok ? null : result.reason);
    }
    expect(engine.hash()).toBe(hash);
    expect(engine.world.s.acts).toBeUndefined();
  });

  test('teaches the art and what it rests on, in order, and the art then spreads', () => {
    const options = fresh().teachable(town.cell);
    const gift = options.find((o) => !o.reason && o.also.length >= 1)!;
    expect(gift).toBeDefined();
    const engine = fresh();
    const w = engine.world;
    const t = T[gift.tech];
    const knewBefore = (() => {
      let n = 0;
      for (let p = 0; p < w.geo.P; p++) if (w.has(p, t)) n++;
      return n;
    })();
    const preview = engine.preview({ kind: 'teach', cell: town.cell, tech: gift.tech });
    expect(preview.reason).toBeNull();
    const said = preview.notes.find((line) => line.startsWith('It also teaches: '))!;
    for (const name of gift.also) expect(said).toContain(name.replace(/-/g, ' '));
    const result = engine.act({ kind: 'teach', cell: town.cell, tech: gift.tech });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toContain('It also taught them:');
    for (const name of [...gift.also, gift.tech]) expect(w.has(townProvince, T[name])).toBe(true);
    expect(engine.events.find((e) => e.id === result.record.event)?.group).toBe('gifts');
    if (gift.status === 'never') expect(w.s.techFirst[t]).toBe(engine.year);
    engine.advanceTo(engine.year + 40);
    let knowNow = 0;
    for (let p = 0; p < w.geo.P; p++) if (w.has(p, t)) knowNow++;
    expect(knowNow).toBeGreaterThan(knewBefore + 1);
  }, 60_000);

  test('a first printing from your hand does not break the world at once, and tells more as generations pass', () => {
    // The world to set it beside has been touched too (a fate changes nothing here), so both are free of the calendar.
    const plain = fresh();
    expect(plain.act({ kind: 'fate', cell: town.cell, fate: 'good-health', person: { origin: town.cell, line: 1, generation: 1, member: 0 }, name: 'Ada', place: town.name }).ok).toBe(true);
    const gifted = fresh();
    expect(gifted.world.s.techFirst[T.printing]).toBeNull();
    const result = gifted.act({ kind: 'teach', cell: town.cell, tech: 'printing' });
    expect(result.ok).toBe(true);
    expect(gifted.world.s.printGift).toEqual({ year: 1200, over: 200 });
    plain.advanceTo(1225);
    gifted.advanceTo(1225);
    expect(Math.abs(gifted.stats().states / plain.stats().states - 1)).toBeLessThan(0.25);
    // Print founds states only where it has reached, and half of mankind is not reached before 1350, so it shows a lifetime or two later.
    plain.advanceTo(1450);
    gifted.advanceTo(1450);
    expect(gifted.stats().states).toBeGreaterThan(1.2 * plain.stats().states);
    expect(gifted.stats().states).toBeLessThan(2.2 * plain.stats().states);

    const again = fresh();
    replayActs(again, gifted.world.s.acts!);
    again.advanceTo(1450);
    expect(again.hash()).toBe(gifted.hash());
  }, 240_000);

  test('ocean navigation from your hand brings printing forward without a burst of new states', () => {
    // The seed, the year the art is given, the year compared, and whether the press comes sooner for it.
    const cases = [
      ['meridian', 1200, 1550, true],
      ['tide', 1200, 1400, true],
      ['hearth', 1360, 1420, false],
    ] as const;
    for (const [seed, given, until, sooner] of cases) {
      const start = createEngine(earth, seed);
      start.advanceTo(given);
      const bytes = start.save();
      const largest = start.snapshot().cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population);
      const plain = createEngine(earth, seed, bytes);
      expect(plain.act({ kind: 'fate', cell: largest[0].cell, fate: 'good-health', person: { origin: largest[0].cell, line: 1, generation: 1, member: 0 }, name: 'Ada', place: largest[0].name }).ok).toBe(true);
      const gifted = createEngine(earth, seed, bytes);
      const there = largest.find((c) => !gifted.preview({ kind: 'teach', cell: c.cell, tech: 'ocean-navigation' }).reason)!;
      expect(gifted.act({ kind: 'teach', cell: there.cell, tech: 'ocean-navigation' }).ok).toBe(true);
      expect(gifted.world.s.printGift).toBeUndefined();
      plain.advanceTo(given + 25);
      gifted.advanceTo(given + 25);
      expect(gifted.stats().states / plain.stats().states).toBeLessThan(1.25);
      // Saved and opened again on the way, it is the same history.
      const reopened = createEngine(earth, seed, gifted.save());
      plain.advanceTo(until);
      gifted.advanceTo(until);
      reopened.advanceTo(until);
      expect(reopened.hash()).toBe(gifted.hash());
      expect(gifted.stats().states).toBeLessThan(1.5 * plain.stats().states);
      const printed = gifted.world.s.techFirst[T.printing]!;
      if (sooner) {
        // The world made its press itself, but before it would have: its age comes slowly.
        expect(printed).toBeLessThan(plain.world.s.techFirst[T.printing]!);
        expect(gifted.world.s.printGift!.year).toBe(printed);
      } else {
        // Here the world would have had it in that very year without the gift: nothing is held back.
        expect(printed).toBe(plain.world.s.techFirst[T.printing]!);
        expect(gifted.world.s.printGift).toBeUndefined();
      }
    }
  }, 480_000);

  test('printing given just before the world would have it comes into its own sooner', () => {
    const engine = fresh();
    engine.advanceTo(1340);
    const largest = engine.snapshot().cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population);
    const there = largest.find((c) => !engine.preview({ kind: 'teach', cell: c.cell, tech: 'printing' }).reason)!;
    expect(engine.act({ kind: 'teach', cell: there.cell, tech: 'printing' }).ok).toBe(true);
    const over = engine.world.s.printGift!.over;
    expect(over).toBeGreaterThanOrEqual(50);
    expect(over).toBeLessThan(200);
  }, 120_000);
});

describe('send someone great', () => {
  test('refuses the sea and a conqueror with no state to lead', () => {
    const engine = fresh();
    for (const role of ['genius', 'conqueror', 'prophet'] as const) expect(engine.act({ kind: 'send', cell: NOWHERE, role }).ok).toBe(false);
    let stateless = -1;
    for (let p = 0; p < w0.geo.P && stateless < 0; p++) if (!w0.owner[p] && w0.pPop[p] > 100) stateless = w0.cellOfProvince(p);
    if (stateless >= 0) {
      const result = engine.act({ kind: 'send', cell: stateless, role: 'conqueror' });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toContain('state');
    }
    expect(engine.world.s.acts).toBeUndefined();
  });

  test('a genius is a notable of the place, thinks of what it is ready for, and is remembered for it', () => {
    const engine = fresh();
    const w = engine.world;
    const before = TECHS.filter((tech) => w.has(townProvince, tech.index)).length;
    const result = engine.act({ kind: 'send', cell: town.cell, role: 'genius' });
    expect(result.ok).toBe(true);
    const sent = w.s.sent![0];
    const person = w.s.notables[sent.id - 1];
    expect(person.role).toBe('inventor');
    expect(engine.place(person.cell).notables.map((n) => n.id)).toContain(person.id);
    expect(engine.events.find((e) => result.ok && e.id === result.record.event)?.text).toContain(person.name);
    engine.advanceTo(person.dies + 1);
    const after = TECHS.filter((tech) => w.has(townProvince, tech.index)).length;
    expect(sent.gave.length).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(before);
    const farewell = engine.events.find((e) => e.kind === 'person' && e.text.startsWith(`${person.name} of`) && e.text.includes('dies'));
    expect(farewell?.text).toContain(sent.gave[0]);
    // The chronicle and the person's panel date it alike.
    expect(Math.floor(farewell!.year)).toBe(engine.notable(person.id)!.died);
  }, 120_000);

  test('a conqueror takes the state, makes it stronger and marches', () => {
    const engine = fresh();
    const w = engine.world;
    const pol = w.s.polities[w.owner[townProvince] - 1];
    const result = engine.act({ kind: 'send', cell: town.cell, role: 'conqueror' });
    expect(result.ok).toBe(true);
    const sent = w.s.sent![0];
    const person = w.s.notables[sent.id - 1];
    expect(person.role).toBe('general');
    expect(pol.ruler).toBe(person.name);
    expect(pol.drive).toBeGreaterThan(1);
    expect(pol.wars.length).toBeGreaterThan(0);
    engine.advanceTo(person.dies + 1);
    expect(sent.wars).toBeGreaterThanOrEqual(2);
    expect(pol.drive).toBeUndefined();
    expect(engine.events.some((e) => e.kind === 'person' && e.text.startsWith(`${person.name} dies`) && e.text.includes('provinces'))).toBe(true);
  }, 120_000);

  test('a prophet founds or spreads a faith from the place, and it wins its neighbours', () => {
    const engine = fresh();
    const w = engine.world;
    const result = engine.act({ kind: 'send', cell: town.cell, role: 'prophet' });
    expect(result.ok).toBe(true);
    const sent = w.s.sent![0];
    const faith = sent.faith;
    expect(w.faith[townProvince]).toBe(faith);
    const held = () => {
      let n = 0;
      for (let p = 0; p < w.geo.P; p++) if (w.faith[p] === faith) n++;
      return n;
    };
    engine.advanceTo(engine.year + 20);
    expect(held()).toBeGreaterThan(3);
    engine.advanceTo(w.s.notables[sent.id - 1].dies + 1);
    expect(sent.told).toBe(true);
  }, 120_000);
});

describe('meddling', () => {
  test('starting a war: refused for one state twice, a state already at war with the other, and no state', () => {
    const engine = atWar();
    const w = engine.world;
    const hash = engine.hash();
    const twice = engine.act({ kind: 'war', cell: capitalCell(w, big), other: capitalCell(w, big) });
    expect(twice.ok).toBe(false);
    if (!twice.ok) expect(twice.reason).toContain('twice');
    expect(engine.act({ kind: 'war', cell: NOWHERE, other: capitalCell(w, big) }).ok).toBe(false);
    const fighting = states(w).find((pol) => pol.wars.length > 0)!;
    const foe = w.s.polities[fighting.wars[0] - 1];
    const again = engine.act({ kind: 'war', cell: capitalCell(w, fighting), other: capitalCell(w, foe) });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.reason).toContain('already at war');
    expect(engine.hash()).toBe(hash);
  });

  test('starting a war puts the two at war, and the preview names both with their sizes', () => {
    const engine = fresh();
    const w = engine.world;
    const act: Act = { kind: 'war', cell: capitalCell(w, big), other: capitalCell(w, next) };
    const preview = engine.preview(act);
    expect(preview.reason).toBeNull();
    expect(preview.states.map((s) => s.name)).toEqual([big.name, next.name]);
    expect(preview.states[0].provinces).toBe(owned(w, big));
    const wars = w.s.wars.length;
    const result = engine.act(act);
    expect(result.ok).toBe(true);
    // Friends of either may come, each in a war of its own that hangs on this one.
    const mine = w.s.wars.find((war) => war.a === big.id && war.b === next.id)!;
    expect(w.s.wars.filter((war) => war !== mine && war.aid !== mine.id).length).toBe(wars);
    expect(w.s.polities[big.id - 1].wars).toContain(next.id);
    expect(w.s.polities[next.id - 1].wars).toContain(big.id);
    expect(engine.events.find((e) => result.ok && e.id === result.record.event)?.group).toBe('meddling');
  });

  test('a truce ends every war and rests the state, and is refused at peace', () => {
    const engine = atWar();
    const w = engine.world;
    const calm = states(w).find((pol) => pol.wars.length === 0)!;
    const refused = engine.act({ kind: 'truce', cell: capitalCell(w, calm) });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toContain('at peace');
    const fighting = states(w).sort((a, b) => b.wars.length - a.wars.length)[0];
    fighting.exhaustion = 0.6;
    const foes = fighting.wars.slice();
    expect(foes.length).toBeGreaterThan(0);
    const result = engine.act({ kind: 'truce', cell: capitalCell(w, fighting) });
    expect(result.ok).toBe(true);
    expect(fighting.wars).toEqual([]);
    expect(fighting.exhaustion).toBe(0);
    expect(w.s.wars.some((war) => war.a === fighting.id || war.b === fighting.id)).toBe(false);
    for (const id of foes) expect(w.s.truces[fighting.id < id ? `${fighting.id}:${id}` : `${id}:${fighting.id}`]).toBeGreaterThan(engine.year);
  });

  test('breaking up an empire leaves successors, and is refused under four provinces', () => {
    const engine = fresh();
    const w = engine.world;
    const refused = engine.act({ kind: 'breakup', cell: capitalCell(w, small) });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.reason).toContain('at least 4');
    const before = owned(w, big);
    const alive = w.s.alive.length;
    const result = engine.act({ kind: 'breakup', cell: capitalCell(w, big) });
    expect(result.ok).toBe(true);
    const after = owned(w, w.s.polities[big.id - 1]);
    expect(after).toBeLessThan(before);
    expect(w.s.alive.length).toBeGreaterThan(alive);
    if (result.ok) expect(result.summary).toContain('rise from it');
  });

  test('merging joins a neighbour whole, and is refused for states that do not touch', () => {
    const engine = fresh();
    const w = engine.world;
    const apart = engine.act({ kind: 'merge', cell: capitalCell(w, big), other: capitalCell(w, far) });
    expect(apart.ok).toBe(false);
    if (!apart.ok) expect(apart.reason).toContain('do not touch');
    expect(engine.act({ kind: 'merge', cell: capitalCell(w, big), other: capitalCell(w, big) }).ok).toBe(false);
    const a = owned(w, big);
    const b = owned(w, next);
    const result = engine.act({ kind: 'merge', cell: capitalCell(w, big), other: capitalCell(w, next) });
    expect(result.ok).toBe(true);
    expect(owned(w, w.s.polities[big.id - 1])).toBe(a + b);
    expect(w.s.polities[next.id - 1].ended).toBeGreaterThan(0);
    // An ended state is nobody's land to aim at any more.
    expect(engine.act({ kind: 'merge', cell: capitalCell(w, big), other: capitalCell(w, next) }).ok).toBe(false);
  });
});

describe('the same acts are the same history', () => {
  const plan = (w: World): [number, Act | ((now: World) => Act)][] => [
    [0, { kind: 'teach', cell: town.cell, tech: fresh().teachable(town.cell).find((o) => !o.reason)!.tech }],
    [0, { kind: 'send', cell: town.cell, role: 'genius' }],
    [3, { kind: 'send', cell: town.cell, role: 'prophet' }],
    [6, { kind: 'war', cell: capitalCell(w, big), other: capitalCell(w, next) }],
    [6.5, { kind: 'truce', cell: capitalCell(w, big) }],
    [12, { kind: 'send', cell: capitalCell(w, next), role: 'conqueror' }],
    // With whoever borders the largest state by then: the wars may have moved the line.
    [15, (now) => ({ kind: 'merge', cell: capitalCell(now, now.s.polities[big.id - 1]), other: capitalCell(now, neighbourOf(now, now.s.polities[big.id - 1])) })],
    [18, { kind: 'breakup', cell: capitalCell(w, big) }],
  ];
  const refusals: string[] = [];
  const live = (): Engine => {
    const engine = fresh();
    const start = engine.year;
    for (const [after, act] of plan(w0)) {
      engine.advanceTo(start + after);
      engine.snapshot();
      engine.place(engine.somewhere(after));
      // A later act may find its target changed by what came before; then it is simply not done.
      const doing = typeof act === 'function' ? act(engine.world) : act;
      const result = engine.act(doing);
      if (!result.ok) refusals.push(`${doing.kind}: ${result.reason}`);
    }
    engine.advanceTo(start + 40);
    return engine;
  };

  test('twice from the same seed, and replayed on a fresh engine, it hashes the same', () => {
    const a = live();
    const b = live();
    const acts = a.world.s.acts!;
    expect(acts.length).toBeGreaterThanOrEqual(6);
    expect(refusals).toEqual([]);
    expect(new Set(acts.map((r) => r.act.kind)).size).toBe(6);
    expect(b.hash()).toBe(a.hash());
    const again = fresh();
    replayActs(again, acts);
    again.advanceTo(a.year);
    expect(again.hash()).toBe(a.hash());
    expect(again.world.s.sent).toEqual(a.world.s.sent);
    const saved = createEngine(earth, 'hearth', a.save());
    saved.advanceTo(a.year + 10);
    a.advanceTo(a.year + 10);
    expect(saved.hash()).toBe(a.hash());
  }, 240_000);

  test('works in a world where anything can happen', () => {
    const wild = createEngine(earth, 'wild-gifts', undefined, 'wild');
    wild.advanceTo(-1000);
    const top = wild
      .snapshot()
      .cities.filter((c) => !c.ruined)
      .sort((x, y) => y.population - x.population)[0];
    const option = wild.teachable(top.cell).find((o) => !o.reason)!;
    expect(wild.act({ kind: 'teach', cell: top.cell, tech: option.tech }).ok).toBe(true);
    expect(wild.act({ kind: 'send', cell: top.cell, role: 'prophet' }).ok).toBe(true);
    expect(wild.mode).toBe('wild');
    wild.advanceTo(-950);
    expect(wild.world.s.sent![0].told).toBe(true);

    // An art the whole world forgot is offered as a lost art, and handed back as one.
    const w = wild.world;
    const p = w.geo.prov[w.geo.landOf[top.cell]];
    const t = TECHS.find((tech) => tech.needs.length > 0 && w.has(p, tech.index) && w.s.techFirst[tech.index] !== null && TECHS.every((other) => !other.needs.includes(tech.index) || !w.has(p, other.index)))!.index;
    for (let q = 0; q < w.geo.P; q++) if (w.has(q, t)) t < 32 ? (w.techLo[q] &= ~(1 << t)) : (w.techHi[q] &= ~(1 << (t - 32)));
    w.s.wild!.lost[t] = w.s.year;
    const lost = wild.teachable(top.cell).find((o) => o.tech === TECHS[t].name)!;
    expect(lost.status).toBe('lost');
    const back = wild.act({ kind: 'teach', cell: top.cell, tech: TECHS[t].name });
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.summary).toContain('The world had forgotten');
    expect(w.s.wild!.lost[t]).toBe(0);
    expect(w.has(p, t)).toBe(true);
  }, 120_000);
});
