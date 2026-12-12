/**
 * Following one people, state or town: where they stand, what is told of them and how often, who
 * carries on when they are gone, the guesses at wars, and what is kept when a world is branched.
 */
import { describe, expect, test } from 'bun:test';
import { concernWith, fares, foeOf, leadOf, names, standingOf, warsNow, type Who } from '../src/app/following.ts';
import { ASK_SECONDS, OUTCOME_SECONDS, Rooting, winnerOf, type Ground } from '../src/app/rooting.ts';
import { begun, carryOn, cutRooting, highPoint, linkAt, mark, paceOf, remember, tallyOf, trendOf, type RootingData, type Tiding } from '../src/app/tale.ts';
import { artsTold, Crier, nth, placeInWorld, readingTime, speak } from '../src/app/tidings.ts';
import { warsOf } from '../src/app/wars.ts';
import { watchYearsPerSecond } from '../src/shared/time.ts';
import type { Scourges } from '../src/shared/scourge.ts';
import { Cause, type ChronicleEvent, type CityInfo, type CultureInfo, type Obituary, type PlaceContext, type League, type PolityInfo, type Technique, type Tie, type WarRecord, type WorldSnapshot } from '../src/shared/world.ts';

const LAND = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

interface Sketch {
  year?: number;
  /** For each cell: people, culture, state. */
  cells: [people: number, culture: number, state: number][];
  cultures?: [id: number, name: string, parent?: number][];
  states?: (Partial<PolityInfo> & { id: number; name: string })[];
  towns?: (Partial<CityInfo> & { id: number; name: string; cell: number })[];
  wars?: WarRecord[];
  strife?: number[];
  ties?: Tie[];
  leagues?: League[];
}

/** A world of ten cells. */
function world({ year = 1000, cells, cultures = [[1, 'Alar'], [2, 'Besh'], [3, 'Corin']], states = [], towns = [], wars, strife = [], ties, leagues }: Sketch): WorldSnapshot {
  const at = (i: number) => cells[i] ?? [0, 0, 0];
  const layer = (pick: (i: number) => number) => LAND.map(pick);
  return {
    year,
    cells: {
      population: layer((i) => at(i)[0]),
      culture: layer((i) => at(i)[1]),
      polity: layer((i) => at(i)[2]),
      faith: layer(() => 0),
      strife: layer((i) => strife[i] ?? 0),
    } as unknown as WorldSnapshot['cells'],
    polities: states.map((s) => ({ hue: 10, government: 'kingdom', capital: cells.findIndex((c) => c[2] === s.id), ruler: 'Ada', founded: 900, population: cells.reduce((sum, c) => sum + (c[2] === s.id ? c[0] : 0), 0), areaKm2: 1000, overlord: 0, atWarWith: [], ...s })) as PolityInfo[],
    cities: towns.map((t) => ({ population: 2000, kind: 'town', polity: at(t.cell)[2], founded: 900, capital: false, port: false, walled: false, ruined: false, ...t })) as CityInfo[],
    cultures: cultures.map(([id, name, parent = 0]) => ({ id, name, parent, hue: id * 30, born: -10000 })) as unknown as CultureInfo[],
    faiths: [],
    routes: [],
    stats: { population: cells.reduce((sum, c) => sum + c[0], 0) } as WorldSnapshot['stats'],
    ...(wars ? { warLog: wars } : null),
    ...(ties ? { ties } : null),
    ...(leagues ? { leagues } : null),
  };
}

const war = (id: number, over: Partial<WarRecord> = {}): WarRecord => ({ id, sides: [1, 2], names: ['Arn', 'Bol'], hues: [1, 2], began: 1000, cell: 3, taken: [0, 0], held: [0, 0], dead: [0, 0], ...over });
/** One province of Arn gone hungry that year. */
const famine = (year: number): Scourges => ({ strikes: [year, 0, 100, 0.05, -1], names: {}, sent: [] });
const event = (over: Partial<ChronicleEvent> & { id: number; text: string }): ChronicleEvent => ({ year: 1000, kind: 'state', cell: -1, importance: 1, ...over });
const ALAR: Who = { kind: 'culture', id: 1 };
const ARN: Who = { kind: 'state', id: 1 };

/** Two states of about the same size, and a small one. */
const powers = (year: number, over: Partial<Sketch> = {}): WorldSnapshot =>
  world({ year, cells: [[4e6, 1, 1], [2e6, 1, 1], [5e6, 2, 2], [1e6, 3, 3]], states: [{ id: 1, name: 'Arn' }, { id: 2, name: 'Bol' }, { id: 3, name: 'Cus' }], towns: [{ id: 1, name: 'Arnton', cell: 0, capital: true }, { id: 2, name: 'Midway', cell: 1 }, { id: 3, name: 'Bolton', cell: 2, capital: true }], ...over });

