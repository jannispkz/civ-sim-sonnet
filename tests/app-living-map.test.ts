import { describe, expect, test } from 'bun:test';
import { CityRecord } from '../src/app/records.ts';
import { Borders, FLIP_BACK, FLIP_SPAN, FRESH_SECONDS } from '../src/atlas/borders.ts';
import { Camera } from '../src/atlas/camera.ts';
import { FLOURISH_SECONDS, Fields, Towns, dotCrowding, dotRadius, fieldTone } from '../src/atlas/growth.ts';
import { stateSize } from '../src/atlas/labels.ts';
import { FACES, NEWS, NEWS_RADIUS, News, newsKind } from '../src/atlas/news.ts';
import { Streams, movesBetween, type Move } from '../src/atlas/streams.ts';
import { Quad, WAR_STRIDE, warQuads } from '../src/atlas/war.ts';
import { Session, Shell } from '../src/app/session.ts';
import { memoryVault } from '../src/app/storage.ts';
import { readEarth } from '../src/earth/node.ts';
import { connect } from '../src/history/client.ts';
import { CELLS, cellAt } from '../src/shared/grid.ts';
import type { ChronicleEvent, CityInfo, HistoryUpdate, PolityInfo } from '../src/shared/world.ts';
import { createRegister } from '../src/street/index.ts';

const place = (id: number, kind: CityInfo['kind'], population = 1000, cell = id): CityInfo => ({ id, kind, population, cell, name: `Town ${id}`, founded: 0, polity: 0, capital: false, port: false, walled: false, ruined: false });
const news = (id: number, kind: ChronicleEvent['kind'], importance: 1 | 2 | 3 = 2, text = ''): ChronicleEvent => ({ id, kind, importance, text, year: 100, cell: 1 });

describe('growth', () => {
  test('makes the first fields visible from afar, and more fields always show more', () => {
    expect(fieldTone(0)).toBe(0);
    expect(fieldTone(5)).toBeGreaterThan(0.2);
    for (let byte = 1; byte < 256; byte++) expect(fieldTone(byte)).toBeGreaterThanOrEqual(fieldTone(byte - 1));
    expect(fieldTone(255)).toBe(1);
  });

  test('lets land just cleared glow until it has settled in, and old farmland lie quiet', () => {
    const fields = new Fields();
    const farmed = new Uint8Array(CELLS);
    const out = new Uint8Array(CELLS * 4);
    farmed[7] = 120;
    const glow = (cell: number) => out[cell * 4 + 3];
    fields.update(farmed, [7, 8], out, null);
    expect([glow(7), glow(8)]).toEqual([0, 0]);
    farmed[8] = 20;
    farmed[7] = 121;
    fields.update(farmed, [7, 8], out, 0.3);
    expect(glow(8)).toBeGreaterThan(150);
    expect(glow(7)).toBe(0);
    let last = glow(8);
    for (let i = 0; i < 70; i++) {
      fields.update(farmed, [7, 8], out, 0.3);
      expect(glow(8)).toBeLessThanOrEqual(last);
      last = glow(8);
    }
    expect(last).toBe(0);
  });

  test('shows nothing as new after a jump, forward or back', () => {
    const fields = new Fields();
    const farmed = new Uint8Array(CELLS);
    const out = new Uint8Array(CELLS * 4);
    fields.update(farmed, [8], out, null);
    farmed[8] = 200;
    fields.update(farmed, [8], out, null);
    expect(out[8 * 4 + 3]).toBe(0);
    farmed[8] = 0;
    fields.update(farmed, [8], out, null);
    farmed[8] = 200;
    fields.update(farmed, [8], out, null);
    expect(out[8 * 4 + 3]).toBe(0);
  });

  test('greets a new town, and one that has become a greater kind of place, once', () => {
    const towns = new Towns();
    towns.update([place(1, 'village')], 10, false);
    expect(towns.born.size + towns.grown.size).toBe(0);
    towns.update([place(1, 'town'), place(2, 'village')], 11, true);
    expect([...towns.born]).toEqual([[2, 11]]);
    expect([...towns.grown]).toEqual([[1, 11]]);
    expect(towns.until).toBe(11 + FLOURISH_SECONDS);
    // It falls back and rises again: that is not news.
    towns.update([place(1, 'village'), place(2, 'village')], 12, true);
    towns.update([place(1, 'town'), place(2, 'village')], 15, true);
    expect(towns.born.size + towns.grown.size).toBe(0);
  });

  test('marks only the largest of many at once, and none after a jump', () => {
    const towns = new Towns();
    towns.update([], 0, false);
    const many = Array.from({ length: 200 }, (_, i) => place(i + 1, 'village', i + 1));
    towns.update(many, 1, true);
    expect(towns.born.size).toBe(24);
    expect(towns.born.has(200)).toBe(true);
    expect(towns.born.has(1)).toBe(false);
    towns.update(many.slice(0, 50), 1.5, false);
    expect(towns.born.size).toBe(0);
    towns.update(many, 2, false);
    expect(towns.born.size).toBe(0);
    expect(towns.until).toBe(-Infinity);
  });

  test('draws larger places as larger dots, smaller where there are thousands, and ruins as none', () => {
    expect(dotRadius(place(1, 'city', 100_000))).toBeGreaterThan(dotRadius(place(2, 'village', 500)));
    expect(dotRadius({ population: 5000, ruined: true })).toBe(0);
    expect(dotCrowding(300)).toBe(1);
    expect(dotCrowding(6000)).toBeLessThan(0.6);
  });
});

