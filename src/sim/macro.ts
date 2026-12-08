import { A, N_ACTIVITIES, type Activity } from './activities.ts';
import { WOLF } from './animals.ts';
import { begin, chooseField, chooseMineral, homeSpot, jobScore, JOBS, resetTask } from './behavior.ts';
import { BUILDINGS } from './buildings.ts';
import { HUNT_RANGE } from './constants.ts';
import { takeFood } from './goods.ts';
import { teachFrom } from './knowledge.ts';
import { doWork, type Yield } from './production.ts';
import { adultCount, foodNeed, scholarShare } from './settlement.ts';
import type { Sim } from './sim.ts';
import { interact } from './social.ts';
import type { Animal, Building, Person, Settlement } from './types.ts';
import { dist2 } from './util.ts';

/** Switch from minute-by-minute simulation to fast forwarding. */
export function enterMacro(sim: Sim): void {
  for (const p of sim.people.values()) {
    const s = sim.settlements.get(p.settlementId);
    if (s && p.task.good >= 0) s.stores[p.task.good] += p.task.amount;
    resetTask(sim, p);
  }
  for (const raid of sim.raids) raid.day = sim.day - 1;
  sim.errands.clear();
  sim.bubbles = [];
  sim.mode = 'macro';
}

/** Return to detail: everyone wakes up at home on a new morning. */
export function enterMicro(sim: Sim): void {
  sim.mode = 'micro';
  sim.minute = 5 * 60 + 15;
  for (const p of sim.people.values()) {
    const spot = homeSpot(sim, p);
    p.x = p.px = spot.x;
    p.y = p.py = spot.y;
    p.satiety = 0.5 + sim.rng.next() * 0.3;
    p.hydration = 0.55 + sim.rng.next() * 0.35;
    p.energy = 0.9;
    resetTask(sim, p);
    p.timeline = [{ m: 0, act: A.Sleep, label: 'Sleeping' }];
    p.prevTimeline = [];
    if (sim.age(p) >= 3 && p.wake > sim.minute) begin(sim, p, A.Sleep, 'Sleeping', spot, p.wake - sim.minute);
  }
  for (const a of sim.animals) {
    a.px = a.x;
    a.py = a.y;
  }
}

/** One coarse step: everyone does a stretch of work, eats and keeps company. */
export function macroStep(sim: Sim, dt: number): void {
  const drain = Math.min(1, 5 / dt);
  for (const s of sim.settlements.values()) {
    const prey: Animal[] = [];
    for (const a of sim.animals) if (a.species !== WOLF && dist2(a.x, a.y, s.x, s.y) < HUNT_RANGE * HUNT_RANGE) prey.push(a);
    /** Kinds of work worth offering; one drops off the list once there is none of it left. */
    const open = JOBS.filter((a) => s.demand[a] > 0);
    // A herd only needs so many hands, hearths only so much cooking, and a town can only
    // feed so many scholars.
    let herding = (4 + s.livestock * 0.4) * dt;
    let cooking = s.members.length * 0.3 * dt;
    let praying = s.members.length * 0.1 * dt;
    let storytelling = s.members.length * 0.08 * dt;
    const workHours = adultCount(sim, s) * 6 * dt;
    let studying = workHours * scholarShare(sim, s);
    let experimenting = workHours * 0.025;
    const close = (job: Activity) => {
      const i = open.indexOf(job);
      if (i >= 0) open.splice(i, 1);
    };

    for (const id of s.members.slice()) {
      const p = sim.people.get(id);
      if (!p) continue;
      p.satiety = 0.7;
      p.hydration = 0.9;
      p.energy = 0.85;
      p.company = 0.65;
      const age = sim.age(p);
      if (age < 7) continue;
      let hours = age < 12 ? 2 : age < 16 ? 4 : age < 63 ? 6 : 3;
      if ((p.disease >= 0 && p.health < 0.75) || p.injury > 0.45) continue;
      if (sim.day - p.lastBirthDay < 365) hours *= 0.7;
      let total = hours * dt;
      // Leading the community takes its own share of the leader's days.
      if (s.leaderId === p.id) {
        doWork(sim, p, s, A.Govern, total * 0.18);
        total *= 0.82;
      }
      const parts = dt >= 8 ? 3 : dt >= 3 ? 2 : 1;
      for (let k = 0, tries = 0; k < parts && tries < parts + 3; tries++) {
        const job = chooseJob(sim, p, s, open);
        if (job === NONE) break;
        if (job === LEISURE) {
          k++;
          continue;
        }
        if (!runJob(sim, p, s, job as Activity, total / parts, prey, drain, dt)) {
          close(job as Activity);
          continue;
        }
        k++;
        if (!sim.people.has(id)) break;
        if (job === A.Herd) {
          herding -= total / parts;
          if (herding <= 0) close(A.Herd);
        } else if (job === A.Cook) {
          cooking -= total / parts;
          if (cooking <= 0) close(A.Cook);
        } else if (job === A.Worship) {
          praying -= total / parts;
          if (praying <= 0) close(A.Worship);
        } else if (job === A.Story) {
          storytelling -= total / parts;
          if (storytelling <= 0) close(A.Story);
        } else if (job === A.Study) {
          studying -= total / parts;
          if (studying <= 0) close(A.Study);
        } else if (job === A.Experiment) {
          experimenting -= total / parts;
          if (experimenting <= 0) close(A.Experiment);
        }
      }
    }

    eat(sim, s, dt);

    const n = s.members.length;
    const meetings = Math.round(n * Math.min(1.2, 0.1 * dt));
    for (let k = 0; k < meetings && n > 1; k++) {
      const a = sim.people.get(sim.rng.pick(s.members));
      if (!a || sim.age(a) < 4) continue;
      let b: Person | undefined;
      const h = sim.households.get(a.householdId);
      if (h && sim.rng.chance(0.35)) b = sim.people.get(sim.rng.pick(h.members));
      b ??= sim.people.get(sim.rng.pick(s.members));
      if (b && b !== a && sim.age(b) >= 4) interact(sim, a, b, false);
    }
  }
}

