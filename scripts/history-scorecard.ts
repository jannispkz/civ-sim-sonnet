/**
 * Runs whole histories for several seeds, side by side, and checks each against the scorecard
 * of the plan. The verdict is on the median of the seeds:
 * bun scripts/history-scorecard.ts [seed ...]
 */
import { readEarth } from '../src/earth/node.ts';
import { TODAY } from '../src/shared/time.ts';
import { createEngine } from '../src/history/engine.ts';
import { atlasOf, measure, type Measure, type RegionName } from './history-regions.ts';

interface Row {
  name: string;
  low: number;
  high: number;
  digits: number;
}

const ROWS: Row[] = [
  { name: 'People in 1 CE (millions)', low: 150, high: 330, digits: 0 },
  { name: 'People in 1500 (millions)', low: 350, high: 600, digits: 0 },
  { name: 'People in 1800 (millions)', low: 800, high: 1200, digits: 0 },
  { name: 'People in 1900 (millions)', low: 1400, high: 1900, digits: 0 },
  { name: 'People in 2026 (millions)', low: 7000, high: 9500, digits: 0 },
  { name: 'Places farming began', low: 4, high: Infinity, digits: 0 },
  { name: 'Largest state in 1 CE (M km2)', low: 3, high: 8, digits: 1 },
  { name: 'States in 2026', low: 120, high: 300, digits: 0 },
  { name: 'Urban share in 1800 (%)', low: 4, high: 12, digits: 1 },
  { name: 'Urban share in 2026 (%)', low: 48, high: 68, digits: 1 },
  { name: 'Life expectancy in 1800', low: 24, high: 35, digits: 1 },
  { name: 'Life expectancy in 1950', low: 40, high: 52, digits: 1 },
  { name: 'Life expectancy in 2023', low: 66, high: 78, digits: 1 },
  { name: 'Internet users in 2026 (%)', low: 55, high: 80, digits: 0 },
  { name: 'Warming in 2026 (C)', low: 1.0, high: 1.7, digits: 2 },
  // What a viewer of the map sees at once (see history-regions.ts for the region boxes).
  { name: 'Land under states in 3000 BCE (%)', low: 0.1, high: 4, digits: 1 },
  { name: 'Land under states in 1000 BCE (%)', low: 3, high: 15, digits: 1 },
  { name: 'Land under states in 1 CE (%)', low: 10, high: 30, digits: 1 },
  { name: 'Land under states in 1500 (%)', low: 30, high: 60, digits: 1 },
  { name: 'Land under states in 1900 (%)', low: 85, high: 100, digits: 1 },
  { name: 'Land under states in 2026 (%)', low: 95, high: 100, digits: 1 },
  { name: 'Australia under states in 1500 (%)', low: 0, high: 5, digits: 1 },
  { name: 'Australia in 1500 (millions)', low: 0, high: 3, digits: 1 },
  { name: 'North America in 1500 (millions)', low: 0, high: 12, digits: 1 },
  { name: 'Mesoamerica in 1500 (millions)', low: 8, high: 30, digits: 1 },
  { name: 'Australia in 2026 (millions)', low: 0, high: 100, digits: 0 },
  { name: 'Siberia in 2026 (millions)', low: 0, high: 70, digits: 0 },
  { name: 'North America in 2026 (millions)', low: 250, high: 650, digits: 0 },
  { name: 'South America in 2026 (millions)', low: 250, high: 700, digits: 0 },
  { name: 'Europe in 2026 (millions)', low: 500, high: 900, digits: 0 },
  { name: 'India in 2026 (millions)', low: 1000, high: 2200, digits: 0 },
  { name: 'China in 2026 (millions)', low: 800, high: 1700, digits: 0 },
  { name: 'Sub-Saharan Africa in 2026 (millions)', low: 700, high: 1700, digits: 0 },
  { name: 'Richest over poorest region, 1500', low: 1, high: 3, digits: 1 },
  { name: 'Richest over poorest region, 1900', low: 3, high: Infinity, digits: 1 },
  { name: 'Richest over poorest region, 2026', low: 6, high: Infinity, digits: 1 },
  { name: 'Land lit at night in 2026 (%)', low: 4, high: 20, digits: 1 },
  { name: 'Lit share, poorest over richest region', low: 0, high: 0.33, digits: 2 },
  { name: 'Largest city in 2026 (millions)', low: 20, high: 45, digits: 1 },
  { name: 'Cities over 15 million in 2026', low: 3, high: Infinity, digits: 0 },
  { name: 'Year history stops', low: TODAY, high: TODAY, digits: 2 },
];

/** Not judged, but worth seeing beside the judged rows. */
const EXTRA = ['Chronicle events', 'Turning points (importance 3)', 'Run time (s)', 'Slowest step after 1900 (ms)', 'Largest state in 1500 (M km2)', 'Largest state in 1900 (M km2)', 'Largest state in 2026 (M km2)'];

interface Result {
  seed: string;
  /** The richest and poorest region today, which ought to differ from history to history. */
  ranks: string;
  values: number[];
  extra: number[];
  hash: string;
}

