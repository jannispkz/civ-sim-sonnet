import { A, ACTIVITIES, N_ACTIVITIES } from './activities.ts';
import { DAYS_PER_YEAR } from './constants.ts';
import { spark } from './knowledge.ts';
import { personName } from './names.ts';
import { hash2, type Rng } from './rng.ts';
import type { Sim } from './sim.ts';
import { N_SKILLS, SK } from './skills.ts';
import { STARTING_TECHS, T } from './tech.ts';
import {
  Household,
  idleTask,
  Person,
  type DeadRecord,
  type Genes,
  type MemoryKind,
  type Personality,
  type Relation,
  type Settlement,
} from './types.ts';
import { clamp, clamp01, remove } from './util.ts';

export type Stage = 'infant' | 'child' | 'youth' | 'adult' | 'elder';

export function stageOf(age: number): Stage {
  if (age < 3) return 'infant';
  if (age < 12) return 'child';
  if (age < 16) return 'youth';
  if (age < 55) return 'adult';
  return 'elder';
}

const GENE_KEYS: (keyof Genes)[] = [
  'strength',
  'stamina',
  'intellect',
  'curiosity',
  'sociability',
  'agreeableness',
  'temper',
  'diligence',
  'immunity',
  'fertility',
  'height',
  'longevity',
  'skin',
  'hair',
];

export function randomGenes(rng: Rng, skinBase: number): Genes {
  const g = {} as Genes;
  for (const k of GENE_KEYS) g[k] = clamp01(rng.gauss(0.5, 0.17));
  g.skin = clamp01(skinBase + rng.gauss(0, 0.07));
  g.hair = clamp01(rng.next() * rng.next() + 0.05);
  return g;
}

/** Midparent value plus Mendelian sampling noise and rare mutation. */
export function inheritGenes(rng: Rng, a: Genes, b: Genes): Genes {
  const g = {} as Genes;
  for (const k of GENE_KEYS) {
    const mid = (a[k] + b[k]) / 2;
    const spread = k === 'skin' ? 0.035 : 0.09;
    g[k] = clamp01(mid + rng.gauss(0, spread) + (rng.chance(0.01) ? rng.gauss(0, 0.25) : 0));
  }
  if (rng.chance(0.75)) g.hair = clamp01((rng.chance(0.5) ? a.hair : b.hair) + rng.gauss(0, 0.03));
  return g;
}

function personalityFrom(rng: Rng, g: Genes): Personality {
  const mix = (v: number) => clamp01(v * 0.65 + rng.next() * 0.35);
  return {
    openness: mix(g.curiosity),
    conscientiousness: mix(g.diligence),
    extraversion: mix(g.sociability),
    agreeableness: mix(g.agreeableness),
    neuroticism: mix(g.temper),
  };
}

export interface NewPerson {
  female: boolean;
  ageYears: number;
  settlement: Settlement;
  genes: Genes;
  name?: string;
  x: number;
  y: number;
}

export function createPerson(sim: Sim, opts: NewPerson): Person {
  const rng = sim.rng;
  const p = new Person();
  p.id = sim.nextId++;
  p.female = opts.female;
  p.born = sim.day - Math.round(opts.ageYears * DAYS_PER_YEAR);
  p.genes = opts.genes;
  p.traits = personalityFrom(rng, p.genes);
  p.name = opts.name ?? uniqueName(sim, opts.settlement, opts.female);
  p.x = p.px = opts.x;
  p.y = p.py = opts.y;
  p.wake = 290 + rng.int(100);
  p.task = idleTask();
  sim.people.set(p.id, p);
  joinSettlement(p, opts.settlement);
  return p;
}

function uniqueName(sim: Sim, s: Settlement, female: boolean): string {
  const culture = sim.cultures[s.cultureId];
  let name = personName(sim.rng, culture, female);
  for (let tries = 0; tries < 4; tries++) {
    if (!s.members.some((id) => sim.people.get(id)?.name === name)) break;
    name = personName(sim.rng, culture, female);
  }
  return name;
}

