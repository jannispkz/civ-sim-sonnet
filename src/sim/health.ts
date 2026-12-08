import { BT } from './buildings.ts';
import { DAYS_PER_YEAR } from './constants.ts';
import { killPerson, remember } from './people.ts';
import { hasBuilding } from './settlement.ts';
import type { Sim } from './sim.ts';
import { T } from './tech.ts';
import type { Person, Settlement } from './types.ts';
import { capitalize, overDays } from './util.ts';

export interface Disease {
  name: string;
  days: number;
  /** Chance of death over the course for a well-fed adult. */
  mortality: number;
  /** Daily chance of passing it to each contact. */
  spread: number;
  contacts: number;
  /** Whether survivors are immune for life. */
  lasting: boolean;
}

export const DISEASES: Disease[] = [
  { name: 'fever', days: 7, mortality: 0.006, spread: 0.07, contacts: 4, lasting: false },
  { name: 'pox', days: 18, mortality: 0.15, spread: 0.045, contacts: 5, lasting: true },
  { name: 'flux', days: 8, mortality: 0.016, spread: 0.035, contacts: 3, lasting: false },
  { name: 'plague', days: 10, mortality: 0.35, spread: 0.055, contacts: 5, lasting: true },
];

export interface Outbreak {
  settlementId: number;
  disease: number;
  cases: number;
  dead: number;
  announced: boolean;
}

export function infect(sim: Sim, p: Person, d: number): boolean {
  if (p.disease >= 0 || p.diseaseDays < 0 || p.immune & (1 << d)) return false;
  if (sim.rng.chance(p.genes.immunity * 0.35)) return false;
  p.disease = d;
  p.diseaseDays = 0;
  const key = p.settlementId * 8 + d;
  let o = sim.outbreaks.get(key);
  if (!o) {
    o = { settlementId: p.settlementId, disease: d, cases: 0, dead: 0, announced: false };
    sim.outbreaks.set(key, o);
  }
  o.cases++;
  return true;
}

function seed(sim: Sim, s: Settlement, d: number): void {
  for (let k = 0; k < 2; k++) {
    const p = sim.people.get(sim.rng.pick(s.members));
    if (p) infect(sim, p, d);
  }
}

export function healthDaily(sim: Sim, dt: number): void {
  const rng = sim.rng;
  const winter = sim.season() === 'Winter';
  for (const s of sim.settlements.values()) {
    const n = s.members.length;
    if (!n) continue;
    if (rng.chance(overDays((winter ? 2 : 1) / (3 * DAYS_PER_YEAR), dt))) seed(sim, s, 0);
    const clean = hasBuilding(sim, s, BT.Well) || s.knows[T.aqueduct] === 1;
    if (!s.nomadic && rng.chance(overDays(((n / 200) * (clean ? 0.2 : 1)) / (3 * DAYS_PER_YEAR), dt))) seed(sim, s, 2);
    // Crowd diseases jump from herds into dense settlements.
    if (sim.alive[T.husbandry] && n > 170 && rng.chance(overDays(1 / (25 * DAYS_PER_YEAR), dt))) seed(sim, s, 1);
    if (s.knows[T.currency] && n > 300 && !s.knows[T.germ] && rng.chance(overDays(1 / (110 * DAYS_PER_YEAR), dt))) seed(sim, s, 3);
    if (s.knows[T.vaccination]) {
      const share = overDays(0.004, dt);
      for (const id of s.members) {
        const p = sim.people.get(id);
        if (p && rng.chance(share)) p.immune |= 2;
      }
    }
  }

  let left = dt;
  while (left > 0) {
    const step = Math.min(3, left);
    progress(sim, step);
    left -= step;
  }
  report(sim);
}

function progress(sim: Sim, step: number): void {
  const rng = sim.rng;
  const sick: Person[] = [];
  for (const p of sim.people.values()) {
    if (p.disease >= 0) sick.push(p);
    else if (p.diseaseDays < 0) p.diseaseDays = Math.min(0, p.diseaseDays + step);
  }
  for (const p of sick) {
    if (!sim.people.has(p.id) || p.disease < 0) continue;
    const d = DISEASES[p.disease];
    const s = sim.settlements.get(p.settlementId);
    if (!s) continue;
    let spread = d.spread * step;
    if (s.knows[T.germ]) spread *= 0.4;
    if (p.disease === 2 && (hasBuilding(sim, s, BT.Well) || s.knows[T.aqueduct])) spread *= 0.35;
    const h = sim.households.get(p.householdId);
    for (const id of h?.members ?? []) {
      const o = sim.people.get(id);
      if (o && o !== p && rng.chance(spread * 1.4)) infect(sim, o, p.disease);
    }
    for (let k = 0; k < d.contacts; k++) {
      const o = sim.people.get(rng.pick(s.members));
      if (o && o !== p && rng.chance(spread * Math.min(1.2, 0.4 + s.members.length / 250))) infect(sim, o, p.disease);
    }
    p.diseaseDays += step;
    p.health = Math.max(0.05, p.health - d.mortality * 0.25 * step);
    if (p.diseaseDays < d.days) continue;

    const age = sim.age(p);
    const frail = age < 2 ? 2.4 : age < 6 ? 1.5 : age > 58 ? 2.2 : 1;
    let risk = d.mortality * frail * Math.max(0.5, 1.7 - p.nutrition) * (1.3 - p.genes.immunity * 0.6);
    if (s.knows[T.herbs]) risk *= 0.85;
    if (s.knows[T.medicine]) risk *= 0.65;
    if (s.knows[T.antibiotics] && p.disease !== 1) risk *= 0.2;
    const which = p.disease;
    const key = p.settlementId * 8 + which;
    if (rng.chance(risk)) {
      const o = sim.outbreaks.get(key);
      if (o) o.dead++;
      killPerson(sim, p, d.name);
      continue;
    }
    p.disease = -1;
    if (d.lasting) {
      p.immune |= 1 << which;
      p.diseaseDays = 0;
      remember(sim, p, `Survived the ${d.name}.`, 'health', 0.1);
    } else p.diseaseDays = -240;
  }
}

function report(sim: Sim): void {
  if (!sim.outbreaks.size) return;
  const current = new Map<number, number>();
  for (const p of sim.people.values()) {
    if (p.disease < 0) continue;
    const key = p.settlementId * 8 + p.disease;
    current.set(key, (current.get(key) ?? 0) + 1);
  }
  for (const [key, o] of sim.outbreaks) {
    const s = sim.settlements.get(o.settlementId);
    const d = DISEASES[o.disease];
    if (s && !o.announced && o.cases >= 8) {
      o.announced = true;
      sim.chronicle.add(sim.day, 'disease', o.disease === 1 || o.disease === 3 ? 2 : 1, `${capitalize(d.name)} spreads through ${s.name}.`, {
        x: s.x,
        y: s.y,
        settlementId: s.id,
      });
    }
    if (!current.has(key)) {
      if (s && o.announced) {
        const toll = o.dead ? ` ${o.dead} ${o.dead === 1 ? 'life is' : 'lives are'} lost.` : ' No one dies.';
        sim.chronicle.add(sim.day, 'disease', o.dead > 10 ? 2 : 1, `The ${d.name} in ${s.name} has passed.${toll}`, {
          x: s.x,
          y: s.y,
          settlementId: s.id,
        });
      }
      sim.outbreaks.delete(key);
    }
  }
}