/** A follower with a clock of its own, which asks the world nothing it is not given. */
function watcher(first: WorldSnapshot, over: Partial<Ground> = {}, saved?: RootingData) {
  const time = { now: 0 };
  const techniques: Technique[] = [];
  const events: ChronicleEvent[] = [];
  const ground: Ground = {
    land: LAND,
    events: () => events,
    nameOf: (cell) => (cell === 3 ? 'the Ford' : ''),
    place: async () => ({ techniques: [...techniques] }) as unknown as PlaceContext,
    changed: () => {},
    altered: () => {},
    ...over,
  };
  const rooting = new Rooting(ground, first, saved, () => time.now);
  /** Lets time go by and gives everything said. */
  const listen = (seconds: number, still = false): string[] => {
    const said: string[] = [];
    for (let i = 0; i < seconds * 4; i++) {
      time.now += 250;
      const shown = rooting.tick(still);
      if (shown) said.push(shown.text);
    }
    return said;
  };
  return { rooting, time, listen, techniques, events };
}

describe('where the followed stand', () => {
  test('a people is counted over the land, ranked among peoples, and led by its largest state', () => {
    const now = powers(1000);
    const s = standingOf(ALAR, now, LAND)!;
    expect([s.name, s.people, s.rank, s.of, s.share]).toEqual(['Alar', 6e6, 1, 3, 0.5]);
    expect(leadOf(s)?.name).toBe('Arn');
    expect(s.under).toBeNull();
    expect(s.towns.map((t) => t.name)).toEqual(['Arnton', 'Midway']);
    expect(standingOf({ kind: 'culture', id: 9 }, now, LAND)).toBeNull();
  });

  test('a people under strangers has no state of its own', () => {
    const now = world({ cells: [[100, 1, 2], [900, 2, 2]], states: [{ id: 2, name: 'Bol', capital: 1 }] });
    const s = standingOf(ALAR, now, LAND)!;
    expect(leadOf(s)).toBeNull();
    expect(s.under).toMatchObject({ name: 'Bol', share: 1 });
  });

  test('a state is ranked among those that answer to nobody, and itself', () => {
    const states = [{ id: 1, name: 'Arn' }, { id: 2, name: 'Bol' }, { id: 3, name: 'Cus', overlord: 2 }];
    expect(standingOf(ARN, powers(1000, { states }), LAND)).toMatchObject({ rank: 1, of: 2 });
    expect(standingOf({ kind: 'state', id: 3 }, powers(1000, { states }), LAND)).toMatchObject({ rank: 3, of: 3 });
  });

  test('a town is ranked by its people, and a ruin is still somewhere', () => {
    const towns = [{ id: 1, name: 'Arnton', cell: 0, population: 5000 }, { id: 2, name: 'Midway', cell: 1, population: 9000 }];
    expect(standingOf({ kind: 'town', id: 1 }, powers(1000, { towns }), LAND)).toMatchObject({ people: 5000, rank: 2, of: 2, ruined: false });
    towns[0] = { ...towns[0], ruined: true } as (typeof towns)[0];
    expect(standingOf({ kind: 'town', id: 1 }, powers(1001, { towns }), LAND)).toMatchObject({ people: 0, rank: 0, ruined: true, heart: 0 });
  });

  test('the war that weighs most comes first, with who is ahead from their side', () => {
    const now = powers(1005, { wars: [war(1, { sides: [3, 1], names: ['Cus', 'Arn'], taken: [0, 4] }), war(2, { sides: [2, 1], names: ['Bol', 'Arn'], taken: [5, 0] }), war(3, { ended: 1004 })] });
    const fights = warsNow(standingOf(ARN, now, LAND)!);
    expect(fights.map((f) => [foeOf(f).name, fares(f)])).toEqual([['Bol', 'behind'], ['Cus', 'ahead']]);
  });

  test('names are only found as words of their own', () => {
    expect(names('Arnton has a wall.', 'Arn')).toBe(false);
    expect(names('The king of Arn, at last.', 'Arn')).toBe(true);
  });

  test('news by name concerns them most, news from their land a little, and the rest not at all', () => {
    const now = powers(1000);
    const s = standingOf(ALAR, now, LAND);
    expect(concernWith(s, now, { text: 'The Alar build a temple.', cell: 2 })).toBe(2);
    expect(concernWith(s, now, { text: 'Arn goes to war.', cell: 2 })).toBe(2);
    expect(concernWith(s, now, { text: 'A flood.', cell: 1 })).toBe(1);
    expect(concernWith(s, now, { text: 'A flood.', cell: 2 })).toBe(0);
    expect(concernWith(null, now, { text: 'Arn', cell: 1 })).toBe(0);
  });
});

