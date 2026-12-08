/**
 * Run the simulation without a UI and report what happens.
 *
 *   bun scripts/headless.ts --years 100 --seed alpha --pop 500 --step 10
 *   bun scripts/headless.ts --micro 2        (watch detailed days, minute by minute)
 */
import { ACTIVITIES, N_ACTIVITIES } from '../src/sim/activities.ts';
import { foodTotal, GOODS } from '../src/sim/goods.ts';
import { occupation } from '../src/sim/people.ts';
import { Sim } from '../src/sim/sim.ts';
import { ERAS, TECHS } from '../src/sim/tech.ts';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ''), process.argv[i + 1]);
const seed = args.get('seed') ?? 'alpha';
const population = Number(args.get('pop') ?? 480);
const pace = Number(args.get('pace') ?? 1);

let t0 = performance.now();
const sim = Sim.create({ seed, population, pace });
console.log(`created ${sim.population} people in ${sim.settlements.size} settlements, ${sim.animals.length} animals, ${(performance.now() - t0).toFixed(0)} ms`);

const micro = Number(args.get('micro') ?? 0);
if (micro > 0) {
  const adults = [...sim.people.values()].filter((p) => sim.age(p) > 20 && sim.age(p) < 40);
  const subject = adults[Number(args.get('who') ?? 3)];
  const child = [...sim.people.values()].find((p) => sim.age(p) > 6 && sim.age(p) < 10)!;
  t0 = performance.now();
  const endDay = sim.day + micro;
  const snapshots: string[] = [];
  while (sim.day < endDay) {
    sim.tick();
    if (sim.minute % 180 === 0) {
      const counts = new Array(N_ACTIVITIES).fill(0);
      for (const p of sim.people.values()) counts[p.task.act]++;
      const top = counts
        .map((n, a) => [n, ACTIVITIES[a].name] as [number, string])
        .filter(([n]) => n > 0)
        .sort((a, b) => b[0] - a[0])
        .slice(0, 8)
        .map(([n, name]) => `${name} ${n}`)
        .join(', ');
      snapshots.push(`day ${sim.day} ${String(Math.floor(sim.minute / 60)).padStart(2, '0')}:00  ${top}`);
    }
  }
  const ms = performance.now() - t0;
  console.log(snapshots.join('\n'));
  console.log(`\n${micro} detailed days in ${ms.toFixed(0)} ms (${(ms / micro / 1440).toFixed(3)} ms per minute tick)`);
  for (const p of [subject, child]) {
    if (!sim.people.has(p.id)) continue;
    console.log(`\n${p.name}, ${Math.floor(sim.age(p))}, ${occupation(sim, p)} of ${sim.settlementOf(p)?.name}`);
    console.log(`  thought: "${p.thought}"`);
    console.log(`  satiety ${p.satiety.toFixed(2)} hydration ${p.hydration.toFixed(2)} energy ${p.energy.toFixed(2)} nutrition ${p.nutrition.toFixed(2)} health ${p.health.toFixed(2)}`);
    const day = p.prevTimeline.length ? p.prevTimeline : p.timeline;
    for (const e of day) console.log(`  ${String(Math.floor(e.m / 60)).padStart(2, '0')}:${String(e.m % 60).padStart(2, '0')} ${e.label}`);
  }
  for (const s of sim.settlements.values()) {
    console.log(`${s.name.padEnd(18)} pop ${String(s.members.length).padStart(4)} food ${s.foodDays.toFixed(1).padStart(6)} d, ${foodTotal(s.stores).toFixed(0)} rations, buildings ${s.buildings.length}, richness ${s.sites.richness.toFixed(2)}`);
  }
  console.log(`bubbles ${sim.bubbles.length}, chronicle ${sim.chronicle.events.length}`);
}

const years = Number(args.get('years') ?? 0);
if (years > 0) {
  const step = Number(args.get('step') ?? 10);
  const report = Number(args.get('report') ?? Math.max(1, Math.round(years / 20)));
  t0 = performance.now();
  const startDay = sim.day;
  let nextReport = report;
  let lastBorn = sim.stats.totalBorn;
  let lastDied = sim.stats.totalDied;
  while ((sim.day - startDay) / 365 < years && sim.population > 0) {
    sim.advance(step);
    if ((sim.day - startDay) / 365 >= nextReport) {
      let food = 0;
      let nutrition = 0;
      for (const s of sim.settlements.values()) food += foodTotal(s.stores);
      for (const p of sim.people.values()) nutrition += p.nutrition;
      let techs = 0;
      for (const v of sim.alive) techs += v;
      const born = sim.stats.totalBorn - lastBorn;
      const died = sim.stats.totalDied - lastDied;
      lastBorn = sim.stats.totalBorn;
      lastDied = sim.stats.totalDied;
      let fields = 0;
      for (const b of sim.buildings.values()) if (b.type === 7) fields++;
      console.log(
        `year ${String(nextReport).padStart(4)}  pop ${String(sim.population).padStart(5)}  towns ${String(sim.settlements.size).padStart(2)}  born ${String(born).padStart(5)} died ${String(died).padStart(5)}  food/p ${(food / Math.max(1, sim.population)).toFixed(0).padStart(4)}  nutr ${(nutrition / Math.max(1, sim.population)).toFixed(2)}  techs ${String(techs).padStart(2)}  fields ${String(fields).padStart(4)}  animals ${sim.animals.length}  life ${sim.stats.lifeExpectancy().toFixed(1)}  ${ERAS[sim.era()]}`,
      );
      nextReport += report;
    }
  }
  const ms = performance.now() - t0;
  console.log(`\n${years} years in ${(ms / 1000).toFixed(1)} s (${(ms / years).toFixed(0)} ms per year)`);
  const personYears = sim.stats.samples.reduce((a, x, i, all) => a + (x.population * (x.day - (i ? all[i - 1].day : 0))) / 365, 0);
  console.log(
    'hours per person per year:',
    sim.stats.hours
      .map((h, a) => [ACTIVITIES[a].name, h / Math.max(1, personYears)] as [string, number])
      .filter(([, h]) => h > 0.05)
      .sort((a, b) => b[1] - a[1])
      .map(([n, h]) => `${n} ${h.toFixed(h < 5 ? 1 : 0)}`)
      .join(', '),
  );
  console.log(
    'harvest per person per year:',
    sim.stats.harvest
      .map((h, g) => [GOODS[g].name, h / Math.max(1, personYears)] as [string, number])
      .filter(([, h]) => h > 0.05)
      .map(([n, h]) => `${n} ${h.toFixed(h < 5 ? 1 : 0)}`)
      .join(', '),
  );
  console.log('causes of death:', Object.entries(sim.stats.causes).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  console.log('discoveries:');
  for (const t of TECHS) {
    const d = sim.discoveries[t.id];
    if (d) console.log(`  year ${String(sim.yearOf(d.day)).padStart(4)} ${t.name}${sim.alive[t.id] ? '' : ' (lost)'} by ${d.personName} of ${d.settlementName}`);
  }
  console.log('settlements:');
  for (const s of [...sim.settlements.values()].sort((a, b) => b.members.length - a.members.length).slice(0, 12)) {
    console.log(`  ${s.name.padEnd(18)} pop ${s.members.length} ${s.nomadic ? 'nomadic' : 'settled'} food ${s.foodDays.toFixed(0)}d buildings ${s.buildings.length} livestock ${s.livestock}`);
  }
  console.log('chronicle highlights:');
  for (const e of sim.chronicle.events.filter((e) => e.weight === 2).slice(-25)) console.log(`  [year ${sim.yearOf(e.day)}] ${e.text}`);
}
