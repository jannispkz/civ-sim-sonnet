import { A, ACTIVITIES, type Activity } from './activities.ts';
import { findPrey, SPECIES } from './animals.ts';
import { BT, BUILDINGS, type BuildingType } from './buildings.ts';
import { ADULT_AGE, HUNT_RANGE, WALK_SPEED } from './constants.ts';
import { sunTimes } from './environment.ts';
import { foodTotal, G, GOODS, takeFood } from './goods.ts';
import { spark, teachFrom } from './knowledge.ts';
import { bond, relationOf, remember } from './people.ts';
import { doWork, type Yield } from './production.ts';
import { adultCount, buildingsOf, foodNeed } from './settlement.ts';
import type { Sim } from './sim.ts';
import { canCourt, court, interact } from './social.ts';
import { raidArrive, tradeArrive } from './society.ts';
import { T } from './tech.ts';
import { chatter, thoughtFor } from './thoughts.ts';
import { idleTask, type Building, type Person, type Settlement, type Task } from './types.ts';
import { clamp, dist, dist2 } from './util.ts';
import { B, M, MINERAL_NAMES } from './world.ts';

interface Spot {
  x: number;
  y: number;
}

/** A stable small offset per person so families do not stand on top of each other. */
function nudge(id: number, spread: number): Spot {
  const a = (id * 2.399963) % (Math.PI * 2);
  const r = spread * (0.35 + ((id * 13) % 10) / 15);
  return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.6 };
}

export function homeSpot(sim: Sim, p: Person): Spot {
  const h = sim.households.get(p.householdId);
  const home = h ? sim.buildings.get(h.homeId) : undefined;
  if (home && home.progress >= 1) {
    const info = BUILDINGS[home.type];
    const n = nudge(p.id, 0.4);
    return { x: home.x + info.w / 2 + n.x, y: home.y + info.h * 0.8 + n.y };
  }
  const s = sim.settlements.get(p.settlementId);
  if (!s) return { x: p.x, y: p.y };
  const n = nudge(p.id, 2.8);
  return passable(sim, s.x + 0.5 + n.x, s.y + 0.5 + n.y, s.x + 0.5, s.y + 0.5);
}

function passable(sim: Sim, x: number, y: number, fx: number, fy: number): Spot {
  return sim.world.walkable(sim.world.at(x, y)) ? { x, y } : { x: fx, y: fy };
}

function around(sim: Sim, x: number, y: number, radius: number): Spot {
  return passable(sim, x + sim.rng.range(-radius, radius), y + sim.rng.range(-radius, radius), x, y);
}

function center(sim: Sim, tile: number): Spot {
  const w = sim.world.w;
  return { x: (tile % w) + sim.rng.range(0.25, 0.75), y: Math.floor(tile / w) + sim.rng.range(0.25, 0.75) };
}

function buildingSpot(sim: Sim, b: Building): Spot {
  const info = BUILDINGS[b.type];
  return passable(sim, b.x + sim.rng.range(0.1, info.w - 0.1), b.y + sim.rng.range(info.h * 0.6, info.h + 0.3), b.x + 0.5, b.y + 0.5);
}

export function hearth(sim: Sim, s: Settlement): Spot {
  const fire = buildingsOf(sim, s, BT.Fire)[0];
  return fire ? { x: fire.x + 0.5, y: fire.y + 0.5 } : { x: s.x + 0.5, y: s.y + 0.5 };
}

function aroundHearth(sim: Sim, s: Settlement, p: Person): Spot {
  const f = hearth(sim, s);
  const a = (p.id * 2.399963 + sim.day) % (Math.PI * 2);
  const r = 0.9 + (p.id % 5) * 0.35;
  return passable(sim, f.x + Math.cos(a) * r, f.y + Math.sin(a) * r * 0.7, f.x, f.y);
}

function at(sim: Sim, s: Settlement, p: Person, type: BuildingType): Spot | undefined {
  const list = buildingsOf(sim, s, type);
  return list.length ? buildingSpot(sim, list[p.id % list.length]) : undefined;
}

export function resetTask(sim: Sim, p: Person): void {
  p.task = idleTask();
  p.path = [];
  p.pathStep = 0;
}

function goTo(sim: Sim, p: Person, x: number, y: number): void {
  p.task.tx = x;
  p.task.ty = y;
  p.path = sim.paths.find(p.x, p.y, x, y);
  p.pathStep = 0;
}

export function note(sim: Sim, p: Person, act: Activity, label: string): void {
  const last = p.timeline[p.timeline.length - 1];
  if (last && last.label === label) return;
  if (last && last.m === sim.minute) p.timeline.pop();
  p.timeline.push({ m: sim.minute, act, label });
  if (p.timeline.length > 60) p.timeline.shift();
}

export function begin(sim: Sim, p: Person, act: Activity, label: string, spot: Spot, minutes: number, extra: Partial<Task> = {}): void {
  p.task = { act, label, phase: 'go', tx: spot.x, ty: spot.y, left: Math.max(1, Math.round(minutes)), total: 0, target: -1, good: -1, amount: 0, job: 0, ...extra };
  p.task.total = p.task.left;
  if (dist2(p.x, p.y, spot.x, spot.y) < 0.09) {
    p.task.phase = 'do';
    p.path = [];
    p.pathStep = 0;
    arrive(sim, p);
  } else goTo(sim, p, spot.x, spot.y);
  p.thought = thoughtFor(sim, p, act);
  note(sim, p, act, label);
}

function speedOf(sim: Sim, p: Person): number {
  const age = sim.age(p);
  const byAge = age < 6 ? 0.55 : age < 11 ? 0.75 : age < 60 ? 1 : age < 70 ? 0.8 : 0.6;
  return byAge * (1 - p.injury * 0.5) * (p.disease >= 0 ? 0.7 : 1);
}

