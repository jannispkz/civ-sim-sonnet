/**
 * Fate: a blessing or a curse on one person. The street derives a life from the identity and the
 * acts of the world, so the same identity with the same acts is always the same life, and without
 * the act it is the original one. A notable's fate goes through the engine itself.
 */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, replayActs } from '../src/history/engine.ts';
import { addNotable, mourn } from '../src/history/people.ts';
import { EARLY_DEATH_SOONEST, EARLY_DEATH_WITHIN, EXTRA_CHILDREN, LONG_LIFE_JITTER, LONG_LIFE_YEARS } from '../src/shared/acts.ts';
import { formatYear } from '../src/shared/time.ts';
import type { Act, ActRecord, FateKind, PlaceContext } from '../src/shared/world.ts';
import { illYear } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { Families, type Life } from '../src/street/lives.ts';
import { StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth();
const place = examplePlace(1);
const culture = place.culture;
const NOW = place.year;

type FateAct = Extract<Act, { kind: 'fate' }>;
const fateAct = (p: Life, fate: FateKind, extra: Partial<FateAct> = {}): FateAct => ({
  kind: 'fate',
  cell: p.adultCell,
  person: { origin: p.origin, line: p.line, generation: p.generation, member: p.member },
  fate,
  name: p.name,
  place: 'Ubari',
  ...extra,
});
const record = (p: Life, fate: FateKind, year: number, order = 0): ActRecord => ({ act: fateAct(p, fate), year, step: 100 + order, title: '', result: '', event: order + 1 });
const under = (acts: ActRecord[]) => {
  const f = new Families(place.seed, earth);
  f.use(acts);
  return f;
};
const children = (f: Families, p: Life, year: number) => f.kin(p, culture, year).filter((k) => k.relation === 'Son' || k.relation === 'Daughter').map((k) => k.person);

const plain = new Families(place.seed, earth);
const people = plain.residents(place, 600);
/** A young adult of a household of their own, years from death. */
const adult = people.find((p) => p.member === 0 && NOW - p.born > 25 && NOW - p.born < 32 && p.death! > NOW + 15)!;
/** Someone still a child, who will marry and have children later. */
const young = people.find((p) => p.member === 0 && NOW - p.born > 8 && NOW - p.born < 14 && p.death! > p.marriage + 20)!;
/** A side child, with no household of their own. */
const side = people.find((p) => p.member >= 2 && p.death! > NOW + 10)!;

describe('a fate in the street', () => {
  test('the people the tests need are there', () => {
    expect(adult).toBeDefined();
    expect(young).toBeDefined();
    expect(side).toBeDefined();
  });

  test('a long life puts death about 25 years later, and the past stays', () => {
    const before = plain.make(adult, culture);
    const after = under([record(adult, 'long-life', NOW)]).make(adult, culture);
    const added = after.death! - before.death!;
    expect(added).toBeGreaterThanOrEqual(LONG_LIFE_YEARS - LONG_LIFE_JITTER);
    expect(added).toBeLessThanOrEqual(LONG_LIFE_YEARS + LONG_LIFE_JITTER);
    expect(after.born).toBe(before.born);
    expect(after.marriage).toBe(before.marriage);
    expect(after.name).toBe(before.name);
    expect(after.fates).toEqual([{ fate: 'long-life', year: NOW }]);
    // Without the act it is the life it always was.
    expect(new Families(place.seed, earth).make(adult, culture)).toEqual(before);
  });

  test('an early death comes soon, at a time the dice choose', () => {
    const before = plain.make(adult, culture);
    const after = under([record(adult, 'early-death', NOW)]).make(adult, culture);
    expect(after.death!).toBeGreaterThanOrEqual(NOW + EARLY_DEATH_SOONEST);
    expect(after.death!).toBeLessThanOrEqual(NOW + EARLY_DEATH_SOONEST + EARLY_DEATH_WITHIN);
    expect(after.death!).toBeLessThan(before.death!);
    // No child is born to them after they die.
    for (const child of children(under([record(adult, 'early-death', NOW)]), after, NOW + 50)) expect(child.born).toBeLessThan(after.death!);
  });

  test('many children: three more than the household would have had, born after the act', () => {
    const f = under([record(young, 'many-children', NOW)]);
    const before = children(plain, plain.make(young, culture), NOW + 60);
    const after = children(f, f.make(young, culture), NOW + 60);
    expect(after.length).toBe(before.length + EXTRA_CHILDREN);
    // The children they would have had are all still there, the same people.
    for (const child of before) expect(after.find((c) => c.id === child.id)).toEqual(child);
    const extra = after.filter((c) => !before.some((b) => b.id === c.id));
    for (const child of extra) expect(child.born).toBeGreaterThan(Math.max(NOW, young.marriage));
  });

  test('no children: none born after the act, and those already born stay', () => {
    // Laid in the middle of the years they have children.
    const all = children(plain, plain.make(young, culture), NOW + 60).sort((a, b) => a.born - b.born);
    expect(all.length).toBeGreaterThanOrEqual(2);
    const year = (all[0].born + all[all.length - 1].born) / 2;
    const f = under([record(young, 'no-children', year)]);
    const after = children(f, f.make(young, culture), NOW + 60);
    expect(after.length).toBeGreaterThan(0);
    expect(after.length).toBeLessThan(all.length);
    expect(after).toEqual(all.filter((c) => c.born <= year));
    // The children kept from being born are not in the street either.
    for (const missing of all.filter((c) => c.born > year)) expect(f.exists(missing)).toBe(false);
  });

  test('good health and a sickly life change the years after, not before', () => {
    const p = plain.make(adult, culture);
    const sick = under([record(adult, 'sickness', NOW)]).make(adult, culture);
    const well = under([record(adult, 'good-health', NOW)]).make(adult, culture);
    const span = (q: Life, from: number, to: number) => {
      let n = 0;
      for (let y = Math.floor(from); y < to; y++) n += Number(illYear(q, y));
      return n;
    };
    const end = p.death!;
    // Before the act every year is as it was.
    for (let y = Math.floor(p.born); y <= NOW; y++) {
      expect(illYear(sick, y)).toBe(illYear(p, y));
      expect(illYear(well, y)).toBe(illYear(p, y));
    }
    expect(span(well, NOW + 1, end)).toBe(0);
    expect(span(sick, NOW + 1, end)).toBeGreaterThan(span(p, NOW + 1, end) + 3);
  });

  test('a later blessing takes the place of the earlier one', () => {
    const before = plain.make(young, culture);
    const both = under([record(young, 'long-life', NOW, 0), record(young, 'good-health', NOW + 5, 1)]).make(young, culture);
    // The long life was lifted while they still had years of their own, so death is as it was.
    expect(both.death).toBe(before.death);
    expect(both.fates?.map((m) => m.fate)).toEqual(['long-life', 'good-health']);
    // A blessing and a curse are carried side by side.
    const mixed = under([record(young, 'long-life', NOW, 0), record(young, 'sickness', NOW + 1, 1)]).make(young, culture);
    expect(mixed.death! - before.death!).toBeGreaterThan(LONG_LIFE_YEARS - LONG_LIFE_JITTER - 0.01);
  });

  test('a fate on someone already dead, or not yet born, takes no hold', () => {
    const dead = people.find((p) => p.death! < NOW)!;
    if (dead) expect(under([record(dead, 'long-life', NOW)]).make(dead, culture)).toEqual(plain.make(dead, culture));
    const later = { ...young, generation: young.generation + 3 };
    expect(under([record(later as Life, 'early-death', NOW)]).make(later, culture)).toEqual(plain.make(later, culture));
  });

  test('the same identity and the same acts are always the same life', () => {
    const acts = [record(adult, 'long-life', NOW, 0), record(young, 'many-children', NOW, 1), record(side, 'early-death', NOW + 1, 2)];
    const a = under(acts), b = under(acts);
    for (const p of [adult, young, side]) {
      expect(a.make(p, culture)).toEqual(b.make(p, culture));
      expect(a.kin(p, culture, NOW + 60)).toEqual(b.kin(p, culture, NOW + 60));
    }
    // Asking in another order changes nothing.
    const c = under(acts);
    const kin = c.kin(young, culture, NOW + 60);
    expect(c.make(side, culture)).toEqual(a.make(side, culture));
    expect(kin).toEqual(a.kin(young, culture, NOW + 60));
    // A street of the same place under the same acts has the same people.
    expect(under(acts).residents(place, 300)).toEqual(under(acts).residents(place, 300));
  });
});

describe('the register and fates', () => {
  const at = (year: number): PlaceContext => ({ ...place, year });

  test('a followed life is brought into line with the acts, and back without them', () => {
    const book = new StreetRegister(place.seed);
    const first = new Stage(place, earth, book, adult.id, { acts: [] });
    expect(first.selected?.id).toBe(adult.id);
    const original = first.selected!.death;
    const acts = [record(adult, 'long-life', NOW)];
    new Stage(at(NOW + 0.5), earth, book, adult.id, { acts });
    const blessed = book.get(adult.id)!;
    expect(blessed.death! - original!).toBeGreaterThan(LONG_LIFE_YEARS - LONG_LIFE_JITTER - 0.01);
    expect(blessed.fates).toEqual([{ fate: 'long-life', year: NOW }]);
    // Saved and read back, the life and its fate are as they were.
    const again = new StreetRegister(place.seed, book.serialize());
    expect(again.get(adult.id)).toEqual(blessed);
    expect(JSON.parse(book.serialize()).version).toBe(2);
    // A world branched from before the act has the original life.
    new Stage(at(NOW + 0.5), earth, again, adult.id, { acts: [] });
    expect(again.get(adult.id)!.death).toBe(original);
    expect(again.get(adult.id)!.fates).toBeUndefined();
  });

  test('an early death shows in the followed list once it comes', () => {
    const book = new StreetRegister(place.seed);
    new Stage(place, earth, book, adult.id, { acts: [] });
    new Stage(at(NOW + 0.1), earth, book, adult.id, { acts: [record(adult, 'early-death', NOW)] });
    const death = book.get(adult.id)!.death!;
    expect(death).toBeLessThan(NOW + EARLY_DEATH_SOONEST + EARLY_DEATH_WITHIN + 0.01);
    book.asOf(NOW + 6);
    expect(book.followed()[0].died).toBe(death);
  });

  test('registers saved before fates existed still load', () => {
    const book = new StreetRegister(place.seed);
    new Stage(place, earth, book, adult.id, { acts: [] });
    const stage2 = new Stage(examplePlace(2), earth, book, undefined, { acts: [] });
    const notable = stage2.walkers.find((w) => w.p.notable);
    if (notable) stage2.select(notable.p);
    const v2 = JSON.parse(book.serialize());
    // Version 1: the same rows without the fates column, and nobody has one.
    const v1 = JSON.stringify({ ...v2, version: 1, people: v2.people.map((row: unknown[]) => row.slice(0, 14).concat(row[14] ? [row[14]] : [])) });
    const old = new StreetRegister(place.seed, v1);
    expect(old.followed()).toEqual(book.followed());
    expect(old.get(adult.id)).toEqual(book.get(adult.id));
    if (notable) expect(old.get(notable.p.id)?.notable).toEqual(notable.p.notable);
    // And once the world's acts are known, the life follows them.
    new Stage(at(NOW + 0.5), earth, old, adult.id, { acts: [record(adult, 'early-death', NOW)] });
    expect(old.get(adult.id)!.death!).toBeLessThan(NOW + EARLY_DEATH_SOONEST + EARLY_DEATH_WITHIN + 0.01);
    expect(JSON.parse(old.serialize()).version).toBe(2);
  });
});

describe('a fate as an act of the history', () => {
  const base = createEngine(earth, 'hearth');
  base.advanceTo(-1500);
  const saved = base.save();
  const fresh = () => createEngine(earth, 'hearth', saved);
  const living = (e: ReturnType<typeof fresh>) => e.world.s.living.map((id) => e.world.s.notables[id - 1]).filter((n) => n.dies > e.world.s.year + 12);
  const ordinary = fateAct(adult, 'long-life');
  const onNotable = (e: ReturnType<typeof fresh>, fate: FateKind, n = living(e)[0]): FateAct => ({
    kind: 'fate',
    cell: n.cell,
    person: { origin: n.cell, line: 0x40000000, generation: 0, member: Number(n.female) },
    fate,
    name: n.name,
    place: '',
    notable: n.id,
  });

  test('an ordinary person: the engine writes it down and changes nothing else', () => {
    const e = fresh();
    const people = Float64Array.from(e.world.pPop);
    const result = e.act(ordinary);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dead).toBe(0);
    expect(Float64Array.from(e.world.pPop)).toEqual(people);
    const event = e.events.find((x) => x.id === result.record.event)!;
    // Nobody died, and a fate does not say so.
    expect(event.text).toBe(`You blessed ${adult.name} of Ubari with a long life. Death comes about 25 years later than it was going to. From now on nothing steers this world back towards the calendar of real history.`);
    expect(event.act).toBe(true);
    expect(event.group).toBe('fate');
    expect(e.snapshot().acts?.[0].act).toEqual(ordinary);
  });

  test('refusals', () => {
    const e = fresh();
    const refused = (act: Act) => {
      const r = e.act(act);
      return r.ok ? null : r.reason;
    };
    expect(refused({ ...ordinary, person: { ...ordinary.person, line: 1.5 } })).toBe('That is not a person.');
    expect(refused({ ...ordinary, name: ' ' })).toBe('That person has no name.');
    expect(refused({ ...ordinary, fate: 'wealth' as FateKind })).toBe('There is no such fate.');
    expect(refused({ ...fateAct(side, 'many-children') })).toContain('no household of their own');
    expect(refused(onNotable(e, 'no-children'))).toContain('History keeps no household');
    expect(refused({ ...onNotable(e, 'long-life'), name: 'Somebody Else' })).toBe('That is not who they are.');
    expect(e.world.s.acts).toBeUndefined();
    // The same fate twice is refused; another of the same side takes its place.
    expect(refused(ordinary)).toBeNull();
    expect(refused(ordinary)).toBe(`${adult.name} is already blessed with a long life.`);
    expect(refused({ ...ordinary, fate: 'good-health' })).toBeNull();
    expect(refused({ ...ordinary, fate: 'sickness' })).toBeNull();
    expect(refused({ ...ordinary, fate: 'long-life' })).toBeNull();
    expect(e.world.s.acts?.length).toBe(4);
  });

  test("a notable's fate goes through the engine: a long life and an early death", () => {
    const e = fresh();
    const [one, two] = living(e);
    const was = one.dies;
    expect(e.act(onNotable(e, 'long-life', one)).ok).toBe(true);
    expect(one.dies - was).toBeGreaterThanOrEqual(LONG_LIFE_YEARS - LONG_LIFE_JITTER - 0.01);
    const year = e.world.s.year;
    const cursed = e.act(onNotable(e, 'early-death', two));
    expect(cursed.ok).toBe(true);
    expect(two.dies).toBeLessThanOrEqual(year + EARLY_DEATH_SOONEST + EARLY_DEATH_WITHIN);
    e.advanceTo(year + 6);
    // Years before the common era are negative: -1 alone means alive.
    expect(two.died).not.toBe(-1);
    expect(two.died).toBeGreaterThanOrEqual(Math.floor(year));
    expect(two.died).toBeLessThanOrEqual(year + EARLY_DEATH_SOONEST + EARLY_DEATH_WITHIN);
    const told = e.events.find((x) => x.text === `${two.name} dies, as you willed.`)!;
    // The chronicle and the person's panel date it alike.
    expect(Math.floor(told.year)).toBe(two.died);
    expect(e.notable(two.id)?.died).toBe(two.died);
    expect(one.died).toBe(-1);
    // The dead are past blessing.
    const late = e.act({ ...onNotable(e, 'long-life', one), notable: two.id, name: two.name });
    expect(late.ok ? null : late.reason).toBe(`${two.name} is dead.`);
  });

  test('a world with fates replays to the same history', () => {
    const run = () => {
      const e = fresh();
      const [one, two] = living(e);
      e.act(ordinary);
      e.act(onNotable(e, 'early-death', two));
      e.advanceTo(-1497);
      e.act(onNotable(e, 'long-life', one));
      e.advanceTo(-1490);
      return e;
    };
    const a = run(), b = run();
    expect(a.hash()).toBe(b.hash());
    const c = fresh();
    replayActs(c, a.world.s.acts!);
    c.advanceTo(-1490);
    expect(c.hash()).toBe(a.hash());
    expect(c.world.s.notables.map((n) => n.died)).toEqual(a.world.s.notables.map((n) => n.died));
    // Without the acts it is another history.
    const d = fresh();
    d.advanceTo(-1490);
    expect(d.hash()).not.toBe(a.hash());
  }, 120_000);
});

