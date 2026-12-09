/**
 * Acts and branches together: a branch of a world with acts does the acts that came before its
 * moment, at the steps they were done at, and none after it, and it ends up exactly where the
 * world it came from stood (the same hash). A checkpoint is taken just before every act.
 */
import { describe, expect, test } from 'bun:test';
import { redo, redoBefore, runForward } from '../src/app/branch.ts';
import { connect } from '../src/history/client.ts';
import type { WorkerLike } from '../src/history/protocol.ts';
import { peek } from '../src/history/save.ts';
import type { Act, ActRecord, Checkpoint, HistoryClient, Mode } from '../src/shared/world.ts';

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

/** A cell of each of two states whose land meets, from a snapshot, by the grid. */
function touching(client: HistoryClient): [number, number][] {
  const poly = client.snapshot.cells.polity;
  const pairs: [number, number][] = [];
  const seen = new Set<string>();
  for (let c = 0; c < poly.length - 1440; c++) {
    const a = poly[c];
    if (!a) continue;
    for (const d of [1, 1440]) {
      const b = poly[c + d];
      if (!b || b === a || seen.has(`${a}:${b}`)) continue;
      seen.add(`${a}:${b}`);
      pairs.push([c, c + d]);
    }
  }
  return pairs;
}

describe('a branch of a world with a gift and a meddling', () => {
  test(
    'before, between and after them, and rebuilt from the seed, it is the world the original was',
    async () => {
      const seed = 'hearth';
      const parent = await connect(worker(), { seed, mode: 'real' });
      const taken: Checkpoint[] = [];
      parent.checkpoints((checkpoint) => taken.push(checkpoint));
      await parent.advanceTo(-1000);
      // A gift: an art with something under it, taught at the largest town.
      const city = parent.snapshot.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
      const options = await parent.teachable(city.cell);
      const gift = options.find((o) => !o.reason && o.also.length > 0) ?? options.find((o) => !o.reason)!;
      const teach = await parent.act({ kind: 'teach', cell: city.cell, tech: gift.tech });
      if (!teach.ok) throw new Error(teach.reason);
      // A second gift at the very same step, as when the world is paused: both share the one checkpoint before them.
      const withTeach = await parent.fingerprint();
      const send = await parent.act({ kind: 'send', cell: city.cell, role: 'genius' });
      if (!send.ok) throw new Error(send.reason);
      expect(send.record.step).toBe(teach.record.step);
      await parent.advanceTo(teach.record.year + 6);
      // A meddling with two targets: two states that touch are joined, or failing that set at war.
      let two: Act | null = null;
      for (const [a, b] of touching(parent)) {
        for (const kind of ['merge', 'war'] as const) {
          const act: Act = { kind, cell: a, other: b };
          if ((await parent.preview(act)).reason === null) two = act;
          if (two) break;
        }
        if (two) break;
      }
      expect(two).not.toBeNull();
      const atSecond = await parent.fingerprint();
      const meddle = await parent.act(two!);
      if (!meddle.ok) throw new Error(meddle.reason);
      const records = [teach.record as ActRecord, send.record as ActRecord, meddle.record as ActRecord];
      // On past the next checkpoint (one every 400 years in this age, the next at 799 BCE).
      await parent.advanceTo(-780);
      const later = await parent.fingerprint();
      const bytes = await parent.save();
      expect(peek(bytes).acts.map((a) => a.act.kind)).toEqual(['teach', 'send', two!.kind]);

      // Checkpoints just before each act hold only what came before it.
      const preTeach = taken.find((c) => c.step === teach.record.step)!;
      const preMeddle = taken.find((c) => c.step === meddle.record.step)!;
      const after = taken.find((c) => c.step > meddle.record.step)!;
      expect(peek(preTeach.bytes).acts).toEqual([]);
      expect(peek(preMeddle.bytes).acts.map((a) => a.act.kind)).toEqual(['teach', 'send']);
      expect(peek(after.bytes).acts.map((a) => a.act.kind)).toEqual(['teach', 'send', two!.kind]);

      // From before the gift: both are done again, the two-state one included, and it ends as the original did.
      const before = await resumed(seed, preTeach.bytes);
      expect(await runForward(before, preTeach, records, later.year)).toBe(later.year);
      expect(await hashOf(before)).toBe(later.hash);
      expect(peek(await before.save()).acts.map((a) => JSON.stringify(a.act))).toEqual(records.map((r) => JSON.stringify(r.act)));

      // Between them, stopping at the meddling's own moment: the gift is there and the meddling is not.
      const between = await resumed(seed, preTeach.bytes);
      await runForward(between, preTeach, records, meddle.record.year);
      expect(peek(await between.save()).acts.map((a) => a.act.kind)).toEqual(['teach', 'send']);
      expect(await hashOf(between)).toBe(atSecond.hash);

      // Undoing the meddling: from the checkpoint just before it, nothing more is done.
      const undo = await resumed(seed, preMeddle.bytes);
      await runForward(undo, preMeddle, records, preMeddle.year);
      expect(await hashOf(undo)).toBe(atSecond.hash);
      expect(peek(await undo.save()).acts.length).toBe(2);

      // Undoing the second of two acts at one step: the first is done again, and only the second is gone.
      const second = await resumed(seed, preTeach.bytes);
      await runForward(second, preTeach, records, preTeach.year);
      expect(peek(await second.save()).acts).toEqual([]);
      await redoBefore(second, records, records[1]);
      expect(peek(await second.save()).acts.map((a) => a.act.kind)).toEqual(['teach']);
      expect(await hashOf(second)).toBe(withTeach.hash);
      // Undoing the first: nothing is done again.
      const first = await resumed(seed, preTeach.bytes);
      await redoBefore(first, records, records[0]);
      expect(peek(await first.save()).acts).toEqual([]);

      // From after both: neither is done twice.
      const late = await resumed(seed, after.bytes);
      expect(await runForward(late, after, records, later.year)).toBe(later.year);
      expect(await hashOf(late)).toBe(later.hash);

      // Rebuilt from the seed, as for a world saved without checkpoints: the acts are done on the way, and the fingerprints agree.
      const { rebuildPast } = await import('../src/app/rebuild.ts');
      const { Checkpoints } = await import('../src/app/checkpoints.ts');
      const { inPlace } = await import('../src/app/squeeze.ts');
      const session = { history: parent, seed, mode: 'real' as Mode, acts: records, checkpoints: new Checkpoints(inPlace), rebuilding: null as unknown, ui: { emit() {} } };
      const shell = { sources: { createHistoryClient: (options: { seed: string; mode?: Mode }) => connect(worker(), options) }, codec: inPlace, session };
      await rebuildPast(shell as never, session as never);
      expect(session.rebuilding).toBeNull();
      expect(session.checkpoints.list.some((c) => c.step === meddle.record.step)).toBe(true);

      for (const client of [parent, before, between, undo, late, second, first]) client.dispose();
    },
    600_000,
  );
});
