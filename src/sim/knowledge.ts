import { A, N_ACTIVITIES, type Activity } from './activities.ts';
import { WOLF, SPECIES } from './animals.ts';
import { BT } from './buildings.ts';
import { G } from './goods.ts';
import { remember } from './people.ts';
import { hasBuilding } from './settlement.ts';
import type { Sim } from './sim.ts';
import { SK } from './skills.ts';
import { N_TECH, T, TECHS, type Need, type Tech } from './tech.ts';
import type { Person, Settlement } from './types.ts';
import { dist2, overDays, pronoun } from './util.ts';
import { B } from './world.ts';

/**
 * Roughly how many hours a year the average person gives to each activity. Used to turn a
 * technique's typical waiting time into a chance of insight per hour of relevant work.
 */
const USUAL_HOURS: Partial<Record<Activity, number>> = {
  [A.Gather]: 300,
  [A.Hunt]: 45,
  [A.Fish]: 45,
  [A.Farm]: 160,
  [A.Herd]: 30,
  [A.Chop]: 60,
  [A.Mine]: 8,
  [A.Build]: 8,
  [A.Toolmaking]: 8,
  [A.Tailor]: 20,
  [A.Pottery]: 3,
  [A.Smith]: 8,
  [A.Cook]: 30,
  [A.Preserve]: 8,
  [A.Herbs]: 6,
  [A.Heal]: 8,
  [A.Teach]: 40,
  [A.Study]: 25,
  [A.Experiment]: 35,
  [A.Worship]: 8,
  [A.Story]: 10,
  [A.Govern]: 4,
  [A.Trade]: 2,
  [A.Mourn]: 0.5,
};

const REFERENCE_POPULATION = 1000;

const SPARKS: Tech[][] = Array.from({ length: N_ACTIVITIES }, () => []);
for (const t of TECHS) for (const a of t.from) SPARKS[a].push(t);

/** Chance per hour of work that an average mind has the idea. */
const PER_HOUR = TECHS.map((t) => {
  const hours = t.from.reduce<number>((sum, a) => sum + (USUAL_HOURS[a] ?? 0), 0);
  return hours > 0 && t.years > 0 ? 1 / (t.years * REFERENCE_POPULATION * hours) : 0;
});

function needMet(sim: Sim, s: Settlement, need: Need): boolean {
  switch (need) {
    case 'clay':
      return s.sites.clay.length > 0 || s.stores[G.Clay] > 0;
    case 'cereal':
      return s.sites.cereal >= 3;
    case 'copper':
      return s.sites.copper.length > 0 || s.stores[G.Copper] > 0;
    case 'tin':
      return s.sites.tin.length > 0 || s.stores[G.Tin] > 0;
    case 'iron':
      return s.sites.iron.length > 0 || s.stores[G.IronOre] > 0;
    case 'coal':
      return s.sites.coal.length > 0 || s.stores[G.Coal] > 0;
    case 'river':
      return s.sites.water.length > 0;
    case 'water':
      return s.sites.fish.length > 0;
    case 'coast':
      return s.sites.fish.some((i) => {
        const w = sim.world;
        return w.findNear(i % w.w, Math.floor(i / w.w), 1, (j) => w.biome[j] === B.Shallow) >= 0;
      });
    case 'herd':
      return s.livestock > 0 || sim.animals.some((a) => SPECIES[a.species].tameable && dist2(a.x, a.y, s.x, s.y) < 40 * 40);
    case 'wolf':
      return sim.animals.some((a) => a.species === WOLF && dist2(a.x, a.y, s.x, s.y) < 60 * 60);
    case 'stone':
      return s.sites.stone.length > 0;
    case 'pop60':
      return s.members.length >= 60;
    case 'pop150':
      return s.members.length >= 140;
    case 'pop300':
      return s.members.length >= 260;
    case 'fields':
      return s.buildings.some((id) => sim.buildings.get(id)?.type === BT.Field);
  }
}

export function canLearn(p: Person, tech: number): boolean {
  if (p.known[tech]) return false;
  for (const pre of TECHS[tech].pre) if (!p.known[pre]) return false;
  return true;
}

/** Working with curiosity sometimes turns into a new idea. */
export function spark(sim: Sim, p: Person, act: Activity, hours: number): void {
  const list = SPARKS[act];
  if (!list.length) return;
  const s = sim.settlements.get(p.settlementId);
  if (!s) return;
  for (const t of list) {
    if (s.knows[t.id] || !canLearn(p, t.id)) continue;
    let rate = hours * sim.opts.pace * PER_HOUR[t.id];
    rate *= (0.3 + 1.4 * p.genes.curiosity) * (0.4 + 1.2 * p.genes.intellect) * (0.6 + 0.8 * p.traits.openness);
    rate *= 1 + p.skills[SK.Scholar];
    if (p.known[T.philosophy]) rate *= 1.3;
    if (p.known[T.science]) rate *= 2.2;
    if (p.known[T.computing]) rate *= 1.6;
    if (p.known[T.writing]) rate *= 1.15;
    // Reinventing what others already do is rarer than hearing of it.
    if (sim.alive[t.id]) rate *= 0.4;
    if (!sim.rng.chance(rate)) continue;
    if (!t.needs.every((n) => needMet(sim, s, n))) continue;
    discover(sim, p, s, t);
    return;
  }
}

