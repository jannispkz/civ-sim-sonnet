/** The record of where sickness and hunger killed, which the streets read lives from. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { STRIDE, scourgeAt, type Scourges } from '../src/shared/scourge.ts';
import { Sickness } from '../src/street/sickness.ts';

const earth = readEarth();
const engine = createEngine(earth, 'hearth');
engine.advanceTo(-600);
const town = engine.snapshot().cities.reduce((a, b) => (b.population > a.population ? b : a));
/** The outbreak the first test sets loose. */
let loosed = -1;
const all = (record: Scourges) => Array.from({ length: record.strikes.length / STRIDE }, (_, i) => scourgeAt(record, i * STRIDE));

describe('the record of sickness and hunger', () => {
  test('keeps every province a sent sickness kills in, with its name and toll', () => {
    expect(engine.act({ kind: 'plague', cell: town.cell, severity: 'terrible' }).ok).toBe(true);
    expect(engine.place(town.cell).scourges!.some((s) => s.sent && s.dead > 0.2)).toBe(true);
    engine.step();
    const record = engine.snapshot().scourges!;
    const sent = all(record).filter((s) => s.sent);
    expect(sent.length).toBeGreaterThan(1);
    loosed = sent[0].outbreak;
    expect(sent.every((s) => s.kind === 'plague' && s.name && s.dead > 0.01 && s.dead < 1)).toBe(true);
    expect(new Set(sent.map((s) => s.outbreak)).size).toBe(1);
    // Of one outbreak nobody is struck twice, however many provinces are within reach.
    const here = new Sickness(record).near(sent[0].cell).filter((s) => s.sent);
    expect(here.length).toBe(1);
  });

  test('leaves an outbreak in its town long enough to be seen, however long the steps', () => {
    // Two years a step here, which is as long as a sickness lasts.
    const seen = () => engine.place(town.cell).scourges?.some((s) => s.sent) ?? false;
    expect(seen()).toBe(true);
    engine.step();
    expect(seen()).toBe(false);
    // One a step later on: it is written down after it comes, and a watcher may be a year past that.
    const later = createEngine(earth, 'hearth', engine.save());
    later.advanceTo(1);
    const city = later.snapshot().cities.reduce((a, b) => (b.population > a.population ? b : a));
    expect(later.act({ kind: 'plague', cell: city.cell, severity: 'terrible' }).ok).toBe(true);
    const there = () => later.place(city.cell).scourges?.some((s) => s.sent) ?? false;
    for (const still of [true, true, true, false]) {
      expect(there()).toBe(still);
      later.step();
    }
  }, 60_000);

  test('keeps hunger apart from sickness, and forgets what is older than a lifetime', () => {
    engine.advanceTo(engine.year + 300);
    const record = engine.snapshot().scourges!;
    const list = all(record);
    expect(list.some((s) => s.kind === 'famine')).toBe(true);
    expect(list.every((s) => (s.kind === 'famine') === !s.name && (s.kind === 'famine') === s.outbreak < 0)).toBe(true);
    expect(list.every((s) => s.year > engine.year - 121 && s.year <= engine.year)).toBe(true);
    // The sickness may break out again centuries later, and is still the one that was sent. The
    // outbreak that was set loose is forgotten.
    expect(list.some((s) => s.outbreak === loosed)).toBe(false);
    expect(record.sent).not.toContain(loosed);
    // It is saved with the world.
    expect(createEngine(earth, 'hearth', engine.save()).snapshot().scourges).toEqual(record);
    // Three centuries of history are slow on a busy machine.
  }, 60_000);
});