describe('what is told of them', () => {
  const tell = (who: Who, before: WorldSnapshot, after: WorldSnapshot, events: ChronicleEvent[] = []) => {
    const w = watcher(before);
    w.rooting.follow(who);
    const claimed = w.rooting.hear(after, events);
    return { texts: w.rooting.tale!.moments.map((m) => speak(m.text)), moments: w.rooting.tale!.moments, claimed, ...w };
  };

  test('following begins in silence', () => {
    const w = watcher(powers(1000, { wars: [war(1)] }));
    w.rooting.follow(ARN);
    expect(w.rooting.tale!.moments).toEqual([]);
    expect(w.listen(30)).toEqual([]);
    w.rooting.hear(powers(1001, { wars: [war(1)] }), []);
    expect(w.rooting.tale!.moments).toEqual([]);
  });

  test('a war on them, dated to the year of the snapshot before, with how big the other is', () => {
    const { texts, claimed } = tell(ARN, powers(1000), powers(1002, { wars: [war(7, { sides: [2, 1], names: ['Bol', 'Arn'], began: 1000 })] }), [event({ id: 5, kind: 'war', text: 'Bol goes to war with Arn over the Ford.' })]);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/Bol/);
    expect(texts[0]).toMatch(/Arn/);
    // The chronicle need not tell it a second time.
    expect([...claimed]).toEqual([5]);
  });

  const tie = (kind: Tie['kind'], a: number, b: number, why = 0): Tie => ({ kind, a, b, since: 1000, why });

  test('what is sworn, what is paid and what is broken is theirs', () => {
    const told = (before: Tie[], after: Tie[], over: Partial<Sketch> = {}) => tell(ARN, powers(1000, { ties: before }), powers(1001, { ties: after, ...over })).texts;
    expect(told([], [tie('alliance', 1, 2, Cause.SharedEnemy)])).toEqual(['Arn and Bol swear to stand together: a common enemy.']);
    expect(told([tie('alliance', 1, 2)], [])).toEqual(['The alliance of Arn and Bol is at an end. They are on their own again.']);
    expect(told([], [tie('tribute', 2, 1)])).toEqual(['Arn sends tribute to Bol rather than meet its armies.']);
    expect(told([], [tie('tribute', 2, 1, Cause.Beaten)])).toEqual(['Beaten, Arn keeps its own house and sends tribute to Bol.']);
    expect(told([tie('tribute', 2, 1)], [])).toEqual(['Arn sends Bol no more tribute.']);
    expect(told([tie('rivalry', 1, 2, Cause.Contest)], [tie('rivalry', 1, 2, Cause.Contest | Cause.ColdWar)])).toEqual(['A cold war sets in between Arn and Bol: both hold the bomb, and neither dares to strike.']);
    expect(told([tie('rivalry', 1, 2, Cause.ColdWar)], [tie('rivalry', 1, 2)])).toEqual([]);
    expect(told([tie('alliance', 1, 2), tie('alliance', 1, 3)], [tie('alliance', 1, 3)])).toEqual(['The alliance of Arn and Bol is at an end.']);
    // What others swear is no news of theirs.
    expect(told([], [tie('alliance', 2, 3, Cause.Faith), tie('tribute', 2, 3)])).toEqual([]);
    const league: League = { id: 1, name: 'Concert of Arnton', founded: 1001, cell: 0, members: [1, 2, 3] };
    expect(told([], [], { leagues: [league] })).toEqual(['Arn joins the Concert of Arnton: 3 states promise to bring their quarrels there before they take up arms.']);
  });

  test('the chronicle does not tell an alliance of theirs a second time', () => {
    const sworn = event({ id: 5, kind: 'treaty', importance: 2, text: 'Arn and Bol swear to stand together: they hold one faith.' });
    const { moments, claimed } = tell(ARN, powers(1000), powers(1001, { ties: [tie('alliance', 1, 2, Cause.Faith)] }), [sworn]);
    expect(moments.map((m) => [m.kind, m.event])).toEqual([['tie', 5]]);
    expect(claimed.has(5)).toBe(true);
  });

  test('a friend who joins a war is told as that, on whichever side', () => {
    const theirs = war(1, { sides: [2, 1], names: ['Bol', 'Arn'] });
    const before = powers(1000, { wars: [theirs] });
    const helped = war(2, { sides: [3, 2], names: ['Cus', 'Bol'], aid: 1, why: { by: 'ally', friend: 'Arn', side: 0 } });
    expect(tell(ARN, before, powers(1001, { wars: [theirs, helped] })).texts).toEqual(['Cus keeps its word: it goes to war with Bol to stand by Arn.']);
    const against = war(2, { sides: [3, 1], names: ['Cus', 'Arn'], aid: 1, why: { by: 'ally', friend: 'Bol', side: 0 } });
    expect(tell(ARN, before, powers(1001, { wars: [theirs, against] })).texts[0]).toStartWith('Cus joins the war against Arn, to stand by Bol.');
    const broken = war(2, { sides: [2, 1], names: ['Bol', 'Arn'], why: { by: 'quarrel', betrayal: true } });
    expect(tell(ARN, powers(1000), powers(1001, { wars: [broken] })).texts[0]).toStartWith('Bol breaks its word and attacks its ally Arn over the Ford.');
  });

  test('a city larger than any before is told once, as a first in the world', () => {
    const at = (year: number, population: number) => powers(year, { towns: [{ id: 1, name: 'Arnton', cell: 0, capital: true, population }] });
    const w = watcher(at(1000, 900_000));
    w.rooting.follow(ARN);
    w.rooting.hear(at(1001, 910_000), []);
    const claimed = w.rooting.hear(at(1002, 1_100_000), [event({ id: 8, kind: 'city', importance: 3, text: 'Arnton is the first city of a million people.' })]);
    expect(w.rooting.tale!.moments.filter((m) => m.kind === 'town' || m.kind === 'state').map((m) => m.text)).toEqual(['First in the world: Arnton, a city of Arn, holds a million people.']);
    expect(claimed.has(8)).toBe(true);
  });

  test('a war of strangers is not theirs', () => {
    expect(tell(ARN, powers(1000), powers(1002, { wars: [war(7, { sides: [2, 3], names: ['Bol', 'Cus'] })] })).texts).toEqual([]);
  });

  test('a new ruler, and the first state of a people without one', () => {
    const crowned = powers(1003);
    crowned.polities[0].ruler = 'Eda';
    crowned.polities[2].ruler = 'Ivo';
    const news = tell(ARN, powers(1000), crowned);
    expect(news.rooting.standing && leadOf(news.rooting.standing)?.ruler).toBe('Eda');
    expect(news.listen(40).join(' ')).toContain('Eda');
    expect(news.texts.join(' ')).not.toContain('Ivo');
    const wild = (year: number, states: Sketch['states'], own: number) => world({ year, cells: [[1e5, 1, own], [2e5, 2, 0]], states });
    const { texts, moments } = tell(ALAR, wild(1000, [], 0), wild(1002, [{ id: 4, name: 'Dun', ruler: 'Odo' }], 4));
    expect(texts.join(' ')).toContain('The Alar have a state of their own for the first time: Dun, under Odo');
    expect(Math.max(...moments.map((m) => m.weight))).toBe(5);
  });

  test('passing another is told once it is clear, and not at each wobble', () => {
    const at = (year: number, own: number) => world({ year, cells: [[own, 1, 0], [1e6, 2, 0]] });
    const w = watcher(at(1000, 9e5));
    w.rooting.follow(ALAR);
    w.rooting.hear(at(1001, 1.01e6), []);
    expect(w.rooting.tale!.moments).toEqual([]);
    w.rooting.hear(at(1002, 1.1e6), []);
    expect(w.rooting.tale!.moments.map((m) => m.text)).toContain('The Alar have passed the Besh to become the largest people in the world.');
    const told = w.rooting.tale!.moments.length;
    w.rooting.hear(at(1003, 1.01e6), []);
    w.rooting.hear(at(1004, 1.1e6), []);
    expect(w.rooting.tale!.moments.slice(told).filter((m) => /passed|overtaken/.test(m.text))).toEqual([]);
  });

  test('part of a people becoming a people of its own is not told as a loss', () => {
    const before = world({ year: 1000, cells: [[6e5, 1, 0], [4e5, 1, 0], [9e5, 2, 0]] });
    const after = world({ year: 1010, cells: [[6e5, 1, 0], [4e5, 4, 0], [9e5, 2, 0]], cultures: [[1, 'Alar'], [2, 'Besh'], [4, 'Dorn', 1]] });
    const { texts } = tell(ALAR, before, after);
    expect(texts.join(' ')).toContain('have become a people of their own: the Dorn');
    expect(texts.join(' ')).not.toContain('lost');
  });

  test('famine comes in other words each time', () => {
    const hungry = (year: number) => ({ ...powers(year, { strife: [4, 4] }), scourges: famine(year) });
    const w = watcher(powers(1000));
    w.rooting.follow(ARN);
    for (const year of [1100, 1200, 1700]) {
      w.rooting.hear(powers(year - 5), []);
      w.rooting.hear(hungry(year), []);
    }
    expect(w.rooting.tale!.moments.filter((m) => m.kind === 'famine').map((m) => m.text)).toEqual(['The harvests have failed for most in Arn, and people are starving.', 'Famine is back in Arn, 100 years after the last.', 'The harvests have failed for most in Arn, and people are starving.']);
  });

  test('a long silence is broken by something small, and never by the same thing over and over', () => {
    const w = watcher(powers(1000));
    w.rooting.follow(ARN);
    const said: string[] = [];
    const pace = watchYearsPerSecond(1000);
    for (let s = 1; s <= 400; s++) {
      const now = powers(1000 + s * pace);
      now.polities[0].ruler = 'Eda';
      w.rooting.hear(now, []);
      said.push(...w.listen(1));
    }
    expect(said[0]).toContain('Eda');
    expect(said).toContain('Arnton is the largest town of Arn, with 2,000 people. Midway comes next, with 2,000.');
    expect(said.length).toBeLessThan(12);
    expect(w.rooting.tale!.moments.every((m) => m.weight > 1)).toBe(true);
  });

  test('an art is theirs, a first in the world, or a catching up', () => {
    const now = powers(1000);
    const s = standingOf(ALAR, now, LAND)!;
    const known = new Set<Technique>();
    const first = event({ id: 3, kind: 'invention', year: 990, cell: 0, text: 'The Alar learn to keep records in writing, first in the world.' });
    const writing = artsTold(s, ['writing'], known, [first], now);
    expect(writing).toHaveLength(1);
    expect(known.has('writing')).toBe(true);
    expect(artsTold(s, ['writing'], known, [first], now)).toEqual([]);
    const later = artsTold(s, ['writing'], new Set(), [{ ...first, year: 400, cell: 2, text: first.text.replace('Alar', 'Besh') }], now);
    expect(later[0].text).toContain('The Alar have learned to');
    expect(later[0].text).toContain('600 years after the first people to do so');
  });

  test('a state is introduced the first time and then goes by its name', () => {
    expect(speak('[Arn|the largest state of the Alar], wins.')).toBe('Arn, the largest state of the Alar, wins.');
    expect(speak('[Arn|the largest state of the Alar] wins.')).toBe('Arn, the largest state of the Alar, wins.');
    expect(speak('[Arn|the largest state of the Alar] wins.', () => true)).toBe('Arn wins.');
    expect([1, 2, 3, 11, 12, 21, 112].map(nth)).toEqual(['1st', '2nd', '3rd', '11th', '12th', '21st', '112th']);
    expect(placeInWorld(1)).toBe('the largest');
  });
});