/** Move along the current path for one minute. Returns true on arrival. */
function walk(sim: Sim, p: Person): boolean {
  const path = p.path;
  if (p.pathStep >= path.length) return true;
  const world = sim.world;
  const cost = world.moveCost(world.at(p.x, p.y));
  let budget = (WALK_SPEED * speedOf(sim, p)) / (Number.isFinite(cost) ? cost : 3);
  while (budget > 0 && p.pathStep < path.length) {
    const tx = path[p.pathStep];
    const ty = path[p.pathStep + 1];
    const dx = tx - p.x;
    const dy = ty - p.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (Math.abs(dx) > 0.05) p.facing = dx > 0 ? 1 : -1;
    if (d <= budget) {
      p.x = tx;
      p.y = ty;
      budget -= d;
      p.pathStep += 2;
    } else {
      p.x += (dx / d) * budget;
      p.y += (dy / d) * budget;
      budget = 0;
    }
  }
  const i = world.at(p.x, p.y);
  if (world.building[i] < 0 && !world.isWater(i)) {
    const before = world.wear[i];
    world.wear[i] = Math.min(1.6, before + 0.0016);
    if (before <= 0.35 && world.wear[i] > 0.35) sim.dirty.add(i);
  }
  return p.pathStep >= path.length;
}

/** Infants are carried by whoever cares for them. */
function carried(sim: Sim, p: Person): void {
  let carer = sim.people.get(p.motherId) ?? sim.people.get(p.fatherId);
  if (!carer || carer.settlementId !== p.settlementId) {
    const h = sim.households.get(p.householdId);
    carer = h?.members.map((id) => sim.people.get(id)!).find((o) => sim.age(o) >= 14);
  }
  if (carer) {
    p.x = carer.x - carer.facing * 0.16;
    p.y = carer.y - 0.02;
    p.facing = carer.facing;
  } else {
    const home = homeSpot(sim, p);
    p.x = home.x;
    p.y = home.y;
  }
  p.satiety = p.hydration = p.energy = 1;
  p.ate += foodNeed(sim, p) / 1440;
  const label = carer ? `In the arms of ${carer.name}` : 'Sleeping at home';
  if (p.task.act !== A.Carried || p.task.label !== label) {
    p.task = { ...idleTask(), act: A.Carried, label };
    p.thought = sim.rng.pick(['Warm.', 'What is that?', 'Hungry!', 'Face!']);
    note(sim, p, A.Carried, label);
  }
}

export function stepPerson(sim: Sim, p: Person): void {
  if (sim.age(p) < 3) {
    carried(sim, p);
    return;
  }
  const t = p.task;
  const asleep = t.act === A.Sleep && t.phase === 'do';
  p.satiety = Math.max(0, p.satiety - (asleep ? 0.00035 : 0.0009));
  p.hydration = Math.max(0, p.hydration - (asleep ? 0.0004 : 0.0011));
  if (!asleep) p.energy = Math.max(0, p.energy - 0.00095);
  p.company = Math.max(0, p.company - 0.0004);

  if (t.act === A.Idle || t.act === A.Carried) {
    decide(sim, p);
    return;
  }
  if (t.phase === 'go') {
    if (walk(sim, p)) {
      t.phase = 'do';
      arrive(sim, p);
    }
  } else if (t.phase === 'do') {
    during(sim, p);
    if (--t.left <= 0) complete(sim, p);
  } else if (walk(sim, p)) {
    deposit(sim, p);
    decide(sim, p);
  }
  if (p.task === t && (sim.minute + p.id) % 15 === 0) interrupt(sim, p);
}

function interrupt(sim: Sim, p: Person): void {
  const act = p.task.act;
  if (act === A.Sleep || act === A.Eat || act === A.Water || act === A.Raid || act === A.Trade || act === A.Migrate) return;
  const s = sim.settlements.get(p.settlementId);
  if (!s) return;
  if (p.hydration < 0.08) {
    deposit(sim, p);
    fetchWater(sim, p, s);
  } else if (p.satiety < 0.1 && foodTotal(s.stores) > 1) {
    deposit(sim, p);
    eat(sim, p, s);
  } else if (sim.minute >= 1370 && act !== A.Festival) {
    deposit(sim, p);
    sleep(sim, p);
  }
}

function sleep(sim: Sim, p: Person): void {
  const minutes = sim.minute >= 720 ? 1440 - sim.minute + p.wake : Math.max(30, p.wake - sim.minute);
  begin(sim, p, A.Sleep, 'Sleeping', homeSpot(sim, p), Math.min(660, minutes));
}

function eat(sim: Sim, p: Person, s: Settlement): void {
  const meal = sim.minute < 630 ? 'Eating breakfast' : sim.minute < 930 ? 'Eating the midday meal' : 'Eating supper';
  const spot = sim.rng.chance(0.65) ? homeSpot(sim, p) : aroundHearth(sim, s, p);
  begin(sim, p, A.Eat, meal, spot, 20 + sim.rng.int(20));
}

function eatMeal(sim: Sim, p: Person, s: Settlement): void {
  const portion = foodNeed(sim, p) * (p.satiety < 0.2 ? 0.55 : 0.4);
  const got = takeFood(s.stores, portion);
  p.ate += got;
  const cooked = p.known[T.cooking] && s.fuel > 0.3 ? 1.12 : 1;
  p.satiety = Math.min(1, p.satiety + (got / Math.max(0.01, portion)) * 0.5 * cooked);
  if (got < portion * 0.4) p.thought = 'There is not enough to go around.';
}

function fetchWater(sim: Sim, p: Person, s: Settlement): void {
  const well = at(sim, s, p, BT.Well);
  let spot = well;
  if (!spot) {
    const list = s.sites.water.length ? s.sites.water : s.sites.fish;
    if (list.length) spot = center(sim, list[sim.rng.int(Math.min(3, list.length))]);
  }
  if (spot && dist(spot.x, spot.y, p.x, p.y) < 40) begin(sim, p, A.Water, well ? 'Drawing water from the well' : 'Fetching water', spot, 6);
  else {
    p.hydration = 1;
    begin(sim, p, A.Water, 'Drinking from a waterskin', { x: p.x, y: p.y }, 4);
  }
}

export function festivalToday(sim: Sim, s: Settlement): boolean {
  return s.religionId >= 0 && sim.doy === sim.religions[s.religionId].festivalDoy;
}

