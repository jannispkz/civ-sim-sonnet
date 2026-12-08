import { ADULT_AGE } from './constants.ts';
import { G } from './goods.ts';
import { createCulture } from './names.ts';
import {
  bond,
  createPerson,
  inheritGenes,
  joinHousehold,
  newHousehold,
  randomGenes,
  remember,
  seedExperience,
} from './people.ts';
import { assignHomes, foundSettlement, planCamp, refreshSites, siteScore } from './settlement.ts';
import type { Sim } from './sim.ts';
import type { Person, Settlement } from './types.ts';
import { capitalize, dist } from './util.ts';

export function foundWorld(sim: Sim): void {
  const bands = Math.max(2, Math.min(16, Math.round(sim.opts.population / 42)));
  const sites = chooseSites(sim, bands);
  const perBand = Math.max(12, Math.round(sim.opts.population / sites.length));
  const hueStart = sim.rng.int(360);
  sites.forEach((site, k) => {
    const culture = createCulture(sim.rng, sim.cultures.length, (hueStart + (k * 360) / sites.length) % 360);
    sim.cultures.push(culture);
    const s = foundSettlement(sim, site.x, site.y, culture.id);
    populate(sim, s, Math.round(perBand * sim.rng.range(0.8, 1.2)));
    stock(sim, s);
    refreshSites(sim, s);
    planCamp(sim, s);
    assignHomes(sim, s);
  });
  sim.chronicle.add(
    0,
    'settlement',
    2,
    `Our story begins with ${sim.population} people in ${sites.length} small bands, living from what the land offers.`,
  );
}

function chooseSites(sim: Sim, count: number): { x: number; y: number }[] {
  const world = sim.world;
  const size = new Map<number, number>();
  for (let i = 0; i < world.size; i++) {
    const r = world.region[i];
    if (r >= 0) size.set(r, (size.get(r) ?? 0) + 1);
  }
  const candidates: { x: number; y: number; score: number; cereal: boolean }[] = [];
  for (let k = 0; k < 2600; k++) {
    const x = 8 + sim.rng.int(world.w - 16);
    const y = 8 + sim.rng.int(world.h - 16);
    const i = world.idx(x, y);
    if ((size.get(world.region[i]) ?? 0) < 2500) continue;
    const { score, cereal } = siteScore(sim, x, y);
    if (score > 0) candidates.push({ x, y, score: score * (0.8 + sim.rng.next() * 0.4), cereal });
  }
  candidates.sort((a, b) => b.score - a.score);
  const chosen: { x: number; y: number }[] = [];
  const spaced = (c: { x: number; y: number }, min: number) => chosen.every((o) => dist(o.x, o.y, c.x, c.y) >= min);
  // Make sure some people start within reach of wild cereals.
  const nearCereal = candidates.filter((c) => c.cereal);
  for (const c of nearCereal) {
    if (chosen.length >= Math.max(1, Math.round(count / 3))) break;
    if (spaced(c, 38)) chosen.push(c);
  }
  for (let min = 38; chosen.length < count && min > 10; min -= 8) {
    for (const c of candidates) {
      if (chosen.length >= count) break;
      if (spaced(c, min)) chosen.push(c);
    }
  }
  return chosen;
}