function run(seed: string): Result {
  const started = performance.now();
  const earth = readEarth();
  const atlas = atlasOf(earth);
  const engine = createEngine(earth, seed);
  const at: Record<number, ReturnType<typeof engine.stats>> = {};
  const seen: Record<number, Measure> = {};
  let slowest = 0;
  for (const year of [-3000, -1000, 1, 1500, 1800, 1900, 1950, 2023, TODAY]) {
    while (engine.year < year) {
      const t = performance.now();
      engine.step();
      if (engine.year > 1900) slowest = Math.max(slowest, performance.now() - t);
    }
    at[year] = engine.stats();
    if (year <= 1500 || year === 1900 || year === TODAY) seen[year] = measure(atlas, engine.snapshot());
  }
  const today = seen[TODAY];
  const people = (year: number, region: RegionName) => seen[year].regions[region].people / 1e6;
  const now = at[TODAY];
  const values = [
    at[1].population / 1e6,
    at[1500].population / 1e6,
    at[1800].population / 1e6,
    at[1900].population / 1e6,
    now.population / 1e6,
    now.farmingOrigins,
    at[1].largestStateKm2 / 1e6,
    now.states,
    at[1800].urbanShare * 100,
    now.urbanShare * 100,
    at[1800].lifeExpectancy,
    at[1950].lifeExpectancy,
    at[2023].lifeExpectancy,
    now.internetShare * 100,
    now.warming,
    seen[-3000].held * 100,
    seen[-1000].held * 100,
    seen[1].held * 100,
    seen[1500].held * 100,
    seen[1900].held * 100,
    today.held * 100,
    seen[1500].regions.australia.held * 100,
    people(1500, 'australia'),
    people(1500, 'namerica'),
    people(1500, 'mesoam'),
    people(TODAY, 'australia'),
    people(TODAY, 'siberia'),
    people(TODAY, 'namerica'),
    people(TODAY, 'samerica'),
    people(TODAY, 'europe'),
    people(TODAY, 'india'),
    people(TODAY, 'china'),
    people(TODAY, 'ssafrica'),
    seen[1500].incomeRatio,
    seen[1900].incomeRatio,
    today.incomeRatio,
    today.lit * 100,
    today.litRatio,
    today.largestCity / 1e6,
    today.citiesOver15M,
    engine.year,
  ];
  const events = engine.events;
  const extra = [events.length, events.filter((e) => e.importance === 3).length, (performance.now() - started) / 1000, slowest, at[1500].largestStateKm2 / 1e6, at[1900].largestStateKm2 / 1e6, now.largestStateKm2 / 1e6];
  return { seed, ranks: `${today.richest}/${today.poorest}`, values, extra, hash: (engine.hash() >>> 0).toString(16).padStart(8, '0') };
}

function median(list: number[]): number {
  const sorted = list.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const args = process.argv.slice(2);
if (args[0] === '--one') {
  // One seed, in a process of its own, answering in JSON on the last line.
  console.log(JSON.stringify(run(args[1])));
} else {
  const seeds = args.length ? args : ['hearth', 'atlas', 'meridian', 'ember', 'tidewater'];
  const started = performance.now();
  const results = await Promise.all(
    seeds.map(async (seed) => {
      const child = Bun.spawn([process.execPath, import.meta.path, '--one', seed], { stdout: 'pipe', stderr: 'inherit' });
      const text = await new Response(child.stdout).text();
      if ((await child.exited) !== 0) throw new Error(`The run for seed "${seed}" failed.`);
      return JSON.parse(text.trim().split('\n').pop()!) as Result;
    }),
  );
  const wide = Math.max(...ROWS.map((r) => r.name.length), ...EXTRA.map((r) => r.length));
  const col = Math.max(9, ...seeds.map((s) => s.length + 1));
  const cell = (text: string) => text.padStart(col);
  console.log(`${'Row'.padEnd(wide)} ${seeds.map(cell).join('')}${cell('median')}  ${'band'.padEnd(14)} verdict`);
  let failed = 0;
  ROWS.forEach((row, i) => {
    const list = results.map((r) => r.values[i]);
    const mid = median(list);
    const pass = mid >= row.low && mid <= row.high;
    if (!pass) failed++;
    const band = row.high === Infinity ? `at least ${row.low}` : `${row.low} to ${row.high}`;
    console.log(`${row.name.padEnd(wide)} ${list.map((v) => cell(v.toFixed(row.digits))).join('')}${cell(mid.toFixed(row.digits))}  ${band.padEnd(14)} ${pass ? 'pass' : 'FAIL'}`);
  });
  EXTRA.forEach((name, i) => {
    const list = results.map((r) => r.extra[i]);
    console.log(`${name.padEnd(wide)} ${list.map((v) => cell(v.toFixed(i >= 2 ? 1 : 0))).join('')}${cell(median(list).toFixed(i >= 2 ? 1 : 0))}`);
  });
  console.log(`${'Richest and poorest region'.padEnd(wide)} ${results.map((r) => ` ${r.ranks}`).join('')}`);
  const richest = new Set(results.map((r) => r.ranks.split('/')[0]));
  if (seeds.length > 2 && richest.size < 2) {
    failed++;
    console.log('FAIL: the same region is the richest in every history.');
  }
  console.log(`${'World hash'.padEnd(wide)} ${results.map((r) => cell(r.hash)).join('')}`);
  console.log(`${failed === 0 ? 'Every row passes' : `${failed} of ${ROWS.length} checks fail`} on the median of ${seeds.length} seeds. Wall time ${((performance.now() - started) / 1000).toFixed(0)} s.`);
  if (failed) process.exitCode = 1;
}