export function decide(sim: Sim, p: Person): void {
  const s = sim.settlements.get(p.settlementId);
  if (!s) {
    begin(sim, p, A.Rest, 'Wandering', { x: p.x, y: p.y }, 30);
    return;
  }
  const age = sim.age(p);
  const rng = sim.rng;
  const { set } = sunTimes(sim.doy);
  const bedtime = clamp(set + 170 + (p.wake - 340), 1235, 1425);
  const night = sim.minute < p.wake || sim.minute >= bedtime;
  const home = homeSpot(sim, p);

  if (!night && dist2(p.x, p.y, s.x, s.y) > 60 * 60) {
    begin(sim, p, A.Migrate, `Walking to ${s.name}`, home, 5);
    return;
  }
  if (p.hydration < 0.22) return fetchWater(sim, p, s);
  const hasFood = foodTotal(s.stores) > 0.2;
  if (p.satiety < 0.25 && hasFood) return eat(sim, p, s);
  if (night) {
    if (sim.minute >= bedtime && p.satiety < 0.4 && hasFood) return eat(sim, p, s);
    return sleep(sim, p);
  }
  if ((p.disease >= 0 && p.health < 0.75) || p.injury > 0.45) {
    begin(sim, p, A.Rest, p.disease >= 0 ? 'Lying sick' : 'Resting an injury', home, 90);
    return;
  }
  if (p.energy < 0.08) {
    begin(sim, p, A.Sleep, 'Napping', home, 80);
    return;
  }
  const breakfast = sim.minute < p.wake + 90 && p.satiety < 0.7;
  const lunch = sim.minute >= 690 && sim.minute < 840 && p.satiety < 0.6;
  const supper = sim.minute >= set - 45 && p.satiety < 0.72;
  if ((breakfast || lunch || supper) && hasFood) return eat(sim, p, s);
  const errand = sim.errands.get(p.id);
  if (errand && sim.minute < 780) {
    sim.errands.delete(p.id);
    begin(sim, p, errand.act, errand.label, errand, errand.minutes, { target: errand.target });
    return;
  }
  if (p.hydration < 0.5 && rng.chance(0.5)) return fetchWater(sim, p, s);
  if (festivalToday(sim, s) && sim.minute > 570) {
    const spot = at(sim, s, p, BT.Temple) ?? aroundHearth(sim, s, p);
    begin(sim, p, A.Festival, `Celebrating the feast of ${sim.religions[s.religionId].deity}`, around(sim, spot.x, spot.y, 2.5), 90 + rng.int(60));
    return;
  }
  if (sim.minute >= Math.max(set - 20, 1060)) return evening(sim, p, s);
  if (age < 12) return childDay(sim, p, s);
  // Strength goes gradually: lighter things from about sixty, and no heavy work past seventy five.
  if (age >= 60 && rng.chance(clamp((age - 55) / 20, 0, 1))) return elderDay(sim, p, s);
  workDay(sim, p, s);
}

type Choice = [weight: number, run: () => boolean];

function pickChoice(sim: Sim, choices: Choice[]): boolean {
  let total = 0;
  for (const [w] of choices) total += w;
  while (choices.length) {
    let r = sim.rng.next() * total;
    let i = 0;
    while (i < choices.length - 1 && r > choices[i][0]) r -= choices[i++][0];
    const [w, run] = choices[i];
    if (run()) return true;
    total -= w;
    choices.splice(i, 1);
  }
  return false;
}

function evening(sim: Sim, p: Person, s: Settlement): void {
  const age = sim.age(p);
  const t = p.traits;
  const rng = sim.rng;
  const cold = sim.season() === 'Winter';
  const choices: Choice[] = [
    [0.5 + t.extraversion, () => socialize(sim, p, s)],
    [age > 45 ? 1 : 0.15 + t.openness * 0.3, () => startWork(sim, p, s, A.Story)],
    [0.35, () => (begin(sim, p, A.Warm, 'Sitting by the fire', aroundHearth(sim, s, p), 40 + rng.int(60)), true)],
    [cold ? 0.4 : 0.15, () => (begin(sim, p, A.Rest, 'Resting at home', homeSpot(sim, p), 40 + rng.int(60)), true)],
  ];
  if (age >= ADULT_AGE && age < 45 && p.spouseId < 0) choices.push([0.7 + t.extraversion * 0.6, () => courtSomeone(sim, p, s)]);
  if (p.children.length) choices.push([0.4, () => teachChild(sim, p, s, true)]);
  if (age < 16) choices.push([1.3, () => play(sim, p, s)]);
  if (p.spouseId >= 0) choices.push([0.5, () => visit(sim, p, sim.people.get(p.spouseId))]);
  if (p.known[T.writing]) choices.push([0.1 + p.genes.intellect * 0.6, () => startWork(sim, p, s, A.Study)]);
  if (p.religionId >= 0) choices.push([0.25, () => startWork(sim, p, s, A.Worship)]);
  if (p.moodShift < -0.3 && s.graves.length) choices.push([1.4, () => mourn(sim, p, s)]);
  if (age >= 14) {
    choices.push([s.demand[A.Toolmaking] * 0.3, () => startWork(sim, p, s, A.Toolmaking)]);
    if (p.known[T.hides] || p.known[T.weaving]) choices.push([s.demand[A.Tailor] * 0.3, () => startWork(sim, p, s, A.Tailor)]);
    if (p.genes.curiosity > 0.6) choices.push([0.15, () => startWork(sim, p, s, A.Experiment)]);
  }
  if (!pickChoice(sim, choices)) begin(sim, p, A.Rest, 'Resting', homeSpot(sim, p), 45);
}

function childDay(sim: Sim, p: Person, s: Settlement): void {
  const age = sim.age(p);
  const choices: Choice[] = [[1, () => play(sim, p, s)]];
  choices.push([age > 5 ? 0.7 : 0.35, () => followKin(sim, p)]);
  if (age >= 7 && s.demand[A.Gather] > 0.3) choices.push([0.5, () => startWork(sim, p, s, A.Gather, 0.6)]);
  if (age >= 8) choices.push([0.15, () => startWork(sim, p, s, A.Water)]);
  if (!pickChoice(sim, choices)) begin(sim, p, A.Rest, 'Resting', homeSpot(sim, p), 45);
}

