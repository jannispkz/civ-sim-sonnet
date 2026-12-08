import { N_ACTIVITIES } from './activities.ts';
import { BT } from './buildings.ts';
import { ADULT_AGE, MAX_POPULATION } from './constants.ts';
import { airTemp } from './environment.ts';
import { G } from './goods.ts';
import { DISEASES } from './health.ts';
import {
  bond,
  createPerson,
  inheritGenes,
  joinHousehold,
  joinSettlement,
  killPerson,
  leaveSettlement,
  newHousehold,
  remember,
} from './people.ts';
import { foodNeed, hasBuilding } from './settlement.ts';
import type { Sim } from './sim.ts';
import { canCourt, compatibility } from './social.ts';
import { T } from './tech.ts';
import type { Person, Settlement } from './types.ts';
import { clamp, clamp01, dist2, overDays, pronoun, smoothstep } from './util.ts';

/**
 * Siler mortality hazard per year, modelled on the pooled hunter-gatherer life tables of
 * Gurven and Kaplan (2007): high infant risk, a low adult plateau, then Gompertz ageing.
 * Set a little below their totals, since war, hunger, epidemics and accidents are added on top.
 */
export function silerHazard(age: number, longevity: number): { infant: number; adult: number; senescent: number } {
  return {
    infant: 0.34 * Math.exp(-0.95 * age),
    adult: 0.008,
    senescent: 0.00009 * (1.5 - longevity) * Math.exp(0.09 * age),
  };
}

/** How a place shifts the odds of dying, worked out once per settlement. */
interface Place {
  temp: number;
  cover: number;
  /** Multipliers on infant, adult and old-age hazards. */
  young: number;
  grown: number;
  old: number;
}

function surroundings(sim: Sim, s: Settlement): Place {
  let care = 1;
  if (s.knows[T.herbs]) care *= 0.93;
  if (s.knows[T.medicine]) care *= 0.75;
  if (s.knows[T.germ]) care *= 0.5;
  if (s.knows[T.antibiotics]) care *= 0.65;
  const water = hasBuilding(sim, s, BT.Well) || s.knows[T.aqueduct] ? 0.88 : 1;
  // Settled, crowded life breeds sickness until people understand germs.
  const crowded = s.knows[T.germ] || s.nomadic ? 1 : 1.12 + Math.min(0.5, Math.max(0, s.members.length - 60) / 400);
  const grown = care * water * crowded;
  return {
    temp: airTemp(sim, sim.world.at(s.x, s.y), 240),
    cover: clamp01(s.stores[G.Clothing] / Math.max(1, s.members.length * 0.85)),
    young: grown * (s.knows[T.vaccination] ? 0.55 : 1),
    grown,
    old: s.knows[T.antibiotics] ? 0.7 : 1,
  };
}

function mortality(p: Person, place: Place, age: number): number {
  const h = silerHazard(age, p.genes.longevity);
  const hunger = 1 + Math.max(0, 0.5 - p.nutrition) * 3;
  return (h.infant * place.young + h.adult * place.grown + h.senescent * place.old) * hunger;
}

