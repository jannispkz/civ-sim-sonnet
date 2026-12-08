/**
 * Render pictures of the world without a browser, to check how it looks.
 *
 *   bun scripts/snapshot.ts --out /some/dir [--years 200] [--seed alpha]
 */
import { createCanvas } from '@napi-rs/canvas';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Renderer, type Frame } from '../src/render/renderer.ts';
import { Sim } from '../src/sim/sim.ts';
import { ERAS } from '../src/sim/tech.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const out = args.get('out') ?? 'snapshots';
const years = Number(args.get('years') ?? 0);
const only = args.get('only')?.split(',');
const W = Number(args.get('width') ?? 1200);
const H = Number(args.get('height') ?? 760);
mkdirSync(out, { recursive: true });

const make = (w: number, h: number) => createCanvas(w, h) as unknown as HTMLCanvasElement;
const sim = Sim.create({ seed: args.get('seed') ?? 'alpha', population: 480, pace: 1 });
if (years) {
  const end = sim.day + years * 365;
  while (sim.day < end) sim.advance(15);
  console.log(`advanced ${years} years: ${sim.population} people, ${ERAS[sim.era()]}`);
}
const renderer = new Renderer(sim, make);
renderer.camera.resize(W, H);

function runUntil(minute: number): void {
  sim.resume();
  while (sim.minute !== minute) sim.tick();
}

function shot(name: string, x: number, y: number, zoom: number, opts: Partial<Frame> = {}): void {
  if (only && !only.includes(name)) return;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  renderer.camera.jumpTo(x, y, zoom);
  const frame: Frame = { time: 12345, alpha: 1, calm: false, selected: -1, selectedSettlement: -1, hover: null, ...opts };
  const t0 = performance.now();
  // Draw repeatedly until every terrain chunk has been painted.
  for (let i = 0; i < 80; i++) renderer.draw(ctx, 1, frame);
  const first = performance.now() - t0;
  const t1 = performance.now();
  renderer.draw(ctx, 1, frame);
  const steady = performance.now() - t1;
  writeFileSync(`${out}/${name}.png`, canvas.toBuffer('image/png'));
  console.log(`${name}: zoom ${renderer.camera.zoom.toFixed(1)}, warm-up ${first.toFixed(0)} ms, frame ${steady.toFixed(1)} ms`);
}

const town = [...sim.settlements.values()].sort((a, b) => b.members.length - a.members.length)[0];
const cx = town.x + 0.5;
const cy = town.y + 0.5;

runUntil(10 * 60 + 40);
shot('world', sim.world.w / 2, sim.world.h / 2, 3.3);
shot('region', cx, cy, 8);
shot('village', cx, cy, 22);
const walker = [...sim.people.values()].find((p) => p.settlementId === town.id && p.task.phase === 'back') ?? sim.people.values().next().value!;
shot('person', walker.x, walker.y, 56, { selected: walker.id });
runUntil(20 * 60 + 45);
shot('evening', cx, cy, 26);
runUntil(1 * 60);
shot('night', cx, cy, 22);
if (!years) {
  while (sim.season() !== 'Winter') sim.advance(10);
  runUntil(11 * 60);
  const t = [...sim.settlements.values()].sort((a, b) => b.members.length - a.members.length)[0];
  shot('winter', t.x + 0.5, t.y + 0.5, 24);
}