describe('the pace of the news', () => {
  const tiding = (weight: number, kind: Tiding['kind'] = 'other', over: Partial<Tiding> = {}): Tiding => ({ year: 1, kind, text: `Something of weight ${weight}.`, weight, tone: 'plain', cell: -1, ...over });
  /** Seconds between what is said when news pours in without end. */
  const gaps = (make: (i: number) => Tiding): number[] => {
    const crier = new Crier();
    const at: number[] = [];
    for (let ms = 0; ms < 600_000; ms += 250) {
      crier.hear([make(ms / 250)], ms);
      if (crier.next(ms)) at.push(ms / 1000);
    }
    return at.slice(1).map((t, i) => t - at[i]);
  };

  test('is never a flood, however much happens', () => {
    const small = gaps((i) => tiding(2, (['ruler', 'plague', 'people', 'art'] as const)[i % 4]));
    expect(Math.min(...small)).toBeGreaterThanOrEqual(16);
    const great = gaps(() => tiding(5));
    expect(Math.min(...great)).toBeGreaterThanOrEqual(5);
  });

  test('leaves time to read', () => {
    expect(readingTime('Short.')).toBe(4);
    expect(readingTime('x'.repeat(180))).toBeGreaterThan(11);
    const long = gaps(() => tiding(5, 'fall', { text: 'x'.repeat(180) }));
    expect(Math.min(...long)).toBeGreaterThan(11);
  });

  test('puts what matters first, and drops small news that has waited too long', () => {
    const crier = new Crier();
    crier.hear([tiding(2, 'ruler'), tiding(4, 'rank')], 0);
    expect(crier.next(0)?.weight).toBe(4);
    for (let ms = 250; ms < 60_000; ms += 250) expect(crier.next(ms)).toBeNull();
  });

  test('keeps the end of a war back while a guess about it is open', () => {
    const crier = new Crier();
    crier.hear([tiding(4, 'peace', { war: 7 })], 0);
    expect(crier.next(0, 7)).toBeNull();
    expect(crier.next(1000, 8)?.war).toBe(7);
    crier.clear();
    crier.hear([tiding(4, 'peace', { war: 7 })], 2000);
    crier.drop(7);
    expect(crier.next(3000)).toBeNull();
  });
});