export function lifeDaily(sim: Sim, dt: number): void {
  const rng = sim.rng;
  const crowding = 1 - smoothstep(MAX_POPULATION * 0.7, MAX_POPULATION, sim.population);
  const places = new Map<number, Place>();
  for (const s of sim.settlements.values()) places.set(s.id, surroundings(sim, s));
  // Work habits fade over about half a year, so a farmer stays a farmer through winter.
  const decay = Math.pow(0.996, dt);
  const fade = Math.pow(0.96, dt);
  sim.stats.fade(dt);

  for (const p of [...sim.people.values()]) {
    if (!sim.people.has(p.id)) continue;
    const s = sim.settlements.get(p.settlementId);
    if (!s) continue;
    const age = sim.age(p);
    sim.stats.expose(age, dt);

    // Food over the period.
    const need = foodNeed(sim, p);
    let ratio = p.ate / (need * dt);
    p.ate = 0;
    if (age < 2) {
      const mother = sim.people.get(p.motherId);
      ratio = mother ? Math.min(1.05, mother.nutrition * 1.6) : ratio;
    }
    p.nutrition = clamp(p.nutrition + clamp(ratio - 0.9, -0.9, 0.5) * 0.035 * Math.min(dt, 25), 0, 1.1);

    // Cold, hunger, wounds and recovery.
    const place = places.get(s.id) ?? surroundings(sim, s);
    const temp = place.temp;
    p.clothes = place.cover;
    let cold = 0;
    if (temp < 1) {
      const home = sim.households.get(p.householdId)?.homeId ?? -1;
      const shelter = home >= 0 ? 0.3 : 0;
      cold = Math.max(0, ((1 - temp) / 10) * (1 - 0.45 * p.clothes - shelter - 0.3 * s.fuel));
      p.health -= cold * 0.012 * Math.min(dt, 20);
    }
    p.warmth = clamp01(1 - cold * 2);
    if (p.nutrition < 0.28) p.health -= (0.28 - p.nutrition) * 0.09 * Math.min(dt, 20);
    if (p.injury > 0) {
      p.health -= p.injury * 0.006 * Math.min(dt, 10);
      p.injury = Math.max(0, p.injury - 0.011 * dt * (0.5 + p.nutrition) * (s.knows[T.herbs] ? 1.4 : 1));
    }
    if (p.nutrition > 0.35 && p.disease < 0 && cold < 0.2) p.health = Math.min(1, p.health + 0.015 * dt);

    if (p.health <= 0) {
      const cause = p.nutrition < 0.28 ? 'starvation' : p.disease >= 0 ? DISEASES[p.disease].name : cold > 0.2 ? 'cold' : p.injury > 0.15 ? 'wounds' : 'sickness';
      killPerson(sim, p, cause);
      continue;
    }
    const hazard = mortality(p, place, age);
    if (rng.chance(1 - Math.exp((-hazard * dt) / 365))) {
      const cause = age < 1 ? 'infant illness' : age < 6 ? 'childhood illness' : age >= 60 ? 'old age' : rng.pick(['sickness', 'sickness', 'accident']);
      killPerson(sim, p, cause);
      continue;
    }

    // Inner life.
    p.moodShift *= fade;
    p.mood = clamp(
      0.35 +
        (p.nutrition - 0.7) * 0.6 +
        (p.health - 0.85) * 0.8 +
        (p.company - 0.4) * 0.25 +
        p.moodShift +
        (p.religionId >= 0 ? 0.05 : 0) +
        (s.knows[T.ornaments] ? 0.03 : 0) -
        p.injury * 0.4 -
        (p.disease >= 0 ? 0.25 : 0) -
        (p.traits.neuroticism - 0.5) * 0.25,
      -1,
      1,
    );
    for (let a = 0; a < N_ACTIVITIES; a++) p.work[a] *= decay;
    if (age >= 15 && age - dt / 365 < 15) remember(sim, p, 'Was counted among the grown at fifteen.', 'society', 0.1);

    if (age < 12) {
      const h = sim.households.get(p.householdId);
      if (!h || !h.members.some((id) => id !== p.id && sim.age(sim.people.get(id)!) >= 15)) adopt(sim, p, s);
      continue;
    }

    // Partnership and children.
    if (p.pregnantDay >= 0) {
      if (sim.day - p.pregnantDay >= 270) giveBirth(sim, p, s);
    } else if (p.female && age >= ADULT_AGE && age < 47 && p.spouseId >= 0) {
      const partner = sim.people.get(p.spouseId);
      const amenorrhea = s.nomadic ? 620 : 380;
      if (partner && partner.settlementId === p.settlementId && sim.day - p.lastBirthDay > amenorrhea) {
        const curve = age < 20 ? 0.7 : age < 30 ? 1 : age < 35 ? 0.75 : age < 40 ? 0.4 : 0.1;
        // Daily chance of conceiving once fertile again: births come roughly three years apart.
        let f = 0.0019 * curve * clamp01((p.nutrition - 0.35) / 0.45) * (0.6 + p.genes.fertility * 0.8) * crowding;
        if (s.foodDays < 4) f *= 0.5;
        // Schooled, urban societies choose smaller families.
        if (s.knows[T.printing]) f *= 0.8;
        if (s.knows[T.electricity]) f *= 0.6;
        if (rng.chance(overDays(f, dt))) {
          p.pregnantDay = sim.day;
          p.pregnancyFather = partner.id;
        }
      }
    }
    if (!sim.people.has(p.id)) continue;
    if (p.spouseId < 0 && age >= ADULT_AGE && age < 55) {
      if (rng.chance(overDays(age < 30 ? 0.005 : 0.002, dt))) seekPartner(sim, p, s);
    } else if (p.female && p.spouseId >= 0) {
      const r = p.relations.get(p.spouseId);
      if (r && r.aff < -0.4 && rng.chance(overDays(0.004, dt))) separate(sim, p);
    }
  }
}

