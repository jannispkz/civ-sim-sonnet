/**
 * Acts and branches together: a branch of a world with acts does the acts that came before its
 * moment, at the steps they were done at, and none after it, and it ends up exactly where the
 * world it came from stood (the same hash). A checkpoint is taken just before every act.
 */
import { describe, expect, test } from 'bun:test';
import { redo, runForward } from '../src/app/branch.ts';
import { connect } from '../src/history/client.ts';
import type { WorkerLike } from '../src/history/protocol.ts';
import { peek } from '../src/history/save.ts';
import type { ActRecord, Checkpoint, HistoryClient, Mode } from '../src/shared/world.ts';

const worker = (): WorkerLike => new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url).href) as unknown as WorkerLike;
const hashOf = async (client: HistoryClient) => (await client.fingerprint()).hash;

async function resumed(seed: string, bytes: Uint8Array): Promise<HistoryClient> {
  return connect(worker(), { seed, saved: bytes });
}

/** Runs a parent to just before an act, does it, and runs on, noting its hash at two later moments. */
async function parentRun(seed: string, mode: Mode, before: number, after: number) {
  const parent = await connect(worker(), { seed, mode });
  const taken: Checkpoint[] = [];
  parent.checkpoints((checkpoint) => taken.push(checkpoint));
  await parent.advanceTo(before);
  const atAct = await parent.fingerprint();
  const city = parent.snapshot.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
  const result = await parent.act({ kind: 'meteor', cell: city.cell, size: 'city' });
  if (!result.ok) throw new Error(result.reason);
  const soon = Math.min(after, result.record.year + 30);
  await parent.advanceTo(soon);
  const hashSoon = await parent.fingerprint();
  await parent.advanceTo(after);
  const hashLater = await parent.fingerprint();
  return { parent, taken, atAct, record: result.record as ActRecord, soon: hashSoon, later: hashLater, bytes: await parent.save() };
}

describe.each<[string, Mode, number, number]>([
  ['an Anything can happen world', 'wild', -3500, -2600],
  ['a world like real history, which the act frees', 'real', -3500, -2600],
])('a branch of %s that has an act', (_, mode, before, after) => {
  test(
    'does the acts before its moment at their own steps, and ends where the original stood',
    async () => {
      const run = await parentRun('hearth', mode, before, after);
      const { record, taken } = run;
      // A checkpoint was taken just before the act, and holds none of it.
      const pre = taken.find((c) => c.step === record.step);
      expect(pre).toBeDefined();
      expect(peek(pre!.bytes).acts).toEqual([]);
      expect(pre!.year).toBe(record.year);
      // The first one after it holds it.
      const post = taken.find((c) => c.step > record.step);
      expect(post).toBeDefined();
      expect(peek(post!.bytes).acts.map((a) => a.step)).toEqual([record.step]);

      // From before the act: it is done again at its step, and the branch is the same world at the same step.
      const fromBefore = await resumed('hearth', pre!.bytes);
      const stoppedBefore = await runForward(fromBefore, pre!, [record], run.soon.year);
      expect(stoppedBefore).toBe(run.soon.year);
      expect(await hashOf(fromBefore)).toBe(run.soon.hash);
      expect((await fromBefore.save()).length).toBeGreaterThan(0);
      expect(peek(await fromBefore.save()).acts.map((a) => a.step)).toEqual([record.step]);

      // From after the act: it is in the checkpoint and not done twice.
      const fromAfter = await resumed('hearth', post!.bytes);
      expect(await runForward(fromAfter, post!, [record], run.later.year)).toBe(run.later.year);
      expect(await hashOf(fromAfter)).toBe(run.later.hash);
      expect(peek(await fromAfter.save()).acts.length).toBe(1);

      // From before it too, but run on to the later moment.
      const farther = await resumed('hearth', pre!.bytes);
      await runForward(farther, pre!, [record], run.later.year);
      expect(await hashOf(farther)).toBe(run.later.hash);

      // Stopping before the act: there is none. Stopping at the very step it was done at: none either,
      // for that step is the moment the branch is made from and the act is what comes next.
      const early = await resumed('hearth', pre!.bytes);
      await runForward(early, pre!, [record], record.year);
      expect(peek(await early.save()).acts).toEqual([]);
      expect(early.status.year).toBe(record.year);
      expect(await hashOf(early)).toBe(run.atAct.hash);

      // A different future: from before the act, with none done, the world is not the one the act made.
      const without = await resumed('hearth', pre!.bytes);
      await runForward(without, pre!, [], run.soon.year);
      expect(await hashOf(without)).not.toBe(run.soon.hash);

      // An act done at the wrong moment is refused, not done somewhere else.
      const wrong = await resumed('hearth', pre!.bytes);
      await wrong.advanceTo(record.year + 5);
      await expect(redo(wrong, record)).rejects.toThrow();

      for (const client of [run.parent, fromBefore, fromAfter, farther, early, without, wrong]) client.dispose();
    },
    600_000,
  );
});