describe('when they are gone', () => {
  const taken = (year: number) => world({ year, cells: [[4e6, 1, 2], [2e6, 1, 2], [5e6, 2, 2], [1e6, 3, 3]], states: [{ id: 2, name: 'Bol', capital: 2 }, { id: 3, name: 'Cus' }] });

  test('a state says how it fell and offers who took it and its own people', async () => {
    const obituary = async () => ({ id: 1, ended: 1010, fall: { how: 'conquered', into: 2, name: 'Bol' } }) as unknown as Obituary;
    const w = watcher(powers(1000), { obituary });
    w.rooting.follow(ARN);
    w.rooting.hear(taken(1010), [event({ id: 9, kind: 'collapse', text: 'Bol conquers the last of Arn.' })]);
    await Bun.sleep(5);
    expect(w.rooting.fallen).toBe(true);
    expect(w.rooting.heirs.map((h) => [h.kind, h.name, h.why])).toEqual([['state', 'Bol', 'which took it'], ['culture', 'Alar', 'its people, under Bol now']]);
    expect(w.listen(2)).toHaveLength(1);
    // Nothing more is heard of them, and time going on does no harm.
    w.rooting.hear(taken(1020), []);
    expect(w.rooting.who?.until).toBe(1010);

    // Going on with its people lengthens the same tale.
    expect(w.rooting.follow(ALAR)).toBe(true);
    expect(w.rooting.tale!.line.map((l) => [l.name, l.from, l.until])).toEqual([['Arn', 900, 1010], ['Alar', 1020, undefined]]);
    expect(w.rooting.heirs).toEqual([]);
    expect(w.rooting.fallen).toBe(false);
  });

  test('whoever carries it on is in the course at once, even chosen in the year of the fall', async () => {
    const obituary = async () => ({ id: 1, ended: 1010, fall: { how: 'conquered', into: 2, name: 'Bol' } }) as unknown as Obituary;
    const w = watcher(powers(1000), { obituary });
    w.rooting.follow(ARN);
    w.rooting.hear(taken(1010), []);
    await Bun.sleep(5);
    expect(w.rooting.tale!.course.at(-1)).toEqual([1010, 0, 0, 0, 0]);
    expect(w.rooting.follow({ kind: 'state', id: 2 })).toBe(true);
    const [year, people, rank] = w.rooting.tale!.course.at(-1)!;
    expect([year, rank]).toEqual([1010, 1]);
    expect(people).toBeGreaterThan(0);
  });

  test('the same without a record of its fall', async () => {
    const w = watcher(powers(1000));
    w.rooting.follow(ARN);
    w.rooting.hear(taken(1010), []);
    await Bun.sleep(5);
    expect(w.rooting.who?.how).toBe('Arn is no more.');
    expect(w.rooting.heirs[0]).toMatchObject({ kind: 'state', name: 'Bol', why: 'which holds most of its land' });
  });

  test('a state that breaks apart offers its larger parts for a while, and is stayed with otherwise', () => {
    const whole = powers(1000);
    const broken = powers(1010, { cells: [[1e6, 1, 1], [5e6, 1, 4], [5e6, 2, 2]], states: [{ id: 1, name: 'Arn', affairs: { broke: { year: 1010 } } as unknown as PolityInfo['affairs'] }, { id: 2, name: 'Bol' }, { id: 4, name: 'Dun' }] });
    const w = watcher(whole);
    w.rooting.follow(ARN);
    w.rooting.hear(broken, [event({ id: 3, kind: 'collapse', text: 'Arn breaks apart. 2 successor states rise from it.' })]);
    expect(w.rooting.fallen).toBe(false);
    expect(w.rooting.heirs[0]).toMatchObject({ name: 'Dun', why: 'which rose from it' });
    w.listen(60, true);
    expect(w.rooting.heirs.length).toBeGreaterThan(0);
    w.listen(60);
    expect(w.rooting.heirs).toEqual([]);
    expect(w.rooting.follows(ARN)).toBe(true);
  });

  test('a people absorbed by its neighbours passes on to them', () => {
    const before = world({ year: 1000, cells: [[300, 1, 0], [9000, 2, 0]] });
    const after = world({ year: 1010, cells: [[300, 2, 0], [9000, 2, 0]], cultures: [[2, 'Besh']] });
    const w = watcher(before);
    w.rooting.follow(ALAR);
    w.rooting.hear(after, []);
    expect(w.rooting.who?.how).toContain('The last of the Alar are gone');
    expect(w.rooting.heirs[0]).toMatchObject({ kind: 'culture', name: 'Besh', why: 'who live where they lived' });
    w.rooting.stay();
    expect(w.rooting.heirs).toEqual([]);
    expect(w.rooting.fallen).toBe(true);
  });

  test('a ruined town is still followed, and can be lived in again', () => {
    const town = (year: number, ruined: boolean, population: number) => powers(year, { towns: [{ id: 2, name: 'Midway', cell: 1, ruined, population }] });
    const w = watcher(town(1000, false, 3000));
    w.rooting.follow({ kind: 'town', id: 2 });
    w.rooting.hear(town(1010, true, 0), [event({ id: 4, kind: 'disaster', cell: 1, text: 'Midway is burned to the ground.' })]);
    expect(w.rooting.fallen).toBe(false);
    expect(w.rooting.tale!.moments.map((m) => m.text)).toEqual(['Midway is burned to the ground.']);
    w.rooting.hear(town(1020, true, 0), []);
    w.rooting.hear(town(1100, false, 1200), []);
    expect(w.rooting.standing).toMatchObject({ people: 1200, ruined: false });
    expect(w.rooting.tale!.moments).toHaveLength(2);
  });
});