function adopt(sim: Sim, p: Person, s: Settlement): void {
  const adults = (ids: number[]) => ids.map((id) => sim.people.get(id)).filter((o): o is Person => !!o && o.settlementId === s.id && sim.age(o) >= 16);
  const mother = sim.record(p.motherId);
  const father = sim.record(p.fatherId);
  const kin: number[] = [p.motherId, p.fatherId];
  for (const parent of [mother, father]) {
    if (!parent) continue;
    kin.push(parent.motherId, parent.fatherId);
    const grand = sim.record(parent.motherId);
    if (grand) kin.push(...grand.children);
  }
  kin.push(...(mother?.children ?? []));
  let carer = adults(kin)[0];
  if (!carer) {
    for (let k = 0; k < 20 && !carer; k++) {
      const o = sim.people.get(sim.rng.pick(s.members));
      if (o && sim.age(o) >= 18 && o.spouseId >= 0) carer = o;
    }
  }
  if (!carer) return;
  const home = sim.households.get(carer.householdId);
  if (!home || home.id === p.householdId) return;
  joinHousehold(sim, p, home);
  bond(p, carer, 0.3, 0.4);
  if (sim.age(p) >= 3) remember(sim, p, `Was taken in by ${carer.name}.`, 'family', 0.1);
}

function giveBirth(sim: Sim, mother: Person, s: Settlement): void {
  const rng = sim.rng;
  const father = sim.people.get(mother.pregnancyFather);
  const fatherGenes = father?.genes ?? sim.dead.get(mother.pregnancyFather)?.genes ?? mother.genes;
  const count = rng.chance(0.012) ? 2 : 1;
  const born = Math.min(sim.day, mother.pregnantDay + 270);
  let home = sim.households.get(mother.householdId);
  if (!home) {
    home = newHousehold(sim, s);
    joinHousehold(sim, mother, home);
  }
  for (let k = 0; k < count; k++) {
    const female = rng.chance(0.49);
    const child = createPerson(sim, { female, ageYears: 0, settlement: s, genes: inheritGenes(rng, mother.genes, fatherGenes), x: mother.x, y: mother.y });
    child.born = born;
    child.motherId = mother.id;
    child.fatherId = mother.pregnancyFather;
    child.religionId = mother.religionId;
    child.nutrition = clamp01(mother.nutrition + 0.1);
    mother.children.push(child.id);
    father?.children.push(child.id);
    joinHousehold(sim, child, home);
    bond(child, mother, 0.8, 1);
    const fatherName = father?.name ?? sim.dead.get(mother.pregnancyFather)?.name;
    child.memories.push({ day: born, text: `Born to ${mother.name}${fatherName ? ` and ${fatherName}` : ''} at ${s.name}.`, kind: 'birth' });
    const word = female ? 'a daughter' : 'a son';
    remember(sim, mother, `Gave birth to ${word}, ${child.name}.`, 'family', 0.45);
    if (father) {
      bond(child, father, 0.7, 1);
      remember(sim, father, `${mother.name} gave birth to ${word}, ${child.name}.`, 'family', 0.35);
    }
    sim.stats.noteBirth();
    sim.chronicle.add(sim.day, 'birth', 0, `${mother.name} of ${s.name} has ${word}, ${child.name}.`, {
      x: mother.x,
      y: mother.y,
      personId: child.id,
      settlementId: s.id,
    });
  }
  mother.pregnantDay = -1;
  mother.pregnancyFather = -1;
  mother.lastBirthDay = sim.day;
  let risk = 0.01;
  if (s.knows[T.herbs]) risk *= 0.75;
  if (s.knows[T.medicine]) risk *= 0.4;
  if (s.knows[T.germ]) risk *= 0.15;
  if (rng.chance(risk)) killPerson(sim, mother, 'childbirth');
}