/** Give a founding adult the experience of a life already lived. */
export function seedExperience(sim: Sim, p: Person): void {
  const rng = sim.rng;
  const age = sim.age(p);
  const years = clamp01((age - 6) / 25);
  for (let k = 0; k < N_SKILLS; k++) p.skills[k] = years * rng.next() * 0.18;
  if (age >= 8) {
    p.skills[SK.Forage] = clamp01(years * rng.range(0.2, 0.75));
    const strong = rng.pick([SK.Hunt, SK.Forage, SK.Craft, SK.Fish, SK.Wood, SK.Textile, SK.Cook, SK.Heal]);
    p.skills[strong] = clamp01(years * rng.range(0.4, 0.85));
    if (!p.female && rng.chance(0.6)) p.skills[SK.Hunt] = clamp01(years * rng.range(0.3, 0.7));
    // Grown founders arrive with the habits of the life they have been leading.
    if (age >= 15) {
      const usual: Partial<Record<number, number>> = { [SK.Hunt]: A.Hunt, [SK.Craft]: A.Toolmaking, [SK.Fish]: A.Fish, [SK.Wood]: A.Chop, [SK.Textile]: A.Tailor, [SK.Heal]: A.Herbs };
      const hunts = !p.female && p.skills[SK.Hunt] > p.skills[strong] * 0.8;
      p.work[hunts ? A.Hunt : (usual[strong] ?? A.Gather)] = rng.range(25, 60);
    }
  }
  if (age >= 7) for (const t of STARTING_TECHS) p.known[t] = 1;
  if (age >= 14) {
    if (rng.chance(0.7)) p.known[T.hides] = 1;
    if (rng.chance(0.08)) p.known[T.herbs] = 1;
  }
}

export function joinSettlement(p: Person, s: Settlement): void {
  p.settlementId = s.id;
  s.members.push(p.id);
  if (s.members.length > s.peak) s.peak = s.members.length;
}

export function leaveSettlement(sim: Sim, p: Person): void {
  const s = sim.settlements.get(p.settlementId);
  if (s) {
    remove(s.members, p.id);
    if (s.leaderId === p.id) s.leaderId = -1;
  }
  p.settlementId = -1;
}

export function newHousehold(sim: Sim, s: Settlement): Household {
  const h = new Household();
  h.id = sim.nextId++;
  h.settlementId = s.id;
  sim.households.set(h.id, h);
  s.households.push(h.id);
  return h;
}

export function leaveHousehold(sim: Sim, p: Person): void {
  const h = sim.households.get(p.householdId);
  p.householdId = -1;
  if (!h) return;
  remove(h.members, p.id);
  if (h.members.length === 0) dissolveHousehold(sim, h);
}

export function dissolveHousehold(sim: Sim, h: Household): void {
  const home = sim.buildings.get(h.homeId);
  if (home && home.householdId === h.id) home.householdId = -1;
  const s = sim.settlements.get(h.settlementId);
  if (s) remove(s.households, h.id);
  sim.households.delete(h.id);
}

export function joinHousehold(sim: Sim, p: Person, h: Household): void {
  if (p.householdId === h.id) return;
  leaveHousehold(sim, p);
  p.householdId = h.id;
  h.members.push(p.id);
}

export function remember(sim: Sim, p: Person, text: string, kind: MemoryKind, feeling = 0): void {
  p.memories.push({ day: sim.day, text, kind });
  if (p.memories.length > 60) {
    // Keep the birth and early life; thin out the routine middle.
    const i = p.memories.findIndex((m, k) => k > 0 && (m.kind === 'work' || m.kind === 'travel' || m.kind === 'society'));
    p.memories.splice(i > 0 ? i : 1, 1);
  }
  if (feeling) p.moodShift = clamp(p.moodShift + feeling, -1, 1);
}

export function relationOf(p: Person, id: number): Relation {
  let r = p.relations.get(id);
  if (!r) {
    r = { aff: 0, fam: 0 };
    if (p.relations.size >= 40) pruneRelations(p);
    p.relations.set(id, r);
  }
  return r;
}

/** Nobody keeps track of everyone: let the faintest ties fade, several at a time. */
function pruneRelations(p: Person): void {
  const faint: [number, number][] = [];
  for (const [id, r] of p.relations) {
    if (id === p.spouseId || id === p.motherId || id === p.fatherId) continue;
    faint.push([id, r.fam * (0.3 + Math.abs(r.aff))]);
  }
  faint.sort((a, b) => a[1] - b[1]);
  let drop = 10;
  for (let k = 0; k < faint.length && drop > 0; k++) {
    if (p.children.includes(faint[k][0])) continue;
    p.relations.delete(faint[k][0]);
    drop--;
  }
}

export function bond(a: Person, b: Person, liking: number, familiarity: number): void {
  const ab = relationOf(a, b.id);
  const ba = relationOf(b, a.id);
  ab.aff = clamp(ab.aff + liking, -1, 1);
  ab.fam = clamp01(ab.fam + familiarity);
  ba.aff = clamp(ba.aff + liking, -1, 1);
  ba.fam = clamp01(ba.fam + familiarity);
}