function elderDay(sim: Sim, p: Person, s: Settlement): void {
  const choices: Choice[] = [
    [0.8, () => teachChild(sim, p, s, false)],
    [0.4, () => startWork(sim, p, s, A.Story)],
    [0.4, () => socialize(sim, p, s)],
    [0.3, () => (begin(sim, p, A.Rest, 'Dozing in the sun', homeSpot(sim, p), 60), true)],
    [s.demand[A.Toolmaking], () => startWork(sim, p, s, A.Toolmaking)],
    [0.3, () => startWork(sim, p, s, A.Cook)],
  ];
  if (p.known[T.hides] || p.known[T.weaving]) choices.push([s.demand[A.Tailor], () => startWork(sim, p, s, A.Tailor)]);
  if (p.known[T.herbs]) choices.push([s.demand[A.Heal] + 0.2, () => startWork(sim, p, s, A.Heal)]);
  if (!pickChoice(sim, choices)) workDay(sim, p, s);
}

export const JOBS: Activity[] = [
  A.Gather,
  A.Hunt,
  A.Fish,
  A.Farm,
  A.Herd,
  A.Chop,
  A.Mine,
  A.Build,
  A.Toolmaking,
  A.Tailor,
  A.Pottery,
  A.Smith,
  A.Cook,
  A.Preserve,
  A.Herbs,
  A.Heal,
  A.Teach,
  A.Study,
  A.Experiment,
  A.Explore,
  A.Worship,
  A.Story,
];

/** Whether someone has the age and know-how for a kind of work. */
export function able(sim: Sim, p: Person, a: Activity): boolean {
  const age = sim.age(p);
  switch (a) {
    case A.Farm:
      return p.known[T.agriculture] === 1;
    case A.Herd:
      return p.known[T.husbandry] === 1;
    case A.Pottery:
      return p.known[T.pottery] === 1;
    case A.Smith:
      return p.known[T.copper] === 1 && age >= 15;
    case A.Preserve:
      return p.known[T.preserving] === 1;
    case A.Herbs:
    case A.Heal:
      return p.known[T.herbs] === 1;
    case A.Tailor:
      return p.known[T.hides] === 1 || p.known[T.weaving] === 1;
    case A.Study:
      return p.known[T.writing] === 1;
    case A.Hunt:
    case A.Chop:
      return age >= 13;
    case A.Mine:
    case A.Explore:
      return age >= 15;
    case A.Experiment:
      return age >= 14 && p.genes.curiosity > 0.35;
    case A.Worship:
      return p.religionId >= 0;
    default:
      return true;
  }
}

/** Leanings, loosely following the cross-cultural division of labour, plus temperament. */
export function preference(p: Person, a: Activity): number {
  switch (a) {
    case A.Hunt:
      return p.female ? 0.55 : 1.3;
    case A.Gather:
      return p.female ? 1.25 : 0.85;
    case A.Tailor:
    case A.Cook:
    case A.Pottery:
      return p.female ? 1.2 : 0.85;
    case A.Chop:
    case A.Mine:
    case A.Smith:
    case A.Build:
      return p.female ? 0.8 : 1.15;
    case A.Experiment:
      return 0.3 + p.genes.curiosity * 1.7;
    case A.Study:
      return 0.3 + p.genes.intellect * 1.7;
    case A.Teach:
    case A.Story:
      return 0.4 + p.traits.extraversion;
    case A.Explore:
      return 0.2 + p.traits.openness * 1.6;
    default:
      return 1;
  }
}

/** How strongly doing nothing in particular competes with work. */
export const LEISURE_PULL = 0.35;

export function jobScore(sim: Sim, p: Person, s: Settlement, a: Activity): number {
  let score = s.demand[a];
  if (score <= 0 || !able(sim, p, a)) return 0;
  const info = ACTIVITIES[a];
  score *= 0.35 + (info.skill >= 0 ? p.skills[info.skill] : 0.3);
  // People settle into the trades they already practise. Cooking is a chore, not a trade.
  if (a !== A.Cook && (info.category === 'food' || info.category === 'work' || info.category === 'craft')) score *= 1 + Math.min(1, p.work[a] / 150);
  return score * preference(p, a);
}

function workDay(sim: Sim, p: Person, s: Settlement): void {
  const rng = sim.rng;
  const infant = p.female && p.children.some((id) => {
    const c = sim.people.get(id);
    return c && sim.age(c) < 2.5;
  });
  if (infant && rng.chance(0.3)) {
    begin(sim, p, A.Childcare, 'Minding the little one', around(sim, homeSpot(sim, p).x, homeSpot(sim, p).y, 2), 60 + rng.int(60));
    return;
  }
  if (p.company < 0.12 && rng.chance(0.4) && socialize(sim, p, s)) return;
  if (s.leaderId === p.id && rng.chance(0.18) && startWork(sim, p, s, A.Govern)) return;
  // A well stocked community can afford an easy afternoon.
  if (s.foodDays > 150 && sim.minute > 780 && rng.chance(0.07 + (1 - p.traits.conscientiousness) * 0.08)) {
    if (socialize(sim, p, s)) return;
  }

  const scored: [number, Activity][] = [];
  for (const a of JOBS) {
    let score = jobScore(sim, p, s, a);
    if (score <= 0) continue;
    if (infant && (a === A.Hunt || a === A.Mine || a === A.Explore || a === A.Chop || a === A.Fish)) score *= 0.2;
    scored.push([score * (0.35 + rng.next() * 1.3), a]);
  }
  scored.sort((x, y) => y[0] - x[0]);
  // Nothing pressing: spend a while with others instead.
  if ((scored[0]?.[0] ?? 0) < LEISURE_PULL && rng.chance(0.65) && socialize(sim, p, s)) return;
  for (const [, a] of scored) if (startWork(sim, p, s, a)) return;
  begin(sim, p, A.Rest, 'Resting', homeSpot(sim, p), 45);
}