function populate(sim: Sim, s: Settlement, target: number): void {
  const rng = sim.rng;
  const skinBase = 0.75 - (s.y / sim.world.h) * 0.2 + rng.range(-0.25, 0.1);
  const before = s.members.length;
  const count = () => s.members.length - before;
  const spot = () => ({ x: s.x + rng.range(-2.5, 2.5) + 0.5, y: s.y + rng.range(-2.5, 2.5) + 0.5 });

  const make = (female: boolean, age: number, genes = randomGenes(rng, skinBase)): Person => {
    const p = createPerson(sim, { female, ageYears: age, settlement: s, genes, ...spot() });
    seedExperience(sim, p);
    p.nutrition = rng.range(0.7, 1);
    p.satiety = rng.range(0.6, 1);
    return p;
  };

  while (count() < target) {
    const manAge = rng.range(19, 46);
    const womanAge = Math.max(ADULT_AGE, manAge - rng.range(-2, 7));
    const man = make(false, manAge);
    const woman = make(true, womanAge);
    man.spouseId = woman.id;
    woman.spouseId = man.id;
    man.marriedDay = woman.marriedDay = -Math.round((womanAge - 18) * 365);
    bond(man, woman, rng.range(0.4, 0.9), 1);
    const home = newHousehold(sim, s);
    joinHousehold(sim, woman, home);
    joinHousehold(sim, man, home);
    const kids: Person[] = [];
    let childAge = womanAge - rng.range(18, 22);
    while (childAge > 0 && kids.length < 5 && count() < target) {
      if (rng.chance(0.65)) {
        const kid = make(rng.chance(0.49), childAge, inheritGenes(rng, woman.genes, man.genes));
        kid.motherId = woman.id;
        kid.fatherId = man.id;
        woman.children.push(kid.id);
        man.children.push(kid.id);
        joinHousehold(sim, kid, home);
        for (const parent of [woman, man]) bond(kid, parent, rng.range(0.5, 0.9), 1);
        for (const sibling of kids) bond(kid, sibling, rng.range(0.1, 0.7), 0.9);
        kids.push(kid);
        if (childAge < 2.5) woman.lastBirthDay = -Math.round(childAge * 365);
      }
      childAge -= rng.range(2.4, 4);
    }
    // Sometimes an aging grandparent lives with the family.
    if (rng.chance(0.22) && count() < target) {
      const elder = make(rng.chance(0.55), womanAge + rng.range(19, 28));
      woman.motherId = elder.female ? elder.id : woman.motherId;
      woman.fatherId = elder.female ? woman.fatherId : elder.id;
      elder.children.push(woman.id);
      bond(elder, woman, rng.range(0.3, 0.8), 1);
      joinHousehold(sim, elder, home);
    }
  }

  const members = s.members.map((id) => sim.people.get(id)!);
  for (const p of members) {
    for (let k = 0; k < 7; k++) {
      const o = rng.pick(members);
      if (o !== p) bond(p, o, rng.range(-0.1, 0.25), rng.range(0.1, 0.35));
    }
    const age = sim.age(p);
    const mother = sim.people.get(p.motherId);
    const father = sim.people.get(p.fatherId);
    if (age < 16 && mother && father) {
      p.memories.push({ day: p.born, text: `Born to ${mother.name} and ${father.name} at ${s.name}.`, kind: 'birth' });
    } else {
      p.memories.push({ day: p.born, text: `Born somewhere on the long walk before ${s.name} was a camp.`, kind: 'birth' });
    }
    if (age > 16 && p.spouseId >= 0) {
      const partner = sim.people.get(p.spouseId)!;
      p.memories.push({ day: p.marriedDay, text: `Joined with ${partner.name} by the fire.`, kind: 'love' });
    }
    for (const c of p.children) {
      const kid = sim.people.get(c)!;
      p.memories.push({ day: kid.born, text: `${capitalize(kid.female ? 'daughter' : 'son')} ${kid.name} was born.`, kind: 'family' });
    }
    p.memories.sort((a, b) => a.day - b.day);
    if (p.memories.length === 1) remember(sim, p, `Makes camp with the others at ${s.name}.`, 'travel');
  }
}

function stock(sim: Sim, s: Settlement): void {
  const n = s.members.length;
  const rng = sim.rng;
  s.stores[G.Plants] = n * 2.5;
  s.stores[G.Dried] = n * 9;
  s.stores[G.Meat] = n * 0.8;
  s.stores[G.Wood] = n * 2.5;
  s.stores[G.Flint] = 6 + rng.int(10);
  s.stores[G.Hide] = n * 0.2;
  s.stores[G.Tools] = n * 0.55;
  s.stores[G.Clothing] = n * 0.6;
}
