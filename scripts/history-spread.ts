/**
 * How differently do worlds turn out? Runs several seeds side by side and compares them:
 * bun scripts/history-spread.ts [--real] [--to 2300] [--forks] [seed ...]
 */
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { T } from '../src/history/techs.ts';
import { TODAY, formatYear } from '../src/shared/time.ts';
import type { Mode } from '../src/shared/world.ts';

const SEEDS = ['hearth', 'atlas', 'meridian', 'ember', 'tidewater', 'alder', 'basalt', 'cedar', 'delta', 'estuary', 'fjord', 'granite', 'heron', 'indigo', 'juniper', 'kestrel', 'lichen', 'marrow', 'nettle', 'osprey'];
const TECHS = ['writing', 'iron', 'printing', 'steam', 'electricity', 'flight', 'nuclear', 'internet', 'ai', 'rockets', 'space-colonies'] as const;

interface Mark {
  year: number;
  pop: number;
  states: number;
  warming: number;
  income: number;
  age: string;
  mars: number;
}

interface Result {
  seed: string;
  marks: Mark[];
  tech: Record<string, number | null>;
  forks: { kind: string; year: number; title: string }[];
  /** Smallest population ever seen after the year 1, and whether every number stayed sane. */
  low: number;
  broken: string[];
  seconds: number;
}

function run(seed: string, mode: Mode, to: number): Result {
  const started = performance.now();
  const engine = createEngine(readEarth(), seed, undefined, mode);
  const marks: Mark[] = [];
  const broken = new Set<string>();
  let low = Infinity;
  let steps = 0;
  for (const year of [1, 1000, 1500, 1800, TODAY, 2100, 2300, 2500].filter((y) => y <= to)) {
    while (engine.year < year) {
      engine.step();
      if (++steps % 20 !== 0) continue;
      const stats = engine.stats();
      for (const [key, value] of Object.entries(stats)) if (!Number.isFinite(value)) broken.add(`${key} not finite at ${Math.round(engine.year)}`);
      if (stats.population > 4e10) broken.add(`too many people at ${Math.round(engine.year)}`);
      if (engine.year > 1) low = Math.min(low, stats.population);
    }
    const s = engine.snapshot();
    if (!s.cells.population.every(Number.isFinite)) broken.add(`cell population not finite at ${Math.round(year)}`);
    marks.push({ year, pop: s.stats.population, states: s.stats.states, warming: s.stats.warming, income: s.stats.incomePerHead, age: s.wild?.age ?? s.future?.age ?? '', mars: s.future?.mars ?? 0 });
  }
  const first = engine.world.s.techFirst;
  return { seed, marks, tech: Object.fromEntries(TECHS.map((name) => [name, first[T[name]]])), forks: engine.world.s.wild?.forks ?? [], low, broken: [...broken], seconds: (performance.now() - started) / 1000 };
}

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(name);
  if (at < 0) return false;
  args.splice(at, 1);
  return true;
};
const mode: Mode = flag('--real') ? 'real' : 'wild';
const forks = flag('--forks');
let to = 2300;
const at = args.indexOf('--to');
if (at >= 0) to = Number(args.splice(at, 2)[1]);

if (args[0] === '--one') console.log(JSON.stringify(run(args[1], mode, to)));
else {
  const seeds = args.length ? args : SEEDS;
  const queue = [...seeds];
  const results: Result[] = [];
  const work = async () => {
    for (let seed = queue.shift(); seed; seed = queue.shift()) {
      const child = Bun.spawn([process.execPath, import.meta.path, ...(mode === 'real' ? ['--real'] : []), '--to', String(to), '--one', seed], { stdout: 'pipe', stderr: 'inherit' });
      const text = await new Response(child.stdout).text();
      if ((await child.exited) !== 0) throw new Error(`The run for seed "${seed}" failed.`);
      results[seeds.indexOf(seed)] = JSON.parse(text.trim().split('\n').pop()!) as Result;
    }
  };
  await Promise.all(Array.from({ length: 10 }, work));
  const when = (y: number | null) => (y === null ? '-' : formatYear(y).replace(' BCE', 'B').replace(' CE', ''));
  console.log(`${'seed'.padEnd(10)}${TECHS.map((t) => t.slice(0, 7).padStart(8)).join('')}`);
  for (const r of results) console.log(`${r.seed.padEnd(10)}${TECHS.map((t) => when(r.tech[t]).padStart(8)).join('')}`);
  for (const [i, mark] of results[0].marks.entries()) {
    const list = results.map((r) => r.marks[i]);
    const span = (v: number[]) => `${Math.min(...v).toFixed(0)} to ${Math.max(...v).toFixed(0)}`;
    console.log(`\n${Math.round(mark.year)}: people ${span(list.map((m) => m.pop / 1e6))} M (x${(Math.max(...list.map((m) => m.pop)) / Math.max(1, Math.min(...list.map((m) => m.pop)))).toFixed(1)}); states ${span(list.map((m) => m.states))}; income ${span(list.map((m) => m.income))}; warming ${Math.min(...list.map((m) => m.warming)).toFixed(1)} to ${Math.max(...list.map((m) => m.warming)).toFixed(1)}`);
    if (list[0].age) {
      const ages = new Map<string, number>();
      for (const m of list) ages.set(m.age, (ages.get(m.age) ?? 0) + 1);
      console.log(`  ${[...ages].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(', ')}`);
    }
    console.log(`  ${results.map((r) => `${r.seed} ${(r.marks[i].pop / 1e6).toFixed(0)}`).join(', ')}`);
  }
  console.log(`\nFewest people after 1 CE: ${results.map((r) => `${r.seed} ${(r.low / 1e6).toFixed(0)}M`).join(', ')}`);
  if (results.some((r) => r.forks.length)) {
    const kinds = new Map<string, number>();
    for (const r of results) for (const k of new Set(r.forks.map((f) => f.kind))) kinds.set(k, (kinds.get(k) ?? 0) + 1);
    console.log(`Worlds touched by each fork: ${[...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}`);
    if (forks) for (const r of results) console.log(`${r.seed}: ${r.forks.map((f) => `${f.kind}@${Math.round(f.year)}`).join(' ')}`);
  }
  const broken = results.flatMap((r) => r.broken.map((b) => `${r.seed}: ${b}`));
  console.log(broken.length ? `BROKEN: ${broken.join('; ')}` : 'All numbers stayed finite and bounded.');
  console.log(`Longest run ${Math.max(...results.map((r) => r.seconds)).toFixed(0)} s.`);
}
