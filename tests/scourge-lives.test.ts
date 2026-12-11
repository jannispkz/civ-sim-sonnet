/**
 * Plague and famine as lives meet them: who falls ill, who dies, who leaves, what is told of it, and
 * that it stays once reckoned.
 */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { distanceKm } from '../src/shared/grid.ts';
import type { Scourges } from '../src/shared/scourge.ts';
import type { ActRecord, PlaceContext } from '../src/shared/world.ts';
import { planDay, resident } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { deadAt, Families, type Life, livesAt } from '../src/street/lives.ts';
import { conditions, Ground } from '../src/street/place.ts';
import { alignRegister, StreetRegister } from '../src/street/register.ts';
import { Sickness } from '../src/street/sickness.ts';
import { diedOf } from '../src/street/strikes.ts';
import { momentsOf, tell } from '../src/street/tidings.ts';

const earth = readEarth();
const place = examplePlace(1);
const culture = place.culture;
const NOW = place.year;
const YEAR = NOW + 5;

/** One province struck: the year, the share it kills, the outbreak (below nought for hunger), and where. */
type Blow = [year: number, dead: number, outbreak: number, cell?: number, km?: number];
const record = (...blows: Blow[]): Scourges => ({
  strikes: blows.flatMap(([year, dead, outbreak, cell = place.cell, km = 40]) => [year, cell, km, dead, outbreak]),
  names: Object.fromEntries(blows.filter(([, , o]) => o >= 0).map(([, , o]) => [o, o === 7 ? 'the Ur Pox' : 'the Grey Death'])),
  sent: [],
});
const families = (scourges?: Scourges, year = YEAR + 10, acts?: ActRecord[]) => {
  const f = new Families(place.seed, earth);
  f.use(acts);
  f.recall([], acts, [], { year, scourges });
  return f;
};
const plain = families();
const there = plain.residents(place, 2000).filter((p) => !p.notable && p.born < YEAR && !deadAt(p, YEAR + 3) && livesAt(p, YEAR) === place.cell);
const under = (f: Families) => there.map((was) => ({ was, now: f.make(was, culture) }));
const share = (some: unknown[]) => some.length / there.length;
const struck = (f: Families, how: 'plague' | 'famine') => under(f).filter(({ now }) => now.struck === how);