describe('borders', () => {
  /** A strip of land along a parallel, the west of it held by 1 and the east by 2. */
  const strip = Array.from({ length: 40 }, (_, i) => cellAt(i * 0.25 + 0.1, 45.1));
  const world = (west: number): Uint16Array => {
    const owner = new Uint16Array(CELLS);
    strip.forEach((c, i) => (owner[c] = i < west ? 1 : 2));
    return owner;
  };
  /** When a square changes hands, as the shader reads it. */
  const when = (b: Borders, c: number) => b.stamp + (b.flip[c] / 255) * FLIP_SPAN - FLIP_BACK;

  test('sweep from the land the winner held, and the loser is still seen ahead of it', () => {
    const borders = new Borders();
    borders.reset(world(10));
    expect(borders.update(world(30), strip, 5, new Map())).toBe(true);
    expect(when(borders, strip[12])).toBeLessThan(when(borders, strip[20]));
    expect(when(borders, strip[20])).toBeLessThan(when(borders, strip[29]));
    expect(borders.before[strip[20]]).toBe(2);
    expect(borders.before[strip[5]]).toBe(1);
    expect(borders.until).toBeGreaterThan(5 + FRESH_SECONDS);
    expect(borders.until).toBeLessThan(5 + FRESH_SECONDS + 1.5);
    // Nothing more happens: in time there is nothing left to show.
    for (let t = 5.3; t < 12; t += 0.3) borders.update(world(30), strip, t, new Map());
    expect(strip.every((c) => borders.flip[c] === 0 && borders.before[c] === (strip.indexOf(c) < 30 ? 1 : 2))).toBe(true);
    expect(borders.ghosts().size).toBe(0);
  });

  test('do nothing at all while nobody gains or loses land', () => {
    const borders = new Borders();
    borders.reset(world(10));
    expect(borders.update(world(10), strip, 5, new Map())).toBe(false);
    expect(borders.until).toBe(-Infinity);
  });

  test('are simply there after a jump to another year', () => {
    const borders = new Borders();
    borders.reset(world(10));
    borders.update(world(30), strip, 5, new Map());
    borders.reset(world(15));
    expect(borders.until).toBe(-Infinity);
    expect(borders.flip.every((v) => v === 0)).toBe(true);
    expect(borders.ghosts().size).toBe(0);
  });

  test('let a fallen state fade everywhere at once, its colour kept until then', () => {
    const borders = new Borders();
    borders.reset(world(10));
    const after = world(10).map((id) => (id === 1 ? 0 : id));
    borders.update(after, strip, 5, new Map());
    expect(borders.ghosts().has(1)).toBe(true);
    expect(new Set(strip.slice(0, 10).map((c) => borders.flip[c])).size).toBe(1);
  });

  test('let a new state grow from its capital', () => {
    const borders = new Borders();
    borders.reset(world(40));
    const risen = world(40);
    for (let i = 10; i < 31; i++) risen[strip[i]] = 3;
    borders.update(risen, strip, 5, new Map([[3, strip[20]]]));
    expect(when(borders, strip[20])).toBeLessThan(when(borders, strip[10]));
    expect(when(borders, strip[20])).toBeLessThan(when(borders, strip[30]));
  });

  test('change all at once where movement is not wanted', () => {
    const borders = new Borders();
    borders.still = true;
    borders.reset(world(10));
    borders.update(world(30), strip, 5, new Map());
    expect(borders.flip[strip[11]]).toBe(borders.flip[strip[29]]);
  });

  test('keep showing the first owner when land changes hands twice in a moment', () => {
    const borders = new Borders();
    borders.reset(world(10));
    borders.update(world(39), strip, 5, new Map());
    const third = world(39).map((id, c) => (c === strip[38] ? 3 : id));
    borders.update(third, strip, 5.2, new Map());
    expect(borders.before[strip[38]]).toBe(2);
  });
});