function seekPartner(sim: Sim, p: Person, s: Settlement): void {
  const rng = sim.rng;
  const pool: Person[] = [];
  const sample = (list: number[], n: number) => {
    for (let k = 0; k < n && list.length; k++) {
      const o = sim.people.get(rng.pick(list));
      if (o && canCourt(sim, p, o)) pool.push(o);
    }
  };
  sample(s.members, 24);
  if (rng.chance(s.members.length < 50 ? 0.6 : 0.2)) {
    const near = [...sim.settlements.values()].filter((o) => o !== s && dist2(o.x, o.y, s.x, s.y) < 70 * 70 && (s.relations.get(o.id) ?? 0) > -0.3);
    if (near.length) sample(rng.pick(near).members, 20);
  }
  const age = sim.age(p);
  let best: Person | undefined;
  let bestScore = 1.15;
  for (const o of pool) {
    const r = p.relations.get(o.id);
    const score =
      (r ? r.aff * 1.4 + r.fam * 0.4 : 0) +
      compatibility(p, o) * 0.8 +
      o.health * 0.3 +
      (o.settlementId === p.settlementId ? 0.25 : 0) -
      Math.abs(age - sim.age(o)) / 25 +
      rng.next() * 0.8;
    if (score > bestScore) {
      bestScore = score;
      best = o;
    }
  }
  if (best) marry(sim, p, best);
}

function moveTo(sim: Sim, p: Person, s: Settlement): void {
  leaveSettlement(sim, p);
  joinSettlement(p, s);
}

export function marry(sim: Sim, a: Person, b: Person): void {
  if (a.spouseId >= 0 || b.spouseId >= 0 || a.female === b.female) return;
  const wife = a.female ? a : b;
  const husband = a.female ? b : a;
  const hisHome = sim.settlements.get(husband.settlementId);
  const herHome = sim.settlements.get(wife.settlementId);
  if (!hisHome || !herHome) return;
  a.spouseId = b.id;
  b.spouseId = a.id;
  a.marriedDay = b.marriedDay = sim.day;
  const patrilocal = sim.cultures[hisHome.cultureId].patrilocal;
  const home = patrilocal ? hisHome : herHome;
  const mover = patrilocal ? wife : husband;
  const host = patrilocal ? husband : wife;
  const dependents = (p: Person) =>
    p.children
      .map((id) => sim.people.get(id))
      .filter((c): c is Person => !!c && sim.age(c) < 14 && c.householdId === p.householdId);
  const kids = [...dependents(wife), ...dependents(husband)];
  const oldName = sim.settlements.get(mover.settlementId)?.name;
  if (mover.settlementId !== home.id) {
    moveTo(sim, mover, home);
    remember(sim, mover, `Left ${oldName} to live with ${host.name}'s people at ${home.name}.`, 'travel', 0.1);
    const from = mover === wife ? herHome : hisHome;
    from.relations.set(home.id, clamp((from.relations.get(home.id) ?? 0) + 0.12, -1, 1));
    home.relations.set(from.id, clamp((home.relations.get(from.id) ?? 0) + 0.12, -1, 1));
  }
  const household = newHousehold(sim, home);
  for (const p of [wife, husband, ...kids]) {
    if (p.settlementId !== home.id) moveTo(sim, p, home);
    joinHousehold(sim, p, household);
  }
  bond(a, b, 0.35, 0.4);
  remember(sim, a, `Joined with ${b.name}.`, 'love', 0.4);
  remember(sim, b, `Joined with ${a.name}.`, 'love', 0.4);
  const notable = home.leaderId === a.id || home.leaderId === b.id;
  sim.chronicle.add(sim.day, 'union', notable ? 1 : 0, `${wife.name} and ${husband.name} are joined at ${home.name}.`, {
    x: host.x,
    y: host.y,
    personId: wife.id,
    settlementId: home.id,
  });
}

function separate(sim: Sim, p: Person): void {
  const o = sim.people.get(p.spouseId);
  p.spouseId = -1;
  if (!o) return;
  o.spouseId = -1;
  const s = sim.settlements.get(o.settlementId);
  if (s && o.householdId === p.householdId) joinHousehold(sim, o, newHousehold(sim, s));
  remember(sim, p, `Parted ways with ${o.name}.`, 'love', -0.25);
  remember(sim, o, `Parted ways with ${p.name}; ${pronoun(p.female).they} wanted no more quarrels.`, 'love', -0.3);
}