describe('guessing at wars', () => {
  const start = powers(1000);
  const fought = (year: number, over: Partial<WarRecord> = {}) => powers(year, { wars: [war(7, over)] });

  test('asks once, and says how the guess turned out when it is over', () => {
    const w = watcher(start);
    w.rooting.follow(ARN);
    w.rooting.hear(fought(1001), [], true);
    expect(w.rooting.question).toMatchObject({ war: 7, text: 'Arn has gone to war with Bol over the Ford.' });
    w.rooting.guess(0);
    expect(w.rooting.question).toBeNull();
    w.listen(5);
    w.rooting.hear(fought(1003), [], true);
    expect(w.rooting.outcome).toBeNull();
    w.rooting.hear(fought(1006, { ended: 1006, taken: [0, 9], end: { how: 'worn', side: 0 } }), [], true);
    expect(w.rooting.outcome).toMatchObject({ right: false, text: 'You were wrong: Bol beat Arn in 6 years.' });
    expect(tallyOf(w.rooting.wagers)).toEqual({ right: 0, decided: 1, open: 0 });
    // It is said once: the same news does not come again, and the answer leaves by itself.
    expect(w.listen(OUTCOME_SECONDS + 1).join(' ')).not.toContain('6 years');
    expect(w.rooting.outcome).toBeNull();
  });

  test('a guess is not answered before it has been seen to be taken', () => {
    const w = watcher(start);
    w.rooting.follow(ARN);
    w.rooting.hear(fought(1001), [], true);
    w.rooting.hear(fought(1002, { ended: 1002, taken: [9, 0], end: { how: 'worn', side: 1 } }), [], true);
    w.rooting.guess(0);
    w.listen(1);
    expect(w.rooting.outcome).toBeNull();
    w.listen(4);
    expect(w.rooting.outcome?.right).toBe(true);
  });

  test('goes away by itself, but not while time stands still', () => {
    const w = watcher(start);
    w.rooting.follow(ARN);
    w.rooting.hear(fought(1001), [], true);
    w.listen(3 * ASK_SECONDS, true);
    expect(w.rooting.question).not.toBeNull();
    w.listen(ASK_SECONDS + 1);
    expect(w.rooting.question).toBeNull();
    expect(w.rooting.wagers).toEqual([]);
    // And does not come straight back with the next war.
    w.rooting.hear(powers(1003, { wars: [war(7), war(8, { sides: [2, 1], names: ['Bol', 'Arn'] })] }), [], true);
    expect(w.rooting.question).toBeNull();
  });

  test('is not asked when nobody could doubt it, when it is of no account, or when asked not to', () => {
    const lopsided = watcher(start);
    lopsided.rooting.hear(powers(1001, { wars: [war(7, { sides: [2, 3], names: ['Bol', 'Cus'] })] }), [], true);
    expect(lopsided.rooting.question).toBeNull();
    const quiet = watcher(start);
    quiet.rooting.hear(fought(1001), [], false);
    expect(quiet.rooting.question).toBeNull();
    const big = watcher(start);
    big.rooting.hear(fought(1001, { sides: [2, 1], names: ['Bol', 'Arn'] }), [], true);
    expect(big.rooting.question?.war).toBe(7);
  });

  test('is about wars in doubt: close ones, and a smaller state that dares', () => {
    const asked = (sides: [number, number], cells: Sketch['cells']) => {
      const w = watcher(start);
      w.rooting.hear(powers(1001, { cells, wars: [war(7, { sides })] }), [], true);
      return w.rooting.question !== null;
    };
    expect(asked([1, 2], [[5.5e6, 1, 1], [5e6, 2, 2]])).toBe(true);
    expect(asked([1, 2], [[9e6, 1, 1], [4e6, 2, 2]])).toBe(false);
    expect(asked([2, 1], [[9e6, 1, 1], [4e6, 2, 2]])).toBe(true);
  });

  test('goes by how the war ended', () => {
    const won = (over: Partial<WarRecord>) => winnerOf(warsOf({ polities: [], warLog: [war(1, { ended: 1010, ...over })] })[0]);
    expect(won({ end: { how: 'swallowed', side: 1 } })).toBe(0);
    expect(won({ end: { how: 'broke', side: 0 }, taken: [5, 0] })).toBe(1);
    expect(won({ end: { how: 'worn', side: 0 }, taken: [4, 0] })).toBe(0);
    expect(won({ taken: [1, 1], dead: [10, 10] })).toBeNull();
  });
});