describe('people on the move', () => {
  const home = cellAt(10.1, 45.1);
  const near = cellAt(13.1, 45.1);
  const next = cellAt(10.4, 45.1);
  const far = cellAt(80.1, 45.1);
  const land = [home, next, near, far];
  type Seen = Parameters<typeof movesBetween>[0];
  const seen = (people: Record<number, [population: number, culture: number, farmed: number]>, polities: Partial<PolityInfo>[] = [], cities: CityInfo[] = []): Seen => {
    const cells = { population: new Float32Array(CELLS), culture: new Uint16Array(CELLS), farmed: new Uint8Array(CELLS) };
    for (const [c, [population, culture, farmed]] of Object.entries(people)) [cells.population[+c], cells.culture[+c], cells.farmed[+c]] = [population, culture, farmed];
    return { cells, polities, cities } as unknown as Seen;
  };

  test('go from the nearest of their own people to land where nobody lived', () => {
    const was = seen({ [home]: [50, 1, 0] });
    expect(movesBetween(was, seen({ [home]: [50, 1, 0], [near]: [5, 1, 0] }), [], land)).toEqual([{ from: home, to: near, great: false, polity: 0 }]);
    // The field next door is no journey, strangers come from nowhere we know, and so do people a world away.
    expect(movesBetween(was, seen({ [home]: [50, 1, 0], [next]: [5, 1, 0] }), [], land)).toEqual([]);
    expect(movesBetween(was, seen({ [home]: [50, 1, 0], [near]: [5, 2, 0] }), [], land)).toEqual([]);
    expect(movesBetween(was, seen({ [home]: [50, 1, 0], [far]: [5, 1, 0] }), [], land)).toEqual([]);
  });

  test('carry farming on from older fields, but not to where it was thought of afresh', () => {
    const was = seen({ [home]: [50, 1, 90], [near]: [5, 2, 0] });
    const now = seen({ [home]: [50, 1, 90], [near]: [5, 2, 9] });
    expect(movesBetween(was, now, [], land)).toEqual([{ from: home, to: near, great: false, polity: 0 }]);
    expect(movesBetween(was, now, [{ ...news(1, 'farming'), cell: near }], land)).toEqual([]);
  });

  test('are never made up: a world in which only numbers change has none', () => {
    const was = seen({ [home]: [50, 1, 90], [near]: [5, 1, 9] });
    expect(movesBetween(was, seen({ [home]: [80, 1, 120], [near]: [9, 1, 30] }), [], land)).toEqual([]);
  });

  test('cross the sea with the voyages the chronicle tells of, and from the motherland to a new colony', () => {
    const port = { ...place(3, 'city', 9000, home), name: 'Port Ada' };
    const was = seen({ [home]: [50, 1, 0] }, [{ id: 1, name: 'Bazu', government: 'kingdom', capital: home }], [port]);
    const now = seen({ [home]: [50, 1, 0] }, [{ id: 1, name: 'Bazu', government: 'kingdom', capital: home }, { id: 2, name: 'New Bazu', government: 'colony', capital: far, overlord: 1 }], [port]);
    const sails = { ...news(1, 'voyage', 3, 'Ada sails from Port Ada for Bazu across the open ocean and lands in Somewhere.'), cell: near };
    expect(movesBetween(was, now, [sails], land)).toEqual([
      { from: home, to: near, great: true, polity: 1 },
      { from: home, to: far, great: true, polity: 1 },
    ]);
  });

  test('are few at once, apart from each other, great ones first, and gone in seconds', () => {
    const streams = new Streams();
    const moves: Move[] = Array.from({ length: 30 }, (_, i) => ({ from: cellAt(i * 11 - 170, 10), to: cellAt(i * 11 - 168, 12), great: i % 3 === 0, polity: 0 }));
    streams.update(moves, 10);
    expect(streams.shown).toHaveLength(6);
    expect(streams.shown.every((s) => s.great)).toBe(true);
    streams.update([], 30);
    expect(streams.shown).toHaveLength(0);
    streams.update(moves.filter((m) => !m.great), 31);
    expect(streams.shown).toHaveLength(1);
    streams.clear();
    expect(streams.shown).toHaveLength(0);
  });

  test('do not walk where movement is not wanted', () => {
    const stream = { from: home, to: near, great: false, polity: 0, born: 0, until: 7, way: [10, 45, 0, 13, 45, 0] };
    const kinds = (still: boolean): number[] => {
      const { data, count } = warQuads([], [], { polities: [] }, 'iron', [], [stream], still);
      return Array.from({ length: count }, (_, i) => data[i * WAR_STRIDE + 4]);
    };
    expect(kinds(false).filter((k) => k === Quad.Settle)).toHaveLength(3);
    expect(kinds(true)).not.toContain(Quad.Settle);
    // The row of beads along the way is there in both.
    expect(kinds(true).filter((k) => k === Quad.Arrow).length).toBeGreaterThan(0);
  });
});

