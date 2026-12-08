import { A } from './activities.ts';
import { daylight } from './environment.ts';
import { killPerson, remember } from './people.ts';
import type { Sim } from './sim.ts';
import { T } from './tech.ts';
import { Animal } from './types.ts';
import { dist2, overDays } from './util.ts';
import { B } from './world.ts';

export interface Species {
  name: string;
  /** Rations of meat from one animal. */
  meat: number;
  hides: number;
  speed: number;
  /** Chance a hunter is hurt bringing one down. */
  danger: number;
  habitat: number[];
  count: number;
  herdSize: number;
  tameable: boolean;
}

export const SPECIES: Species[] = [
  { name: 'Red deer', meat: 45, hides: 1, speed: 1.3, danger: 0.003, habitat: [B.Forest, B.Meadow, B.Dense], count: 540, herdSize: 6, tameable: false },
  { name: 'Wild boar', meat: 45, hides: 1, speed: 1, danger: 0.025, habitat: [B.Forest, B.Marsh, B.Dense], count: 280, herdSize: 5, tameable: true },
  { name: 'Aurochs', meat: 200, hides: 4, speed: 0.9, danger: 0.035, habitat: [B.Meadow, B.Grass, B.Marsh], count: 160, herdSize: 7, tameable: true },
  { name: 'Wild goat', meat: 22, hides: 1, speed: 1.1, danger: 0.003, habitat: [B.Hills, B.Steppe, B.Mountain], count: 300, herdSize: 7, tameable: true },
  { name: 'Wild horse', meat: 140, hides: 3, speed: 1.7, danger: 0.012, habitat: [B.Steppe, B.Grass, B.Meadow], count: 140, herdSize: 6, tameable: true },
  { name: 'Wolf', meat: 8, hides: 1, speed: 1.5, danger: 0.06, habitat: [B.Taiga, B.Forest, B.Tundra, B.Dense], count: 60, herdSize: 5, tameable: false },
];

export const WOLF = 5;

export function populateAnimals(sim: Sim): void {
  const world = sim.world;
  const rng = sim.rng;
  let herd = 0;
  SPECIES.forEach((sp, species) => {
    let placed = 0;
    for (let tries = 0; placed < sp.count && tries < 20000; tries++) {
      const x = rng.int(world.w);
      const y = rng.int(world.h);
      if (!sp.habitat.includes(world.biome[world.idx(x, y)])) continue;
      herd++;
      const size = 2 + rng.int(sp.herdSize);
      for (let k = 0; k < size && placed < sp.count; k++) {
        const j = world.findNear(x + rng.int(5) - 2, y + rng.int(5) - 2, 3, (i) => world.walkable(i));
        if (j < 0) continue;
        addAnimal(sim, species, herd, (j % world.w) + rng.next(), Math.floor(j / world.w) + rng.next(), rng.range(0.2, 8));
        placed++;
      }
    }
  });
}

function addAnimal(sim: Sim, species: number, herd: number, x: number, y: number, age: number): void {
  const a = new Animal();
  a.id = sim.nextId++;
  a.species = species;
  a.herd = herd;
  a.x = a.px = a.tx = x;
  a.y = a.py = a.ty = y;
  a.age = age;
  sim.animals.push(a);
}

export function stepAnimals(sim: Sim): void {
  const world = sim.world;
  const rng = sim.rng;
  const night = daylight(sim.doy, sim.minute) < 0.2;
  for (const a of sim.animals) {
    a.px = a.x;
    a.py = a.y;
    const sp = SPECIES[a.species];
    const dx = a.tx - a.x;
    const dy = a.ty - a.y;
    const d = Math.hypot(dx, dy);
    let speed = sp.speed * 0.22;
    if (a.scared > 0) {
      a.scared--;
      speed = sp.speed * 1.2;
    }
    if (d > 0.1) {
      const s = Math.min(d, speed);
      a.x += (dx / d) * s;
      a.y += (dy / d) * s;
      continue;
    }
    if (!rng.chance(a.species === WOLF && night ? 0.12 : night ? 0.004 : 0.04)) continue;
    // Drift toward herd mates so groups stay together.
    let cx = a.x;
    let cy = a.y;
    const mate = sim.animals[rng.int(sim.animals.length)];
    if (mate.herd === a.herd) {
      cx = mate.x;
      cy = mate.y;
    }
    const nx = cx + rng.range(-5, 5);
    const ny = cy + rng.range(-5, 5);
    if (nx < 1 || ny < 1 || nx >= world.w - 1 || ny >= world.h - 1) continue;
    if (!world.walkable(world.at(nx, ny)) || world.building[world.at(nx, ny)] >= 0) continue;
    a.tx = nx;
    a.ty = ny;
  }
}

