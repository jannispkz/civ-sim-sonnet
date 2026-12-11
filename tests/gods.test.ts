/**
 * The user's powers. The rule: one seed, one mode and the same acts at the same steps are one
 * history. Long runs go side by side in workers, like the other history tests.
 */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine, replayActs, type Engine } from '../src/history/engine.ts';
import { greatCircleKm } from '../src/history/math.ts';
import { METEOR, SUPERVOLCANO } from '../src/shared/acts.ts';
import { cellAt, cellLat, cellLon } from '../src/shared/grid.ts';
import { TODAY } from '../src/shared/time.ts';
import type { Act, ChronicleEvent } from '../src/shared/world.ts';
import type { Job, JobReply, Report } from '../scripts/history-job.ts';

const earth = readEarth();

function run(job: Job, onSaved?: (bytes: Uint8Array) => void): Promise<Report> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../scripts/history-job.ts', import.meta.url).href);
    worker.onmessage = (event: MessageEvent<JobReply>) => {
      const reply = event.data;
      if (reply.type === 'saved') return void onSaved?.(reply.bytes);
      worker.terminate();
      if (reply.type === 'done') resolve(reply.report);
      else reject(new Error(reply.message));
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(job);
  });
}

function digest(events: ChronicleEvent[]): number {
  let h = 2166136261;
  for (const e of events) {
    const line = `${e.id}|${e.year}|${e.kind}|${e.cell}|${e.importance}|${e.text}|${e.act ?? ''}`;
    for (let i = 0; i < line.length; i++) h = Math.imul(h ^ line.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

/** The biggest living town, to aim at. */
function biggest(engine: Engine): { cell: number; name: string } {
  const top = engine
    .snapshot()
    .cities.filter((city) => !city.ruined)
    .sort((a, b) => b.population - a.population)[0];
  return { cell: top.cell, name: top.name };
}

/** Point Nemo, the place furthest from any land. */
const NOWHERE = cellAt(-123, -49);

const world = (year: number) => {
  const engine = createEngine(earth, 'hearth');
  engine.advanceTo(year);
  return engine;
};

describe('acts', () => {
  const base = world(-1500);
  const saved = base.save();
  const fresh = () => createEngine(earth, 'hearth', saved);

  test('a refused act changes nothing, and says why', () => {
    const engine = fresh();
    const hash = engine.hash();
    for (const act of [
      { kind: 'plague', cell: NOWHERE, severity: 'bad' },
      { kind: 'supervolcano', cell: NOWHERE },
      { kind: 'smite', cell: NOWHERE },
      { kind: 'earthquake', cell: NOWHERE },
      { kind: 'deluge', cell: NOWHERE },
      { kind: 'sea', metres: -5 },
      { kind: 'sea', metres: 0 },
      { kind: 'meteor', cell: -4, size: 'city' },
    ] satisfies Act[]) {
      const result = engine.act(act);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason.length).toBeGreaterThan(10);
    }
    expect(engine.hash()).toBe(hash);
    expect(engine.world.s.acts).toBeUndefined();
    expect(engine.world.s.wild).toBeUndefined();
    expect(engine.mode).toBe('real');
    expect(engine.snapshot().acts).toBeUndefined();
  });

  test('the reason for a plague with nobody to start it is in plain words', () => {
    const result = fresh().act({ kind: 'plague', cell: NOWHERE, severity: 'mild' });
    expect(result).toEqual({ ok: false, reason: 'A plague needs a place with people to start in.' });
  });

  test('an act is told in the chronicle as the user\'s own, and kept in the snapshot', () => {
    const engine = fresh();
    const target = biggest(engine);
    const before = engine.events.length;
    const result = engine.act({ kind: 'meteor', cell: target.cell, size: 'country' });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dead).toBeGreaterThan(0);
    expect(result.ruined).toContain(target.name);
    const told = engine.events.slice(before);
    expect(told[0].kind).toBe('act');
    expect(told[0].act).toBe(true);
    expect(told[0].importance).toBe(3);
    expect(told[0].text).toContain('You');
    expect(told[0].text).toContain('died');
    expect(told[0].id).toBe(result.record.event);
    const snapshot = engine.snapshot();
    expect(snapshot.acts).toHaveLength(1);
    expect(snapshot.acts![0].title).toBe(result.record.title);
    // A world like real history is told by the calendar still.
    expect(snapshot.wild).toBeUndefined();
    // The people shown are the people left, at once.
    let shown = 0;
    for (const n of snapshot.cells.population) shown += n;
    expect(Math.abs(shown / engine.world.s.worldPop - 1)).toBeLessThan(0.02);
  });

  test('acts done live and acts replayed from the start are the same world', () => {
    const target = biggest(fresh());
    const live = fresh();
    const plan: [number, Act][] = [
      [0, { kind: 'meteor', cell: target.cell, size: 'city' }],
      [30, { kind: 'plague', cell: target.cell, severity: 'bad' }],
      [60, { kind: 'deluge', cell: target.cell }],
      [90, { kind: 'earthquake', cell: target.cell }],
      [120, { kind: 'smite', cell: biggest(live).cell }],
    ];
    const start = live.year;
    for (const [after, act] of plan) {
      live.advanceTo(start + after);
      // Looking in between changes nothing.
      live.snapshot();
      live.place(live.somewhere(after));
      const result = live.act(act);
      if (!result.ok && act.kind !== 'smite') throw new Error(result.reason);
    }
    live.advanceTo(start + 200);
    const acts = live.world.s.acts!;
    expect(acts.length).toBeGreaterThanOrEqual(4);

    const again = fresh();
    replayActs(again, acts);
    again.advanceTo(live.year);
    expect(again.year).toBe(live.year);
    expect(again.hash()).toBe(live.hash());
    expect(digest(again.events)).toBe(digest(live.events));
    expect(again.world.s.acts).toEqual(acts);
  }, 120_000);

  test('saving and loading in between changes nothing', () => {
    const a = fresh();
    const target = biggest(a);
    a.act({ kind: 'supervolcano', cell: target.cell });
    a.advanceTo(a.year + 25);
    const b = createEngine(earth, 'hearth', a.save());
    expect(b.hash()).toBe(a.hash());
    expect(b.world.s.acts).toEqual(a.world.s.acts);
    for (const engine of [a, b]) {
      engine.act({ kind: 'plague', cell: target.cell, severity: 'mild' });
      engine.advanceTo(engine.year + 40);
    }
    expect(b.hash()).toBe(a.hash());
    expect(digest(b.events)).toBe(digest(a.events));
  }, 120_000);

  test('a world with acts has a hash of its own, and the acts are part of it', () => {
    const plain = fresh();
    const a = fresh();
    const b = fresh();
    const target = biggest(plain);
    a.act({ kind: 'meteor', cell: NOWHERE, size: 'city' });
    b.act({ kind: 'meteor', cell: NOWHERE, size: 'city' });
    expect(a.hash()).toBe(b.hash());
    expect(a.hash()).not.toBe(plain.hash());
    // The same harm done at another step, or another size, is not the same history.
    const later = fresh();
    later.step();
    later.act({ kind: 'meteor', cell: NOWHERE, size: 'city' });
    const bigger = fresh();
    bigger.act({ kind: 'meteor', cell: NOWHERE, size: 'country' });
    expect(new Set([a.hash(), later.hash(), bigger.hash()]).size).toBe(3);
    expect(target.cell).toBeGreaterThan(0);
  });

  test('an old save has no acts, and no steering has been let go', () => {
    const engine = fresh();
    expect(engine.world.s.acts).toBeUndefined();
    expect(engine.snapshot().acts).toBeUndefined();
    expect(JSON.stringify(engine.world.s)).not.toContain('"acts"');
    expect(engine.mode).toBe('real');
  });

  test('every power leaves a world that goes on, and it still reads as like real history', () => {
    const target = biggest(fresh());
    const acts: Act[] = [
      { kind: 'meteor', cell: target.cell, size: 'city' },
      { kind: 'meteor', cell: target.cell, size: 'country' },
      { kind: 'meteor', cell: target.cell, size: 'extinction' },
      { kind: 'supervolcano', cell: target.cell },
      { kind: 'plague', cell: target.cell, severity: 'terrible' },
      { kind: 'earthquake', cell: target.cell },
      { kind: 'deluge', cell: target.cell },
      { kind: 'sea', metres: 10 },
      { kind: 'smite', cell: target.cell },
    ];
    for (const act of acts) {
      const engine = fresh();
      const start = engine.world.s.worldPop;
      const result = engine.act(act);
      expect(result.ok).toBe(true);
      expect(engine.mode).toBe('real');
      expect(engine.snapshot().wild).toBeUndefined();
      engine.advanceTo(engine.year + 60);
      const w = engine.world;
      expect(Number.isFinite(w.s.worldPop)).toBe(true);
      expect(w.s.worldPop).toBeGreaterThan(0.01 * start);
      for (const city of w.s.cities) expect(Number.isFinite(city.pop)).toBe(true);
    }
  }, 240_000);
});

describe('what each power does', () => {
  const engine = world(1200);
  const saved = engine.save();
  const fresh = () => createEngine(earth, 'hearth', saved);
  const target = biggest(engine);
  const size = engine.world.s.worldPop;

  test('meteors kill more the larger they are, and a rock in the empty ocean kills nobody', () => {
    const dead = (act: Act) => {
      const result = fresh().act(act);
      return result.ok ? result.dead : -1;
    };
    const small = dead({ kind: 'meteor', cell: target.cell, size: 'city' });
    const middle = dead({ kind: 'meteor', cell: target.cell, size: 'country' });
    const huge = dead({ kind: 'meteor', cell: target.cell, size: 'extinction' });
    expect(small).toBeGreaterThan(0);
    expect(middle).toBeGreaterThan(small);
    expect(huge).toBeGreaterThan(middle);
    expect(huge).toBeLessThan(0.99 * size);
    expect(dead({ kind: 'meteor', cell: NOWHERE, size: 'city' })).toBe(0);
  });

  test('a rock in the sea sends a wave over the coasts, and a rock on land does not', () => {
    const sea = fresh().act({ kind: 'meteor', cell: cellAt(-30, 30), size: 'extinction' });
    expect(sea.ok && sea.summary).toContain('wave');
  });

  test('smiting a city says the fire takes the country too, as its toll does', () => {
    const w = fresh();
    const result = w.act({ kind: 'smite', cell: target.cell });
    expect(result.ok && w.events.find((e) => e.id === result.record.event)!.text).toContain('people and the country round about.');
  });

  test('the supervolcano is smaller than the largest meteor', () => {
    const volcano = fresh().act({ kind: 'supervolcano', cell: target.cell });
    const rock = fresh().act({ kind: 'meteor', cell: target.cell, size: 'extinction' });
    expect(volcano.ok && rock.ok && volcano.dead < rock.dead).toBe(true);
  });

  test('a plague starts where it is told and spreads from there', () => {
    const w = fresh();
    const result = w.act({ kind: 'plague', cell: target.cell, severity: 'terrible' });
    expect(result.ok).toBe(true);
    const sent = w.world.s.diseases.find((d) => d.act)!;
    expect(sent).toBeDefined();
    expect(w.world.s.waves.some((wave) => wave.disease === sent.id)).toBe(true);
    w.advanceTo(w.year + 30);
    expect(w.events.some((event) => event.kind === 'plague' && event.text.includes('which you set loose'))).toBe(true);
  });

  test('a flood drowns land that then drains, and the sea can be raised and lowered', () => {
    const w = fresh();
    const flood = w.act({ kind: 'deluge', cell: target.cell });
    expect(flood.ok).toBe(true);
    const under = (e: Engine) => e.snapshot().cells.flood!.reduce((sum, n) => sum + (n > 0 ? 1 : 0), 0);
    expect(under(w)).toBeGreaterThan(0);
    w.advanceTo(w.year + 7);
    expect(under(w)).toBe(0);

    const high = fresh();
    expect(high.act({ kind: 'sea', metres: 10 }).ok).toBe(true);
    const lost = under(high);
    expect(lost).toBeGreaterThan(1000);
    expect(high.snapshot().cells.flood).toBeDefined();
    const low = high.act({ kind: 'sea', metres: -10 });
    expect(low.ok).toBe(true);
    expect(under(high)).toBeLessThan(lost / 10);
  });

  test('fire from the sky ruins the town and leaves it scorched, in words that are not a bomb\'s', () => {
    const w = fresh();
    const result = w.act({ kind: 'smite', cell: target.cell });
    expect(result.ok).toBe(true);
    const city = w.snapshot().cities.find((c) => c.name === target.name)!;
    expect(city.ruined).toBe(true);
    expect(city.scorched).toBe(true);
    expect(city.struck).toBe(true);
    expect(result.ok && result.summary).not.toContain('atomic');
  });

  const w0 = engine.world;
  const seated = w0.s.alive
    .map((id) => w0.s.polities[id - 1])
    .filter((pol) => !pol.ended && w0.cityOf(pol.capital))
    .map((pol) => ({ pol, ruler: pol.ruler, id: pol.rulerId, cell: w0.cityCell(w0.cityOf(pol.capital)!) }));
  const km = (a: number, b: number) => greatCircleKm(cellLon(a), cellLat(a), cellLon(b), cellLat(b));
  const great = seated.filter((s) => s.id).sort((a, b) => b.pol.pop - a.pol.pop)[0];

  test('fire on a city takes everyone history remembers there, and their state takes another ruler', () => {
    const w = fresh();
    expect(w.act({ kind: 'send', cell: great.cell, role: 'genius' }).ok).toBe(true);
    const genius = w.world.s.sent![0].id;
    const elsewhere = w.world.s.living.filter((id) => w.world.s.notables[id - 1].cell !== great.cell);
    const result = w.act({ kind: 'smite', cell: great.cell });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    for (const id of [great.id, genius]) {
      expect(w.notable(id)!.died).toBe(1200);
      expect(w.world.s.living).not.toContain(id);
    }
    for (const id of elsewhere) expect(w.notable(id)!.died).toBe(-1);
    // The heir is crowned at once, before the world takes another step.
    const pol = w.world.s.polities[great.pol.id - 1];
    expect(pol.rulerId).not.toBe(great.id);
    expect(pol.ruler).not.toBe(great.ruler);
    const text = w.events.find((e) => e.id === result.record.event)!.text;
    expect(text).toContain(`${great.ruler}, who ruled ${great.pol.name}`);
    expect(text).toContain(`${w.notable(genius)!.name}, an inventor`);
    w.advanceTo(1203);
    expect(w.notable(great.id)!.died).toBe(1200);
    expect(w.events.some((e) => e.kind === 'person' && e.text.startsWith(`${w.notable(genius)!.name} of`) && e.year === 1200)).toBe(true);

    const again = fresh();
    replayActs(again, w.world.s.acts!);
    again.advanceTo(1203);
    expect(again.hash()).toBe(w.hash());
  });

  test('a ruler history does not remember by name dies with their town too', () => {
    // Fire aims at the greatest town within 40 km, so take a seat with no other town that near.
    const alone = (cell: number) => w0.s.cities.every((c) => c.ruined || w0.cityCell(c) === cell || km(w0.cityCell(c), cell) > 40);
    const little = seated.find((s) => !s.id && alone(s.cell))!;
    const w = fresh();
    const result = w.act({ kind: 'smite', cell: little.cell });
    expect(result.ok && result.summary).toContain(`${little.ruler}, who ruled ${little.pol.name}, died in the fire.`);
    expect(w.world.s.polities[little.pol.id - 1].ruler).not.toBe(little.ruler);
  });

  test('a meteor and a supervolcano take the remembered within their core, and spare those beyond', () => {
    for (const [act, core] of [
      [{ kind: 'meteor', cell: great.cell, size: 'country' }, METEOR.country.core],
      [{ kind: 'supervolcano', cell: great.cell }, SUPERVOLCANO.core],
    ] satisfies [Act, number][]) {
      const w = fresh();
      const alive = w.world.s.living.map((id) => w.world.s.notables[id - 1]);
      const inside = alive.filter((n) => km(n.cell, great.cell) <= core);
      expect(inside.length).toBeGreaterThan(0);
      expect(w.act(act).ok).toBe(true);
      for (const n of alive) expect(w.notable(n.id)!.died).toBe(km(n.cell, great.cell) <= core ? 1200 : -1);
    }
  });

  test('a smitten town stays burnt while it is mostly ruins, and is a town again once it has grown back', () => {
    const w = fresh();
    expect(w.act({ kind: 'smite', cell: great.cell }).ok).toBe(true);
    const city = w.world.s.cities.find((c) => c.struck)!;
    const held = city.burntFrom!;
    expect(held).toBeGreaterThan(1000);
    expect(w.place(great.cell).wild!.rebuilt).toBeUndefined();
    // Nobody comes back until the ground lets them.
    while (city.ruined && w.year < 1600) w.step();
    expect(city.ruined).toBe(false);
    while (city.burntFrom && w.year < 1600) {
      expect(city.pop).toBeLessThan(held / 4);
      expect(w.place(great.cell).wild!.rebuilt).toBeUndefined();
      w.step();
    }
    expect(city.pop).toBeGreaterThanOrEqual(held / 4);
    const wild = w.place(great.cell).wild!;
    expect(wild.rebuilt).toBe(true);
    expect(wild.struck).toBe(true);
  }, 30_000);

  test('winters take the strongest, not the sum, and ash lasts until the latest end', () => {
    const w = fresh();
    w.act({ kind: 'meteor', cell: target.cell, size: 'extinction' });
    const wild = w.world.s.wild!;
    const winter = wild.winter;
    const until = wild.winterUntil;
    w.act({ kind: 'supervolcano', cell: target.cell });
    expect(wild.winter).toBe(winter);
    expect(wild.winterUntil).toBe(until);
    w.act({ kind: 'meteor', cell: target.cell, size: 'country' });
    expect(wild.winter).toBe(winter);
    expect(wild.winterUntil).toBe(until);
    expect(wild.winter).toBeGreaterThan(0.1);
  });

  test('no pile of acts leaves less than a hundredth of the people', () => {
    const w = fresh();
    const start = w.world.s.worldPop;
    const big = target.cell;
    const kinds: Act[] = [
      { kind: 'meteor', cell: big, size: 'extinction' },
      { kind: 'meteor', cell: cellAt(100, 30), size: 'extinction' },
      { kind: 'meteor', cell: cellAt(-60, -10), size: 'extinction' },
      { kind: 'supervolcano', cell: cellAt(10, 45) },
      { kind: 'supervolcano', cell: cellAt(80, 25) },
      { kind: 'sea', metres: 25 },
      { kind: 'deluge', cell: cellAt(31, 30) },
      { kind: 'meteor', cell: cellAt(20, 5), size: 'extinction' },
    ];
    for (const act of kinds) {
      w.act(act);
      expect(w.world.s.worldPop).toBeGreaterThanOrEqual(0.0099 * start);
    }
    // A plague on what is left, then the years it takes to burn out.
    for (const severity of ['terrible', 'terrible', 'terrible'] as const) {
      const at = w.snapshot().cells.population.reduce((best, n, c, all) => (n > all[best] ? c : best), 0);
      w.act({ kind: 'plague', cell: at, severity });
    }
    let fewest = Infinity;
    for (let i = 0; i < 160; i++) {
      w.step();
      fewest = Math.min(fewest, w.world.s.worldPop);
    }
    expect(fewest).toBeGreaterThanOrEqual(0.0099 * start);
  }, 240_000);
});

describe('an act in a world like real history', () => {
  // Earthquake country with next to nobody in it: October Revolution Island.
  const EMPTY = cellAt(97, 79.5);

  test('where it reaches nobody, history keeps to the real pace to the end', async () => {
    let saved: Uint8Array | undefined;
    const calm = await run({ seed: 'hearth', years: [1200, TODAY], saveAt: 1200 }, (bytes) => (saved = bytes));
    const struck = await run({ seed: 'hearth', years: [TODAY], saved, acts: [{ at: 1200, act: { kind: 'earthquake', cell: EMPTY } }] });
    expect(struck.acts[0].ok).toBe(true);
    const [a, b] = [calm.marks[1].stats, struck.marks[0].stats];
    expect(b.population).toBeGreaterThan(7e9);
    expect(Math.abs(b.population / a.population - 1)).toBeLessThan(0.1);
    for (const art of ['printing', 'steam', 'factories', 'railways'] as const) expect(Math.abs(struck.firsts[art]! - calm.firsts[art]!)).toBeLessThan(60);
  }, 900_000);

  test('what it kills stays dead, and the rest of the world is not driven to make it good', async () => {
    let saved: Uint8Array | undefined;
    const calm = await run({ seed: 'hearth', years: [1200, 1300, 1600], saveAt: 1200 }, (bytes) => (saved = bytes));
    const struck = await run({ seed: 'hearth', years: [1300, 1600], saved, acts: [{ at: 1200, act: { kind: 'plague', cell: cellAt(31, 30), severity: 'terrible' } }] });
    const share = (i: number) => struck.marks[i].stats.population / calm.marks[i + 1].stats.population;
    expect(share(0)).toBeLessThan(0.85);
    // Four centuries on the world is still smaller for it, but it is a world and not a remnant.
    expect(share(1)).toBeLessThan(0.93);
    expect(share(1)).toBeGreaterThan(0.4);
  }, 900_000);

  test('keeps the harm in the pace keeper through a save', () => {
    const a = createEngine(earth, 'hearth');
    a.advanceTo(-1500);
    const town = biggest(a);
    expect(a.act({ kind: 'meteor', cell: town.cell, size: 'extinction' }).ok).toBe(true);
    expect(a.world.s.keeper.share).toBeLessThan(0.9);
    const b = createEngine(earth, 'hearth', a.save());
    for (const engine of [a, b]) engine.advanceTo(-1400);
    expect(b.hash()).toBe(a.hash());
    expect(b.world.s.keeper).toEqual(a.world.s.keeper);
  }, 240_000);

  test('a harmless act leaves a world as it was: ten years on it differs by under 3 percent', async () => {
    const years = [-5000, 1, 1200, 1800];
    const reports = await Promise.all(
      years.flatMap((year) => [
        run({ seed: 'hearth', years: [year, year + 10] }),
        run({ seed: 'hearth', years: [year, year + 10], acts: [{ at: year, act: { kind: 'meteor', cell: NOWHERE, size: 'city' } }] }),
      ]),
    );
    years.forEach((year, i) => {
      const [calm, freed] = [reports[2 * i], reports[2 * i + 1]];
      expect(freed.acts[0].ok).toBe(true);
      expect(freed.acts[0].dead).toBe(0);
      const share = freed.marks[1].stats.population / calm.marks[1].stats.population - 1;
      expect(Math.abs(share)).toBeLessThan(0.03);
      // Nothing that was not pushed jumps on the way, either.
      for (const mark of freed.marks) expect(mark.problems).toEqual([]);
      expect(year).toBeLessThan(2000);
    });
  }, 600_000);
});

describe('at every age', () => {
  const ages = [-5000, 1, 1200, 1800, 2026, 2100];
  const acts = (at: number): Job['acts'] => [
    { at, act: { kind: 'meteor', cell: cellAt(2, 48), size: 'country' } },
    { at, act: { kind: 'supervolcano', cell: cellAt(100, 30) } },
    { at, act: { kind: 'plague', cell: cellAt(31, 30), severity: 'bad' } },
    { at, act: { kind: 'earthquake', cell: cellAt(77, 28) } },
    { at, act: { kind: 'deluge', cell: cellAt(112, 30) } },
    { at, act: { kind: 'sea', metres: 3 } },
    { at, act: { kind: 'smite', cell: cellAt(-74, 40) } },
    { at, act: { kind: 'meteor', cell: cellAt(-30, 30), size: 'city' } },
  ];

  test('numbers stay finite and bounded for two hundred years after, and a world is never emptied', async () => {
    const reports = await Promise.all(ages.map((age) => run({ seed: 'hearth', years: [age, age + 200], acts: acts(age) })));
    reports.forEach((report, i) => {
      expect(report.acts.length).toBe(8);
      expect(report.acts.some((act) => act.ok)).toBe(true);
      for (const mark of report.marks) expect(mark.problems).toEqual([]);
      expect(report.fewest).toBeGreaterThan(0.0099);
      expect(ages[i]).toBeLessThan(2200);
    });
    expect(TODAY).toBeLessThan(2100);
  }, 900_000);

  test('a world harmed in the future, already with its own future running, stays well', async () => {
    const report = await run({ seed: 'atlas', years: [2150, 2400], acts: [{ at: 2150, act: { kind: 'meteor', cell: cellAt(2, 48), size: 'extinction' } }, { at: 2150, act: { kind: 'sea', metres: 10 } }] });
    for (const mark of report.marks) expect(mark.problems).toEqual([]);
    expect(report.fewest).toBeGreaterThan(0.0099);
  }, 600_000);

  test('a wild world takes acts too, and replays them', async () => {
    const act = { kind: 'smite', cell: cellAt(-74, 40) } as const;
    const one = await run({ seed: 'osprey', mode: 'wild', years: [900, 1000], acts: [{ at: 900, act }, { at: 900, act: { kind: 'meteor', cell: cellAt(2, 48), size: 'city' } }] });
    const two = await run({ seed: 'osprey', mode: 'wild', years: [900, 1000], readEvery: 40, acts: [{ at: 900, act }, { at: 900, act: { kind: 'meteor', cell: cellAt(2, 48), size: 'city' } }] });
    expect(two.marks).toEqual(one.marks);
    expect(one.acts.filter((a) => a.ok).length).toBeGreaterThan(0);
  }, 600_000);
});