describe('the dead of plague and famine', () => {
  // Too mild for anyone to leave over, so that everyone is where the record has them.
  const mild = families(record([YEAR, 0.1, 7]));
  const dead = struck(mild, 'plague');

  test('die at about the share on record, and not all on the first day', () => {
    expect(there.length).toBeGreaterThan(300);
    expect(share(dead)).toBeGreaterThan(0.07);
    expect(share(dead)).toBeLessThan(0.14);
    for (const { was, now } of dead) {
      expect(now.death!).toBeGreaterThan(YEAR);
      expect(now.death!).toBeLessThan(YEAR + 2);
      expect(now.death!).toBeLessThan(was.death!);
      expect(diedOf(now)).toBe('of the Ur Pox');
      expect(now.bouts!.at(-1)).toMatchObject({ name: 'the Ur Pox', until: now.death });
      expect(now.bouts!.at(-1)!.from).toBeLessThan(now.death!);
    }
    expect(dead.some(({ now }) => now.death! < YEAR + 1)).toBe(true);
    expect(dead.some(({ now }) => now.death! > YEAR + 1)).toBe(true);
    for (const { was, now } of under(mild)) if (!now.struck) expect(now.death).toBe(was.death);
  });

  test('the very young and the old go more readily than those between', () => {
    const everyone = plain.residents({ ...place, year: YEAR, notables: [] }, 4000).filter((p) => livesAt(p, YEAR) === place.cell);
    const f = families(record([YEAR, 0.1, 7]));
    const toll = (from: number, to: number) => {
      const of = everyone.filter((p) => YEAR - p.born >= from && YEAR - p.born < to);
      expect(of.length).toBeGreaterThan(50);
      return of.filter((p) => f.make(p, culture).struck).length / of.length;
    };
    expect(toll(0, 5)).toBeGreaterThan(toll(15, 50));
    expect(toll(55, 110)).toBeGreaterThan(toll(15, 50));
  });

  test('hunger takes them too, and nobody lies ill of it', () => {
    const lost = struck(families(record([YEAR, 0.035, -3])), 'famine');
    expect(share(lost)).toBeGreaterThan(0.015);
    expect(share(lost)).toBeLessThan(0.06);
    for (const { now } of lost) {
      expect(now.death!).toBeLessThan(YEAR + 3);
      expect(now.bouts).toBeUndefined();
      expect(diedOf(now)).toBe('of hunger');
    }
  });

  test('some catch it and come through, unless the user gave them good health', () => {
    const ill = under(mild).filter(({ now }) => !now.struck && now.bouts);
    expect(share(ill)).toBeGreaterThan(0.12);
    expect(share(ill)).toBeLessThan(0.35);
    for (const { now } of ill) {
      expect(now.bouts![0].from).toBeGreaterThan(YEAR);
      expect(now.bouts![0].from).toBeLessThan(YEAR + 2);
      expect(now.bouts![0].until).toBeGreaterThan(now.bouts![0].from);
    }
    const one = ill[0].was;
    const blessed: ActRecord = { act: { kind: 'fate', fate: 'good-health', cell: place.cell, person: one, name: one.name, place: '' }, year: NOW, step: 0, title: '', result: '', event: 1 };
    expect(families(record([YEAR, 0.1, 7]), YEAR + 10, [blessed]).make(one, culture).bouts).toBeUndefined();
  });

  test('no child is born to one it has taken', () => {
    const f = families(record([YEAR, 0.4, 7]), YEAR + 60);
    const children = (g: Families, p: Life) => g.kin(p, culture, YEAR + 60).filter((k) => k.relation === 'Son' || k.relation === 'Daughter');
    const mother = under(f).find(({ was, now }) => was.member === 1 && was.marriage < YEAR && now.struck && children(plain, was).some((k) => k.person.born > YEAR + 3));
    expect(mother).toBeDefined();
    expect(children(f, mother!.was).every((k) => k.person.born < mother!.now.death!)).toBe(true);
  });

  test('those history remembers are left to the history', () => {
    const f = families(record([YEAR, 0.9, 7]));
    for (let id = 1; id < 30; id++) {
      const them = f.notable({ id, name: 'Ur Ada', female: false, role: 'scholar', born: YEAR - 20, died: -1, cell: place.cell, polity: 1, deed: '' }, culture);
      expect(them.struck).toBeUndefined();
      expect(them.bouts).toBeUndefined();
      expect(them.death).toBeNull();
    }
  });

  test('a world with no record is as it was, and the order of looking changes nothing', () => {
    for (const { was, now } of under(families()).slice(0, 60)) expect(now).toEqual(was);
    const both = record([YEAR, 0.3, 7], [YEAR + 1, 0.1, -2]);
    const forward = families(both), back = families(both);
    back.residents({ ...place, year: YEAR + 20, settlement: null, notables: [] }, 200);
    const some = there.slice(0, 120);
    const backwards = [...some].reverse().map((p) => back.make(p, culture)).reverse();
    expect(some.map((p) => forward.make(p, culture))).toEqual(backwards);
  });

  test('a wave that goes on spreading changes nothing it has already done', () => {
    // The sickness comes to the next province first, and only afterwards to this one, which is nearer.
    const first: Blow = [YEAR, 0.3, 7, place.cell + 1, 60];
    const before = under(families(record(first)));
    const after = under(families(record(first, [YEAR + 1, 0.5, 7])));
    expect(before.some(({ now }) => now.struck)).toBe(true);
    expect(after).toEqual(before);
    expect(new Sickness(record(first, [YEAR + 1, 0.5, 7])).near(place.cell).map((s) => s.cell)).toEqual([place.cell + 1]);
  });
});

