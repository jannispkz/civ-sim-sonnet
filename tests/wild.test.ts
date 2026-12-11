/**
 * Anything can happen: the mode with nobody steering. The long runs go side by side in workers,
 * like the other history tests.
 */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { refreshUse } from '../src/history/field.ts';
import { NEED_HI, NEED_LO, T, TECH_COUNT } from '../src/history/techs.ts';
import { forget, freeFromHistory, survey } from '../src/history/wild.ts';
import { ageOf } from '../src/shared/time.ts';
import type { Job, JobReply, Report } from '../scripts/history-job.ts';

const earth = readEarth();

function run(job: Job, onSaved?: (bytes: Uint8Array) => void): Promise<Report> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../scripts/history-job.ts', import.meta.url).href);
    worker.onmessage = (event: MessageEvent<JobReply>) => {
      const reply = event.data;
      if (reply.type === 'saved') onSaved?.(reply.bytes);
      else {
        worker.terminate();
        if (reply.type === 'done') resolve(reply.report);
        else reject(new Error(reply.message));
      }
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(job);
  });
}

describe('one seed and mode, one history', () => {
  test('a wild world repeats itself, through looking, saving and loading', async () => {
    let resumed: Promise<Report> | undefined;
    const first = run({ seed: 'osprey', mode: 'wild', years: [-2000, 500, 900], saveAt: 500 }, (bytes) => {
      resumed = run({ seed: 'osprey', years: [900], saved: bytes });
    });
    const [a, b, real] = await Promise.all([first, run({ seed: 'osprey', mode: 'wild', years: [-2000, 500, 900], readEvery: 60 }), run({ seed: 'osprey', mode: 'real', years: [-2000] })]);
    expect(b.marks).toEqual(a.marks);
    expect((await resumed!).marks[0]).toEqual(a.marks[2]);
    expect(real.marks[0].hash).not.toBe(a.marks[0].hash);
  }, 600_000);
});

describe('a world like real history that was acted on', () => {
  test('is still steered, and goes on being named by the calendar', () => {
    const engine = createEngine(earth, 'hearth');
    engine.advanceTo(-3000);
    const town = engine.snapshot().cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    expect(engine.act({ kind: 'meteor', cell: town.cell, size: 'country' }).ok).toBe(true);
    engine.advanceTo(-2900);
    expect(engine.mode).toBe('real');
    expect(engine.snapshot().wild).toBeUndefined();
    expect(engine.world.s.wild!.steered).toBe(true);
    expect(engine.world.s.wild!.forks).toEqual([]);
  }, 120_000);
});

