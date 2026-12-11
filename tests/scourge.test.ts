/** The record of where sickness and hunger killed, which the streets read lives from. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { STRIDE, scourgeAt, scourgesNear, type Scourges } from '../src/shared/scourge.ts';

const earth = readEarth();
const engine = createEngine(earth, 'hearth');
engine.advanceTo(-600);
const town = engine.snapshot().cities.reduce((a, b) => (b.population > a.population ? b : a));
const all = (record: Scourges) => Array.from({ length: record.strikes.length / STRIDE }, (_, i) => scourgeAt(record, i * STRIDE));

describe('the record of sickness and hunger', () => {
  test('keeps every province a sent sickness kills in, with its name and toll', () => {
    expect(engine.act({ kind: 'plague', cell: town.cell, severity: 'terrible' }).ok).toBe(true);
    expect(engine.place(town.cell).scourges!.some((s) => s.sent && s.dead > 0.2)).toBe(true);
    engine.step();
    const record = engine.snapshot().scourges!;
    const sent = all(record).filter((s) => s.sent);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((s) => s.kind === 'plague' && s.name && s.dead > 0.01 && s.dead < 1)).toBe(true);
    expect(new Set(sent.map((s) => s.outbreak)).size).toBe(1);
    // Of one outbreak nobody is struck twice, however many provinces are within reach.
    const here = scourgesNear(record, sent[0].cell).filter((s) => s.sent);
    expect(here.length).toBe(1);
  });

  test('keeps hunger apart from sickness, and forgets what is older than a lifetime', () => {
    engine.advanceTo(engine.year + 300);
    const record = engine.snapshot().scourges!;
    const list = all(record);
    expect(list.some((s) => s.kind === 'famine')).toBe(true);
    expect(list.every((s) => (s.kind === 'famine') === !s.name && (s.kind === 'famine') === s.outbreak < 0)).toBe(true);
    expect(list.every((s) => s.year > engine.year - 121 && s.year <= engine.year)).toBe(true);
    expect(list.some((s) => s.sent)).toBe(false);
    expect(record.sent).toEqual([]);
    // It is saved with the world.
    expect(createEngine(earth, 'hearth', engine.save()).snapshot().scourges).toEqual(record);
    // Three centuries of history are slow on a busy machine.
  }, 60_000);
});