function parentsOf(sim: Sim, id: number): number[] {
  const r = sim.record(id);
  if (!r) return [];
  const out: number[] = [];
  if (r.motherId >= 0) out.push(r.motherId);
  if (r.fatherId >= 0) out.push(r.fatherId);
  return out;
}

/** Parents, children, siblings, grandparents and first cousins. */
export function closeKin(sim: Sim, a: Person, b: Person): boolean {
  const pa = parentsOf(sim, a.id);
  const pb = parentsOf(sim, b.id);
  if (pa.includes(b.id) || pb.includes(a.id)) return true;
  if (pa.some((x) => pb.includes(x))) return true;
  const ga = pa.flatMap((x) => parentsOf(sim, x));
  const gb = pb.flatMap((x) => parentsOf(sim, x));
  if (ga.includes(b.id) || gb.includes(a.id)) return true;
  return ga.some((x) => gb.includes(x));
}

/** How `other` is related to `p`, in words. */
export function kinLabel(sim: Sim, p: Person, otherId: number): string {
  const o = sim.record(otherId);
  if (!o) return '';
  const f = o.female;
  if (otherId === p.spouseId) return 'partner';
  if (otherId === p.motherId) return 'mother';
  if (otherId === p.fatherId) return 'father';
  if (p.children.includes(otherId)) return f ? 'daughter' : 'son';
  const mine = parentsOf(sim, p.id);
  const theirs = parentsOf(sim, otherId);
  const shared = mine.filter((x) => theirs.includes(x)).length;
  if (shared) return `${shared === 1 ? 'half ' : ''}${f ? 'sister' : 'brother'}`;
  const grand = mine.flatMap((x) => parentsOf(sim, x));
  if (grand.includes(otherId)) return f ? 'grandmother' : 'grandfather';
  const theirGrand = theirs.flatMap((x) => parentsOf(sim, x));
  if (theirGrand.includes(p.id)) return f ? 'granddaughter' : 'grandson';
  if (grand.some((x) => theirGrand.includes(x))) return 'cousin';
  const r = p.relations.get(otherId);
  if (r && r.aff > 0.45) return 'close friend';
  if (r && r.aff > 0.15) return 'friend';
  if (r && r.aff < -0.3) return 'rival';
  return 'acquaintance';
}

export function leaderTitle(sim: Sim, s: Settlement, female: boolean): string {
  const n = s.members.length;
  if (s.knows[T.printing] && n > 250) return 'mayor';
  if (s.knows[T.law] && n > 250) return female ? 'queen' : 'king';
  if (n > 90 || !s.nomadic) return 'chief';
  return female ? 'headwoman' : 'headman';
}

export function occupation(sim: Sim, p: Person): string {
  const age = sim.age(p);
  if (age < 3) return 'infant';
  const s = sim.settlements.get(p.settlementId);
  if (s && s.leaderId === p.id) return leaderTitle(sim, s, p.female);
  let best = -1;
  let weight = 3;
  for (let a = 0; a < N_ACTIVITIES; a++) {
    const score = p.work[a] * (ACTIVITIES[a].calling ?? 1);
    if (ACTIVITIES[a].job && a !== A.Raid && score > weight) {
      weight = score;
      best = a;
    }
  }
  if (age < 12) return 'child';
  if (best < 0) return age >= 55 ? 'elder' : age < 16 ? 'youth' : 'villager';
  return age >= 60 ? `elder ${ACTIVITIES[best].job}` : ACTIVITIES[best].job;
}

const PLOT = { w: 6, h: 4, columns: 10, rows: 6 };
/** Graves still visible around one community; older ones have weathered away. */
const MAX_GRAVES = 120;

/** A patch of open ground a little way from home. */
function burialGround(sim: Sim, s: Settlement): { x: number; y: number; count: number } | null {
  const world = sim.world;
  const region = world.region[world.idx(s.x, s.y)];
  for (let attempt = 0; attempt < 60; attempt++) {
    const angle = sim.rng.range(0, Math.PI * 2);
    const reach = sim.rng.range(9, 12) + attempt * 0.15;
    const x = Math.round(s.x + Math.cos(angle) * reach - PLOT.w / 2);
    const y = Math.round(s.y + Math.sin(angle) * reach - PLOT.h / 2);
    const tiles: number[] = [];
    for (let dy = 0; dy < PLOT.h; dy++) {
      for (let dx = 0; dx < PLOT.w; dx++) {
        if (!world.inBounds(x + dx, y + dy)) continue;
        const i = world.idx(x + dx, y + dy);
        if (world.building[i] < 0 && !world.isWater(i) && world.walkable(i) && world.region[i] === region) tiles.push(i);
      }
    }
    if (tiles.length < PLOT.w * PLOT.h) continue;
    // A settled people keeps the ground; building 0 never exists, so nothing is built there.
    if (!s.nomadic) {
      for (const i of tiles) {
        world.building[i] = 0;
        world.wood[i] = 0;
        sim.dirty.add(i);
      }
    }
    return { x, y, count: 0 };
  }
  return null;
}