describe('news with a face', () => {
  const camera = (): Camera => {
    const c = new Camera();
    c.resize(1280, 800);
    return c;
  };
  const none = () => [];
  const run = (n: News, c: Camera, seconds: number, from = 0, running = true): number => {
    for (let t = from; t < from + seconds; t += 0.05) n.update(c, t, 0.05, running, none);
    return from + seconds;
  };

  test('gives each kind its own face', () => {
    const cases: [ChronicleEvent['kind'], string, string][] = [
      ['invention', '', 'invention'],
      ['farming', '', 'sowing'],
      ['city', 'Bazu has grown from a village into a city.', 'founding'],
      ['city', 'Bazu is the first city of a million people.', 'record'],
      ['city', 'Bazu is the largest city there has ever been: 40,000 people.', 'record'],
      ['state', 'Ada founds the kingdom of Bazu at Ur.', 'state'],
      ['state', 'Ur joins Bazu: one country now.', 'treaty'],
      ['empire', '', 'crown'],
      ['collapse', '', 'fall'],
      ['war', '', 'war'],
      ['peace', '', 'treaty'],
      ['treaty', 'Bazu and Ur swear to stand together: they share a faith.', 'treaty'],
      ['treaty', 'A cold war sets in between Bazu and Ur: both hold the bomb, and neither dares to strike.', 'war'],
      ['treaty', 'The League falls apart: its own members are at war with one another.', 'fall'],
      ['plague', '', 'plague'],
      ['famine', '', 'famine'],
      ['faith', '', 'faith'],
      ['voyage', '', 'voyage'],
      ['revolution', '', 'free'],
      ['disaster', '', 'disaster'],
      ['space', '', 'launch'],
    ];
    for (const [kind, text, face] of cases) expect([kind, newsKind(news(1, kind, 2, text))]).toEqual([kind, face as never]);
    expect(new Set(NEWS).size).toBe(NEWS.length);
    expect(Object.keys(FACES).sort()).toEqual([...NEWS].sort());
    // Each looks different without its picture too, by colour or by movement.
    expect(new Set(NEWS.map((k) => `${FACES[k].color}`)).size).toBe(NEWS.length);
  });

  test('leaves what the user did, and what is only repeated, to others', () => {
    expect(newsKind({ ...news(1, 'disaster'), act: true })).toBeNull();
    expect(newsKind(news(1, 'invention', 1))).toBeNull();
  });

  test('shows few at once and the weightiest first, no two of them in each other’s way', () => {
    const c = camera();
    const n = new News();
    const kinds = ['war', 'faith', 'plague', 'city', 'state', 'empire', 'voyage', 'famine'] as const;
    for (let i = 0; i < 24; i++) n.add(news(i + 1, kinds[i % 8], i < 8 ? 3 : 1), (i % 6) * 18 - 50, Math.floor(i / 6) * 15 - 10);
    run(n, c, 1);
    const shown = n.notes.filter((x) => x.shown);
    expect(shown).toHaveLength(6);
    expect(shown.every((x) => x.event.importance === 3)).toBe(true);
    const at = n.discs().map((d) => [c.locate(d.lon, d.lat).x + d.dx, c.locate(d.lon, d.lat).y - d.dy]);
    for (const a of at) for (const b of at) if (a !== b) expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(NEWS_RADIUS);
  });

  test('never fills the map with one kind of news', () => {
    const n = new News();
    for (let i = 0; i < 6; i++) n.add(news(i + 1, 'war', 3), i * 20 - 50, 10);
    run(n, camera(), 1);
    expect(n.notes.filter((x) => x.shown)).toHaveLength(2);
  });

  test('goes when its time is over, but stays to be read while history stands still', () => {
    const c = camera();
    const n = new News();
    n.add(news(1, 'war', 2), 10, 45);
    let t = run(n, c, 2);
    t = run(n, c, 60, t, false);
    expect(n.count).toBe(1);
    run(n, c, 12, t);
    expect(n.count).toBe(0);
    expect(n.notes).toHaveLength(0);
  });

  test('can be pointed at where its mark floats, and is forgotten on a jump', () => {
    const c = camera();
    const n = new News();
    const event = news(1, 'war', 2);
    n.add(event, 10, 45);
    n.add(event, 10, 45);
    expect(n.notes).toHaveLength(1);
    run(n, c, 1);
    const [d] = n.discs();
    const p = c.locate(d.lon, d.lat);
    expect(n.at(c, p.x + d.dx, p.y - d.dy)).toBe(event);
    expect(n.at(c, p.x + 200, p.y)).toBeNull();
    n.clear();
    expect(n.at(c, p.x + d.dx, p.y - d.dy)).toBeNull();
  });

  test('gives way to a battle that is in its place', () => {
    const c = camera();
    const n = new News();
    n.add(news(1, 'war', 2), 10, 45);
    const p = c.locate(10, 45);
    n.update(c, 0, 0.05, true, () => [{ x: p.x, y: p.y - 31, r: 20 }]);
    expect(n.discs()[0].dx).not.toBe(0);
  });
});