/** A good spot from a list, weighing how much is there against the walk. */
function bestTile(sim: Sim, p: Person, list: number[], value: (i: number) => number, min: number): number {
  if (!list.length) return -1;
  let best = -1;
  let score = 0;
  const w = sim.world.w;
  for (let k = 0; k < 10; k++) {
    const r = sim.rng.next();
    const i = list[Math.floor(r * r * list.length)];
    const v = value(i);
    if (v < min) continue;
    const s = v / (6 + dist(p.x, p.y, i % w, Math.floor(i / w)));
    if (s > score) {
      score = s;
      best = i;
    }
  }
  return best;
}

export function chooseMineral(sim: Sim, s: Settlement): { list: number[]; name: string } | null {
  const st = s.stores;
  const adults = adultCount(sim, s);
  const short = (have: number, target: number) => (target > 0 ? 1 - have / target : -1);
  const options: [number[], number, number][] = [
    [s.sites.flint, short(st[G.Flint], adults * 0.4 + s.wanted[G.Flint]), M.Flint],
    [s.sites.stone, short(st[G.Stone], (s.knows[T.masonry] ? s.members.length * 0.5 : s.sites.flint.length ? 0 : 6) + s.wanted[G.Stone]), M.Stone],
    [s.sites.clay, short(st[G.Clay], (s.knows[T.pottery] ? s.members.length * 0.4 : 0) + s.wanted[G.Clay]), M.Clay],
  ];
  if (s.knows[T.copper]) options.push([s.sites.copper, 1.1 - st[G.Copper] / 10, M.Copper]);
  if (s.knows[T.bronze]) options.push([s.sites.tin, 1.15 - st[G.Tin] / 4, M.Tin]);
  if (s.knows[T.iron]) options.push([s.sites.iron, 1.2 - st[G.IronOre] / 20, M.Iron]);
  if (s.knows[T.steam]) options.push([s.sites.coal, 1.1 - st[G.Coal] / Math.max(1, s.members.length), M.Coal]);
  let best: [number[], number, number] | null = null;
  for (const o of options) {
    if (!o[0].length) continue;
    const need = o[1] + sim.rng.next() * 0.5;
    if (!best || need > best[1]) best = [o[0], need, o[2]];
  }
  return best ? { list: best[0], name: MINERAL_NAMES[best[2]].toLowerCase() } : null;
}

export function chooseField(sim: Sim, s: Settlement): Building | undefined {
  const ripe: Building[] = [];
  const unsown: Building[] = [];
  const growing: Building[] = [];
  const season = sim.season();
  // With more than ten months of food put by, the unsown fields are left fallow.
  const sowing = (season === 'Spring' || (season === 'Summer' && sim.doy < 190)) && s.foodDays < 300;
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    if (b.type !== BT.Field || b.progress < 1) continue;
    if (b.ripe) ripe.push(b);
    else if (!b.sown) unsown.push(b);
    else if (b.care < 0.9) growing.push(b);
  }
  if (ripe.length) return sim.rng.pick(ripe);
  if (sowing && unsown.length) return sim.rng.pick(unsown);
  if (growing.length) return sim.rng.pick(growing);
  return undefined;
}

function chooseSite(sim: Sim, s: Settlement, p: Person): Building | undefined {
  const open: Building[] = [];
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    if (b.progress < 1) open.push(b);
  }
  if (!open.length) return undefined;
  const own = sim.households.get(p.householdId)?.homeId;
  return open.find((b) => b.id === own) ?? open[sim.rng.int(Math.min(4, open.length))];
}

function findPatient(sim: Sim, p: Person, s: Settlement): Person | undefined {
  let best: Person | undefined;
  let worst = 0;
  for (const id of s.members) {
    const o = sim.people.get(id)!;
    if (o === p) continue;
    const need = (o.disease >= 0 ? 0.5 : 0) + o.injury + (1 - o.health) * 0.5;
    if (need > 0.2 && need > worst) {
      worst = need;
      best = o;
    }
  }
  return best;
}

