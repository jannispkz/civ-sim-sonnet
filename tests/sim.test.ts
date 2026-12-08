import { describe, expect, test } from 'bun:test';
import { A } from '../src/sim/activities.ts';
import { discover } from '../src/sim/knowledge.ts';
import { killPerson } from '../src/sim/people.ts';
import { deserialize, serialize } from '../src/sim/serialize.ts';
import { Sim } from '../src/sim/sim.ts';
import { T, TECHS } from '../src/sim/tech.ts';

const OPTIONS = { seed: 'test', population: 220, pace: 1 };
const DAY = 1440;

const run = (sim: Sim, minutes: number) => {
  for (let i = 0; i < minutes; i++) sim.tick();
};

const forward = (sim: Sim, days: number, stride = 5) => {
  for (let d = 0; d < days; d += stride) sim.advance(stride);
};

function fingerprint(sim: Sim): string {
  const people = [...sim.people.values()].map((p) => `${p.id}:${p.x.toFixed(3)},${p.y.toFixed(3)},${p.health.toFixed(3)},${p.task.act}`);
  return `${sim.day}/${sim.minute} ${sim.population} ${sim.chronicle.events.length} ${people.join(' ')}`;
}

/** Everything that must hold in a coherent world, listed as complaints. */
function problems(sim: Sim): string[] {
  const out: string[] = [];
  for (const p of sim.people.values()) {
    const numbers = [p.x, p.y, p.satiety, p.hydration, p.energy, p.warmth, p.company, p.nutrition, p.health, p.mood];
    if (!numbers.every(Number.isFinite)) out.push(`${p.id} has a broken number`);
    if (!(p.x >= 0 && p.x < sim.world.w && p.y >= 0 && p.y < sim.world.h)) out.push(`${p.id} is off the map`);
    if (!sim.settlements.get(p.settlementId)) out.push(`${p.id} belongs nowhere`);
    if (!sim.households.get(p.householdId)?.members.includes(p.id)) out.push(`${p.id} has no household`);
    const spouse = sim.people.get(p.spouseId);
    if (spouse && spouse.spouseId !== p.id) out.push(`${p.id} has a one-sided marriage`);
    if (sim.dead.has(p.id)) out.push(`${p.id} is both alive and dead`);
  }
  for (const s of sim.settlements.values()) {
    for (const id of s.members) if (sim.people.get(id)?.settlementId !== s.id) out.push(`${s.name} lists a stranger ${id}`);
    if (!s.stores.every((v) => Number.isFinite(v) && v >= -0.001)) out.push(`${s.name} has impossible stores`);
  }
  for (const h of sim.households.values()) for (const id of h.members) if (!sim.people.has(id)) out.push(`household ${h.id} lists the dead`);
  return out.slice(0, 10);
}

describe('the simulation', () => {
  test('the same seed tells the same story', () => {
    const a = Sim.create(OPTIONS);
    const b = Sim.create(OPTIONS);
    for (const sim of [a, b]) {
      run(sim, 600);
      forward(sim, 40);
    }
    expect(fingerprint(a)).toBe(fingerprint(b));
  });

  test('people live through a day', () => {
    const sim = Sim.create(OPTIONS);
    const asleep = () => [...sim.people.values()].filter((p) => p.task.act === A.Sleep).length / sim.population;
    run(sim, 13 * 60 - sim.minute);
    const atNoon = asleep();
    const doing = new Set([...sim.people.values()].map((p) => p.task.act));
    run(sim, DAY - sim.minute + 3 * 60);
    const atNight = asleep();

    expect(atNoon).toBeLessThan(0.15);
    expect(atNight).toBeGreaterThan(0.8);
    expect(doing.size).toBeGreaterThan(7);
    const quiet = [...sim.people.values()].filter((p) => sim.age(p) > 6 && p.prevTimeline.length < 3);
    expect(quiet.length).toBeLessThan(sim.population * 0.02);
    expect(sim.population).toBeGreaterThan(OPTIONS.population * 0.97);
    expect(problems(sim)).toEqual([]);
  });

  test('generations pass and the world stays coherent', () => {
    const sim = Sim.create(OPTIONS);
    const founders = new Set(sim.people.keys());
    forward(sim, 365 * 30);
    expect(sim.population).toBeGreaterThan(100);
    expect(sim.dead.size).toBeGreaterThan(50);
    expect([...sim.people.keys()].filter((id) => !founders.has(id)).length).toBeGreaterThan(sim.population / 2);
    expect(problems(sim)).toEqual([]);
    run(sim, 2 * DAY);
    forward(sim, 200);
    run(sim, 600);
    expect(problems(sim)).toEqual([]);
  }, 120_000);

  test('knowledge dies with the people who hold it', () => {
    const sim = Sim.create(OPTIONS);
    const tech = TECHS[T.pottery];
    const p = [...sim.people.values()].find((q) => sim.age(q) > 30)!;
    for (const q of sim.people.values()) q.known[tech.id] = 0;
    discover(sim, p, sim.settlementOf(p)!, tech);
    expect(sim.alive[tech.id]).toBe(1);
    killPerson(sim, p, 'accident');
    sim.advance(1);
    expect(sim.alive[tech.id]).toBe(0);
    expect(sim.chronicle.events.some((e) => e.type === 'lost')).toBe(true);
  });

  test('a saved world carries on exactly where it left off', () => {
    const original = Sim.create(OPTIONS);
    forward(original, 365 * 3);
    run(original, 700);
    const started = performance.now();
    const copy = deserialize(structuredClone(serialize(original)));
    expect(performance.now() - started).toBeLessThan(2000);
    expect(fingerprint(copy)).toBe(fingerprint(original));
    for (const sim of [original, copy]) {
      run(sim, DAY);
      forward(sim, 90);
    }
    expect(fingerprint(copy)).toBe(fingerprint(original));
  });
});