describe('a world freed by an older version', () => {
  const start = createEngine(earth, 'hearth');
  start.advanceTo(1200);
  const saved = start.save();
  const stepIn = () => {
    const engine = createEngine(earth, 'hearth', saved);
    const town = engine.snapshot().cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    // What older versions did on the first act, then the act itself.
    freeFromHistory(engine.world);
    expect(engine.act({ kind: 'fate', cell: town.cell, fate: 'good-health', person: { origin: town.cell, line: 1, generation: 1, member: 0 }, name: 'Ada', place: town.name }).ok).toBe(true);
    return engine;
  };
  const told = (engine: ReturnType<typeof stepIn>) => {
    const { age, like } = engine.snapshot().wild!;
    return { age, like };
  };

  test('does not rename the age or change the look of it', () => {
    const engine = stepIn();
    expect(told(engine)).toEqual({ age: ageOf(1200), like: 1200 });
    engine.advanceTo(1260);
    expect(told(createEngine(earth, 'hearth', engine.save()))).toEqual({ age: ageOf(1200), like: 1200 });
  }, 120_000);

  test('the world renames it when what it can make changes, and the old name stays gone', () => {
    const engine = stepIn();
    const wild = engine.world.s.wild!;
    // Printing comes into common use, and is then forgotten again.
    const press = wild.shares[T.printing];
    wild.shares[T.printing] = 0.5;
    expect(told(engine)).toEqual({ age: 'The age of print', like: 1600 });
    wild.shares[T.printing] = press;
    survey(engine.world);
    expect(told(engine).age).toBe(ageOf(1200));
    // Teach it everywhere, so that the next count of the world finds it in common use.
    for (let p = 0; p < engine.world.geo.P; p++) {
      engine.world.learn(p, T.printing);
      refreshUse(engine.world, p);
    }
    survey(engine.world);
    expect(told(engine)).toEqual({ age: 'The age of print', like: 1600 });
    expect(wild.freed!.held).toBeUndefined();
  });

  test('what happens to the world still names the age while it lasts', () => {
    const engine = stepIn();
    const wild = engine.world.s.wild!;
    wild.winterUntil = engine.year + 20;
    expect(told(engine).age).toBe('The long winter');
    wild.winterUntil = -1e9;
    wild.dying = engine.year;
    expect(told(engine).age).toBe('The great dying');
    wild.dying = 0;
    expect(told(engine).age).toBe(ageOf(1200));
  });

  test('a world freed before names were kept goes on as it did', () => {
    const engine = stepIn();
    delete engine.world.s.wild!.freed!.held;
    const loaded = createEngine(earth, 'hearth', engine.save());
    expect(told(loaded)).toEqual({ age: 'The age of sail and gunpowder', like: 1450 });
  });
});

describe('a save keeps its mode', () => {
  test('whatever is asked for when it is opened', () => {
    for (const mode of ['wild', 'real'] as const) {
      const engine = createEngine(earth, 'hearth', undefined, mode);
      for (let i = 0; i < 20; i++) engine.step();
      const other = mode === 'wild' ? 'real' : 'wild';
      const loaded = createEngine(earth, 'hearth', engine.save(), other);
      expect(loaded.mode).toBe(mode);
      expect(loaded.snapshot().wild !== undefined).toBe(mode === 'wild');
      expect(loaded.hash()).toBe(engine.hash());
    }
  });

  test('a new world without a choice is like real history', () => {
    expect(createEngine(earth, 'hearth').mode).toBe('real');
  });
});

describe('lost knowledge', () => {
  const everything = () => {
    const engine = createEngine(earth, 'hearth', undefined, 'wild');
    for (let i = 0; i < 4; i++) engine.step();
    const w = engine.world;
    let p = 0;
    for (let q = 0; q < w.geo.P; q++) if (w.pPop[q] > w.pPop[p]) p = q;
    for (let t = 0; t < TECH_COUNT; t++) w.learn(p, t);
    return { engine, w, p };
  };

  test('what is forgotten takes what was built on it, and the oldest crafts stay', () => {
    const { w, p } = everything();
    expect(forget(w, p, 1)).toBeGreaterThan(20);
    expect(w.has(p, T.farming)).toBe(true);
    expect(w.has(p, T.pottery)).toBe(true);
    for (let t = 0; t < TECH_COUNT; t++) {
      if (!w.has(p, t)) continue;
      expect((w.techLo[p] & NEED_LO[t]) >>> 0).toBe(NEED_LO[t]);
      expect((w.techHi[p] & NEED_HI[t]) >>> 0).toBe(NEED_HI[t]);
    }
  });

  test('an art nobody has left is told as lost to the world, and can be found again', () => {
    const { engine, w } = everything();
    w.s.techFirst[T.printing] = w.s.year;
    for (let q = 0; q < w.geo.P; q++) w.techHi[q] = w.techLo[q] = 0;
    for (let i = 0; i < 4; i++) engine.step();
    expect(w.s.wild!.lost[T.printing]).toBeGreaterThan(-1e9);
    expect(w.s.wild!.lost[T.printing]).not.toBe(0);
    expect(engine.events.some((e) => e.text.includes('print books') && e.text.includes('lost to the world'))).toBe(true);
  });
});