export function startWork(sim: Sim, p: Person, s: Settlement, a: Activity, effort = 1): boolean {
  const rng = sim.rng;
  const world = sim.world;
  const mins = (lo: number, hi: number) => (lo + rng.int(hi - lo)) * effort;
  const home = homeSpot(sim, p);

  switch (a) {
    case A.Water:
      fetchWater(sim, p, s);
      return true;
    case A.Gather: {
      const tile = bestTile(sim, p, s.sites.forage, (i) => world.forage[i], 1);
      if (tile < 0) return false;
      const b = world.biome[tile];
      const what = world.cereal[tile] ? 'wild grain' : b === B.Forest || b === B.Dense ? rng.pick(['nuts', 'mushrooms', 'berries']) : b === B.Marsh ? 'reeds and roots' : b === B.Beach ? 'shellfish' : rng.pick(['roots', 'berries', 'greens', 'seeds']);
      begin(sim, p, a, `Gathering ${what}`, center(sim, tile), mins(120, 210), { target: tile });
      return true;
    }
    case A.Hunt: {
      const prey = findPrey(sim, s.x, s.y, HUNT_RANGE);
      if (!prey) return false;
      begin(sim, p, a, `Hunting ${SPECIES[prey.species].name.toLowerCase()}`, { x: prey.x, y: prey.y }, mins(150, 270), { target: prey.id });
      return true;
    }
    case A.Fish: {
      const tile = bestTile(sim, p, s.sites.fish, () => 5, 0);
      if (tile < 0) return false;
      begin(sim, p, a, s.knows[T.nets] ? 'Casting nets' : 'Fishing', center(sim, tile), mins(120, 220), { target: tile });
      return true;
    }
    case A.Chop: {
      const tile = bestTile(sim, p, s.sites.wood, (i) => world.wood[i], 8);
      if (tile < 0) return false;
      begin(sim, p, a, 'Cutting wood', center(sim, tile), mins(100, 180), { target: tile });
      return true;
    }
    case A.Mine: {
      const pick = chooseMineral(sim, s);
      if (!pick) return false;
      const tile = bestTile(sim, p, pick.list, (i) => (world.mineral[i] ? world.ore[i] : 0), 1);
      if (tile < 0) return false;
      begin(sim, p, a, `Digging ${pick.name}`, center(sim, tile), mins(120, 200), { target: tile });
      return true;
    }
    case A.Farm: {
      const field = chooseField(sim, s);
      if (!field) return false;
      const label = field.ripe ? 'Harvesting grain' : field.sown ? 'Tending the crops' : 'Sowing a field';
      begin(sim, p, a, label, { x: field.x + rng.range(0.2, 1.8), y: field.y + rng.range(0.2, 1.8) }, mins(150, 240), { target: field.id });
      return true;
    }
    case A.Build: {
      const b = chooseSite(sim, s, p);
      if (!b) return false;
      const name = BUILDINGS[b.type].name.toLowerCase();
      begin(sim, p, a, b.type === BT.Field ? 'Clearing a new field' : `Building a ${name}`, buildingSpot(sim, b), mins(120, 220), { target: b.id });
      return true;
    }
    case A.Herd: {
      if (!s.knows[T.husbandry]) return false;
      const pen = at(sim, s, p, BT.Pen) ?? around(sim, s.x + 7, s.y + 6, 4);
      begin(sim, p, a, s.livestock > 0 ? 'Tending the herd' : 'Trying to capture animals', pen, mins(120, 220));
      return true;
    }
    case A.Toolmaking: {
      if (s.stores[G.Flint] < 0.2 && s.stores[G.Stone] < 0.5) return false;
      const spot = at(sim, s, p, BT.Workshop) ?? around(sim, home.x, home.y, 1);
      begin(sim, p, a, s.knows[T.groundaxe] ? 'Shaping tools' : 'Knapping flint', spot, mins(90, 170));
      return true;
    }
    case A.Tailor: {
      if (s.stores[G.Hide] < 0.5 && s.stores[G.Fiber] < 1) return false;
      begin(sim, p, a, s.knows[T.weaving] ? 'Weaving cloth' : 'Sewing hides', around(sim, home.x, home.y, 0.8), mins(90, 180));
      return true;
    }
    case A.Pottery: {
      if (s.stores[G.Clay] < 1) return false;
      begin(sim, p, a, 'Shaping pots', at(sim, s, p, BT.Kiln) ?? around(sim, home.x, home.y, 1.2), mins(90, 170));
      return true;
    }
    case A.Smith: {
      const spot = at(sim, s, p, BT.Forge) ?? aroundHearth(sim, s, p);
      begin(sim, p, a, s.knows[T.iron] ? 'Working iron' : 'Smelting copper', spot, mins(120, 200));
      return true;
    }
    case A.Cook:
      begin(sim, p, a, 'Cooking for the family', rng.chance(0.5) ? around(sim, home.x, home.y, 0.8) : aroundHearth(sim, s, p), mins(40, 90));
      return true;
    case A.Preserve:
      begin(sim, p, a, 'Smoking and drying food', aroundHearth(sim, s, p), mins(80, 160));
      return true;
    case A.Herbs: {
      const tile = bestTile(sim, p, s.sites.forage, () => 3, 0);
      if (tile < 0) return false;
      begin(sim, p, a, 'Collecting healing herbs', center(sim, tile), mins(90, 160), { target: tile });
      return true;
    }
    case A.Heal: {
      const patient = findPatient(sim, p, s);
      if (!patient) return false;
      begin(sim, p, a, `Caring for ${patient.name}`, { x: patient.x + 0.4, y: patient.y }, mins(40, 90), { target: patient.id });
      return true;
    }
    case A.Teach:
      return teachChild(sim, p, s, false);
    case A.Study: {
      const spot = at(sim, s, p, BT.Library) ?? at(sim, s, p, BT.School) ?? at(sim, s, p, BT.Temple) ?? home;
      begin(sim, p, a, 'Studying', spot, mins(90, 170));
      return true;
    }
    case A.Experiment:
      begin(sim, p, a, 'Tinkering with an idea', around(sim, home.x, home.y, 4), mins(60, 140));
      return true;
    case A.Explore: {
      if (!s.sites.explore.length) return false;
      const tile = rng.pick(s.sites.explore);
      begin(sim, p, a, 'Exploring far country', center(sim, tile), mins(30, 70), { target: tile });
      return true;
    }
    case A.Worship: {
      if (p.religionId < 0) return false;
      const spot = at(sim, s, p, BT.Temple) ?? at(sim, s, p, BT.Shrine) ?? aroundHearth(sim, s, p);
      begin(sim, p, a, `Praying to ${sim.religions[p.religionId].deity}`, spot, mins(25, 60));
      return true;
    }
    case A.Story:
      begin(sim, p, a, sim.minute > 1000 ? 'Telling stories by the fire' : 'Telling the old stories', aroundHearth(sim, s, p), mins(40, 90));
      return true;
    case A.Govern:
      begin(sim, p, a, rng.pick(['Settling a dispute', 'Planning the season', 'Counting the stores']), aroundHearth(sim, s, p), mins(60, 120));
      return true;
    default:
      return false;
  }
}

function visit(sim: Sim, p: Person, o: Person | undefined): boolean {
  if (!o || o.task.act === A.Sleep || dist2(p.x, p.y, o.x, o.y) > 30 * 30) return false;
  begin(sim, p, A.Socialize, `Talking with ${o.name}`, { x: o.x - 0.55, y: o.y + 0.05 }, 20 + sim.rng.int(30), { target: o.id });
  return true;
}

export function socialize(sim: Sim, p: Person, s: Settlement): boolean {
  const rng = sim.rng;
  let friend: Person | undefined;
  let score = 0;
  for (const [id, r] of p.relations) {
    const o = sim.people.get(id);
    if (!o || o.settlementId !== s.id || o.task.act === A.Sleep || sim.age(o) < 3) continue;
    const v = (r.aff + 0.5) * rng.next();
    if (v > score) {
      score = v;
      friend = o;
    }
  }
  if (!friend || rng.chance(0.25)) {
    const o = sim.people.get(rng.pick(s.members));
    if (o && o !== p && sim.age(o) >= 3 && o.task.act !== A.Sleep) friend = o;
  }
  return friend ? visit(sim, p, friend) : false;
}

