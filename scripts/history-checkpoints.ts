/**
 * Measures going back: runs a whole history to today taking checkpoints as the page does, prints
 * how big they are by era and in all once packed, then times a branch from several years (the
 * nearest earlier checkpoint loaded and run on to the exact year).
 *
 *   bun scripts/history-checkpoints.ts [seed] [real|wild]
 */
import { unsqueeze, squeeze } from '../src/app/squeeze.ts';
import { connect } from '../src/history/client.ts';
import { TODAY } from '../src/shared/time.ts';
import type { Checkpoint, HistoryClient, Mode } from '../src/shared/world.ts';

const seed = process.argv[2] ?? 'hearth';
const mode = (process.argv[3] ?? 'real') as Mode;
const worker = () => new Worker(new URL('./history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0];

const packed: { year: number; step: number; raw: number; bytes: Uint8Array }[] = [];
const started = performance.now();
const client = await connect(worker(), { seed, mode });
let pending = Promise.resolve();
client.checkpoints((c: Checkpoint) => {
  pending = pending.then(async () => {
    const bytes = await squeeze(c.bytes);
    packed.push({ year: c.year, step: c.step, raw: c.bytes.length, bytes });
  });
});
await client.advanceTo(TODAY);
await pending;
const seconds = (performance.now() - started) / 1000;
client.dispose();

const mb = (n: number) => (n / 1e6).toFixed(1);
console.log(`${seed} ${mode}: ${packed.length} checkpoints to ${TODAY} in ${seconds.toFixed(0)} s`);
let raw = 0;
let total = 0;
for (const c of packed) {
  raw += c.raw;
  total += c.bytes.length;
}
console.log(`raw ${mb(raw)} MB, packed ${mb(total)} MB`);
for (const year of [-9999, -8000, -5000, -3000, -1000, 1, 500, 1000, 1500, 1800, 1900, 2000, 2025]) {
  const c = packed.filter((p) => p.year <= year).at(-1);
  if (c) console.log(`  at ${String(c.year).padStart(6)}: raw ${mb(c.raw)} MB, packed ${mb(c.bytes.length)} MB`);
}

console.log('branch times (load nearest earlier checkpoint, run to the year):');
for (const target of [-8000, -3000, 1, 900, 1348, 1700, 1900, 2000]) {
  const from = packed.filter((p) => p.year <= target).at(-1)!;
  const t0 = performance.now();
  const saved = await unsqueeze(from.bytes);
  const branch: HistoryClient = await connect(worker(), { seed, mode, saved });
  const loaded = performance.now() - t0;
  await branch.advanceTo(target);
  const took = (performance.now() - t0) / 1000;
  console.log(`  to ${String(target).padStart(6)} from ${String(from.year).padStart(6)}: ${took.toFixed(2)} s (load ${(loaded / 1000).toFixed(2)} s)`);
  branch.dispose();
}
process.exit(0);