describe('leaving sickness and hunger', () => {
  const bad = families(record([YEAR, 0.3, 7, place.cell, 40]));
  const left = (f: Families) => under(f).filter(({ now }) => now.moves);

  test('some households leave a bad one for land out of its reach, and none a mild one', () => {
    const fled = left(bad);
    expect(share(fled)).toBeGreaterThan(0.1);
    expect(share(fled)).toBeLessThan(0.6);
    for (const { now } of fled) {
      expect(now.moves![0]).toMatchObject({ year: YEAR, why: 'plague', of: place.cell, name: 'the Ur Pox', outbreak: 7 });
      expect(distanceKm(now.moves![0].cell, place.cell)).toBeGreaterThan(40);
    }
    expect(left(families(record([YEAR, 0.1, 7])))).toEqual([]);
    expect(left(families(record([YEAR, 0.03, -3])))).toEqual([]);
    const starved = left(families(record([YEAR, 0.1, -3])));
    expect(share(starved)).toBeGreaterThan(0.15);
    expect(starved[0].now.moves![0].why).toBe('famine');
  });

  test('those who fled are found among the people of their refuge', () => {
    const one = left(bad).find(({ now }) => !deadAt(now, YEAR + 3) && livesAt(now, YEAR + 3) !== place.cell)!;
    const at: PlaceContext = { ...place, cell: livesAt(one.now, YEAR + 3), year: YEAR + 3, settlement: null, notables: [] };
    const found = bad.residents(at, 600);
    expect(found.filter((p) => p.moves?.some((m) => m.outbreak === 7)).length).toBeGreaterThan(3);
    expect(found.every((p) => livesAt(p, at.year) === at.cell && !deadAt(p, at.year))).toBe(true);
  });
});