const NONE = -1;
/** Time given to rest and company, which wins when nothing is pressing. */
const LEISURE = -2;
/** Over weeks rather than minutes, more of the slack goes to rest. */
const IDLE = 0.55;

const scores = new Float32Array(N_ACTIVITIES);

function chooseJob(sim: Sim, p: Person, s: Settlement, open: Activity[]): number {
  let total = 0;
  for (const a of open) {
    // Study and experiment have their own budgets, so let them fill it despite rest.
    const v = jobScore(sim, p, s, a) * (a === A.Study || a === A.Experiment ? 2.2 : 1);
    scores[a] = v * v;
    total += scores[a];
  }
  if (total <= 0) return NONE;
  let r = sim.rng.next() * (total + IDLE * IDLE);
  for (const a of open) {
    r -= scores[a];
    if (r <= 0 && scores[a] > 0) return a;
  }
  return LEISURE;
}

/** A run of tiles from a site list, starting at a random place near its head. */
function tilesFrom(sim: Sim, list: number[], count: number): number[] {
  if (!list.length) return [];
  const start = sim.rng.int(Math.max(1, Math.ceil(list.length / 2)));
  const out: number[] = [];
  for (let k = 0; k < Math.min(count, list.length); k++) out.push(list[(start + k) % list.length]);
  return out;
}

function store(s: Settlement, y: Yield): void {
  if (y.good >= 0) s.stores[y.good] += y.amount;
}

function runJob(sim: Sim, p: Person, s: Settlement, job: Activity, hours: number, prey: Animal[], drain: number, dt: number): boolean {
  const world = sim.world;
  switch (job) {
    case A.Gather:
      store(s, doWork(sim, p, s, job, hours, { tiles: tilesFrom(sim, s.sites.forage, 24), drain }));
      return true;
    case A.Fish:
      store(s, doWork(sim, p, s, job, hours, { tiles: tilesFrom(sim, s.sites.fish, 12), drain }));
      return true;
    case A.Chop: {
      const tiles = s.sites.wood.filter((i) => world.wood[i] > 4).slice(0, 14);
      if (!tiles.length) return false;
      store(s, doWork(sim, p, s, job, hours, { tiles }));
      return true;
    }
    case A.Mine: {
      const pick = chooseMineral(sim, s);
      const tiles = pick ? pick.list.filter((i) => world.mineral[i] > 0) : [];
      if (!tiles.length) return false;
      store(s, doWork(sim, p, s, job, hours, { tiles: tiles.slice(0, 8) }));
      return true;
    }
    case A.Hunt: {
      if (!prey.length) return false;
      const hunts = Math.max(1, Math.min(16, Math.round(hours / 4)));
      for (let k = 0; k < hunts && prey.length && sim.people.has(p.id); k++) {
        const i = sim.rng.int(prey.length);
        const before = sim.animals.length;
        store(s, doWork(sim, p, s, job, hours / hunts, { animal: prey[i] }));
        if (sim.animals.length < before) prey.splice(i, 1);
      }
      return true;
    }
    case A.Farm: {
      let left = hours;
      for (let k = 0; k < 8 && left > 0.5 && sim.people.has(p.id); k++) {
        const field = chooseField(sim, s);
        if (!field) break;
        const use = Math.min(left, field.ripe ? Math.max(3, field.yieldLeft / 4.5) : 40);
        store(s, doWork(sim, p, s, job, use, { building: field }));
        left -= use;
      }
      return left < hours;
    }
    case A.Build: {
      let left = hours;
      for (const id of s.buildings) {
        if (left <= 0 || !sim.people.has(p.id)) break;
        const b: Building = sim.buildings.get(id)!;
        if (b.progress >= 1) continue;
        const use = Math.min(left, (1 - b.progress) * BUILDINGS[b.type].labor * 1.2 + 1);
        doWork(sim, p, s, job, use, { building: b });
        left -= use;
      }
      return left < hours;
    }
    case A.Heal: {
      const id = s.members.find((m) => {
        const o = sim.people.get(m)!;
        return o !== p && (o.disease >= 0 || o.injury > 0.2);
      });
      if (id === undefined) return false;
      doWork(sim, p, s, job, Math.min(hours, 10), { other: sim.people.get(id) });
      return true;
    }
    case A.Teach: {
      doWork(sim, p, s, job, hours);
      const child = sim.people.get(sim.rng.pick(p.children.length ? p.children : s.members));
      if (child && child !== p && sim.age(child) >= 4 && sim.age(child) < 18) teachFrom(sim, p, child, Math.min(1.5, 0.15 * dt));
      return true;
    }
    default:
      doWork(sim, p, s, job, hours);
      return true;
  }
}

function eat(sim: Sim, s: Settlement, dt: number): void {
  let need = 0;
  const needs: [Person, number][] = [];
  for (const id of s.members) {
    const p = sim.people.get(id)!;
    const n = foodNeed(sim, p) * dt;
    needs.push([p, n]);
    need += n;
  }
  const got = takeFood(s.stores, need);
  const share = need > 0 ? got / need : 1;
  for (const [p, n] of needs) p.ate += n * share;
}