describe('the name of a state', () => {
  test('grows and shrinks with its land, and does not flicker between two sizes', () => {
    const size = (width: number, now = 0) => stateSize(width, width, 6, now);
    expect(size(900)).toBeGreaterThan(size(200));
    expect(size(200)).toBeGreaterThan(size(40));
    let flips = 0;
    let now = size(300);
    for (let i = 0; i < 40; i++) {
      const next = size(300 + (i % 2) * 8, now);
      if (next !== now) flips++;
      now = next;
    }
    expect(flips).toBeLessThanOrEqual(1);
    for (let w = 40, last = 0; w < 1200; w += 10) {
      const s = size(w);
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
  });

  test('fits the land: a long name on a small one stays small', () => {
    expect(stateSize(200, 200, 14)).toBeLessThanOrEqual(stateSize(200, 200, 5));
  });
});

describe('the largest city there has ever been', () => {
  const town = (id: number, population: number) => ({ id, name: `Town ${id}`, cell: id, population });

  test('is news when another takes the title, and not for the first one seen', () => {
    const record = new CityRecord();
    expect(record.update({ year: 0, cities: [town(1, 30_000)] })).toBeNull();
    expect(record.update({ year: 10, cities: [town(1, 31_000), town(2, 31_500)] })).toBeNull();
    const told = record.update({ year: 20, cities: [town(1, 31_000), town(2, 40_000)] });
    expect(told).toMatchObject({ kind: 'city', cell: 2, year: 20, importance: 2, text: 'Town 2 is the largest city there has ever been: 40,000 people.' });
    expect(told!.id).toBeLessThan(0);
    expect(newsKind(told!)).toBe('record');
    expect(record.update({ year: 30, cities: [town(1, 31_000), town(2, 60_000)] })).toBeNull();
    expect(record.update({ year: 40, cities: [town(1, 31_000), town(2, 170_000)] })?.text).toContain('170,000');
  });

  test('is measured against the past of a saved world, and villages set none', () => {
    const record = new CityRecord();
    record.recall([town(9, 900_000)]);
    record.update({ year: 0, cities: [town(1, 100_000)] });
    expect(record.update({ year: 10, cities: [town(2, 500_000)] })).toBeNull();
    expect(record.update({ year: 20, cities: [town(2, 1_200_000)] })?.cell).toBe(2);
    const young = new CityRecord();
    young.update({ year: 0, cities: [town(1, 800)] });
    expect(young.update({ year: 10, cities: [town(2, 3000)] })).toBeNull();
    expect(young.update({ year: 10, cities: [] })).toBeNull();
  });
});

describe('what the map is told', () => {
  test('is change only for years watched going by: not on looking back, returning, or racing ahead', async () => {
    const worker = new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url));
    const client = await connect(worker as unknown as Parameters<typeof connect>[0], { seed: 'living' });
    const listeners: ((update: HistoryUpdate) => void)[] = [];
    const subscribe = client.subscribe.bind(client);
    client.subscribe = (listener) => (listeners.push(listener), subscribe(listener));
    const shell = new Shell(readEarth(), memoryVault(), { createHistoryClient: async () => client, createRegister });
    const told: [string, boolean | ChronicleEvent][] = [];
    const calls: Record<string, unknown> = {
      setWorld: (_: unknown, lived = false) => told.push(['world', lived]),
      tell: (event: ChronicleEvent) => told.push(['news', event]),
      ripple: () => told.push(['ripple', true]),
    };
    shell.map = new Proxy({}, { get: (_, name) => calls[name as string] ?? (() => undefined) }) as never;
    const session = new Session(shell, client, createRegister('living'), null);
    try {
      const base = client.snapshot;
      const update = (year: number, events: ChronicleEvent[] = []) => {
        for (const listener of listeners) listener({ status: { ...client.status, year }, snapshot: { ...base, year }, events });
        return told.splice(0);
      };
      told.length = 0;
      while (session.keyframes.frames.length === 0) await Bun.sleep(20);
      const event = { ...news(901, 'plague', 2, 'A sickness.'), cell: base.cities[0]?.cell ?? cellAt(35, 35) };
      expect(update(base.year + 10, [event])).toEqual([['world', true], ['news', event]]);
      // What happened off the Earth, or nowhere in particular, has no mark.
      expect(update(base.year + 20, [{ ...event, id: 902, cell: -1 }, { ...event, id: 903, body: 'mars' }])).toEqual([['world', true]]);
      // An act keeps the ripple of the hand that did it.
      expect(update(base.year + 30, [{ ...event, id: 904, act: true }])).toEqual([['world', true], ['ripple', true]]);
      session.scrub(base.year);
      await Bun.sleep(300);
      expect(told.splice(0).filter(([what, lived]) => what === 'news' || lived === true)).toEqual([]);
      expect(update(base.year + 40, [{ ...event, id: 905 }])).toEqual([]);
      session.leaveReplay(false);
      expect(told.splice(0)).toEqual([['world', false]]);
      session.race = { to: base.year + 1000, moments: false };
      expect(update(base.year + 50, [{ ...event, id: 906 }])).toEqual([['world', false]]);
      session.race = null;
      expect(update(base.year + 60)).toEqual([['world', true]]);
    } finally {
      session.close();
    }
  }, 60_000);
});
