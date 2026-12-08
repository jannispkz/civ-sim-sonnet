import { ADULT_AGE } from './constants.ts';
import { teachFrom } from './knowledge.ts';
import { marry } from './life.ts';
import { bond, closeKin, relationOf, remember } from './people.ts';
import type { Sim } from './sim.ts';
import { SK } from './skills.ts';
import { chatter } from './thoughts.ts';
import type { Person } from './types.ts';
import { clamp01 } from './util.ts';

export function compatibility(a: Person, b: Person): number {
  const x = a.traits;
  const y = b.traits;
  const gap =
    Math.abs(x.openness - y.openness) +
    Math.abs(x.conscientiousness - y.conscientiousness) +
    Math.abs(x.extraversion - y.extraversion) * 0.5 +
    Math.abs(x.neuroticism - y.neuroticism) * 0.5;
  return 1 - gap / 3 + (x.agreeableness + y.agreeableness - 1) * 0.35;
}

/** Two people spend time together. */
export function interact(sim: Sim, a: Person, b: Person, spoken: boolean): void {
  const rng = sim.rng;
  const liking = (compatibility(a, b) - 0.68) * 0.14 + rng.gauss(0.012, 0.04);
  bond(a, b, liking, 0.035);
  a.company = clamp01(a.company + 0.35);
  b.company = clamp01(b.company + 0.35);

  if (spoken) {
    const [line, reply] = chatter(sim, a, b, sim.settlements.get(a.settlementId));
    sim.say(a, line, 5);
    sim.say(b, reply, 8);
  }
  if (rng.chance(0.12)) teachFrom(sim, a, b, 0.5);
  if (rng.chance(0.12)) teachFrom(sim, b, a, 0.5);
  if (a.religionId >= 0 && b.religionId < 0 && rng.chance(0.03 + a.skills[SK.Ritual] * 0.15)) {
    b.religionId = a.religionId;
    const faith = sim.religions[a.religionId];
    remember(sim, b, `Came to follow ${faith.name} after talking with ${a.name}.`, 'faith', 0.15);
  }

  const heat = a.traits.neuroticism + b.traits.neuroticism - a.traits.agreeableness - b.traits.agreeableness;
  if (relationOf(a, b.id).aff < -0.25 && heat > 0.1 && rng.chance(0.05)) quarrel(sim, a, b);
}

function quarrel(sim: Sim, a: Person, b: Person): void {
  bond(a, b, -0.15, 0.02);
  sim.say(a, 'You always take the best share!', 6);
  sim.say(b, 'Say that again.', 8);
  if (sim.rng.chance(0.2)) {
    const loser = a.genes.strength + a.skills[SK.Fight] > b.genes.strength + b.skills[SK.Fight] ? b : a;
    const winner = loser === a ? b : a;
    loser.injury = Math.min(0.9, loser.injury + sim.rng.range(0.1, 0.35));
    loser.injuryCause = `beaten by ${winner.name}`;
    remember(sim, loser, `Came to blows with ${winner.name} and lost.`, 'conflict', -0.25);
    remember(sim, winner, `Came to blows with ${loser.name}.`, 'conflict', -0.1);
  } else {
    remember(sim, a, `Quarrelled bitterly with ${b.name}.`, 'conflict', -0.08);
  }
}

export function canCourt(sim: Sim, a: Person, b: Person): boolean {
  if (a === b || a.female === b.female || a.spouseId >= 0 || b.spouseId >= 0) return false;
  const ageA = sim.age(a);
  const ageB = sim.age(b);
  if (ageA < ADULT_AGE || ageB < ADULT_AGE || Math.abs(ageA - ageB) > 14) return false;
  return !closeKin(sim, a, b);
}

export function court(sim: Sim, a: Person, b: Person): void {
  if (!canCourt(sim, a, b)) return;
  const spark = compatibility(a, b) - 0.55 + sim.rng.gauss(0.05, 0.12);
  bond(a, b, spark * 0.4, 0.12);
  sim.say(a, sim.rng.pick(['I saved you the sweetest berries.', 'Walk with me?', 'I made this for you.']), 6);
  sim.say(b, spark > 0 ? sim.rng.pick(['You are kind.', 'I would like that.', 'For me?']) : sim.rng.pick(['Not today.', 'Hm.']), 9);
  const r = relationOf(a, b.id);
  if (r.aff > 0.45 && r.fam > 0.35 && sim.rng.chance(0.5)) marry(sim, a, b);
}