function bury(sim: Sim, s: Settlement, p: Person): void {
  if (!s.burial || Math.hypot(s.burial.x - s.x, s.burial.y - s.y) > 24) s.burial = burialGround(sim, s);
  const ground = s.burial;
  if (!ground) return;
  const slot = ground.count++ % (PLOT.columns * PLOT.rows);
  // A little irregularity, the same every time this slot is used.
  const x = ground.x + 0.5 + (slot % PLOT.columns) * 0.55 + (hash2(slot, ground.x, 41) - 0.5) * 0.12;
  const y = ground.y + 0.6 + Math.floor(slot / PLOT.columns) * 0.62 + (hash2(slot, ground.y, 43) - 0.5) * 0.14;
  const old = s.graves.findIndex((g) => g.x === x && g.y === y);
  if (old >= 0) s.graves.splice(old, 1);
  s.graves.push({ x, y, name: p.name, day: sim.day, personId: p.id });
  if (s.graves.length > MAX_GRAVES) s.graves.shift();
}

export function killPerson(sim: Sim, p: Person, cause: string): void {
  if (!sim.people.has(p.id)) return;
  const age = sim.age(p);
  const s = sim.settlements.get(p.settlementId);
  const job = occupation(sim, p);
  const story = p.memories.length > 14 ? [p.memories[0], ...p.memories.slice(-13)] : p.memories.slice();
  const record: DeadRecord = {
    id: p.id,
    name: p.name,
    female: p.female,
    born: p.born,
    died: sim.day,
    cause,
    motherId: p.motherId,
    fatherId: p.fatherId,
    spouseId: p.spouseId,
    children: p.children.slice(),
    settlementName: s?.name ?? '',
    job,
    genes: p.genes,
    story,
  };
  sim.dead.set(p.id, record);
  sim.people.delete(p.id);
  sim.stats.noteDeath(cause, age);

  const wasLeader = s?.leaderId === p.id;
  const discovery = sim.discoveries.some((d) => d?.personId === p.id);
  if (s) {
    if (wasLeader || discovery || age > 75) {
      const who = wasLeader ? `${leaderTitle(sim, s, p.female)} of ${s.name}` : discovery ? `who changed how ${s.name} lives` : `the oldest soul of ${s.name}`;
      sim.chronicle.add(sim.day, 'death', 1, `${p.name}, ${who}, dies at ${Math.floor(age)} (${cause}).`, {
        x: p.x,
        y: p.y,
        personId: p.id,
        settlementId: s.id,
      });
    }
    if (age >= 1) bury(sim, s, p);
  }

  const mourn = (id: number, text: string, weight: number) => {
    const o = sim.people.get(id);
    if (!o || sim.age(o) < 4) return;
    remember(sim, o, text, 'loss', -weight);
    o.relations.delete(p.id);
    // Grief is where the first thoughts about what to do with the dead come from.
    if (sim.age(o) >= 14) {
      sim.stats.hours[A.Mourn] += 6;
      spark(sim, o, A.Mourn, 6);
    }
  };
  const spouse = sim.people.get(p.spouseId);
  if (spouse) {
    spouse.spouseId = -1;
    mourn(spouse.id, `Lost ${p.female ? 'her' : 'his'} partner ${p.name} to ${cause}.`, 0.6);
  }
  mourn(p.motherId, `Buried ${p.female ? 'a daughter' : 'a son'}, ${p.name}, aged ${Math.floor(age)}.`, age < 1 ? 0.35 : 0.6);
  mourn(p.fatherId, `Buried ${p.female ? 'a daughter' : 'a son'}, ${p.name}, aged ${Math.floor(age)}.`, age < 1 ? 0.25 : 0.5);
  for (const c of p.children) mourn(c, `${p.female ? 'Mother' : 'Father'} ${p.name} died of ${cause}.`, 0.45);

  leaveHousehold(sim, p);
  leaveSettlement(sim, p);

  if (sim.dead.size > 30000) {
    let drop = 5000;
    for (const id of sim.dead.keys()) {
      sim.dead.delete(id);
      if (--drop <= 0) break;
    }
  }
}
