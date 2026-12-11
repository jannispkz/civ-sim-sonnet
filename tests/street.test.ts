import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { Flag } from '../src/shared/earth.ts';
import { cellAt } from '../src/shared/grid.ts';
import { type HistoryClient, type PlaceContext, TECHNIQUES } from '../src/shared/world.ts';
import { planDay, position, type Walker } from '../src/street/day.ts';
import { DAY, declineOf, eraOf, household, howDied } from '../src/street/family.ts';
import { buried } from '../src/street/occasions.ts';
import { exampleHistory, examplePlace, examples } from '../src/street/examples.ts';
import { ageAt, deadAt, Families, type Life, livesAt } from '../src/street/lives.ts';
import { conditions, Ground, GRAVEYARD, townLine } from '../src/street/place.ts';
import { askAfterNotables, createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';
import { nextTarget, SPEEDS, yearsPerSecond } from '../src/street/time.ts';
import { occupation, whereabout } from '../src/street/work.ts';

const earth = readEarth();

describe('street history and families', () => {
  test('twenty departures, returns and a move preserve exactly the same family', () => {
    const initial = examplePlace(1);
    const families = new Families(initial.seed, earth);
    const mover = families.residents(initial, 4000).find((p) =>
      p.member === 0 && p.birthCell === initial.cell && p.adultCell !== p.birthCell && p.marriage > initial.year
    )!;
    expect(mover).toBeDefined();
    const c = initial.culture;
    const finalYear = mover.marriage + 15;
    const direct = families.make(mover, c);
    expect(direct).toEqual(mover);
    const directKin = families.kin(direct, c, finalYear);
    const outcome = (n: number) => {
      let book = new StreetRegister(initial.seed);
      book.remember(mover, families, initial);
      for (let i = 1; i <= n; i++) {
        const year = initial.year + (finalYear - initial.year) * i / (n + 1);
        const away = examplePlace(0, year);
        new Stage(away, earth, book);
        book = new StreetRegister(initial.seed, book.serialize());
        const place = examplePlace(1, year, livesAt(mover, year));
        const returned = new Stage(place, earth, book, mover.id);
        expect(returned.selected).toEqual(direct);
        expect(livesAt(returned.selected!, year)).toBe(place.cell);
      }
      const place = examplePlace(1, finalYear, mover.adultCell);
      const back = new Stage(place, earth, book, mover.id);
      expect(back.selected).toEqual(direct);
      expect(back.people.has(mover.id)).toBe(true);
      for (const k of directKin) expect(book.get(k.person.id)).toEqual(k.person);
      return { p: back.selected, kin: families.kin(back.selected!, c, finalYear), followed: book.followed() };
    };
    expect(outcome(20)).toEqual(outcome(0));
    const partner = directKin.find((k) => k.relation === 'Partner')!.person;
    expect(livesAt(partner, finalYear)).toBe(mover.adultCell);
    expect(directKin.filter((k) => k.relation === 'Son' || k.relation === 'Daughter').every((k) => k.person.birthCell === mover.adultCell)).toBe(true);
  });

  test('parents and two generations of ancestors remain available after serialization', () => {
    const place = examplePlace(1);
    const stage = new Stage(place, earth, new StreetRegister(place.seed));
    const p = stage.walkers[0].p;
    stage.select(p);
    const book = new StreetRegister(place.seed, stage.register.serialize());
    expect(book.serialize()).toBe(stage.register.serialize());
    const family = stage.families.kin(p, place.culture, place.year);
    for (const k of family) {
      expect(book.get(k.person.id)).toEqual(k.person);
      if (k.relation === 'Father' || k.relation === 'Mother') {
        const relatives = stage.families.kin(k.person, place.culture, place.year);
        expect(relatives.some((r) => r.person.id === p.id)).toBe(true);
        for (const grandparent of relatives.filter((r) => r.relation === 'Father' || r.relation === 'Mother')) {
          expect(book.get(grandparent.person.id)).toEqual(grandparent.person);
        }
      }
    }
    const ids: string[] = [];
    const off = book.subscribe(() => ids.push(book.followed().map((p) => p.id).join(',')));
    book.forget(p.id);
    off();
    expect(ids).toEqual(['']);
    expect(book.get(p.id)).toEqual(p);
    expect(() => createRegister('another world', book.serialize())).toThrow();
  });

  test('a child can be followed at a grave across five centuries', () => {
    const place = examplePlace(3);
    const f = new Families(place.seed, earth);
    let p = f.residents(place, 60).find((p) => p.member === 0)!;
    const first = p.born;
    let book = new StreetRegister(place.seed);
    const visited: Life[] = [];
    for (let i = 0; i < 19; i++) {
      const year = p.death! + .15, context = examplePlace(3, year, livesAt(p, year));
      book.remember(p, f, context);
      expect(deadAt(p, year)).toBe(true);
      const child = f.kin(p, place.culture, year).find((k) => k.relation === 'Son' && k.person.member === 0)!.person;
      expect(child.born).toBeLessThan(p.death!);
      visited.push(p);
      p = child;
      book = new StreetRegister(place.seed, book.serialize());
    }
    expect(p.born - first).toBeGreaterThan(500);
    for (const ancestor of visited) expect(book.get(ancestor.id)).toEqual(ancestor);
  });

  test('watching, moving, following and replaying a day never advance the history clock or change the field', async () => {
    const client = exampleHistory(1);
    const world = JSON.stringify(client.snapshot), save = await client.save(), place = await client.place(examples[1].cell);
    const before = JSON.stringify(place);
    const signatures = [];
    const seated = new Set<string>();
    for (const watched of [true, false]) {
      const stage = new Stage(place, earth, new StreetRegister(client.seed));
      if (watched) stage.select(stage.interesting()!);
      stage.rate = 90;
      for (let i = 0; i < 100; i++) {
        stage.tick(.1);
        for (const w of stage.walkers) position(w, stage.minute, stage.ground);
      }
      if (watched) for (const w of stage.walkers) if (w.seat !== undefined) seated.add(w.p.id);
      signatures.push(stage.walkers.map((w) => [w.p.id, w.p.death, w.x, w.y, w.plan[w.index].title]));
    }
    // Following someone brings their family into the streets, strangers make room, and their household
    // takes its places at home. Nobody else changes.
    const unwatched = new Map(signatures[1].map((s) => [s[0], s]));
    const both = signatures[0].filter((s) => unwatched.has(s[0]) && !seated.has(s[0] as string));
    expect(both.length).toBeGreaterThan(signatures[0].length - 20);
    expect(both).toEqual(both.map((s) => unwatched.get(s[0])!));
    expect(JSON.stringify(place)).toBe(before);
    expect(JSON.stringify(client.snapshot)).toBe(world);
    expect(await client.save()).toEqual(save);
  });

  test('smaller censuses are respected, including empty cells', () => {
    const p = examplePlace(2), book = new StreetRegister(p.seed);
    const original = new Stage(p, earth, book);
    original.select(original.walkers[0].p);
    for (const population of [0, 1, 7, 50000]) {
      const stage = new Stage({ ...p, population }, earth, book);
      expect(stage.walkers.length).toBe(Math.min(stage.ground.capacity, population));
      expect(stage.ground.capacity).toBeLessThanOrEqual(5000);
      expect(stage.people.size).toBe(stage.walkers.length);
    }
  });
});

describe('the place and its day', () => {
  test('each example uses real land and locally available buildings', () => {
    const scenes = examples.map((_, i) => new Ground(examplePlace(i), earth));
    for (const s of scenes) expect(earth.flags[s.place.cell] & Flag.Land).toBeTruthy();
    expect(scenes[0].props.some((p) => p.kind === 'tent')).toBe(true);
    expect(scenes[0].props.some((p) => p.kind === 'field')).toBe(false);
    expect(scenes[1].props.some((p) => p.kind === 'kiln')).toBe(true);
    expect(earth.features[earth.riverName[scenes[1].place.cell]].name).toBe('Euphrates');
    expect(scenes[2].props.some((p) => p.kind === 'temple')).toBe(true);
    expect(scenes[2].props.some((p) => p.kind === 'gate')).toBe(true);
    expect(scenes[3].props.some((p) => p.kind === 'ship')).toBe(true);
    expect(scenes[4].props.some((p) => p.kind === 'factory')).toBe(true);
    for (const kind of ['tower', 'station', 'hospital', 'office', 'school']) expect(scenes[5].props.some((p) => p.kind === kind)).toBe(true);
    const same = new Ground({ ...scenes[1].place, year: scenes[1].place.year + 1 }, earth);
    expect(same.props).toEqual(scenes[1].props);
    const modernWithoutTech = { ...examplePlace(0), year: 2026 };
    const ancient = new Ground(modernWithoutTech, earth);
    expect(ancient.modern).toBe(false);
    expect(ancient.props.some((p) => p.kind === 'station')).toBe(false);
  });

  test('family members share a door, while jobs, weather, seasons and rest days shape individual schedules', () => {
    const p = examplePlace(5), stage = new Stage(p, earth, new StreetRegister(p.seed));
    const nurse = stage.walkers.find((w) => w.work.title === 'Nurse' && w.plan.some((h) => h.ride === 'rail'))!;
    expect(nurse.plan.some((h) => h.title === 'Making the ward rounds')).toBe(true);
    const ride = nurse.plan.findIndex((h) => h.ride === 'rail');
    position(nurse, nurse.plan[ride].start + 1, stage.ground);
    const x = nurse.x;
    position(nurse, nurse.plan[ride].start + 2, stage.ground);
    // On the train, so on the line, wherever this town laid it.
    const car = stage.ground.rail(stage.ground.railAt(nurse));
    expect(Math.hypot(nurse.u - car.u, nurse.v - car.v)).toBeLessThan(0.5);
    expect(nurse.x).not.toBe(x);
    for (const w of stage.walkers) {
      if (!w.plan.every((h, i) => h.start >= 0 && h.start < 1440 && (!i || h.start > w.plan[i - 1].start))) {
        throw new Error(w.work.title + ' has overlapping activities');
      }
    }
    const jobs = stage.walkers.map((w) => w.work.title);
    expect(jobs).toContain('Programmer');
    expect(jobs).toContain('Pupil');
    expect(stage.walkers.filter((w) => ageAt(w.p, p.year) > 70).length).toBeGreaterThan(100);
    const a = conditions(p, earth), b = conditions(p, earth, 182);
    expect(a.season).not.toBe(b.season);
    expect(Math.abs(a.dusk - b.dusk)).toBeGreaterThan(40);
    expect(conditions(p, earth, 7).weekday).toBe(a.weekday);
    const low = { ...p, techniques: [], has: { car: 0, phone: 0, internet: 0, electricity: 0 } };
    expect(stage.walkers.some((w) => occupation(w.p, low).title === 'Programmer')).toBe(false);
  });

  test('notables keep the identity and deed supplied by history', () => {
    const p = examplePlace(2), book = new StreetRegister(p.seed), s = new Stage(p, earth, book);
    const n = s.walkers.find((w) => w.p.notable)!;
    s.select(n.p);
    expect(n.p.name).toBe(p.notables[0].name);
    expect(n.p.born).toBe(p.notables[0].born);
    expect(n.p.notable?.deed).toBe(p.notables[0].deed);
    // The deed is part of the life story; the day has its own work.
    expect(n.work.title).toBe(p.notables[0].role);
    expect(n.work.activity).not.toBe(p.notables[0].deed);
    expect(s.families.kin(n.p, p.culture, p.year).every((k) => !k.person.notable)).toBe(true);
    const moved = { ...p.notables[0], cell: p.cell + 1 };
    book.observe({ ...p, year: p.year + 1, cell: moved.cell, notables: [moved] });
    expect(book.followed()[0].cell).toBe(moved.cell);
  });

  test('the followed list hears from the history that a notable has died, with no street open', async () => {
    const p = examplePlace(2), book = new StreetRegister(p.seed), stage = new Stage(p, earth, book);
    stage.select(stage.walkers.find((w) => w.p.notable)!.p);
    let record = { ...p.notables[0] };
    const history = { notable: async () => record } as unknown as HistoryClient;
    let told = 0;
    book.subscribe(() => told++);
    await askAfterNotables(book, history);
    expect(told).toBe(0);
    record = { ...record, died: Math.floor(p.year) + 3 };
    book.asOf(p.year + 10);
    expect(book.followed()[0].died).toBe(-1);
    told = 0;
    await askAfterNotables(book, history);
    expect(told).toBe(1);
    expect(book.followed()[0].died).toBe(record.died);
    expect(book.followed()[0].note).toStartWith('Died in ');
  });

  test('"Follow someone" offers every person history remembers in a street, not only the first', () => {
    const p = examplePlace(2);
    const [first] = p.notables;
    const others = [{ ...first, id: first.id + 1, name: 'Deyala' }, { ...first, id: first.id + 2, name: 'Vechun' }];
    const stage = new Stage({ ...p, notables: [first, ...others] }, earth, new StreetRegister(p.seed));
    const offered = Array.from({ length: 5 }, () => {
      const someone = stage.interesting()!;
      stage.select(someone);
      return someone;
    });
    expect(offered[0].notable).toBeUndefined();
    expect(offered.slice(1, 4).map((o) => o.name)).toEqual([first.name, 'Deyala', 'Vechun']);
    expect(offered[4].notable).toBeUndefined();
  });
});

describe('work and days that fit the era and the age', () => {
  const town = (place: PlaceContext) => new Stage(place, earth, new StreetRegister(place.seed));
  const camp = town(examplePlace(0));
  const ancient = town(examplePlace(2));
  /** A walled town with the learning of around 1200. */
  const medieval = town({ ...examplePlace(2), techniques: TECHNIQUES.slice(0, TECHNIQUES.indexOf('gunpowder') + 1), health: { ...examplePlace(2).health, literacy: .06 } });
  const modern = town(examplePlace(5));
  const later = town({ ...examplePlace(5, 2200.39), techniques: [...TECHNIQUES] });
  const count = (stage: Stage, title: string) => stage.walkers.filter((w) => w.work.title === title).length;
  const share = (stage: Stage, title: string) => count(stage, title) / stage.walkers.length;

  test('teachers go by pupils, scribes by who can read, and soldiers are those war calls up', () => {
    for (const stage of [camp, ancient, medieval, modern, later]) {
      expect(count(stage, 'Teacher')).toBeLessThanOrEqual(count(stage, 'Pupil') / 8 + 2);
      // One in ten of those who can read at most, with some room for chance in a small town.
      expect(count(stage, 'Scribe')).toBeLessThanOrEqual(stage.walkers.length * stage.place.health.literacy * .1 + 3);
      for (const w of stage.walkers.filter((w) => w.work.title === 'Soldier' && !w.p.served)) {
        expect(w.p.female).toBe(false);
        expect(ageAt(w.p, stage.place.year)).toBeGreaterThanOrEqual(17);
        expect(ageAt(w.p, stage.place.year)).toBeLessThan(40);
      }
    }
    expect(count(ancient, 'Soldier')).toBeGreaterThan(0);
    expect(count(medieval, 'Scribe')).toBeGreaterThan(0);
    expect(count(modern, 'Teacher')).toBeGreaterThan(count(modern, 'Pupil') / 40);
    expect(count(modern, 'Scribe') + count(later, 'Scribe')).toBe(0);
  });

  test('a replaced craft grows rare and then is gone', () => {
    for (const craft of ['Potter', 'Weaver']) {
      expect(share(medieval, craft)).toBeGreaterThan(.03);
      expect(share(modern, craft)).toBeLessThan(.01);
      expect(count(later, craft)).toBe(0);
    }
    expect(share(modern, 'Miner')).toBeLessThan(.03);
    expect(count(later, 'Miner')).toBe(0);
    expect(share(modern, 'Mill hand')).toBeGreaterThan(share(later, 'Mill hand'));
  });

  test('no one trade takes over a town, and each age has trades of its own', () => {
    for (const stage of [medieval, modern]) {
      expect(share(stage, 'Merchant')).toBeLessThan(.15);
      expect(share(stage, 'Mill hand')).toBeLessThan(.08);
    }
    for (const title of ['Baker', 'Innkeeper', 'Carter', 'Washer', 'Servant']) expect(count(medieval, title)).toBeGreaterThan(0);
    for (const title of ['Shop assistant', 'Cook', 'Care worker', 'Assembler', 'Mechanic', 'Electrician']) {
      expect(count(modern, title)).toBeGreaterThan(0);
      expect(count(medieval, title) + count(camp, title)).toBe(0);
    }
    expect(count(camp, 'Baker') + count(camp, 'Servant') + count(modern, 'Carter') + count(modern, 'Washer')).toBe(0);
  });

  test('someone followed before there were as many trades keeps their own', () => {
    const place = modern.place;
    const hand = modern.walkers.find((w) => !w.p.notable && !w.p.served && w.work.title === 'Mill hand' && ageAt(w.p, place.year) >= 20 && ageAt(w.p, place.year) < 30)!.p;
    const other = modern.walkers.find((w) => !w.p.notable && !w.p.served && w.work.title === 'Cook' && ageAt(w.p, place.year) >= 20 && ageAt(w.p, place.year) < 30)!.p;
    const book = new StreetRegister(place.seed);
    book.remember(hand, modern.families, place);
    book.remember(other, modern.families, place);
    const old = JSON.parse(book.serialize());
    delete old.works;
    // The shorter list had them at something that today's pick would not give them.
    old.people.find((row: number[]) => row.slice(0, 4).join('.') === other.id)[11] = old.names.push('Merchant') - 1;
    const loaded = new StreetRegister(place.seed, JSON.stringify(old));
    expect(occupation(loaded.get(hand.id)!, place).title).toBe('Mill hand');
    expect(occupation(loaded.get(other.id)!, place).title).toBe('Merchant');
    expect(occupation(new StreetRegister(place.seed, loaded.serialize()).get(other.id)!, place).title).toBe('Merchant');
  });

  test('captions and thoughts fit the age, and nobody is at a market that is not there', () => {
    expect(camp.ground.market).toBe(false);
    expect(ancient.ground.market).toBe(true);
    const infant = new Set(['Warm and still.', 'A familiar voice is close by.', 'That tastes good.', 'Somebody is carrying me.', 'All the faces I know are here.', 'I want to be held.']);
    const seen = new Set<string>();
    const wrong: string[] = [];
    const read = (w: Walker, stage: Stage) => {
      const age = ageAt(w.p, stage.place.year);
      const idle = ['Child', 'Small child', 'Pupil', 'Elder'].includes(w.work.title);
      for (const h of w.plan) {
        seen.add(h.title);
        const bad = (idle && /to work$/.test(h.title)) ||
          (w.work.title === 'Pupil' && h.title === 'Running a morning errand') ||
          (age < 5 && !infant.has(h.thought)) ||
          (age < 16 && h.thought.includes('as a child')) ||
          (age < 13 && h.thought.includes('little ones')) ||
          (!stage.ground.market && h.title === 'At the market');
        if (bad) wrong.push(`${w.work.title}, ${age}: ${h.title}, "${h.thought}"`);
      }
    };
    for (const stage of [camp, ancient, modern]) {
      for (let day = 0; day < 8; day++) {
        const weather = conditions(stage.place, earth, day);
        for (const w of stage.walkers) {
          planDay(w, stage.ground, weather);
          read(w, stage);
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
    for (const title of ['Walking to school', 'Going out to play', 'Seeing to the house', 'Going back to play', 'Heading back home', 'Sharing the gathering', 'At the market']) {
      expect(seen).toContain(title);
    }
    const everyone = [...modern.walkers, ...ancient.walkers];
    expect(['Pupil', 'Child', 'Elder', 'Merchant'].map((t) => whereabout(everyone.find((w) => w.work.title === t)!.work))).toEqual(['At school', 'At play', 'At home', 'At work']);
  });

  test('someone followed in a world saved before keeps their work, unless nobody could have it', () => {
    const place = ancient.place;
    const grown = ancient.walkers.filter((w) => !w.p.notable && !w.p.served && ageAt(w.p, place.year) >= 18 && ageAt(w.p, place.year) < 30);
    const trader = grown.find((w) => w.work.title === 'Merchant')!.p;
    const serving = ['Merchant', 'Baker', 'Innkeeper', 'Carter', 'Washer', 'Servant'];
    const woman = grown.find((w) => w.p.female && serving.includes(w.work.title) && w.p.id !== trader.id)!.p;
    const book = new StreetRegister(place.seed);
    book.remember(trader, ancient.families, place);
    book.remember(woman, ancient.families, place);
    const old = JSON.parse(book.serialize());
    delete old.trades;
    delete old.works;
    const work = (id: string, title: string) => {
      old.people.find((row: number[]) => row.slice(0, 4).join('.') === id)[11] = old.names.push(title) - 1;
    };
    // As the even pick of old had it.
    work(trader.id, 'Scribe');
    work(woman.id, 'Soldier');
    let loaded = new StreetRegister(place.seed, JSON.stringify(old));
    expect(occupation(loaded.get(trader.id)!, place).title).toBe('Scribe');
    expect(occupation(loaded.get(woman.id)!, place).title).not.toBe('Soldier');
    loaded = new StreetRegister(place.seed, loaded.serialize());
    expect(occupation(loaded.get(trader.id)!, place).title).toBe('Scribe');
  });
});

describe('family at home', () => {
  const eras = [examplePlace(0), examplePlace(2), examplePlace(4), examplePlace(5)];
  const at = (w: Walker, kind: string, last = false) => {
    const found = w.plan.filter((h) => h.kind === kind);
    return found[last ? found.length - 1 : 0]?.start;
  };

  test('the followed one\'s household is in the streets, however many of them the town was drawn with', () => {
    for (const place of eras) {
      const stage = new Stage(place, earth, new StreetRegister(place.seed));
      const count = stage.walkers.length;
      let looked = 0;
      for (const { p } of stage.walkers.filter((w) => !w.p.notable).slice(0, 60)) {
        stage.select(p);
        const kin = stage.families.kin(p, place.culture, place.year);
        const mates = household(stage.families, p, kin, place.year);
        expect(stage.housemates().map((w) => w.p.id).sort()).toEqual(mates.map((k) => k.person.id).sort());
        // Every partner and every parent of a young child is there to be met.
        for (const k of mates) expect(stage.people.has(k.person.id)).toBe(true);
        looked += mates.length;
        expect(stage.walkers.length).toBe(count);
        expect(stage.people.size).toBe(count);
      }
      expect(looked).toBeGreaterThan(40);
    }
  });

  test('those under one roof rise, eat and go to bed together, in every season', () => {
    for (const place of eras) {
      const stage = new Stage(place, earth, new StreetRegister(place.seed));
      for (const day of [0, 1, 91, 182, 274]) {
        const weather = conditions(place, earth, day);
        const homes = new Map<number, Walker[]>();
        for (const w of stage.walkers) {
          planDay(w, stage.ground, weather);
          homes.set(w.house, [...(homes.get(w.house) ?? []), w]);
        }
        let shared = 0;
        for (const [first, ...rest] of homes.values()) {
          // The last meal of any day is two hours before the end of the list, whatever the day holds.
          const supper = (w: Walker) => w.plan.at(-3)!.start;
          for (const other of rest) {
            expect(other.home).toEqual(first.home);
            expect(other.plan[1].start).toBe(first.plan[1].start);
            expect(supper(other)).toBe(supper(first));
            expect(at(other, 'sleep', true)).toBe(at(first, 'sleep', true));
            shared++;
          }
        }
        expect(shared).toBeGreaterThan(20);
      }
    }
  });

  test('at supper they sit round one table in the opened house', () => {
    const place = examplePlace(2), stage = new Stage(place, earth, new StreetRegister(place.seed));
    const w = stage.walkers.find((w) => !w.p.notable && household(stage.families, w.p, stage.families.kin(w.p, place.culture, place.year), place.year).length >= 2)!;
    stage.select(w.p);
    const supper = w.plan.find((h) => h.title === 'Sharing supper')!;
    const table = [w, ...stage.housemates()];
    for (const one of table) position(one, supper.start + 5, stage.ground);
    const house = stage.ground.houseAt(w.home)!;
    const spot = stage.ground.project(house.u, house.v);
    for (const one of table) {
      expect(one.indoors).toBe(true);
      expect(one.plan[one.index].kind).toBe('meal');
      expect(Math.hypot(one.x - spot.x, (one.y - spot.y + 13) * 2)).toBeLessThan(30);
    }
    expect(new Set(table.map((one) => one.x + ',' + one.y)).size).toBe(table.length);
  });

  test('whoever lives alone does not eat with a family that is not there', () => {
    const place = examplePlace(2), stage = new Stage(place, earth, new StreetRegister(place.seed));
    const alone = stage.walkers.filter((w) => !household(stage.families, w.p, stage.families.kin(w.p, place.culture, place.year), place.year).length);
    expect(alone.length).toBeGreaterThan(0);
    for (const w of alone) {
      for (const h of w.plan) expect(h.title + h.why + h.thought).not.toMatch(/Sharing (supper|breakfast)|household shares|with family|somebody else|who got home/);
    }
  });
});

describe('the days that change a life', () => {
  const eras = [examplePlace(0), examplePlace(2), examplePlace(4), examplePlace(5)];
  const open = (place: PlaceContext) => new Stage(place, earth, new StreetRegister(place.seed));
  /** Follows `p` and shows the first day on which `moment` has come. */
  const goTo = (stage: Stage, p: Life, moment: number) => {
    stage.jumpTo(moment, 600);
    stage.date = stage.skip!.date;
    stage.dawn();
    stage.select(p);
    return stage.people.get(p.id)!;
  };
  const kinOf = (stage: Stage, p: Life) => stage.families.kin(p, stage.place.culture, stage.place.year + 14);
  const ordered = (stage: Stage) => {
    for (const w of stage.walkers) {
      expect(w.plan[0].start).toBe(0);
      for (let i = 1; i < w.plan.length; i++) expect(w.plan[i].start).toBeGreaterThan(w.plan[i - 1].start);
      expect(w.plan.at(-1)!.start).toBeLessThan(1440);
    }
  };
  /** Looks through the town for somebody to whom something is about to happen. */
  function find<T>(stage: Stage, look: (p: Life) => T | undefined | false | null): [Life, T] {
    for (const { p } of stage.walkers) {
      if (p.notable || deadAt(p, stage.place.year)) continue;
      const found = look(p);
      if (found) return [p, found];
    }
    throw new Error('nobody in ' + stage.place.year);
  }
  const coming = (stage: Stage, moment: number) => moment > stage.place.year + 0.5 && moment < stage.place.year + 12;

  test('a wedding is walked to, vowed and feasted by the two who marry', () => {
    for (const place of eras) {
      const stage = open(place);
      const [p, partner] = find(stage, (p) => {
        if (!coming(stage, p.marriage) || livesAt(p, p.marriage + DAY) !== place.cell || deadAt(p, p.marriage + 2 * DAY)) return null;
        const other = stage.families.partnerOf(p, place.culture);
        return other && !deadAt(other, p.marriage + 2 * DAY) ? other : null;
      });
      const w = goTo(stage, p, p.marriage), other = stage.people.get(partner.id)!;
      ordered(stage);
      expect(w.dress).toBe(p.female ? 'bride' : 'groom');
      const rite = w.plan.find((h) => h.rite)!.rite!;
      expect(rite.kind).toBe('wedding');
      expect(rite.era).toBe(eraOf(place));
      expect(other.plan.find((h) => h.rite)!.rite).toEqual(rite);
      for (const one of [w, other]) {
        position(one, rite.arrives + 5, stage.ground);
        expect(one.indoors).toBe(false);
        expect(Math.hypot(one.u - rite.at.u, one.v - rite.at.v)).toBeLessThan(1);
      }
      expect(w.plan.map((h) => h.title)).toContain('At the wedding feast');
    }
  });

  test('a death in the family is buried at the burial ground, and mourned after', () => {
    for (const place of eras) {
      const stage = open(place);
      const [p, dead] = find(stage, (p) =>
        kinOf(stage, p).find(({ person, relation }) =>
          (relation === 'Mother' || relation === 'Father' || relation === 'Partner') && person.death !== null && !person.struck &&
          coming(stage, person.death) && livesAt(person, person.death) === place.cell && livesAt(p, person.death) === place.cell &&
          ageAt(p, person.death) >= 5 && !deadAt(p, person.death + 40 * DAY) && !declineOf(p, person.death + DAY) &&
          !(Math.abs(p.marriage - person.death) < 2 * DAY)
        )?.person);
      const w = goTo(stage, p, dead.death!);
      ordered(stage);
      expect(w.dress).toBe('mourning');
      const rite = w.plan.find((h) => h.rite)!.rite!;
      expect(rite).toMatchObject({ kind: 'funeral', key: dead.key });
      position(w, rite.arrives + 20, stage.ground);
      const ground = stage.ground.graveyard!;
      expect(Math.hypot(w.u - ground.u, w.v - ground.v)).toBeLessThan(5);
      expect(w.plan.some((h) => h.title.includes(dead.name.split(' ')[0]))).toBe(true);
      expect(stage.gatherings().rites).toContainEqual(rite);
      // The dead are not about the streets.
      expect(stage.people.get(dead.id)?.gone ?? true).toBe(true);

      const later = goTo(stage, p, dead.death! + 2 * DAY);
      ordered(stage);
      expect(later.dress).toBe('mourning');
      expect(later.plan.some((h) => h.rite?.key === dead.key)).toBe(false);
    }
  });

  test('a natural death has a cause, and can be seen coming over weeks', () => {
    for (const place of eras) {
      const stage = open(place);
      const [p, days] = find(stage, (p) => {
        if (p.death === null || p.struck || !coming(stage, p.death) || ageAt(p, p.death) < 20) return null;
        const days = (p.death - (declineOf(p, p.death - DAY)?.ailment.days ?? 0) * DAY);
        return livesAt(p, p.death) === place.cell && livesAt(p, days) === place.cell && p.marriage < days ? declineOf(p, p.death - DAY)!.ailment.days : null;
      });
      expect(howDied(p)).toMatch(/^of /);
      const early = goTo(stage, p, p.death! - days * 0.8 * DAY);
      expect(early.frail).toBe(true);
      ordered(stage);
      const last = goTo(stage, p, p.death! - 2 * DAY);
      ordered(stage);
      expect(last.plan.every((h) => h.abed)).toBe(true);
      position(last, 700, stage.ground);
      expect(last.indoors).toBe(true);
    }
  });

  test('a birth keeps the mother from her work, and the day is about the child', () => {
    for (const place of eras) {
      const stage = open(place);
      const [p, child] = find(stage, (p) =>
        p.female && kinOf(stage, p).find(({ person, relation }) =>
          (relation === 'Son' || relation === 'Daughter') && coming(stage, person.born) && livesAt(p, person.born) === place.cell &&
          !deadAt(p, person.born + 60 * DAY) && !deadAt(person, person.born + 60 * DAY) && !declineOf(p, person.born + DAY)
        )?.person);
      const w = goTo(stage, p, child.born);
      ordered(stage);
      expect(w.plan.map((h) => h.title)).toContain('In labour');
      expect(w.plan.some((h) => h.title === 'Holding ' + child.name.split(' ')[0] + ' for the first time')).toBe(true);
      expect(w.plan.some((h) => h.kind === 'work')).toBe(false);
    }
  });

  test('the burial ground is open ground that nothing is built or grown on', () => {
    for (let i = 0; i < examples.length; i++) {
      const ground = new Ground(examplePlace(i), earth);
      if (!ground.sites.has('burial')) continue;
      const at = ground.graveyard!;
      expect(at).not.toBeNull();
      const over = ground.props.filter((p) => p.kind !== 'grave' && Math.abs(p.u - at.u) < GRAVEYARD && Math.abs(p.v - at.v) < GRAVEYARD);
      expect(over.map((p) => p.kind)).toEqual([]);
      for (const site of ground.sites.get('burial')!) expect(ground.wet(site.u, site.v)).toBe(false);
    }
  });

  test('plans stay whole on every one of a family\'s days', () => {
    for (const place of eras) {
      const stage = open(place);
      let days = 0;
      for (const { p } of stage.walkers.filter((w) => !w.p.notable && !deadAt(w.p, place.year)).slice(0, 12)) {
        const dates = [p, ...kinOf(stage, p).map((k) => k.person)].flatMap((q) => [q.born, q.marriage, q.death, q.death === null || !buried(q) ? null : q.death - 2 * DAY])
          .filter((d): d is number => d !== null && d > place.year && d < place.year + 20);
        for (const date of dates) {
          goTo(stage, p, date);
          ordered(stage);
          days++;
        }
      }
      expect(days).toBeGreaterThan(5);
    }
  }, 30_000);
});

describe('the header of a struck town', () => {
  const base = examplePlace(2);
  const town = { ...base.settlement!, population: 0, ruined: true };
  const struck = (wild: Partial<NonNullable<PlaceContext['wild']>>, extra: Partial<PlaceContext> = {}) => {
    const place: PlaceContext = { ...base, settlement: town, wild: { burnt: -1, fallout: true, dark: false, peak: 90000, ...wild }, ...extra };
    return townLine(place, new Ground(place, earth));
  };

  test('does not say nobody while the district\'s people walk its streets', () => {
    expect(struck({ burnt: 0, struck: true }, { population: 33227 })).toEqual(['Burnt', '33,227 people round about']);
    expect(struck({ burnt: 0, struck: true }, { population: 0 })).toEqual(['Burnt', 'nobody']);
  });

  test('its survivors shelter apart among the ruins, not all at one door', () => {
    const place: PlaceContext = { ...base, settlement: town, population: 33227, wild: { burnt: 0, struck: true, fallout: true, dark: false, peak: 90000 } };
    const stage = new Stage(place, earth, new StreetRegister(place.seed));
    expect(stage.walkers.length).toBe(30);
    // Doorsteps a couple of houses apart count as different places.
    const places = new Set(stage.walkers.map((w) => `${Math.round(w.home.u / 4)},${Math.round(w.home.v / 4)}`));
    expect(places.size).toBeGreaterThan(5);
  });

  test('calls a town that has been built again what it is, and draws no ash on it', () => {
    const back = { ...town, population: 89841, ruined: false };
    for (const wild of [{ burnt: 70, struck: true }, { burnt: 70 }]) {
      const place: PlaceContext = { ...base, settlement: back, wild: { fallout: false, dark: false, peak: 90000, ...wild } };
      expect(townLine(place, new Ground(place, earth))[0]).toMatch(/^(Burnt|Bombed)$/);
      const again: PlaceContext = { ...place, wild: { ...place.wild!, rebuilt: true } };
      const ground = new Ground(again, earth);
      expect(ground.scorch).toBe(0);
      expect(townLine(again, ground)[0]).toBe(back.kind);
    }
  });

  test('speaks of bombs only where one fell', () => {
    expect(struck({ burnt: 3 })[0]).toBe('Bombed');
    expect(struck({})[0]).toBe('Poisoned ground');
  });
});

describe('each city is itself', () => {
  const spots = [[12.5, 41.9], [31.2, 30], [-9.14, 38.7], [-71.9, -13.5], [-60, -3.1], [37.6, 55.7], [-3, 16.8], [106.8, -6.2], [116.4, 39.9], [83, 25.3]];
  const town = (lon: number, lat: number) => new Ground(examplePlace(2, 300, cellAt(lon, lat)), earth);

  test('places differ in plan, water and landmark', () => {
    const towns = spots.map(([lon, lat]) => town(lon, lat));
    expect(new Set(towns.map((g) => g.layout.kind)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(towns.map((g) => g.landmark)).size).toBeGreaterThanOrEqual(4);
    const shapes = towns.map((g) => g.props.map((p) => p.kind[0] + Math.round(p.u) + ',' + Math.round(p.v)).join(' '));
    expect(new Set(shapes).size).toBe(towns.length);
  });

  test('a city keeps its plan, landmark and walls as it grows, and ruins stay where it shrank', () => {
    const early = examplePlace(2, 300);
    const late: PlaceContext = {
      ...early,
      year: 1900,
      population: 400000,
      settlement: { ...early.settlement!, population: 400000, kind: 'city' },
      techniques: [...early.techniques, 'factories', 'steam', 'railways'],
    };
    const a = new Ground(early, earth), b = new Ground(late, earth);
    expect(b.layout.streets).toEqual(a.layout.streets);
    expect(b.landmark).toBe(a.landmark);
    expect(b.radius).toBeGreaterThan(a.radius);
    const fixed = (g: Ground) => g.props.filter((p) => ['landmark', 'wall', 'gate'].includes(p.kind)).map((p) => [p.kind, p.u, p.v]);
    expect(fixed(b)).toEqual(fixed(a));
    const shrunk = new Ground(early, earth, { reach: b.radius, burned: false });
    expect(shrunk.props.some((p) => p.kind === 'ruin')).toBe(true);
  });

  test('the centuries after today bring their own structures', () => {
    const place = examplePlace(5);
    const later = ['robotics', 'gene-medicine', 'maglev', 'rockets', 'vertical-farming', 'fusion', 'climate-engineering', 'arcologies', 'sea-cities', 'neural-links', 'space-colonies'];
    const now = new Set(new Ground(place, earth).props.map((p) => p.kind));
    const then = new Set(new Ground({ ...place, techniques: [...place.techniques, ...later] as PlaceContext['techniques'] }, earth).props.map((p) => p.kind));
    for (const kind of ['arcology', 'farmtower', 'fusion', 'biodome', 'pad', 'scrubber', 'platform', 'maglev'] as const) {
      expect([kind, now.has(kind), then.has(kind)]).toEqual([kind, false, true]);
    }
  });
});

describe('time passing while you watch', () => {
  test('lapsing from the street leaves the same world as running it from the map', () => {
    const watched = createEngine(earth, 'hearth'), run = createEngine(earth, 'hearth');
    watched.advanceTo(-9900);
    let date = watched.year;
    // Ten years a second at sixty frames a second, looking at a place after every move.
    const rate = yearsPerSecond(SPEEDS[SPEEDS.length - 1]);
    for (let frame = 0; frame < 600; frame++) {
      date += rate / 60;
      const target = nextTarget(date, rate, watched.year);
      if (target === null) continue;
      watched.advanceTo(target);
      watched.place(cellAt(44.4, 32.5));
    }
    expect(watched.year).toBeGreaterThan(-9810);
    run.advanceTo(watched.year);
    expect(watched.year).toBe(run.year);
    expect(watched.hash()).toBe(run.hash());
  }, 60_000);

  test('slow speeds leave history alone until a whole step has gone by', () => {
    expect(nextTarget(1500.5, yearsPerSecond(SPEEDS[2]), 1500)).toBe(null);
    expect(nextTarget(1501, yearsPerSecond(SPEEDS[2]), 1500)).toBeGreaterThan(1500);
    expect(nextTarget(1500, 0, 1500)).toBe(null);
  });

  test('the date runs on past the end of the year', () => {
    const place = examplePlace(3), stage = new Stage(place, earth, new StreetRegister(place.seed));
    stage.rate = 1440;
    for (let i = 0; i < 400; i++) stage.tick(1);
    expect(stage.date).toBeGreaterThan(place.year + 1);
  });
});

describe('water and the sea to come', () => {
  // The Danube delta, the Ganges, the Nile, the Thames, the Tagus mouth, Lagos and a bend of the Amazon.
  const spots = [[29.6, 45.2], [83, 25.3], [31.2, 30.1], [-0.1, 51.5], [-9.14, 38.7], [3.4, 6.45], [-60, -3.1]];

  /** Share of all outdoor moments spent in the water, off every bridge. */
  function soaked(place: PlaceContext) {
    const stage = new Stage(place, earth, new StreetRegister(place.seed));
    const g = stage.ground;
    const bridges = g.layout.streets.filter((s) => s.bridge).flatMap((s) => s.points);
    let wet = 0, seen = 0;
    for (let minute = 240; minute < 1440; minute += 4) {
      for (let i = 0; i < stage.walkers.length; i += 3) {
        const w = stage.walkers[i];
        position(w, minute, g);
        if (w.indoors || w.ride === 'rail') continue;
        seen++;
        if (g.depth(w.u, w.v) > 0.15 && !bridges.some((p) => Math.hypot(p.u - w.u, p.v - w.v) < 1.4)) wet++;
      }
    }
    expect(seen).toBeGreaterThan(500);
    return wet / seen;
  }
  const town = (lon: number, lat: number, index = 2): PlaceContext => {
    const cell = cellAt(lon, lat), place = examplePlace(index, undefined, cell);
    return { ...place, settlement: { ...place.settlement!, population: 60000, port: true }, population: 60000 };
  };

  test('nobody walks on water', () => {
    for (const [lon, lat] of spots) {
      expect([lon, soaked(town(lon, lat))]).toEqual([lon, 0]);
      expect([lon, soaked(town(lon, lat, 5))]).toEqual([lon, 0]);
      const later = town(lon, lat, 5);
      expect([lon, soaked({ ...later, future: { seaRise: 4, flooded: 0.5, warming: 4 } })]).toEqual([lon, 0]);
    }
  }, 60_000);

  test('a town on a river has bridges that people use', () => {
    const stage = new Stage(town(83, 25.3), earth, new StreetRegister('hearth-street'));
    const g = stage.ground;
    expect(g.layout.stream).not.toBeNull();
    expect(g.layout.streets.some((s) => s.bridge)).toBe(true);
    const over = new Set<string>();
    for (let minute = 240; minute < 1440; minute += 3) {
      for (const w of stage.walkers) {
        position(w, minute, g);
        if (!w.indoors && g.layout.riverDepth(w.u, w.v) > 0.3) over.add(w.p.id);
      }
    }
    expect(over.size).toBeGreaterThan(5);
  });

  test('the street shows what history says the city has done', () => {
    const place = town(-9.14, 38.7, 5);
    const city = (more: Partial<NonNullable<PlaceContext['settlement']>>, flooded = 0) =>
      new Ground({
        ...place,
        techniques: [...place.techniques, 'sea-cities', 'arcologies', 'rockets'],
        settlement: { ...place.settlement!, seawall: false, afloat: false, arcology: false, spaceport: false, ...more },
        future: { seaRise: flooded * 8, flooded, warming: 3 },
      }, earth);
    const count = (g: Ground, kind: string) => g.props.filter((p) => p.kind === kind).length;
    const plain = city({});
    for (const kind of ['seawall', 'platform', 'arcology', 'pad']) expect([kind, count(plain, kind)]).toEqual([kind, 0]);
    expect(plain.props.some((p) => p.drowned)).toBe(false);
    expect(count(city({ seawall: true }), 'seawall')).toBeGreaterThan(20);
    expect(count(city({ afloat: true }), 'platform')).toBeGreaterThan(5);
    expect(count(city({ arcology: true }), 'arcology')).toBeGreaterThan(0);
    expect(count(city({ spaceport: true }), 'pad')).toBe(1);
    const drowned = city({}, 0.45);
    expect(drowned.rise).toBeGreaterThan(0);
    expect(drowned.props.filter((p) => p.drowned).length).toBeGreaterThan(8);
    expect(drowned.wet(0, 0)).toBe(false);
    // The plan is the same city underneath.
    expect(drowned.layout).toBe(plain.layout);
    // A ruin past today carries no flags, and its people's old knowledge builds nothing there.
    const ruin = new Ground({
      ...place,
      techniques: [...place.techniques, 'sea-cities', 'arcologies', 'rockets'],
      settlement: { ...place.settlement!, ruined: true, population: 0 },
      future: { seaRise: 4, flooded: 0.5, warming: 3 },
    }, earth);
    expect([ruin.afloat, ruin.arcology, ruin.spaceport]).toEqual([false, false, false]);
  });
});
