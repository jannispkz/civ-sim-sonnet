/**
 * Following people for longer: flight from what the history records, heads-ups about the followed
 * that are said once and never about the past, and children to carry on with.
 */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { Flag } from '../src/shared/earth.ts';
import { serviceFor } from '../src/shared/war.ts';
import type { ActRecord, Battle, ChronicleEvent, PlaceContext } from '../src/shared/world.ts';
import { examplePlace } from '../src/street/examples.ts';
import { howDied } from '../src/street/family.ts';
import { type Trouble, troublesOf } from '../src/street/flight.ts';
import { deadAt, Families, type Life, livesAt, roadOf, serving, whereAt } from '../src/street/lives.ts';
import { alignRegister, branchRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';
import { heirsOf, momentsOf, type Notice, tell, Tidings } from '../src/street/tidings.ts';

const earth = readEarth();
const place = examplePlace(1);
const culture = place.culture;
const NOW = place.year;

const event = (id: number, year: number, text: string, cell = place.cell, more: Partial<ChronicleEvent> = {}): ChronicleEvent => ({ id, year, kind: 'war', text, cell, importance: 2, ...more });
const sack = (year: number, id = 1, cell = place.cell) => event(id, year, 'Ubari is sacked by the armies of Akkad.', cell);
const families = (events: readonly ChronicleEvent[] = []) => {
  const f = new Families(place.seed, earth);
  f.recall(events, []);
  return f;
};
const plain = families();
const townsfolk = plain.residents(place, 600).filter((p) => !p.notable);

describe('what the history records of trouble', () => {
  test('wars, sackings and disasters with a place, and the user\'s own harm', () => {
    const events = [
      event(1, 100, 'Akkad goes to war with Elam over Ubari.'),
      event(2, 101, 'Ubari is sacked by the armies of Akkad.'),
      event(3, 102, 'Ubari, capital of Elam, falls to Akkad; the court flees to Susa.'),
      event(4, 103, 'A great earthquake levels half of Ubari.', place.cell, { kind: 'disaster' }),
      event(5, 104, 'The sea wall of Ubari gives way in a night storm.', place.cell, { kind: 'disaster' }),
      // Nothing came to these places, or the entry names none.
      event(6, 105, 'Akkad swallows what is left of Elam.'),
      event(7, 106, 'Sargon leads Akkad to war with Elam.'),
      event(8, 107, 'Ash from a great eruption veils the sun.', -1, { kind: 'disaster' }),
      event(9, 108, 'Ubari, once home to 9,000, lies abandoned.', place.cell, { kind: 'collapse' }),
      event(10, 109, 'You smote Ubari.', place.cell, { kind: 'act', act: true }),
      event(11, 110, 'You raised the sea.', -1, { kind: 'act', act: true }),
      event(12, 111, 'You blessed Ada.', place.cell, { kind: 'act', act: true }),
    ];
    const act = (id: number, one: ActRecord['act']): ActRecord => ({ act: one, year: 0, step: 0, title: '', result: '', event: id });
    const acts = [act(10, { kind: 'smite', cell: place.cell }), act(11, { kind: 'sea', metres: 3 }), act(12, { kind: 'truce', cell: place.cell })];
    expect(troublesOf(events, acts).map((t) => [t.year, t.why])).toEqual([[100, 'war'], [101, 'sack'], [102, 'war'], [103, 'ruin'], [104, 'flood'], [109, 'ruin']]);
  });

  test('the engine\'s own words are the ones read here', () => {
    const e = createEngine(earth, 'hearth');
    e.advanceTo(-1500);
    const city = e.snapshot().cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    const done = e.act({ kind: 'smite', cell: city.cell });
    expect(done.ok).toBe(true);
    expect(troublesOf(e.events, e.snapshot().acts)).toContainEqual({ year: expect.any(Number), cell: city.cell, why: 'ruin', km: 0 } as unknown as Trouble);
  }, 120_000);
});

describe('flight', () => {
  const war = [sack(NOW + 5)];
  const after = families(war);
  const lives = townsfolk.map((p) => ({ was: p, now: after.make(p, culture) }));
  const fled = lives.filter(({ now }) => now.moves);

  test('some leave for land nearby, and only from the year of the trouble', () => {
    expect(fled.length).toBeGreaterThan(lives.length * 0.2);
    expect(fled.length).toBeLessThan(lives.length * 0.8);
    for (const { was, now } of fled) {
      const move = now.moves![0];
      expect(move).toEqual({ year: NOW + 5, cell: expect.any(Number), of: place.cell, why: 'sack' });
      expect(move.cell).not.toBe(place.cell);
      expect(earth.flags[move.cell] & Flag.Land).toBeTruthy();
      expect(livesAt(now, NOW + 4.9)).toBe(livesAt(was, NOW + 4.9));
      expect(livesAt(now, NOW + 5)).toBe(move.cell);
      // Everything else about them is as it was.
      expect({ ...now, moves: undefined, birthCell: was.birthCell, adultCell: was.adultCell }).toEqual({ ...was, moves: undefined });
    }
    for (const { was, now } of lives) if (!now.moves) expect(now).toEqual(was);
  });

  test('the same record always gives the same lives, and a later trouble rewrites none of it', () => {
    const again = families(war);
    for (const { was, now } of fled.slice(0, 40)) expect(again.make(was, culture)).toEqual(now);
    const refuge = fled[0].now.moves![0].cell;
    const longer = families([...war, sack(NOW + 12, 2, refuge), sack(NOW + 13, 3)]);
    for (const { was, now } of fled) expect(longer.make(was, culture).moves!.slice(0, 1)).toEqual(now.moves!.slice(0, 1));
  });

  test('a household flees together, and children born afterwards are born in the refuge', () => {
    const year = NOW + 40;
    const couple = lives.find(({ now }) => now.moves && now.member === 0 && now.marriage < NOW + 3 && now.death! > NOW + 15 &&
      after.kin(now, culture, year).some((k) => (k.relation === 'Son' || k.relation === 'Daughter') && k.person.born > NOW + 6 && !k.person.moves));
    expect(couple).toBeDefined();
    const p = couple!.now;
    const kin = after.kin(p, culture, year);
    const partner = kin.find((k) => k.relation === 'Partner')!.person;
    if (!deadAt(partner, NOW + 5)) expect(livesAt(partner, NOW + 5)).toBe(livesAt(p, NOW + 5));
    for (const { person, relation } of kin) {
      if (relation !== 'Son' && relation !== 'Daughter') continue;
      if (person.born > NOW + 5) expect(person.birthCell).toBe(p.moves![0].cell);
      else if (!deadAt(person, NOW + 5) && person.marriage > NOW + 5) expect(livesAt(person, NOW + 5)).toBe(p.moves![0].cell);
    }
  });

  test('they are gone from the town\'s people and among those of their refuge', () => {
    const at = (cell: number, year: number): PlaceContext => ({ ...place, cell, year, settlement: null, notables: [] });
    const year = NOW + 6;
    const here = after.residents(at(place.cell, year), 600);
    // A marriage since the sacking can have brought someone back, so ask where each one lives now.
    const gone = new Set(fled.filter(({ now }) => !deadAt(now, year) && now.born <= year && livesAt(now, year) !== place.cell).map(({ now }) => now.id));
    expect(gone.size).toBeGreaterThan(20);
    expect(here.filter((p) => gone.has(p.id))).toEqual([]);
    const refuge = livesAt(fled.find(({ now }) => gone.has(now.id))!.now, year);
    const there = after.residents(at(refuge, year), 600);
    expect(there.every((p) => livesAt(p, year) === refuge)).toBe(true);
    expect(new Set(there.map((p) => p.id)).size).toBe(there.length);
    expect(there.filter((p) => p.moves?.some((m) => m.of === place.cell)).length).toBeGreaterThan(5);
    // Before the sacking nothing is different anywhere.
    expect(after.residents(at(refuge, NOW), 600)).toEqual(plain.residents(at(refuge, NOW), 600));
  });

  test('a followed life keeps its flight through saving, and loses it in a world from before', () => {
    const one = fled.find(({ was, now }) => was.born < NOW - 2 && !deadAt(was, NOW + 20) && livesAt(now, NOW + 6) === now.moves![0].cell)!;
    const book = new StreetRegister(place.seed);
    new Stage(place, earth, book, one.was.id, { acts: [], events: [] });
    const original = structuredClone(book.get(one.was.id)!);
    alignRegister(book, earth, [], war);
    expect(book.get(one.was.id)!.moves).toEqual(one.now.moves);
    book.asOf(NOW + 6);
    expect(book.followed()[0].cell).toBe(one.now.moves![0].cell);
    expect(book.followed()[0].note).toContain('fled');
    expect(book.locals(one.now.moves![0].cell, NOW + 6).map((p) => p.id)).toContain(one.was.id);
    const loaded = new StreetRegister(place.seed, book.serialize());
    alignRegister(loaded, earth, [], war);
    expect(loaded.get(one.was.id)).toEqual(book.get(one.was.id));
    alignRegister(book, earth, [], []);
    const back = new StreetRegister(place.seed, book.serialize());
    alignRegister(back, earth, [], []);
    expect(back.get(one.was.id)).toEqual(original);
  });
});

describe('heads-ups', () => {
  /** Someone who is young now, will marry, have children and die after them. */
  const young = townsfolk.find((p) => p.member === 0 && p.born > NOW - 15 && p.born < NOW - 5 && p.death! > p.marriage + 30 &&
    heirsOf(plain.kin(p, culture, p.death!), p.death!).length > 1)!;
  const follow = (...people: Life[]) => {
    const book = new StreetRegister(place.seed);
    for (const p of people) book.remember(p, plain, place);
    return book;
  };
  const watch = (book: StreetRegister, from: Families = plain) => {
    const tidings = new Tidings((cell) => (cell === place.cell ? 'Ubari' : ''));
    let notices: Notice[] = [];
    let ms = 0;
    return (year: number) => {
      const before = notices;
      notices = tidings.hear(notices, book, from, year, (ms += 1000));
      const fresh = notices.filter((n) => !before.includes(n));
      return fresh;
    };
  };

  test('nothing of the past, then each thing once as it comes', () => {
    const book = follow(young);
    const look = watch(book);
    expect(look(NOW)).toEqual([]);
    const married = look(young.marriage + 0.1);
    expect(married.map((n) => n.person)).toEqual([young.id]);
    expect(married[0].text).toMatch(new RegExp(`^${young.name} married .+\\.$`));
    expect(look(young.marriage + 0.2)).toEqual([]);
    const child = heirsOf(plain.kin(young, culture, young.death!), young.death!)[0];
    // The line about them is still up, so what comes is added to it.
    expect(look(child.born + 0.01)[0].text).toContain('married');
    expect(look(child.born + 0.01)).toEqual([]);
  });

  test('a death offers the living children, the eldest first', () => {
    const book = follow(young);
    const look = watch(book);
    look(young.death! - 0.5);
    const [died] = look(young.death! + 0.1);
    expect(died.text).toContain(young.name);
    expect(died.text).toContain(`has died ${howDied(young)}, aged ${Math.floor(young.death! - young.born)}.`);
    const heirs = heirsOf(plain.kin(young, culture, young.death!), young.death! + 0.1);
    expect(died.heirs!.map((h) => h.id)).toEqual(heirs.map((c) => c.id));
    expect(heirs.map((c) => c.born)).toEqual([...heirs.map((c) => c.born)].sort((a, b) => a - b));
    // Carrying on: the child is known, is followed, and says nothing of what is past.
    book.follow(died.heirs![0].id);
    expect(book.followed().map((p) => p.id)).toContain(died.heirs![0].id);
    expect(look(young.death! + 0.2)).toEqual([]);
  });

  test('with no living child it says so and offers none', () => {
    const lone = townsfolk.find((p) => p.member >= 2 && p.born < NOW && p.death! > NOW + 1)!;
    const look = watch(follow(lone));
    look(NOW);
    const [died] = look(lone.death! + 0.1);
    expect(died.text).toEndWith('No child of theirs is living.');
    expect(died.heirs).toBeUndefined();
  });

  test('years that race are bundled into one line a person, and a few lines in all', () => {
    const book = follow(young);
    const look = watch(book);
    look(NOW);
    const all = look(young.death! + 1);
    expect(all.length).toBe(1);
    expect(all[0].text).toMatch(/married .+, had \d+ children, .+ and died of [^.]+ aged \d+\./);

    const many = townsfolk.filter((p) => p.born < NOW && p.death! > NOW + 1).slice(0, 12);
    const crowd = watch(follow(...many));
    crowd(NOW);
    const lines = crowd(NOW + 120);
    expect(lines.filter((n) => n.person).length).toBe(3);
    expect(lines.find((n) => n.others)!.others).toBe(9);
  });

  test('no repeats after a reload, and news again in a branch from before', () => {
    const book = follow(young);
    const look = watch(book);
    look(NOW);
    look(young.marriage + 0.1);
    const saved = book.serialize();
    expect(watch(new StreetRegister(place.seed, saved))(young.marriage + 0.2)).toEqual([]);
    const branch = new StreetRegister(place.seed, branchRegister(saved, young.marriage - 1));
    const again = watch(branch);
    expect(again(young.marriage - 1)).toEqual([]);
    expect(again(young.marriage + 0.1)[0].text).toContain('married');
    // Looking at an earlier year of the same world says nothing, then or on the way back.
    const same = watch(new StreetRegister(place.seed, saved));
    expect(same(NOW)).toEqual([]);
    expect(same(young.marriage + 0.2)).toEqual([]);
  });

  test('forgetting someone forgets what was told, so following again starts afresh', () => {
    const book = follow(young);
    const look = watch(book);
    look(NOW);
    book.forget(young.id);
    book.follow(young.id);
    expect(watch(book)(young.marriage + 0.1)).toEqual([]);
  });

  test('flight is told with the names of the places', () => {
    const war = [sack(NOW + 5)];
    const after = families(war);
    const one = townsfolk.map((p) => after.make(p, culture)).find((p) => p.moves && p.born < NOW - 1 && !deadAt(p, NOW + 6))!;
    const book = follow(plain.make(one, culture));
    const look = watch(book, after);
    look(NOW);
    const lines = look(NOW + 5);
    expect(lines.map((n) => n.person)).toEqual([one.id]);
    expect(lines[0].text).toContain('fled the sacking of Ubari into the country nearby.');
    expect(tell(one.name, momentsOf(one, [], NOW + 5), () => '')).toBe(`${one.name} fled a sacking into the country nearby.`);
  });
});

describe('the user\'s wrath takes lives', () => {
  const YEAR = NOW + 5;
  const struckBy = (act: ActRecord['act'], year = YEAR) => {
    const events = [event(1, year, 'You did it.', place.cell, { kind: 'act', act: true })];
    const acts: ActRecord[] = [{ act, year, step: 0, title: '', result: '', event: 1 }];
    const f = new Families(place.seed, earth);
    f.use(acts);
    f.recall(events, acts);
    return { events, acts, f };
  };
  const smitten = struckBy({ kind: 'smite', cell: place.cell });
  const there = townsfolk.filter((p) => p.born < NOW && !deadAt(p, YEAR + 1) && livesAt(p, YEAR) === place.cell);
  const lives = there.map((was) => ({ was, now: smitten.f.make(was, culture) }));
  const dead = lives.filter(({ now }) => now.struck);

  test('a smiting kills most of those in the town, there and then, and they flee nowhere', () => {
    expect(there.length).toBeGreaterThan(100);
    expect(dead.length).toBeGreaterThan(there.length * 0.8);
    expect(dead.length).toBeLessThan(there.length);
    for (const { was, now } of dead) {
      expect(now).toEqual({ ...was, death: YEAR, struck: 'smite' });
      expect(deadAt(now, YEAR - 0.01)).toBe(false);
      expect(deadAt(now, YEAR)).toBe(true);
    }
    // Some of those spared get away, and nobody dies of it who was not killed.
    expect(lives.some(({ now }) => !now.struck && now.moves)).toBe(true);
    for (const { was, now } of lives) if (!now.struck) expect(now.death).toBe(was.death);
  });

  test('an earthquake takes far fewer, and a gift takes nobody', () => {
    const shaken = struckBy({ kind: 'earthquake', cell: place.cell }).f;
    const lost = there.filter((p) => shaken.make(p, culture).struck).length;
    expect(lost).toBeGreaterThan(there.length * 0.08);
    expect(lost).toBeLessThan(there.length * 0.35);
    const gifted = struckBy({ kind: 'truce', cell: place.cell }).f;
    for (const p of there.slice(0, 50)) expect(gifted.make(p, culture).death).toBe(p.death);
  });

  test('no child is born to the dead, and nobody marries them', () => {
    const year = YEAR + 60;
    const children = (f: Families, p: Life) => f.kin(p, culture, year).filter((k) => k.relation === 'Son' || k.relation === 'Daughter');
    const mother = dead.find(({ was }) => was.member === 1 && was.marriage < YEAR && children(plain, was).some((k) => k.person.born > YEAR));
    expect(mother).toBeDefined();
    // Even asked about as if she had lived on.
    expect(children(smitten.f, mother!.was).every((k) => k.person.born < YEAR)).toBe(true);
    for (const r of smitten.f.residents({ ...place, year, settlement: null, notables: [] }, 400)) expect(r.struck).toBeUndefined();
    const widowed = townsfolk.find((p) => p.member < 2 && p.marriage > YEAR + 1 && p.death! > p.marriage + 1 && !smitten.f.make(p, culture).struck &&
      plain.kin(p, culture, p.marriage + 1).some((k) => k.relation === 'Partner' && smitten.f.make(k.person, culture).struck));
    expect(widowed).toBeDefined();
    expect(smitten.f.kin(smitten.f.make(widowed!, culture), culture, widowed!.marriage + 1).map((k) => k.relation)).not.toContain('Partner');
  });

  test('a followed person is told of, saved, and lives again in a world from before', () => {
    const one = dead.find(({ was }) => was.born < NOW - 20)!;
    const book = new StreetRegister(place.seed);
    new Stage(place, earth, book, one.was.id, { acts: [], events: [] });
    const original = structuredClone(book.get(one.was.id)!);
    alignRegister(book, earth, smitten.acts, smitten.events);
    expect(book.get(one.was.id)).toMatchObject({ death: YEAR, struck: 'smite' });
    const p = book.get(one.was.id)!;
    expect(tell('Ada', momentsOf(p, [], YEAR).filter((m) => m.kind === 'died'), () => '')).toBe(`Ada has died in the fire from the sky, aged ${Math.floor(YEAR - p.born)}.`);
    const loaded = new StreetRegister(place.seed, book.serialize());
    expect(loaded.get(one.was.id)).toEqual(p);
    alignRegister(loaded, earth, [], []);
    expect(loaded.get(one.was.id)).toEqual(original);
  });
});

describe('war takes people', () => {
  const YEAR = NOW + 5;
  const battle = (year: number, dead = 0.05): Battle => ({ year, from: place.cell, cell: place.cell, winner: 2, loser: 1, dead });
  const at = (battles: Battle[]) => {
    const f = new Families(place.seed, earth);
    f.recall([], [], battles);
    return f;
  };
  const war = at([battle(YEAR)]);
  const there = townsfolk.filter((p) => p.born < YEAR && !deadAt(p, YEAR + 1) && livesAt(p, YEAR) === place.cell);
  const lives = there.map((was) => ({ was, now: war.make(was, culture) }));
  const called = lives.filter(({ now }) => now.served);

  test('young men are called up, and some do not come home', () => {
    for (const { now } of called) {
      expect(now.female).toBe(false);
      expect(now.served!.from).toBe(YEAR);
      expect(YEAR - now.born).toBeGreaterThanOrEqual(17);
      expect(YEAR - now.born).toBeLessThan(40);
      expect(now.served!.until).toBeGreaterThan(YEAR + 0.9);
    }
    const men = lives.filter(({ was }) => !was.female && YEAR - was.born >= 17 && YEAR - was.born < 40);
    expect(called.length).toBeGreaterThan(men.length * 0.08);
    expect(called.length).toBeLessThan(men.length * 0.4);
    const fallen = called.filter(({ now }) => now.struck === 'battle');
    expect(fallen.length).toBeGreaterThan(0);
    expect(fallen.length).toBeLessThan(called.length);
    for (const { now } of fallen) {
      expect(now.death!).toBeGreaterThan(YEAR);
      expect(now.death!).toBeLessThanOrEqual(now.served!.until);
    }
    // And a few of all kinds are caught where they live.
    const caught = lives.filter(({ now }) => now.struck === 'war');
    expect(caught.length).toBeGreaterThan(0);
    expect(caught.length).toBeLessThan(there.length * 0.1);
    for (const { now } of caught) expect(now.death).toBe(YEAR);
    for (const { was, now } of lives) if (!now.struck) expect(now.death).toBe(was.death);
  });

  test('war far away calls nobody, and more battles never give back a life', () => {
    const away = { ...battle(YEAR), cell: place.cell + 400, from: place.cell + 400 };
    for (const p of there.slice(0, 100)) expect(at([away]).make(p, culture)).toEqual(p);
    const longer = at([battle(YEAR), battle(YEAR + 4)]);
    for (const { now } of lives) {
      const later = longer.make(now, culture);
      expect(later.death!).toBeLessThanOrEqual(now.death!);
      if (now.served) expect(later.served).toEqual(now.served);
    }
  });

  test('a followed man is heard of when called, when home and when he falls', () => {
    const home = called.find(({ was, now }) => !now.struck && !now.moves && was.born < NOW - 1 && was.death! > now.served!.until + 1)!;
    const lost = called.find(({ was, now }) => now.struck === 'battle' && !now.moves && was.born < NOW - 1 && livesAt(was, NOW) === place.cell)!;
    const words = (p: Life, year: number) => tell('Ada', momentsOf(p, [], year).filter((m) => m.year >= YEAR), () => '');
    expect(words(home.now, YEAR)).toBe('Ada was called up to fight.');
    expect(words(home.now, home.now.served!.until)).toBe('Ada was called up to fight and came home from the war.');
    expect(words(lost.now, lost.now.death!)).toBe(`Ada was called up to fight and died in battle aged ${Math.floor(lost.now.death! - lost.now.born)}.`);

    const book = new StreetRegister(place.seed);
    book.remember(lost.was, plain, place);
    const original = structuredClone(book.get(lost.was.id)!);
    alignRegister(book, earth, [], [], [battle(YEAR)]);
    const p = book.get(lost.was.id)!;
    expect(p).toMatchObject({ struck: 'battle', served: lost.now.served });
    expect(new StreetRegister(place.seed, book.serialize()).get(p.id)).toEqual(p);
    // Long after, when the record no longer reaches back to it, it still happened.
    alignRegister(book, earth, [], [], [battle(YEAR + 200)]);
    expect(book.get(p.id)).toMatchObject({ struck: 'battle', death: lost.now.death });
    // In a world from before the war he lives.
    const back = new StreetRegister(place.seed, book.serialize());
    alignRegister(back, earth, [], [], [battle(NOW - 100)]);
    expect(back.get(p.id)).toEqual(original);
  });

  test('the list of the followed calls him a soldier only while he serves', () => {
    const { was, now } = called.find(({ was, now }) => !now.struck && !now.moves && was.born < NOW - 1 && was.death! > now.served!.until + 1)!;
    const book = new StreetRegister(place.seed);
    book.remember(was, plain, place);
    alignRegister(book, earth, [], [], [battle(YEAR)]);
    book.asOf(YEAR + 0.5);
    expect(book.followed()[0].note.startsWith('Soldier, ')).toBe(true);
    book.asOf(now.served!.until + 0.5);
    expect(book.followed()[0].note).not.toContain('Soldier');
  });

  const next = place.cell + 1;
  const sent = (more: Partial<Battle> = {}) => {
    const b: Battle = { year: YEAR, from: place.cell, cell: next, winner: 2, loser: 1, dead: 0, ...more };
    const f = at([b]);
    return { f, men: there.map((was) => f.make(was, culture)).filter((p) => p.served) };
  };

  test('men of the attacking side march off with the army, and come back from it', () => {
    const { f, men } = sent();
    expect(men.length).toBeGreaterThan(0);
    for (const p of men) {
      expect(p.served).toMatchObject({ cell: next, march: place.cell, attacking: true });
      if (deadAt(p, YEAR + 0.5) || p.moves) continue;
      expect(whereAt(p, YEAR + 0.5)).toBe(next);
      if (!deadAt(p, p.served!.until)) expect(whereAt(p, p.served!.until)).toBe(livesAt(p, p.served!.until));
    }
    const gone = men.find((p) => !deadAt(p, YEAR + 0.5) && !p.moves)!;
    const home = (year: number) => f.residents({ ...place, year, settlement: null, notables: [] }, 2000).map((p) => p.id);
    expect(home(YEAR - 0.5)).toContain(gone.id);
    expect(home(YEAR + 0.5)).not.toContain(gone.id);
    // Those who stand against an army that comes to them are at home.
    for (const p of called) expect(p.now.served!.attacking).toBeUndefined();
  });

  test('more of a beaten army falls, and it is found where it was beaten', () => {
    const fallen = (men: Life[]) => men.filter((p) => p.struck === 'battle').map((p) => p.id);
    const won = sent(), beaten = sent({ repelled: true, met: place.cell + 2 });
    expect(fallen(beaten.men).length).toBeGreaterThan(fallen(won.men).length);
    for (const id of fallen(won.men)) expect(fallen(beaten.men)).toContain(id);
    const one = beaten.men.find((p) => !deadAt(p, YEAR + 0.5) && !p.moves)!;
    expect(whereAt(one, YEAR + 0.5)).toBe(place.cell + 2);
  });

  test('a ruler goes to the war, and the list says so', () => {
    const n = { id: 77, name: 'Ada Ur', female: true, role: 'ruler' as const, born: YEAR - 30, died: -1, cell: place.cell, polity: 2, deed: '' };
    const marched: Battle = { year: YEAR, from: place.cell, cell: next, winner: 2, loser: 1, dead: 0, leader: n.id };
    const f = at([marched]);
    const ruler = f.notable(n, culture);
    expect(serving(ruler, YEAR + 0.5)).toMatchObject({ cell: next, attacking: true });
    expect(whereAt(ruler, YEAR + 0.5)).toBe(next);
    expect(whereAt(ruler, YEAR + 1)).toBe(place.cell);
    const court = (year: number) => f.residents({ ...place, year, settlement: null, notables: [n] }, 50).map((p) => p.id);
    expect(court(YEAR - 0.5)).toContain(ruler.id);
    expect(court(YEAR + 0.5)).not.toContain(ruler.id);
    expect(tell('Ada', momentsOf(ruler, [], YEAR).filter((m) => m.kind === 'led'), () => 'Ubari')).toBe('Ada led an army against Ubari.');

    const book = new StreetRegister(place.seed);
    book.remember(at([]).notable(n, culture), at([]), place);
    alignRegister(book, earth, [], [], [marched]);
    expect(book.get(ruler.id)!.led).toEqual(ruler.led);
    expect(new StreetRegister(place.seed, book.serialize()).get(ruler.id)!.led).toEqual(ruler.led);
    book.asOf(YEAR + 0.5);
    expect(book.followed()[0].note).toContain('with the army');
    // Long after, it still happened; in a world from before, it never did.
    alignRegister(book, earth, [], [], [{ ...marched, year: YEAR + 200, leader: undefined }]);
    expect(book.get(ruler.id)!.led).toEqual(ruler.led);
    alignRegister(book, earth, [], [], [{ ...marched, year: NOW - 100, leader: undefined }]);
    expect(book.get(ruler.id)!.led).toBeUndefined();
  });

  test('what history says of someone of note at war is what their life shows', () => {
    const scholar = { id: 5, name: 'Ur Ada', female: false, role: 'scholar' as const, born: YEAR - 22, died: -1, cell: place.cell, polity: 1, deed: '' };
    const served = serviceFor(battle(YEAR), YEAR + 2, false);
    const fell = YEAR + 0.05;
    const f = at([battle(YEAR)]);
    expect(f.notable(scholar, culture).served).toBeUndefined();
    expect(f.notable({ ...scholar, served }, culture)).toMatchObject({ served, death: null });
    expect(f.notable({ ...scholar, served, fell }, culture)).toMatchObject({ struck: 'battle', death: fell });

    const book = new StreetRegister(place.seed);
    const id = f.notable(scholar, culture).id;
    book.remember(f.notable(scholar, culture), f, place);
    book.hear([{ ...scholar, served }]);
    expect(book.get(id)!.served).toEqual(served);
    expect(new StreetRegister(place.seed, book.serialize()).get(id)!.served).toEqual(served);
    book.asOf(YEAR + 0.5);
    expect(book.followed()[0].note.startsWith('Soldier, ')).toBe(true);
    book.hear([{ ...scholar, served, fell, died: YEAR }]);
    expect(book.get(id)).toMatchObject({ struck: 'battle', death: fell });
    // In a world from before the war none of it has happened.
    book.hear([scholar]);
    expect(book.get(id)!.served).toBeUndefined();
    expect(book.get(id)!.struck).toBeUndefined();
    expect(book.get(id)!.death).toBeNull();
  });

  test('there is a road to a war and home again, unless it was fought at the door', () => {
    const far = place.cell + 4;
    const [man] = sent({ cell: far }).men.filter((p) => !p.moves);
    const s = man.served!;
    const house = livesAt(man, YEAR - 0.5);
    expect(roadOf(man, s, false)).toEqual([house, far]);
    expect(roadOf(man, s, true)).toEqual([far, house]);
    expect(roadOf(man, { ...s, cell: house }, false)).toBeNull();
    // A beaten army is left where it was beaten.
    expect(roadOf(man, { ...s, repelled: true, met: place.cell + 3 }, false)).toEqual([house, place.cell + 3]);
  });

  test('some flee when the armies come, though the chronicle says nothing', () => {
    const fled = lives.filter(({ now }) => now.moves?.some((m) => m.why === 'war' && m.year === YEAR));
    expect(fled.length).toBeGreaterThan(there.length * 0.1);
  });
});