describe('the one who is followed', () => {
  const scourges = record([YEAR, 0.4, 7]);
  const f = families(scourges);
  const lives = under(f);
  const old = ({ was }: { was: Life }) => was.born < NOW - 10;
  const lost = lives.find((l) => old(l) && l.now.struck === 'plague' && !l.now.moves)!;
  const ill = lives.find((l) => old(l) && !l.now.struck && l.now.bouts && !l.now.moves)!;
  const gone = lives.find((l) => old(l) && !l.now.struck && l.now.moves && l.was.death! > YEAR + 30)!;
  const news = (p: Life, year: number) => tell('Ada', momentsOf(p, [], year).filter((m) => m.year >= YEAR), () => 'Ubari');
  const follow = (was: Life) => {
    const book = new StreetRegister(place.seed);
    // The register keeps the very object it is given, and brings it up to date.
    book.remember(structuredClone(was), plain, place);
    return book;
  };
  const align = (book: StreetRegister, year: number, scourged?: Scourges) => alignRegister(book, earth, [], [], [], { year, scourges: scourged });

  test('is heard of falling ill, leaving and dying', () => {
    const bout = ill.now.bouts![0];
    expect(news(ill.now, bout.from)).toBe('Ada fell ill with the Ur Pox.');
    const age = Math.floor(lost.now.death! - lost.now.born);
    expect(news(lost.now, lost.now.death!)).toBe(`Ada has died of the Ur Pox, aged ${age}.`);
    expect(news(gone.now, YEAR)).toContain('fled the Ur Pox at Ubari');
    expect(tell('Ada', momentsOf({ ...gone.now, moves: [{ ...gone.now.moves![0], why: 'famine' }] }, [], YEAR).filter((m) => m.kind === 'fled'), () => '')).toBe('Ada left the hunger for the country nearby.');
  });

  test('stays at home while they lie ill', () => {
    const bout = ill.now.bouts![0];
    const at = { ...place, year: (bout.from + bout.until) / 2 };
    const ground = new Ground(at, earth);
    const weather = conditions(at, earth);
    const walker = resident(ill.now, f, ground, weather);
    expect(walker.plan.some((h) => h.title === 'Lying ill at home' && h.why === 'They have caught the Ur Pox.')).toBe(true);
    const later = { ...place, year: bout.until + 0.2 };
    planDay(walker, ground, conditions(later, earth));
    expect(walker.plan.some((h) => h.title === 'Lying ill at home')).toBe(false);
  });

  test('keeps what was reckoned through saving, and after the record has let it go', () => {
    const book = follow(lost.was);
    align(book, YEAR + 3, scourges);
    const p = structuredClone(book.get(lost.was.id)!);
    expect(p).toMatchObject({ struck: 'plague', death: lost.now.death, bouts: lost.now.bouts });
    const loaded = new StreetRegister(place.seed, book.serialize());
    expect(loaded.get(p.id)).toEqual(p);
    // Long after, with only newer troubles on record, or none at all.
    for (const later of [record([YEAR + 190, 0.2, 9]), undefined]) {
      align(loaded, YEAR + 200, later);
      expect(loaded.get(p.id)).toEqual(p);
    }
    // In a world from before the sickness they live.
    const back = new StreetRegister(place.seed, book.serialize());
    align(back, YEAR - 1);
    expect(back.get(p.id)).toMatchObject({ death: lost.was.death });
    expect(back.get(p.id)!.struck).toBeUndefined();
    expect(back.get(p.id)!.bouts).toBeUndefined();
  });

  test('keeps the illness they came through and where they fled to, long after', () => {
    for (const { was, now } of [ill, gone]) {
      const book = follow(was);
      align(book, YEAR + 3, scourges);
      const loaded = new StreetRegister(place.seed, book.serialize());
      expect(loaded.get(was.id)!.moves).toEqual(now.moves);
      expect(loaded.get(was.id)!.bouts).toEqual(now.bouts);
      align(loaded, YEAR + 100, record([YEAR + 95, 0.2, 9, place.cell + 2000]));
      expect(loaded.get(was.id)!.moves).toEqual(now.moves);
      expect(loaded.get(was.id)!.bouts).toEqual(now.bouts);
    }
  });
});

describe('a sickness the user sends', () => {
  const engine = createEngine(earth, 'hearth');
  engine.advanceTo(-600);
  const town = engine.snapshot().cities.filter((c) => !c.ruined).reduce((a, b) => (b.population > a.population ? b : a));
  const at = engine.place(town.cell);
  const people = (() => {
    const f = new Families(engine.seed, earth);
    return f.residents({ ...at, notables: [] }, 1500);
  })();
  const look = () => {
    const snapshot = engine.snapshot();
    const f = new Families(engine.seed, earth);
    f.use(snapshot.acts);
    f.recall(engine.events, snapshot.acts, snapshot.battles, snapshot);
    return { year: snapshot.year, lives: people.map((p) => f.make(p, at.culture)) };
  };

  test('takes people of the town, and none of them comes back as it spreads', () => {
    expect(engine.act({ kind: 'plague', cell: town.cell, severity: 'terrible' }).ok).toBe(true);
    const first = look();
    const name = engine.snapshot().scourges!.names;
    const dying = first.lives.filter((p) => p.struck === 'plague' && Object.values(name).includes(diedOf(p).slice(3)));
    expect(dying.length).toBeGreaterThan(people.length * 0.2);
    for (let i = 0; i < 6; i++) engine.step();
    const later = look();
    for (const was of dying) {
      const now = later.lives.find((p) => p.id === was.id)!;
      // Something else may have taken them sooner, but nothing gives them more time.
      expect(now.death!).toBeLessThanOrEqual(was.death!);
    }
    expect(dying.filter((was) => later.lives.find((p) => p.id === was.id)!.death === was.death).length).toBeGreaterThan(dying.length * 0.95);
  }, 120_000);
});