describe('a notable who died in 2 BCE', () => {
  // -1 is both a year and the mark of the living.
  const buried = () => {
    const engine = createEngine(earth, 'two-bce');
    const w = engine.world;
    w.s.year = -57;
    const n = addNotable(w, { name: 'Yagui', female: false, role: 'ruler', age: 0, cell: adult.adultCell, polity: 0, deed: 'ruled' });
    n.dies = -1;
    w.s.year = 0;
    mourn(w);
    return { engine, n };
  };
  const act = (id: number): Act => fateAct(adult, 'long-life', { name: 'Yagui', place: '', notable: id });

  test('is dead to the page, and no fate can be laid on them', () => {
    const { engine, n } = buried();
    expect(engine.notable(n.id)!.died).not.toBe(-1);
    expect(formatYear(engine.notable(n.id)!.died)).toBe('2 BCE');
    expect(engine.act(act(n.id))).toEqual({ ok: false, reason: 'Yagui is dead.' });
  });

  test('is dead too in a world an older engine saved', () => {
    const { engine, n } = buried();
    // As it was written then.
    n.died = -1;
    const again = createEngine(earth, 'two-bce', engine.save());
    expect(formatYear(again.notable(n.id)!.died)).toBe('2 BCE');
    expect(again.hash()).toBe(engine.hash());
  });
});