function courtSomeone(sim: Sim, p: Person, s: Settlement): boolean {
  const rng = sim.rng;
  const pool: Person[] = [];
  for (let k = 0; k < 30; k++) {
    const o = sim.people.get(rng.pick(s.members));
    if (o && canCourt(sim, p, o)) pool.push(o);
  }
  if (!pool.length) return false;
  pool.sort((a, b) => relationOf(p, b.id).aff - relationOf(p, a.id).aff);
  const o = pool[0];
  if (o.task.act === A.Sleep) return false;
  begin(sim, p, A.Court, `Courting ${o.name}`, { x: o.x - 0.5, y: o.y + 0.05 }, 25 + rng.int(35), { target: o.id });
  return true;
}

function teachChild(sim: Sim, p: Person, s: Settlement, ownOnly: boolean): boolean {
  const young = (o: Person | undefined): o is Person => !!o && o.settlementId === s.id && sim.age(o) >= 4 && sim.age(o) < 16 && o.task.act !== A.Sleep;
  let pool = p.children.map((id) => sim.people.get(id)).filter(young);
  if (!pool.length && !ownOnly) {
    for (let k = 0; k < 10; k++) {
      const o = sim.people.get(sim.rng.pick(s.members));
      if (young(o) && o !== p) pool.push(o);
    }
  }
  if (!pool.length) return false;
  const o = sim.rng.pick(pool);
  begin(sim, p, A.Teach, `Teaching ${o.name}`, { x: o.x - 0.5, y: o.y }, 30 + sim.rng.int(50), { target: o.id });
  return true;
}

function followKin(sim: Sim, p: Person): boolean {
  const kin = [p.motherId, p.fatherId].map((id) => sim.people.get(id)).filter((o): o is Person => !!o && o.task.act !== A.Sleep && o.settlementId === p.settlementId);
  const o = kin.length ? sim.rng.pick(kin) : undefined;
  if (!o || dist2(p.x, p.y, o.x, o.y) > 24 * 24) return false;
  const spot = o.task.phase === 'go' ? { x: o.task.tx, y: o.task.ty } : { x: o.x, y: o.y };
  begin(sim, p, A.Learn, `Watching ${o.name} at work`, { x: spot.x + 0.5, y: spot.y + 0.1 }, 40 + sim.rng.int(60), { target: o.id });
  return true;
}

function play(sim: Sim, p: Person, s: Settlement): boolean {
  const home = homeSpot(sim, p);
  const f = hearth(sim, s);
  const base = sim.rng.chance(0.5) ? home : f;
  const what = sim.rng.pick(['Playing chase', 'Playing at hunting', 'Splashing about', 'Playing with sticks and stones', 'Playing hide and seek']);
  begin(sim, p, A.Play, what, around(sim, base.x, base.y, 4), 25 + sim.rng.int(45));
  return true;
}

function mourn(sim: Sim, p: Person, s: Settlement): boolean {
  const grave = s.graves.find((g) => sim.record(g.personId) && (p.motherId === g.personId || p.fatherId === g.personId || p.children.includes(g.personId))) ?? s.graves[s.graves.length - 1];
  if (!grave) return false;
  begin(sim, p, A.Mourn, `Mourning ${grave.name}`, { x: grave.x + 0.4, y: grave.y + 0.3 }, 25 + sim.rng.int(30));
  return true;
}

function arrive(sim: Sim, p: Person): void {
  const t = p.task;
  if (t.act === A.Socialize || t.act === A.Court || t.act === A.Teach || t.act === A.Learn || t.act === A.Heal) {
    const o = sim.people.get(t.target);
    if (!o) {
      t.left = 1;
      return;
    }
    if (dist2(p.x, p.y, o.x, o.y) > 2.5 * 2.5) {
      if (t.job < 3) {
        t.job++;
        t.phase = 'go';
        goTo(sim, p, o.x - 0.5, o.y + 0.05);
      } else t.left = 1;
      return;
    }
    p.facing = o.x >= p.x ? 1 : -1;
    if (t.act === A.Socialize) {
      o.facing = -p.facing;
      interact(sim, p, o, true);
    } else if (t.act === A.Teach) {
      sim.say(p, sim.rng.pick(['Watch my hands.', 'Slowly. Like this.', 'Listen carefully.']), 8);
      sim.say(o, sim.rng.pick(['Like this?', 'Can I try?', 'Why?']), 10);
    }
  } else if (t.act === A.Raid) raidArrive(sim, p);
  else if (t.act === A.Trade) tradeArrive(sim, p);
}

function during(sim: Sim, p: Person): void {
  const t = p.task;
  switch (t.act) {
    case A.Sleep:
      p.energy = Math.min(1, p.energy + 0.0026);
      break;
    case A.Rest:
    case A.Warm:
    case A.Eat:
      p.energy = Math.min(1, p.energy + 0.0004);
      break;
    case A.Socialize:
    case A.Festival:
    case A.Play:
      p.company = Math.min(1, p.company + 0.012);
      if (t.act === A.Socialize && t.left % 11 === 0) {
        const o = sim.people.get(t.target);
        if (o && dist2(p.x, p.y, o.x, o.y) < 6) {
          const [line, reply] = chatter(sim, p, o, sim.settlements.get(p.settlementId));
          sim.say(p, line, 5);
          sim.say(o, reply, 8);
        }
      }
      break;
    case A.Story:
      p.company = Math.min(1, p.company + 0.008);
      if (t.left % 17 === 0) sim.say(p, sim.rng.pick(['...and the river spoke to her...', 'Long ago, before the first fire...', 'The bear was bigger than this hut!', '...and that is why the moon hides.']), 9);
      break;
    default:
      break;
  }
}

function carry(sim: Sim, p: Person, y: Yield): void {
  const s = sim.settlements.get(p.settlementId);
  if (!s || y.good < 0 || y.amount <= 0.05) return;
  const t = p.task;
  t.good = y.good;
  t.amount = y.amount;
  t.phase = 'back';
  const store = y.good === G.Grain ? at(sim, s, p, BT.Granary) : undefined;
  const spot = store ?? (sim.rng.chance(0.5) ? homeSpot(sim, p) : aroundHearth(sim, s, p));
  t.label = `Carrying ${GOODS[y.good].name.toLowerCase()} home`;
  goTo(sim, p, spot.x, spot.y);
  note(sim, p, t.act, t.label);
}