describe('the tale that is kept', () => {
  const tale = () => {
    const t = begun(ARN, 'Arn', 1, 900);
    for (const [year, people, rank] of [[900, 100, 9], [950, 400, 3], [1000, 900, 2], [1050, 800, 2], [1100, 0, 0]]) mark(t, [year, people, rank, 20, people / 1e4], 1);
    for (const year of [920, 1010, 1060]) remember(t, { year, kind: 'other', text: `In ${year}.`, weight: 3, tone: 'plain', cell: -1 });
    t.line[0].until = 1100;
    t.line[0].how = 'It fell.';
    carryOn(t, { kind: 'culture', id: 1, name: 'Alar', hue: 2, from: 1110 }, 'unused');
    t.said = { 'rank:2': 1000, 'art:writing': 1070 };
    return t;
  };

  test('knows whom it was about in each year, and their height', () => {
    expect([800, 1000, 1110, 1500].map((y) => linkAt(tale(), y).name)).toEqual(['Arn', 'Arn', 'Alar', 'Alar']);
    expect(tale().line[0].how).toBe('It fell.');
    expect(highPoint(tale())?.[0]).toBe(1000);
    // Where they stood as high for long, it is the last of those years.
    const long = begun(ARN, 'Arn', 1, 900);
    for (const [year, share] of [[900, 0.1], [1000, 0.2], [1100, 0.195], [1200, 0.1]]) mark(long, [year, 5, 1, 9, share], 1);
    expect(highPoint(long)?.[0]).toBe(1100);
    expect(highPoint(begun(ARN, 'Arn', 1, 900))).toBeNull();
  });

  test('a branch keeps what had been lived and nothing of what came after', () => {
    const data: RootingData = {
      tale: tale(),
      heirs: [{ kind: 'state', id: 2, name: 'Bol', hue: 1, why: 'which took it' }],
      wagers: [{ war: 1, year: 940, names: ['Arn', 'Bol'], pick: 0, ended: 960, right: true }, { war: 2, year: 1020, names: ['Arn', 'Bol'], pick: 1, ended: 1040, right: false }, { war: 3, year: 1060, names: ['Arn', 'Bol'], pick: 1 }],
    };
    const cut = cutRooting(data, (year) => year <= 1030);
    expect(cut.tale!.line).toEqual([{ kind: 'state', id: 1, name: 'Arn', hue: 1, from: 900 }]);
    expect(cut.tale!.course.map((p) => p[0])).toEqual([900, 950, 1000]);
    expect(cut.tale!.moments.map((m) => m.year)).toEqual([920, 1010]);
    expect(cut.tale!.said).toEqual({ 'rank:2': 1000 });
    expect(cut.heirs).toBeUndefined();
    expect(cut.wagers.map((w) => [w.war, w.ended, w.right])).toEqual([[1, 960, true], [2, undefined, undefined]]);
    // The world it was cut from is as it was.
    expect(data.tale!.line).toHaveLength(2);
    expect(cutRooting(data, (year) => year < 800).tale).toBeNull();
  });

  test('a world comes back to whom it followed', () => {
    const first = watcher(powers(1000));
    first.rooting.follow(ARN);
    first.rooting.hear(powers(1010), []);
    const saved = JSON.parse(JSON.stringify(first.rooting.data())) as RootingData;
    const again = watcher(powers(1010), {}, saved);
    expect(again.rooting.follows(ARN)).toBe(true);
    expect(again.rooting.standing?.people).toBe(6e6);
    expect(again.rooting.data()).toEqual(saved);
  });

  test('never grows without end, and keeps what mattered most', () => {
    const t = begun(ARN, 'Arn', 1, 900);
    for (let i = 0; i < 900; i++) remember(t, { year: 900 + i, kind: 'other', text: '', weight: i < 5 ? 5 : 2 + (i % 2), tone: 'plain', cell: -1 });
    expect(t.moments).toHaveLength(500);
    expect(t.moments.slice(0, 5).every((m) => m.weight === 5)).toBe(true);
    remember(t, { year: 2000, kind: 'other', text: '', weight: 1, tone: 'plain', cell: -1 });
    expect(t.moments.at(-1)!.weight).toBeGreaterThan(1);
  });

  test('tells which way they are going from some seconds of watching ago', () => {
    const t = begun(ARN, 'Arn', 1, 0);
    const pace = watchYearsPerSecond(1000);
    for (let s = -60; s <= 0; s += 5) mark(t, [1000 + s * pace, 1000 + s * 10, s < -20 ? 8 : 5, 20, 0.1], pace);
    expect(trendOf(t, 1000, 5, 1000)).toMatchObject({ rank: 1, people: 1 });
    expect(paceOf({ year: 1000 })).toBe(pace);
  });

  test('looking back, the years before the following began are filled in from the past', () => {
    const w = watcher(powers(1000));
    w.rooting.follow(ARN);
    w.rooting.addPast([standingOf(ARN, powers(950), LAND), null, standingOf(ARN, powers(980), LAND), standingOf(ARN, powers(1000), LAND)], [event({ id: 1, year: 940, text: 'Arn is founded.', importance: 2 }), event({ id: 2, year: 960, text: 'Bol is founded.' })]);
    expect(w.rooting.tale!.course.map((p) => p[0])).toEqual([950, 980, 1000]);
    expect(w.rooting.tale!.moments.map((m) => m.text)).toEqual(['Arn is founded.']);
    expect(w.listen(20)).toEqual([]);
  });
});
