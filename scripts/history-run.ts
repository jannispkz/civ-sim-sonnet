/**
 * Runs one history and prints how it went:
 * bun scripts/history-run.ts [seed] [last year] [--events] [--all]
 */
import { readEarth } from '../src/earth/node.ts';
import { TECHNIQUES } from '../src/shared/world.ts';
import { TODAY, formatYear } from '../src/shared/time.ts';
import { createEngine } from '../src/history/engine.ts';
import { TECHS } from '../src/history/techs.ts';

const seed = process.argv[2] ?? 'hearth';
const last = Number(process.argv[3] ?? TODAY);
const earth = readEarth();
const t0 = performance.now();
const engine = createEngine(earth, seed);
console.log(`start ${(performance.now() - t0).toFixed(0)} ms`);
const marks = [-9000, -8000, -7000, -6000, -5000, -4000, -3000, -2000, -1000, -500, 1, 500, 1000, 1300, 1500, 1650, 1800, 1850, 1900, 1925, 1950, 1975, 2000, 2023, TODAY].filter((y) => y <= last);
let slowest = 0;
let steps = 0;
const pad = (value: string | number, width: number) => String(value).padStart(width);
for (const mark of marks) {
  const t = performance.now();
  while (engine.year < mark) {
    const a = performance.now();
    engine.step();
    slowest = Math.max(slowest, performance.now() - a);
    steps++;
  }
  const s = engine.stats();
  const w = engine.world;
  const k = w.s.keeper;
  let farmed = 0;
  for (let p = 0; p < w.geo.P; p++) if (w.farmSince[p] < 1e8) farmed++;
  const parts = [
    pad(formatYear(engine.year), 10),
    `pop ${pad((s.population / 1e6).toFixed(1), 7)}M`,
    `K ${pad((w.s.worldK / 1e6).toFixed(0), 6)}M`,
    `urban ${pad((s.urbanShare * 100).toFixed(1), 4)}%`,
    `e0 ${s.lifeExpectancy.toFixed(1)}`,
    `tfr ${w.s.stats.births.toFixed(2)}`,
    `inc ${pad(s.incomePerHead.toFixed(0), 5)}`,
    `lit ${(s.literacy * 100).toFixed(0)}%`,
    `net ${(s.internetShare * 100).toFixed(0)}%`,
    `warm ${s.warming.toFixed(2)}`,
    `states ${pad(s.states, 4)}`,
    `big ${(s.largestStateKm2 / 1e6).toFixed(2)}`,
    `origins ${s.farmingOrigins}`,
    `farmP ${farmed}`,
    `cities ${w.s.cities.length}`,
    `cult ${w.s.cultures.length}`,
    `faiths ${w.s.faiths.length}`,
    `ev ${engine.events.length}`,
    `keep ${k.invention.toFixed(2)}/${k.births.toFixed(2)}`,
    `${((performance.now() - t) / 1000).toFixed(1)}s`,
  ];
  console.log(parts.join('  '));
  if (process.argv.includes('--profile')) {
    console.log('   ' + Object.entries(engine.timings).map(([name, ms]) => `${name} ${ms.toFixed(0)}`).join('  '));
    for (const name of Object.keys(engine.timings)) engine.timings[name] = 0;
  }
}
console.log(`total ${((performance.now() - t0) / 1000).toFixed(1)} s, ${steps} steps, slowest step ${slowest.toFixed(1)} ms, hash ${engine.hash().toString(16)}`);
const first = engine.world.s.techFirst;
console.log(TECHS.map((t) => `${TECHNIQUES[t.index]} ${first[t.index] === null ? 'never' : formatYear(first[t.index]!)} (${formatYear(t.ref)})`).join(', '));
if (process.argv.includes('--events')) {
  const least = process.argv.includes('--all') ? 1 : 2;
  for (const e of engine.events) if (e.importance >= least) console.log(`${pad(formatYear(e.year), 10)} ${'*'.repeat(e.importance).padEnd(3)} ${e.kind.padEnd(10)} ${e.text}`);
}