export function animalsDaily(sim: Sim, dt: number): void {
  const rng = sim.rng;
  const counts = new Array(SPECIES.length).fill(0);
  for (const a of sim.animals) {
    a.age += dt / 365;
    counts[a.species]++;
  }
  const spring = sim.season() === 'Spring';
  const prey = counts.reduce((s, n, i) => (i === WOLF ? s : s + n), 0);
  SPECIES.forEach((sp, species) => {
    const n = counts[species];
    const cap = species === WOLF ? sp.count * Math.min(1.2, prey / 800) : sp.count * 1.15;
    // Animals wandering in from beyond the map keep a species from vanishing.
    if (n < sp.count * 0.08 && rng.chance(overDays(1 / 60, dt))) migrateIn(sim, species);
    if (n === 0) return;
    const rate = species === WOLF ? 0.0016 : spring ? 0.009 : 0.0013;
    let births = n * rate * dt * Math.max(0, 1 - n / Math.max(1, cap));
    births = Math.floor(births) + (rng.chance(births % 1) ? 1 : 0);
    for (let k = 0; k < births; k++) {
      const parent = randomOf(sim, species);
      if (parent) addAnimal(sim, species, parent.herd, parent.x, parent.y, 0);
    }
  });
  let predation = counts[WOLF] * dt * 0.012;
  predation = Math.floor(predation) + (rng.chance(predation % 1) ? 1 : 0);
  for (let i = sim.animals.length - 1; i >= 0; i--) {
    const a = sim.animals[i];
    const mortality = overDays(a.age > 10 ? 0.002 : 0.00018, dt);
    if (rng.chance(mortality)) removeAt(sim, i);
  }
  for (let k = 0; k < predation && sim.animals.length; k++) {
    const i = rng.int(sim.animals.length);
    if (sim.animals[i].species !== WOLF) removeAt(sim, i);
  }
}

function migrateIn(sim: Sim, species: number): void {
  const world = sim.world;
  const sp = SPECIES[species];
  for (let tries = 0; tries < 400; tries++) {
    const edge = sim.rng.int(4);
    const x = edge === 0 ? sim.rng.int(25) : edge === 1 ? world.w - 1 - sim.rng.int(25) : sim.rng.int(world.w);
    const y = edge === 2 ? sim.rng.int(25) : edge === 3 ? world.h - 1 - sim.rng.int(25) : sim.rng.int(world.h);
    if (!sp.habitat.includes(world.biome[world.idx(x, y)])) continue;
    const herd = sim.nextId++;
    for (let k = 0; k < sp.herdSize; k++) addAnimal(sim, species, herd, x + sim.rng.next(), y + sim.rng.next(), sim.rng.range(1, 5));
    return;
  }
}

function randomOf(sim: Sim, species: number): Animal | undefined {
  const n = sim.animals.length;
  let i = sim.rng.int(n);
  for (let k = 0; k < n; k++, i = (i + 1) % n) if (sim.animals[i].species === species) return sim.animals[i];
  return undefined;
}

function removeAt(sim: Sim, i: number): void {
  const last = sim.animals.pop()!;
  if (i < sim.animals.length) sim.animals[i] = last;
}

export function removeAnimal(sim: Sim, animal: Animal): void {
  const i = sim.animals.indexOf(animal);
  if (i >= 0) removeAt(sim, i);
}

/** A huntable animal near a point, preferring close ones but not always the closest. */
export function findPrey(sim: Sim, x: number, y: number, radius: number): Animal | undefined {
  let best: Animal | undefined;
  let bestScore = radius * radius;
  const region = sim.world.region[sim.world.at(x, y)];
  for (const a of sim.animals) {
    if (a.species === WOLF) continue;
    const d = dist2(a.x, a.y, x, y);
    if (d >= bestScore) continue;
    const score = d * (0.4 + sim.rng.next());
    if (score < bestScore && sim.world.region[sim.world.at(a.x, a.y)] === region) {
      best = a;
      bestScore = score;
    }
  }
  return best;
}

export function wolfAttacks(sim: Sim): void {
  if (daylight(sim.doy, sim.minute) > 0.3) return;
  const rng = sim.rng;
  const wolves = sim.animals.filter((a) => a.species === WOLF);
  if (!wolves.length) return;
  for (const p of sim.people.values()) {
    if (p.task.act === A.Sleep) continue;
    const s = sim.settlements.get(p.settlementId);
    if (s && dist2(p.x, p.y, s.x, s.y) < 14 * 14) continue;
    for (const wolf of wolves) {
      if (dist2(p.x, p.y, wolf.x, wolf.y) > 5 * 5) continue;
      if (!rng.chance(p.known[T.dogs] ? 0.04 : 0.12)) continue;
      if (rng.chance(0.1)) {
        sim.chronicle.add(sim.day, 'death', 1, `${p.name} is killed by wolves in the night.`, { x: p.x, y: p.y, personId: p.id });
        killPerson(sim, p, 'wolves');
      } else {
        p.injury = Math.min(1, p.injury + rng.range(0.2, 0.5));
        p.injuryCause = 'bitten by a wolf';
        remember(sim, p, 'Was attacked by a wolf in the dark and barely got away.', 'health');
      }
      break;
    }
  }
}
