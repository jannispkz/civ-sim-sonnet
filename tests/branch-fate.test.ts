/**
 * Fates and branches: a branch from before a fate does not have it and has the original life,
 * one from after has it, and a branch that does a fate again ends exactly where the world it came
 * from stood (the same hash), for a notable, whose fate is in the engine, and for an ordinary person.
 */
import { describe, expect, test } from 'bun:test';
import { redo, runForward } from '../src/app/branch.ts';
import { readEarth } from '../src/earth/node.ts';
import { connect } from '../src/history/client.ts';
import type { WorkerLike } from '../src/history/protocol.ts';
import { peek } from '../src/history/save.ts';
import type { Act, ActRecord, Checkpoint, HistoryClient, Notable } from '../src/shared/world.ts';
import { Families } from '../src/street/lives.ts';
import { alignRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';

const earth = readEarth();
const seed = 'hearth';
const worker = (): WorkerLike => new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url).href) as unknown as WorkerLike;
const hashOf = async (client: HistoryClient) => (await client.fingerprint()).hash;
const resumed = (bytes: Uint8Array) => connect(worker(), { seed, saved: bytes });

describe('a branch of a world with fates', () => {
  test(
    'before, between and after a fate on a notable and one on an ordinary person',
    async () => {
      const parent = await connect(worker(), { seed, mode: 'real' });
      const taken: Checkpoint[] = [];
      parent.checkpoints((checkpoint) => taken.push(checkpoint));
      await parent.advanceTo(-1500);

      // A notable alive now: the youngest history has named, with the most years still ahead.
      // Some are to die soon whatever anyone does, so a copy of the world goes ahead to see who does not.
      const scout = await resumed(await parent.save());
      await scout.advanceTo(-1480);
      let notable: Notable | null = null;
      for (let id = 1; ; id++) {
        const n = await parent.notable!(id);
        if (!n) break;
        if (n.died === -1 && (await scout.notable!(id))!.died === -1 && (!notable || n.born >= notable.born)) notable = n;
      }
      scout.dispose();
      expect(notable).not.toBeNull();
      const n = notable!;
      const atNotable = await parent.fingerprint();
      const onNotable: Act = { kind: 'fate', cell: n.cell, person: { origin: n.cell, line: 0x40000000, generation: 0, member: Number(n.female) }, fate: 'early-death', name: n.name, place: '', notable: n.id };
      const cursed = await parent.act(onNotable);
      if (!cursed.ok) throw new Error(cursed.reason);
      await parent.advanceTo(cursed.record.year + 3);

      // An ordinary person of the largest town, a young adult with years ahead of them.
      const city = parent.snapshot.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
      const place = await parent.place(city.cell);
      const plain = new Families(seed, earth);
      const person = plain.residents(place, 400).find((p) => p.member === 0 && place.year - p.born > 20 && place.year - p.born < 35 && p.death! > place.year + 8)!;
      expect(person).toBeDefined();
      const atPerson = await parent.fingerprint();
      const onPerson: Act = { kind: 'fate', cell: city.cell, person: { origin: person.origin, line: person.line, generation: person.generation, member: person.member }, fate: 'long-life', name: person.name, place: city.name };
      const blessed = await parent.act(onPerson);
      if (!blessed.ok) throw new Error(blessed.reason);
      const records = [cursed.record as ActRecord, blessed.record as ActRecord];

      // On past the next checkpoint, so that there is one after both.
      while (!taken.some((c) => c.step > blessed.record.step)) await parent.advanceTo(parent.status.year + 50);
      await parent.advanceTo(parent.status.year + 5);
      const later = await parent.fingerprint();
      const died = (await parent.notable!(n.id))!.died;
      // The curse took the notable within its years.
      expect(died).not.toBe(-1);
      expect(died).toBeLessThanOrEqual(cursed.record.year + 4.5);

      const preNotable = taken.find((c) => c.step === cursed.record.step)!;
      const prePerson = taken.find((c) => c.step === blessed.record.step)!;
      const after = taken.find((c) => c.step > blessed.record.step)!;
      expect(peek(preNotable.bytes).acts).toEqual([]);
      expect(peek(prePerson.bytes).acts.map((a) => a.act.kind)).toEqual(['fate']);
      expect(peek(after.bytes).acts.length).toBe(2);

      // From before both: both are done again, and it ends as the original did, the notable's death the same.
      const before = await resumed(preNotable.bytes);
      expect(await runForward(before, preNotable, records, later.year)).toBe(later.year);
      expect(await hashOf(before)).toBe(later.hash);
      expect((await before.notable!(n.id))!.died).toBe(died);

      // Between them: the notable's fate is there and the person's is not.
      const between = await resumed(preNotable.bytes);
      await runForward(between, preNotable, records, blessed.record.year);
      expect(peek(await between.save()).acts.map((a) => (a.act.kind === 'fate' ? a.act.name : ''))).toEqual([n.name]);
      expect(await hashOf(between)).toBe(atPerson.hash);

      // Undoing the notable's curse: nothing is done, and they live on past the day it gave them.
      const undone = await resumed(preNotable.bytes);
      await runForward(undone, preNotable, records, preNotable.year);
      expect(await hashOf(undone)).toBe(atNotable.hash);
      await runForward(undone, preNotable, [], later.year);
      expect((await undone.notable!(n.id))!.died).not.toBe(died);
      expect(await hashOf(undone)).not.toBe(later.hash);

      // Undoing the person's blessing: the curse stays, the blessing goes.
      const unblessed = await resumed(prePerson.bytes);
      await runForward(unblessed, prePerson, records, prePerson.year);
      const unblessedActs = peek(await unblessed.save()).acts;
      expect(unblessedActs.length).toBe(1);
      expect(await hashOf(unblessed)).toBe(atPerson.hash);

      // From after both: neither is done twice.
      const late = await resumed(after.bytes);
      expect(await runForward(late, after, records, later.year)).toBe(later.year);
      expect(await hashOf(late)).toBe(later.hash);

      // A fate done at the wrong moment is refused, not done somewhere else.
      const wrong = await resumed(preNotable.bytes);
      await wrong.advanceTo(cursed.record.year + 2);
      await expect(redo(wrong, records[0])).rejects.toThrow();

      // The street: the person followed in the world that blessed them, then in each branch.
      const book = new StreetRegister(seed);
      new Stage(place, earth, book, person.id, { acts: parent.snapshot.acts ?? [] });
      const original = plain.make(person, place.culture).death!;
      const blessedDeath = book.get(person.id)!.death!;
      expect(blessedDeath - original).toBeGreaterThan(21.9);
      // A branch is given its parent's register; its own acts set the lives right as it opens.
      const branchBook = new StreetRegister(seed, book.serialize());
      alignRegister(branchBook, earth, unblessedActs);
      expect(branchBook.get(person.id)!.death).toBe(original);
      expect(branchBook.get(person.id)!.fates).toBeUndefined();
      branchBook.asOf(original + 1);
      expect(branchBook.followed()[0].died).toBe(original);
      const keptBook = new StreetRegister(seed, book.serialize());
      alignRegister(keptBook, earth, peek(await late.save()).acts);
      expect(keptBook.get(person.id)!.death).toBe(blessedDeath);

      for (const client of [parent, before, between, undone, unblessed, late, wrong]) client.dispose();
    },
    900_000,
  );
});