function deposit(sim: Sim, p: Person): void {
  const t = p.task;
  const s = sim.settlements.get(p.settlementId);
  if (s && t.good >= 0 && t.amount > 0) s.stores[t.good] += t.amount;
  t.amount = 0;
  t.good = -1;
}

function shareSkill(from: Person, to: Person): void {
  let best = 0;
  let gap = 0;
  for (let k = 0; k < from.skills.length; k++) {
    const d = from.skills[k] - to.skills[k];
    if (d > gap) {
      gap = d;
      best = k;
    }
  }
  to.skills[best] += gap * 0.03;
}

function explore(sim: Sim, p: Person, s: Settlement): void {
  const world = sim.world;
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  const rng = sim.rng;
  const found = world.findNear(x, y, 6, (i) => world.mineral[i] >= M.Copper);
  if (found >= 0) {
    const kind = world.mineral[found];
    const list = kind === M.Copper ? s.sites.copper : kind === M.Tin ? s.sites.tin : kind === M.Iron ? s.sites.iron : kind === M.Coal ? s.sites.coal : kind === M.Salt ? s.sites.salt : s.sites.gold;
    if (!list.includes(found)) {
      list.push(found);
      remember(sim, p, `Found ${MINERAL_NAMES[kind].toLowerCase()} in the hills while exploring.`, 'travel', 0.2);
      return;
    }
  }
  const sea = world.findNear(x, y, 5, (i) => world.biome[i] === B.Deep || world.biome[i] === B.Shallow);
  if (sea >= 0 && !p.memories.some((m) => m.text.includes('without end'))) {
    remember(sim, p, 'Stood on the shore and saw water without end.', 'travel', 0.25);
  } else if (rng.chance(0.2)) {
    remember(sim, p, 'Walked far past the usual paths and came home with news.', 'travel', 0.05);
  }
}

function complete(sim: Sim, p: Person): void {
  const t = p.task;
  const s = sim.settlements.get(p.settlementId);
  if (!s) {
    decide(sim, p);
    return;
  }
  const hours = t.total / 60;
  switch (t.act) {
    case A.Eat:
      eatMeal(sim, p, s);
      break;
    case A.Water:
      p.hydration = 1;
      break;
    case A.Sleep:
    case A.Rest:
      break;
    case A.Warm:
      p.warmth = 1;
      break;
    case A.Gather:
    case A.Fish:
    case A.Mine:
    case A.Chop:
      carry(sim, p, doWork(sim, p, s, t.act, hours, { tiles: [t.target] }));
      break;
    case A.Hunt: {
      const prey = sim.animals.find((a) => a.id === t.target);
      if (prey && dist2(p.x, p.y, prey.x, prey.y) > 4 * 4 && t.job === 0) {
        t.job = 1;
        t.phase = 'go';
        t.left = 20;
        goTo(sim, p, prey.x, prey.y);
        return;
      }
      const near = prey && dist2(p.x, p.y, prey.x, prey.y) < 9 * 9 ? prey : undefined;
      carry(sim, p, doWork(sim, p, s, A.Hunt, t.total / 60, { animal: near }));
      break;
    }
    case A.Farm:
    case A.Build:
      carry(sim, p, doWork(sim, p, s, t.act, hours, { building: sim.buildings.get(t.target) }));
      break;
    case A.Heal:
      doWork(sim, p, s, t.act, hours, { other: sim.people.get(t.target) });
      break;
    case A.Teach: {
      doWork(sim, p, s, A.Teach, hours);
      const o = sim.people.get(t.target);
      if (o && dist2(p.x, p.y, o.x, o.y) < 9) {
        teachFrom(sim, p, o, 1.1);
        shareSkill(p, o);
        bond(p, o, 0.04, 0.05);
      }
      break;
    }
    case A.Learn: {
      const o = sim.people.get(t.target);
      if (o) {
        teachFrom(sim, o, p, 0.8);
        shareSkill(o, p);
        bond(p, o, 0.03, 0.05);
      }
      break;
    }
    case A.Court: {
      const o = sim.people.get(t.target);
      if (o && dist2(p.x, p.y, o.x, o.y) < 12) court(sim, p, o);
      break;
    }
    case A.Socialize:
      break;
    case A.Play:
      p.moodShift = Math.min(1, p.moodShift + 0.03);
      break;
    case A.Festival:
      p.moodShift = Math.min(1, p.moodShift + 0.15);
      break;
    case A.Mourn:
      p.moodShift = Math.min(0, p.moodShift + 0.15);
      spark(sim, p, A.Mourn, 1);
      break;
    case A.Explore:
      explore(sim, p, s);
      break;
    case A.Childcare:
      p.moodShift = Math.min(1, p.moodShift + 0.01);
      break;
    case A.Story:
      doWork(sim, p, s, A.Story, hours);
      for (let k = 0; k < 8; k++) {
        const o = sim.people.get(sim.rng.pick(s.members));
        if (o && o !== p && dist2(p.x, p.y, o.x, o.y) < 16) {
          bond(p, o, 0.02, 0.02);
          o.company = Math.min(1, o.company + 0.2);
          if (sim.rng.chance(0.1)) teachFrom(sim, p, o, 0.4);
        }
      }
      break;
    case A.Worship:
      doWork(sim, p, s, A.Worship, hours);
      p.moodShift = Math.min(1, p.moodShift + 0.04);
      break;
    case A.Trade:
    case A.Raid: {
      const spot = homeSpot(sim, p);
      t.phase = 'back';
      t.label = t.act === A.Trade ? 'Walking home from trading' : 'Returning from the raid';
      goTo(sim, p, spot.x, spot.y);
      note(sim, p, t.act, t.label);
      return;
    }
    case A.Migrate:
      break;
    default:
      doWork(sim, p, s, t.act, hours);
      break;
  }
  if (!sim.people.has(p.id)) return;
  if (p.task === t && t.phase !== 'back') decide(sim, p);
}