export function discover(sim: Sim, p: Person, s: Settlement, t: Tech): void {
  p.known[t.id] = 1;
  s.knows[t.id] = 1;
  const first = !sim.discoveries[t.id];
  const rediscovered = !first && !sim.alive[t.id];
  sim.alive[t.id] = 1;
  if (first) sim.discoveries[t.id] = { day: sim.day, personId: p.id, personName: p.name, settlementName: s.name };
  remember(sim, p, `Had a great idea: ${t.name.toLowerCase()}. ${pronoun(p.female).they[0].toUpperCase()}${pronoun(p.female).they.slice(1)} ${t.insight}.`, 'discovery', 0.5);
  if (first || rediscovered) {
    const verb = first ? '' : ' again';
    sim.chronicle.add(sim.day, 'discovery', 2, `${p.name} of ${s.name} ${t.insight}. ${t.name} is born${verb}.`, {
      x: p.x,
      y: p.y,
      personId: p.id,
      settlementId: s.id,
    });
  } else {
    sim.chronicle.add(sim.day, 'discovery', 1, `${p.name} of ${s.name} works out ${t.name.toLowerCase()} independently.`, {
      x: p.x,
      y: p.y,
      personId: p.id,
      settlementId: s.id,
    });
  }
  sim.say(p, 'Come and see what I found!', 20);
}

export function learn(sim: Sim, p: Person, tech: number, teacher?: Person): void {
  p.known[tech] = 1;
  const s = sim.settlements.get(p.settlementId);
  if (s && !s.knows[tech]) {
    s.knows[tech] = 1;
    sim.chronicle.add(sim.day, 'discovery', 1, `${TECHS[tech].name} reaches ${s.name}${teacher ? `, brought by ${teacher.name}` : ''}.`, {
      x: p.x,
      y: p.y,
      personId: p.id,
      settlementId: s.id,
    });
  }
  if (TECHS[tech].era >= 1) {
    remember(sim, p, `Learned ${TECHS[tech].name.toLowerCase()}${teacher ? ` from ${teacher.name}` : ' from the writings'}.`, 'skill', 0.05);
  }
}

/** One person tries to pass one thing they know to another. */
export function teachFrom(sim: Sim, teacher: Person, student: Person, strength: number): boolean {
  const start = sim.rng.int(N_TECH);
  for (let k = 0; k < N_TECH; k++) {
    const t = (start + k) % N_TECH;
    if (!teacher.known[t] || !canLearn(student, t)) continue;
    const difficulty = 1 + TECHS[t].era * 0.45;
    const chance = (strength * (0.45 + student.genes.intellect) * (0.7 + teacher.skills[SK.Teach] * 0.8)) / difficulty;
    if (!sim.rng.chance(chance)) return false;
    learn(sim, student, t, teacher);
    return true;
  }
  return false;
}

export function knowledgeDaily(sim: Sim, dt: number): void {
  const rng = sim.rng;
  const archives = new Map<number, number>();
  for (const s of sim.settlements.values()) {
    archives.set(s.id, (hasBuilding(sim, s, BT.School) ? 1 : 0) + (hasBuilding(sim, s, BT.Library) ? 2 : 0));
  }
  if (dt > 0) {
    for (const p of sim.people.values()) {
      const age = sim.age(p);
      if (age < 4) continue;
      const s = sim.settlements.get(p.settlementId);
      if (!s) continue;
      let rate = age < 16 ? 0.05 : 0.018;
      if (s.knows[T.paper]) rate *= 1.3;
      if (s.knows[T.printing]) rate *= 2;
      if (s.knows[T.computing]) rate *= 1.8;
      let tries = rate * dt;
      tries = Math.min(5, Math.floor(tries) + (rng.chance(tries % 1) ? 1 : 0));
      for (let k = 0; k < tries; k++) {
        const roll = rng.next();
        let teacher: Person | undefined;
        if (roll < 0.25) teacher = sim.people.get(rng.chance(0.5) ? p.motherId : p.fatherId);
        else if (roll < 0.55) {
          const h = sim.households.get(p.householdId);
          if (h) teacher = sim.people.get(rng.pick(h.members));
        }
        if (!teacher || teacher === p) teacher = sim.people.get(rng.pick(s.members));
        if (teacher && teacher !== p) teachFrom(sim, teacher, p, 0.75);
      }
      const books = archives.get(s.id) ?? 0;
      if (books && age >= 6 && age < 30 && rng.chance(overDays(0.004 * books, dt))) {
        const t = rng.int(N_TECH);
        if (s.archive[t] && canLearn(p, t)) learn(sim, p, t);
      }
    }
  }

  const alive = new Uint8Array(N_TECH);
  for (const s of sim.settlements.values()) {
    s.knows.set(s.archive);
    let literate = false;
    for (const id of s.members) {
      const p = sim.people.get(id);
      if (!p) continue;
      for (let t = 0; t < N_TECH; t++) if (p.known[t]) s.knows[t] = 1;
      if (p.known[T.writing] && sim.age(p) >= 14) literate = true;
    }
    if (literate && dt > 0) {
      const pace = overDays((archives.get(s.id) ?? 0) > 0 ? 0.02 : 0.004, dt);
      for (let t = 0; t < N_TECH; t++) if (s.knows[t] && !s.archive[t] && rng.chance(pace)) s.archive[t] = 1;
    }
    for (let t = 0; t < N_TECH; t++) if (s.knows[t]) alive[t] = 1;
  }
  for (let t = 0; t < N_TECH; t++) {
    if (sim.alive[t] && !alive[t] && sim.discoveries[t]) {
      sim.chronicle.add(sim.day, 'lost', 2, `The last person who understood ${TECHS[t].name.toLowerCase()} has died. The knowledge is lost.`);
    }
  }
  sim.alive = alive;
}

/** How many living people know each technique. */
export function knowerCounts(sim: Sim): Int32Array {
  const counts = new Int32Array(N_TECH);
  for (const p of sim.people.values()) for (let t = 0; t < N_TECH; t++) counts[t] += p.known[t];
  return counts;
}
