import { A } from './activities.ts';
import { WOLF } from './animals.ts';
import { BT, BUILDINGS, isDwelling, type BuildingType, homesIn } from './buildings.ts';
import { HUNT_RANGE } from './constants.ts';
import { airTemp } from './environment.ts';
import { foodTotal, G, GOODS, N_GOODS, type Good } from './goods.ts';
import { driftCulture, placeName } from './names.ts';
import { leaderTitle, leaveHousehold, remember } from './people.ts';
import type { Sim } from './sim.ts';
import { SK } from './skills.ts';
import { T } from './tech.ts';
import { Building, emptySites, Settlement, type Household, type Person, idleTask } from './types.ts';
import { clamp, clamp01, dist, dist2, overDays, remove } from './util.ts';
import { B, M } from './world.ts';

export function foundSettlement(sim: Sim, x: number, y: number, cultureId: number): Settlement {
  const s = new Settlement();
  s.id = sim.nextId++;
  s.x = x;
  s.y = y;
  s.cultureId = cultureId;
  s.founded = sim.day;
  s.lastMove = sim.day;
  s.lastFission = sim.day;
  s.name = placeName(sim.rng, sim.cultures[cultureId], featureName(sim, x, y));
  sim.settlements.set(s.id, s);
  return s;
}

/** A short word for the landscape around a point, used in place names. */
export function featureName(sim: Sim, x: number, y: number): string {
  const world = sim.world;
  const counts: Record<string, number> = {};
  const note = (k: string, w: number) => (counts[k] = (counts[k] ?? 0) + w);
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      if (!world.inBounds(x + dx, y + dy)) continue;
      const b = world.biome[world.idx(x + dx, y + dy)];
      if (b === B.River) note('Ford', 4);
      else if (b === B.Lake) note('Mere', 2);
      else if (b === B.Shallow || b === B.Deep) note('Shore', 1);
      else if (b === B.Forest || b === B.Dense) note('Wood', 0.5);
      else if (b === B.Taiga) note('Pines', 0.6);
      else if (b === B.Hills || b === B.Mountain) note('Hill', 1.2);
      else if (b === B.Marsh) note('Fen', 1);
      else if (b === B.Meadow) note('Meadow', 0.35);
      else note('Plain', 0.25);
    }
  }
  let best = 'Plain';
  let top = 0;
  for (const [k, v] of Object.entries(counts)) {
    if (v > top) {
      top = v;
      best = k;
    }
  }
  return best;
}

export function siteScore(sim: Sim, x: number, y: number): { score: number; cereal: boolean } {
  const world = sim.world;
  const i = world.idx(x, y);
  const b = world.biome[i];
  if (!world.walkable(i) || b === B.River || b === B.Mountain || b === B.Desert || b === B.Marsh || b === B.Beach) {
    return { score: 0, cereal: false };
  }
  let forage = 0;
  let wood = 0;
  let water = 0;
  let fert = 0;
  let cereal = 0;
  let cells = 0;
  for (let dy = -12; dy <= 12; dy += 2) {
    for (let dx = -12; dx <= 12; dx += 2) {
      if (!world.inBounds(x + dx, y + dy)) continue;
      const j = world.idx(x + dx, y + dy);
      cells++;
      forage += world.forageMax[j];
      wood += world.woodMax[j];
      fert += world.fertBase[j];
      if (world.isFreshWater(j)) water += Math.abs(dx) <= 8 && Math.abs(dy) <= 8 ? 1.5 : 0.5;
      cereal += world.cereal[j];
    }
  }
  if (!cells) return { score: 0, cereal: false };
  let score = Math.min(forage / 700, 1) * 2 + Math.min(wood / 2500, 1) + Math.min(water / 6, 1) * 1.5 + (fert / cells) * 1.5;
  if (water === 0) score *= 0.35;
  if (world.temp[i] < 7) score *= 0.7;
  if (cereal > 2) score += 0.35;
  return { score, cereal: cereal > 4 };
}

/* ---------- Buildings ---------- */

export function placeBuilding(sim: Sim, s: Settlement, type: BuildingType, x: number, y: number, progress = 0): Building {
  const world = sim.world;
  const b = new Building();
  b.id = sim.nextId++;
  b.type = type;
  b.x = x;
  b.y = y;
  b.settlementId = s.id;
  b.progress = progress;
  b.built = progress >= 1 ? sim.day : 0;
  const info = BUILDINGS[type];
  for (let dy = 0; dy < info.h; dy++) {
    for (let dx = 0; dx < info.w; dx++) {
      const i = world.idx(x + dx, y + dy);
      world.building[i] = b.id;
      if (type !== BT.Tent && type !== BT.Fire) {
        s.stores[G.Wood] += world.wood[i] * 0.3;
        world.wood[i] = 0;
      }
      sim.dirty.add(i);
    }
  }
  sim.buildings.set(b.id, b);
  s.buildings.push(b.id);
  return b;
}

export function removeBuilding(sim: Sim, b: Building): void {
  const world = sim.world;
  const info = BUILDINGS[b.type];
  for (let dy = 0; dy < info.h; dy++) {
    for (let dx = 0; dx < info.w; dx++) {
      const i = world.idx(b.x + dx, b.y + dy);
      if (world.building[i] === b.id) world.building[i] = -1;
      sim.dirty.add(i);
    }
  }
  const s = sim.settlements.get(b.settlementId);
  if (s) {
    remove(s.buildings, b.id);
    if (isDwelling(b.type)) {
      for (const id of s.households) {
        const h = sim.households.get(id);
        if (h && h.homeId === b.id) h.homeId = -1;
      }
    }
  }
  sim.buildings.delete(b.id);
}

function plotFree(sim: Sim, x: number, y: number, w: number, h: number, margin: number): boolean {
  const world = sim.world;
  for (let dy = -margin; dy < h + margin; dy++) {
    for (let dx = -margin; dx < w + margin; dx++) {
      if (!world.inBounds(x + dx, y + dy)) return false;
      const i = world.idx(x + dx, y + dy);
      if (world.building[i] >= 0) return false;
      const inside = dx >= 0 && dy >= 0 && dx < w && dy < h;
      if (!inside) continue;
      const b = world.biome[i];
      if (world.isWater(i) || b === B.Peak || b === B.Mountain) return false;
    }
  }
  return true;
}

/** A free plot for a new building, growing outward from the centre. */
export function findPlot(sim: Sim, s: Settlement, type: BuildingType): { x: number; y: number } | null {
  const world = sim.world;
  const info = BUILDINGS[type];
  const field = type === BT.Field;
  const dwelling = isDwelling(type);
  const margin = field ? 0 : 1;
  const minR = field ? 7 : dwelling ? 2 : 3;
  const maxR = field ? 34 : 30;
  let best: { x: number; y: number } | null = null;
  let bestScore = -Infinity;
  let found = 0;
  for (let r = minR; r <= maxR && found < (field ? 14 : 3); r++) {
    const steps = Math.ceil(r * 4);
    const offset = sim.rng.next() * Math.PI * 2;
    for (let k = 0; k < steps && found < (field ? 14 : 3); k++) {
      const a = offset + (k / steps) * Math.PI * 2;
      const x = Math.round(s.x + Math.cos(a) * r - info.w / 2);
      const y = Math.round(s.y + Math.sin(a) * r * 0.8 - info.h / 2);
      if (!plotFree(sim, x, y, info.w, info.h, margin)) continue;
      if (world.region[world.idx(x, y)] !== world.region[world.at(s.x, s.y)]) continue;
      let score = -r * (field ? 0.03 : 1) + sim.rng.next() * 0.2;
      if (field) {
        let fert = 0;
        for (let dy = 0; dy < info.h; dy++) for (let dx = 0; dx < info.w; dx++) fert += world.fert[world.idx(x + dx, y + dy)];
        if (fert / (info.w * info.h) < 0.3) continue;
        score += fert;
      }
      found++;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

export function planCamp(sim: Sim, s: Settlement): void {
  const hearth = findPlot(sim, s, BT.Fire);
  const at = sim.world.building[sim.world.at(s.x, s.y)] < 0 ? { x: s.x, y: s.y } : hearth;
  if (at) placeBuilding(sim, s, BT.Fire, at.x, at.y, 1);
  clearCamp(sim, s);
  for (const hid of s.households) {
    const h = sim.households.get(hid)!;
    if (h.homeId >= 0) continue;
    const plot = findPlot(sim, s, BT.Tent);
    if (!plot) break;
    const tent = placeBuilding(sim, s, BT.Tent, plot.x, plot.y, 1);
    tent.householdId = h.id;
    h.homeId = tent.id;
  }
}

function clearCamp(sim: Sim, s: Settlement): void {
  const world = sim.world;
  const r = 6;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const d = dx * dx + dy * dy;
      if (d > r * r || !world.inBounds(s.x + dx, s.y + dy)) continue;
      const i = world.idx(s.x + dx, s.y + dy);
      const left = d < 12 ? 0 : d < 24 ? 0.12 : 0.35;
      if (world.wood[i] <= 4) continue;
      world.wood[i] *= left;
      sim.dirty.add(i);
    }
  }
}

/** The households living under each roof of a community. */
function lodgers(sim: Sim, s: Settlement): Map<number, number[]> {
  const under = new Map<number, number[]>();
  for (const id of s.households) {
    const home = sim.households.get(id)?.homeId ?? -1;
    if (home < 0) continue;
    const list = under.get(home);
    if (list) list.push(id);
    else under.set(home, [id]);
  }
  return under;
}

export function assignHomes(sim: Sim, s: Settlement): void {
  const under = lodgers(sim, s);
  // One entry for every household that could still move in.
  const room: Building[] = [];
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    if (!isDwelling(b.type)) continue;
    const living = under.get(b.id);
    // A dwelling remembers one of its households, which the map uses to show it as lived in.
    b.householdId = living ? living[0] : -1;
    if (b.progress < 1) continue;
    for (let n = living?.length ?? 0; n < homesIn(b.type); n++) room.push(b);
  }
  room.sort((a, b) => b.type - a.type);
  // Households squeezed in beyond what their roof is meant for.
  const guests = new Set<number>();
  for (const [home, living] of under) {
    const b = sim.buildings.get(home);
    if (b) for (const id of living.slice(homesIn(b.type))) guests.add(id);
  }
  for (const hid of s.households) {
    const h = sim.households.get(hid);
    if (!h) continue;
    const current = sim.buildings.get(h.homeId);
    if (room.length && (!current || current.progress < 1 || guests.has(hid) || room[0].type > current.type)) {
      const next = room.shift()!;
      if (current && current.householdId === h.id) current.householdId = -1;
      next.householdId = h.id;
      h.homeId = next.id;
    } else if (!current) {
      h.homeId = relativesRoof(sim, s, h);
    }
  }
}

/** With no house of its own, a family moves in with relatives. */
function relativesRoof(sim: Sim, s: Settlement, h: Household): number {
  for (const id of h.members) {
    const p = sim.people.get(id)!;
    for (const kin of [p.motherId, p.fatherId, ...p.children]) {
      const other = sim.households.get(sim.people.get(kin)?.householdId ?? -1);
      if (!other || other === h || other.settlementId !== s.id) continue;
      const home = sim.buildings.get(other.homeId);
      if (home && home.progress >= 1) return home.id;
    }
  }
  return -1;
}

/* ---------- Resources within reach ---------- */

const SITE_RADIUS = 44;

/** Offsets within reach of a settlement, nearest first, so lists need no sorting. */
const REACH = (() => {
  const out: { dx: number; dy: number; d: number }[] = [];
  for (let dy = -SITE_RADIUS; dy <= SITE_RADIUS; dy++) {
    for (let dx = -SITE_RADIUS; dx <= SITE_RADIUS; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= SITE_RADIUS) out.push({ dx, dy, d });
    }
  }
  return out.sort((a, b) => a.d - b.d);
})();

export function refreshSites(sim: Sim, s: Settlement): void {
  const world = sim.world;
  const sites = emptySites();
  const region = world.region[world.at(s.x, s.y)];
  const thin: number[] = [];
  const add = (list: number[], i: number, cap: number) => {
    if (list.length < cap) list.push(i);
  };
  const minerals: [number[], number][] = [];
  minerals[M.Stone] = [sites.stone, 16];
  minerals[M.Flint] = [sites.flint, 16];
  minerals[M.Clay] = [sites.clay, 16];
  minerals[M.Copper] = [sites.copper, 16];
  minerals[M.Tin] = [sites.tin, 12];
  minerals[M.Iron] = [sites.iron, 16];
  minerals[M.Coal] = [sites.coal, 16];
  minerals[M.Salt] = [sites.salt, 8];
  minerals[M.Gold] = [sites.gold, 6];
  for (const { dx, dy, d } of REACH) {
    const x = s.x + dx;
    const y = s.y + dy;
    if (!world.inBounds(x, y)) continue;
    const i = world.idx(x, y);
    if (world.region[i] !== region) continue;
    const free = world.building[i] < 0;
    if (free && d < 30) {
      const forage = world.forage[i];
      if (forage > 3.5) add(sites.forage, i, 140);
      else if (forage > 1) add(thin, i, 60);
    }
    if (free && world.wood[i] > 12) add(sites.wood, i, 80);
    if (world.shore[i] && d < 36) {
      add(sites.fish, i, 40);
      if (sites.water.length < 12 && world.findNear(x, y, 1, (j) => world.isFreshWater(j)) >= 0) sites.water.push(i);
    }
    const m = world.mineral[i];
    if (m && free) add(minerals[m][0], i, minerals[m][1]);
    if (d < 26 && world.cereal[i]) sites.cereal++;
  }
  for (let k = 0; k < thin.length && sites.forage.length < 40; k++) sites.forage.push(thin[k]);
  for (let k = 0; k < 14; k++) {
    const a = sim.rng.next() * Math.PI * 2;
    const r = 20 + sim.rng.next() * 30;
    const x = Math.round(s.x + Math.cos(a) * r);
    const y = Math.round(s.y + Math.sin(a) * r);
    if (world.inBounds(x, y) && world.region[world.idx(x, y)] === region) sites.explore.push(world.idx(x, y));
  }
  let fill = 0;
  const sample = sites.forage.slice(0, 60);
  for (const i of sample) fill += world.forage[i] / Math.max(0.1, world.forageMax[i]);
  sites.richness = sample.length ? (fill / sample.length) * Math.min(1, sample.length / 40) : 0;
  for (const a of sim.animals) if (a.species !== WOLF && dist2(a.x, a.y, s.x, s.y) < HUNT_RANGE * HUNT_RANGE) sites.prey++;
  s.sites = sites;
  s.sitesDay = sim.day;
}

/* ---------- Daily life of a community ---------- */

export function foodNeed(sim: Sim, p: Person): number {
  const age = sim.age(p);
  if (age < 1) return 0.12;
  if (age < 3) return 0.3;
  if (age < 12) return 0.35 + age * 0.04;
  let need = p.female ? 0.92 : 1.08;
  if (age >= 60) need *= 0.85;
  if (p.pregnantDay >= 0) need += 0.12;
  if (sim.day - p.lastBirthDay < 540) need += 0.18;
  return need;
}

export function adultCount(sim: Sim, s: Settlement): number {
  let n = 0;
  for (const id of s.members) {
    const p = sim.people.get(id);
    if (p && sim.age(p) >= 14) n++;
  }
  return n;
}

export function buildingsOf(sim: Sim, s: Settlement, type: BuildingType, builtOnly = true): Building[] {
  const out: Building[] = [];
  for (const id of s.buildings) {
    const b = sim.buildings.get(id);
    if (b && b.type === type && (!builtOnly || b.progress >= 1)) out.push(b);
  }
  return out;
}

export function hasBuilding(sim: Sim, s: Settlement, type: BuildingType): boolean {
  for (const id of s.buildings) {
    const b = sim.buildings.get(id);
    if (b && b.type === type && b.progress >= 1) return true;
  }
  return false;
}

export function settlementDaily(sim: Sim, s: Settlement, dt: number): void {
  if (!s.members.length) {
    abandon(sim, s);
    return;
  }
  const stale = s.nomadic ? 15 : sim.mode === 'macro' ? 90 : 30;
  if (sim.day - s.sitesDay >= stale) refreshSites(sim, s);
  spoil(sim, s, dt);
  burnFuel(sim, s, dt);
  growFields(sim, s, dt);
  livestockDaily(sim, s, dt);
  if (sim.day - s.planDay >= 8) {
    s.planDay = sim.day;
    electLeader(sim, s);
    planBuildings(sim, s);
    assignHomes(sim, s);
    settleDown(sim, s);
  }
  let need = 0;
  for (const id of s.members) need += foodNeed(sim, sim.people.get(id)!);
  s.foodDays = foodTotal(s.stores) / Math.max(1, need);
  computeDemand(sim, s);
  if (sim.passed((s.id * 7) % 28, dt)) {
    s.popHistory.push(s.members.length);
    if (s.popHistory.length > 240) s.popHistory.shift();
  }
  if (s.nomadic) maybeMove(sim, s);
  if (maybeMerge(sim, s)) return;
  drawToTown(sim, s, dt);
  maybeSplit(sim, s);
}

/** How much a place draws newcomers: markets, temples, schools and full stores. */
function attraction(sim: Sim, s: Settlement): number {
  if (s.nomadic || !s.knows[T.writing] || s.foodDays < 60) return 0;
  let pull = s.members.length / 100;
  if (hasBuilding(sim, s, BT.Market)) pull *= 1.5;
  if (hasBuilding(sim, s, BT.Temple)) pull *= 1.2;
  if (hasBuilding(sim, s, BT.School)) pull *= 1.2;
  return pull;
}

/** Villagers move to the nearest thriving town, which is how cities grow. */
function drawToTown(sim: Sim, s: Settlement, dt: number): void {
  if (s.nomadic || s.members.length < 40 || sim.day - s.founded < 3000) return;
  if (!sim.rng.chance(overDays(0.004, dt))) return;
  const world = sim.world;
  const region = world.region[world.at(s.x, s.y)];
  let town: Settlement | undefined;
  let best = attraction(sim, s) * 1.25;
  for (const o of sim.settlements.values()) {
    if (o === s || o.members.length <= s.members.length || o.members.length > splitLimit(o) - 12) continue;
    if (world.region[world.at(o.x, o.y)] !== region) continue;
    const pull = attraction(sim, o) / (1 + dist(s.x, s.y, o.x, o.y) / 120);
    if (pull > best) {
      best = pull;
      town = o;
    }
  }
  if (!town) return;
  const households = s.households.map((id) => sim.households.get(id)!).filter((h) => !h.members.includes(s.leaderId));
  if (!households.length) return;
  const h = sim.rng.pick(households);
  const home = sim.buildings.get(h.homeId);
  if (home) home.householdId = -1;
  h.homeId = -1;
  h.settlementId = town.id;
  remove(s.households, h.id);
  town.households.push(h.id);
  for (const pid of h.members) {
    const p = sim.people.get(pid)!;
    remove(s.members, pid);
    town.members.push(pid);
    p.settlementId = town.id;
    p.x = p.px = town.x;
    p.y = p.py = town.y;
    p.path = [];
    p.task = idleTask();
    if (sim.age(p) >= 4) remember(sim, p, `Moved with the family from ${s.name} to the town of ${town.name}.`, 'travel', 0.1);
  }
  if (town.members.length > town.peak) town.peak = town.members.length;
  assignHomes(sim, town);
}

function spoil(sim: Sim, s: Settlement, dt: number): void {
  const granary = hasBuilding(sim, s, BT.Granary);
  const cold = sim.season() === 'Winter';
  for (let g = 0; g < N_GOODS; g++) {
    let rate = GOODS[g].spoil;
    if (!rate || s.stores[g] <= 0) continue;
    if (g === G.Grain || g === G.Dried) {
      if (granary) rate *= 0.25;
      if (s.knows[T.pottery]) rate *= 0.7;
    } else if (GOODS[g].food && cold) rate *= 0.35;
    s.stores[g] *= Math.pow(1 - rate, dt);
    if (s.stores[g] < 0.01) s.stores[g] = 0;
  }
  // Beyond what can be kept dry and safe, stored food rots quickly.
  const room = s.members.length * (granary ? 420 : s.knows[T.pottery] ? 200 : 110);
  const held = s.stores[G.Grain] + s.stores[G.Dried];
  if (held <= room) return;
  const lost = (held - room) * (1 - Math.pow(0.98, dt));
  const grain = Math.min(lost, s.stores[G.Grain]);
  s.stores[G.Grain] -= grain;
  s.stores[G.Dried] = Math.max(0, s.stores[G.Dried] - (lost - grain));
}

function burnFuel(sim: Sim, s: Settlement, dt: number): void {
  const temp = airTemp(sim, sim.world.at(s.x, s.y), 120);
  const cooking = s.members.length * 0.02 * dt;
  const heating = temp < 7 ? s.households.length * 0.35 * Math.min(1.5, (7 - temp) / 8) * dt : 0;
  const need = cooking + heating;
  const burned = Math.min(s.stores[G.Wood], need);
  s.stores[G.Wood] -= burned;
  const coal = Math.min(s.stores[G.Coal], (need - burned) * 0.5);
  s.stores[G.Coal] -= coal;
  s.fuel = need > 0 ? Math.min(1, (burned + coal * 2) / need) : 1;
}

export function harvestYield(sim: Sim, s: Settlement, b: Building): number {
  const world = sim.world;
  let fert = 0;
  for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) fert += world.fert[world.idx(b.x + dx, b.y + dy)];
  fert /= 4;
  let moisture = clamp(sim.weather.moisture, 0.35, 1.15);
  if (s.knows[T.irrigation]) moisture = Math.max(0.85, moisture);
  let y = 520 * fert * (0.45 + 0.75 * clamp01(b.care)) * moisture;
  if (s.knows[T.irrigation]) y *= 1.25;
  if (s.knows[T.calendar]) y *= 1.1;
  if (s.knows[T.plow]) y *= 1.35;
  if (s.knows[T.rotation]) y *= 1.3;
  if (s.knows[T.watermill] && hasBuilding(sim, s, BT.Mill)) y *= 1.1;
  if (s.knows[T.fertilizer]) y *= 1.8;
  if (s.knows[T.steam]) y *= 1.2;
  return y;
}

function growFields(sim: Sim, s: Settlement, dt: number): void {
  const season = sim.season();
  let temp = 0;
  let measured = false;
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    if (b.type !== BT.Field || b.progress < 1) continue;
    if (!measured) {
      temp = airTemp(sim, sim.world.idx(b.x, b.y), 780);
      measured = true;
    }
    if (b.sown && !b.ripe) {
      if (season === 'Winter') {
        b.sown = false;
        b.growth = 0;
        b.care = 0;
        sim.dirty.add(sim.world.idx(b.x, b.y));
        continue;
      }
      const before = Math.floor(b.growth * 4);
      const warm = clamp01((temp - 4) / 12);
      let water = clamp(sim.weather.moisture, 0.35, 1.2);
      if (s.knows[T.irrigation]) water = Math.max(water, 0.9);
      b.growth += (dt / 100) * (0.35 + warm * 0.65) * water;
      b.care *= Math.pow(0.996, dt);
      if (b.growth >= 1) {
        b.growth = 1;
        b.ripe = true;
        b.yieldLeft = harvestYield(sim, s, b);
      }
      if (Math.floor(b.growth * 4) !== before) sim.dirty.add(sim.world.idx(b.x, b.y));
    } else if (b.ripe && season === 'Winter') {
      b.yieldLeft *= Math.pow(0.96, dt);
      if (b.yieldLeft < 20) finishHarvest(sim, s, b);
    }
  }
}

export function finishHarvest(sim: Sim, s: Settlement, b: Building): void {
  b.sown = false;
  b.ripe = false;
  b.growth = 0;
  b.care = 0;
  b.yieldLeft = 0;
  const drain = s.knows[T.fertilizer] ? 0.005 : s.knows[T.rotation] ? 0.012 : 0.04;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const i = sim.world.idx(b.x + dx, b.y + dy);
      sim.world.fert[i] = Math.max(sim.world.fertBase[i] * 0.45, sim.world.fert[i] - drain);
      sim.dirty.add(i);
    }
  }
}

function livestockDaily(sim: Sim, s: Settlement, dt: number): void {
  if (s.livestock <= 0) return;
  const rng = sim.rng;
  const pens = buildingsOf(sim, s, BT.Pen).length;
  const cap = 8 + pens * 16;
  const season = sim.season();
  let births = s.livestock * (season === 'Spring' ? 0.004 : 0.0008) * dt;
  births = Math.floor(births) + (rng.chance(births % 1) ? 1 : 0);
  s.livestock += births;
  s.stores[G.Dairy] += s.livestock * (season === 'Winter' ? 0.02 : 0.07) * dt;
  if (s.knows[T.weaving]) s.stores[G.Fiber] += s.livestock * 0.015 * dt;
  if (season === 'Winter' && s.stores[G.Grain] > 0) s.stores[G.Grain] = Math.max(0, s.stores[G.Grain] - s.livestock * 0.05 * dt);
  let cull = Math.max(0, s.livestock - cap);
  if (s.foodDays < 6 && s.livestock > 4) cull = Math.max(cull, Math.min(s.livestock - 4, Math.ceil(s.members.length * 0.1)));
  if (cull > 0) {
    s.livestock -= cull;
    s.stores[G.Meat] += cull * 20;
    s.stores[G.Hide] += cull;
  }
}

function settleDown(sim: Sim, s: Settlement): void {
  if (!s.nomadic) return;
  const fields = buildingsOf(sim, s, BT.Field).length;
  if (fields < 3 && !hasBuilding(sim, s, BT.Granary)) return;
  s.nomadic = false;
  sim.chronicle.add(sim.day, 'settlement', 2, `The people of ${s.name} put down roots. Their camp becomes a village.`, {
    x: s.x,
    y: s.y,
    settlementId: s.id,
  });
}

function leaderScore(sim: Sim, p: Person): number {
  const age = sim.age(p);
  let top = 0;
  for (let k = 0; k < p.skills.length; k++) top = Math.max(top, p.skills[k]);
  return (
    p.skills[SK.Lead] * 2 +
    clamp01((age - 18) / 28) * (age > 65 ? 0.7 : 1) +
    p.traits.extraversion * 0.6 +
    p.traits.conscientiousness * 0.5 +
    p.traits.agreeableness * 0.3 +
    Math.min(6, p.children.length) * 0.07 +
    top * 0.6
  );
}

function electLeader(sim: Sim, s: Settlement): void {
  let best: Person | undefined;
  let bestScore = -1;
  for (const id of s.members) {
    const p = sim.people.get(id)!;
    const age = sim.age(p);
    if (age < 19 || age > 72) continue;
    const score = leaderScore(sim, p);
    if (score > bestScore) {
      best = p;
      bestScore = score;
    }
  }
  const current = sim.people.get(s.leaderId);
  if (current && current.settlementId === s.id) {
    current.skills[SK.Lead] = clamp01(current.skills[SK.Lead] + 0.004);
    if (!best || best === current) return;
    if (bestScore < leaderScore(sim, current) * 1.3 || !sim.rng.chance(0.03)) return;
  }
  if (!best) return;
  const first = s.leaderId < 0 && sim.day - s.founded < 10;
  s.leaderId = best.id;
  const title = leaderTitle(sim, s, best.female);
  remember(sim, best, `Became ${title} of ${s.name}.`, 'society', 0.3);
  if (!first) {
    sim.chronicle.add(sim.day, 'rule', s.members.length >= 60 ? 1 : 0, `${best.name} becomes ${title} of ${s.name}.`, {
      x: best.x,
      y: best.y,
      personId: best.id,
      settlementId: s.id,
    });
  }
}

/* ---------- Construction ---------- */

export function bestDwelling(sim: Sim, s: Settlement): BuildingType {
  const n = s.members.length;
  if (s.nomadic && !s.knows[T.mudbrick]) return BT.Tent;
  if (s.knows[T.electricity] && n > 300 && s.stores[G.Metal] >= 14) return BT.Apartment;
  if (s.knows[T.engineering] && n > 150 && s.stores[G.Metal] >= 2) return BT.Townhouse;
  if (s.knows[T.masonry] && s.sites.stone.length) return BT.StoneHouse;
  if (s.knows[T.mudbrick] && s.sites.clay.length) return BT.House;
  return s.nomadic ? BT.Tent : BT.Hut;
}

function affordable(s: Settlement, type: BuildingType): boolean {
  return BUILDINGS[type].cost.every(([g, n]) => s.stores[g] >= n);
}

function want(s: Settlement, type: BuildingType): void {
  for (const [g, n] of BUILDINGS[type].cost) s.wanted[g] += n;
}

/** `full` holds the footprints that found no room in this planning pass, so they are not searched again. */
function startBuilding(sim: Sim, s: Settlement, type: BuildingType, full: Set<string>): Building | null {
  if (!affordable(s, type)) {
    want(s, type);
    return null;
  }
  const { w, h } = BUILDINGS[type];
  const footprint = type === BT.Field ? 'field' : `${w}x${h}`;
  if (full.has(footprint)) return null;
  const plot = findPlot(sim, s, type);
  if (!plot) {
    full.add(footprint);
    return null;
  }
  for (const [g, n] of BUILDINGS[type].cost) s.stores[g] -= n;
  return placeBuilding(sim, s, type, plot.x, plot.y, 0);
}

export function fieldsWanted(s: Settlement): number {
  let yieldBoost = 1;
  if (s.knows[T.irrigation]) yieldBoost *= 1.25;
  if (s.knows[T.plow]) yieldBoost *= 1.35;
  if (s.knows[T.rotation]) yieldBoost *= 1.3;
  if (s.knows[T.fertilizer]) yieldBoost *= 1.8;
  return Math.min(220, Math.ceil((s.members.length * 0.65) / yieldBoost));
}

function planBuildings(sim: Sim, s: Settlement): void {
  s.wanted.fill(0);
  const n = s.members.length;
  let open = 0;
  const counts = new Array(BUILDINGS.length).fill(0);
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    counts[b.type]++;
    if (b.progress < 1 && b.type !== BT.Field) open++;
  }
  const capacity = 1 + Math.floor(n / 45);
  const full = new Set<string>();

  if (s.knows[T.agriculture] && s.sites.forage.length && s.foodDays < 380) {
    const target = fieldsWanted(s);
    let add = Math.min(target - counts[BT.Field], 1 + Math.floor(n / 40));
    while (add-- > 0) if (!startBuilding(sim, s, BT.Field, full)) break;
  }

  const dwelling = bestDwelling(sim, s);
  let homeless = 0;
  let inferior: Building | undefined;
  for (const hid of s.households) {
    const home = sim.buildings.get(sim.households.get(hid)!.homeId);
    if (!home) homeless++;
    else if (home.type < dwelling && (!inferior || home.type < inferior.type)) inferior = home;
  }
  const under = lodgers(sim, s);
  let spare = 0;
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    if (!isDwelling(b.type)) continue;
    const free = homesIn(b.type) - (under.get(b.id)?.length ?? 0);
    // Families doubled up under one roof still want a house of their own.
    if (free < 0) homeless -= free;
    else spare += free;
  }
  let toBuild = homeless - spare;
  while (toBuild > 0 && open < capacity) {
    if (s.nomadic) {
      toBuild--;
      const plot = findPlot(sim, s, BT.Tent);
      if (plot) placeBuilding(sim, s, BT.Tent, plot.x, plot.y, 1);
      continue;
    }
    const built = startBuilding(sim, s, dwelling, full) ?? startBuilding(sim, s, BT.Hut, full);
    if (built) open++;
    toBuild -= built ? homesIn(built.type) : 1;
  }
  if (inferior && !s.nomadic && open < capacity && homeless === 0 && spare === 0 && sim.rng.chance(0.6)) {
    if (startBuilding(sim, s, dwelling, full)) open++;
  }

  const wants: [BuildingType, number][] = [
    [BT.Granary, counts[BT.Field] >= 4 ? 1 + Math.floor(n / 160) : 0],
    [BT.Well, s.nomadic ? 0 : 1 + Math.floor(n / 150)],
    [BT.Kiln, n > 20 && !s.nomadic ? 1 + Math.floor(n / 250) : 0],
    [BT.Pen, s.livestock > 0 ? 1 + Math.floor(Math.min(n * 0.3, s.livestock) / 16) : 0],
    [BT.Shrine, s.religionId >= 0 ? 1 : 0],
    [BT.Forge, !s.nomadic && n > 30 ? 1 + Math.floor(n / 300) : 0],
    [BT.Workshop, !s.nomadic && n > 50 ? 1 + Math.floor(n / 200) : 0],
    [BT.School, n > 80 ? 1 + Math.floor(n / 500) : 0],
    [BT.Market, n > 100 ? 1 : 0],
    [BT.Mill, !s.nomadic && s.sites.water.length ? 1 + Math.floor(n / 300) : 0],
    [BT.Temple, n > 140 && s.religionId >= 0 ? 1 : 0],
    [BT.Library, n > 200 ? 1 : 0],
    [BT.Hospital, n > 180 ? 1 : 0],
    [BT.Factory, n > 220 ? 1 + Math.floor(n / 600) : 0],
    [BT.Monument, n > 350 && s.knows[T.law] ? 1 : 0],
  ];
  for (const [type, target] of wants) {
    if (open >= capacity + 1) break;
    if (counts[type] >= target || !s.knows[BUILDINGS[type].tech]) continue;
    if (startBuilding(sim, s, type, full)) open++;
  }

  // Pens are useless without animals, so offer a first one to start herding.
  if (s.knows[T.husbandry] && !s.nomadic && counts[BT.Pen] === 0 && open < capacity + 1) startBuilding(sim, s, BT.Pen, full);

  // Move abandoned tents out of the way of a growing village.
  if (!s.nomadic && counts[BT.Tent] > 0) {
    for (const id of s.buildings.slice()) {
      const b = sim.buildings.get(id)!;
      if (b.type === BT.Tent && b.householdId < 0) removeBuilding(sim, b);
    }
  }
}

/* ---------- Labour ---------- */

/** The share of working time a community can spare for study. */
export function scholarShare(sim: Sim, s: Settlement): number {
  return 0.025 + (hasBuilding(sim, s, BT.School) ? 0.02 : 0) + (hasBuilding(sim, s, BT.Library) ? 0.035 : 0);
}

function computeDemand(sim: Sim, s: Settlement): void {
  const d = s.demand;
  d.fill(0);
  const n = s.members.length;
  const season = sim.season();
  const adults = Math.max(1, adultCount(sim, s));
  const target = s.nomadic ? 14 : season === 'Autumn' ? 220 : season === 'Winter' ? 120 : 100;
  const fill = s.foodDays / target;
  const urgency = clamp01(1 - fill);
  // With full stores there is little point fetching more, and time for other things.
  const appetite = clamp(1.7 - fill, 0.06, 1);
  const surplus = clamp01(fill - 0.8);
  const rich = s.sites.richness;
  const st = s.stores;

  d[A.Gather] = s.sites.forage.length ? (0.9 + 2.2 * urgency) * (0.35 + rich) * (season === 'Winter' ? 0.35 : 1) * appetite : 0;
  d[A.Hunt] = (0.65 + 1.2 * urgency) * clamp(s.sites.prey / 70, 0.08, 1.2) * Math.max(appetite, 0.25);
  d[A.Fish] = s.sites.fish.length ? (0.45 + 1.4 * urgency) * appetite : 0;

  let ripe = 0;
  let unsown = 0;
  let growing = 0;
  let unbuilt = 0;
  for (const id of s.buildings) {
    const b = sim.buildings.get(id)!;
    if (b.progress < 1) unbuilt++;
    else if (b.type === BT.Field) {
      if (b.ripe) ripe++;
      else if (b.sown) growing++;
      else unsown++;
    }
  }
  const sowing = season === 'Spring';
  const fields = ripe + unsown + growing;
  if (s.knows[T.agriculture] && fields) {
    if (ripe) d[A.Farm] = Math.min(7, 2.2 + (ripe / adults) * 10);
    else if (sowing && unsown) d[A.Farm] = Math.min(5, 1.4 + (unsown / adults) * 6) * Math.max(0.2, appetite);
    else if (growing) d[A.Farm] = 0.3 + Math.min(1.6, (growing / adults) * 2.2);
  }
  if (s.knows[T.husbandry]) {
    // One herder minds about ten animals; without any, a few try to catch some.
    d[A.Herd] = s.livestock > 0 ? 0.1 + Math.min(0.6, s.livestock / (adults * 2)) : 0.2;
  }

  const woodTarget = n * 2.5 + s.wanted[G.Wood] + (season === 'Autumn' ? n * 3 : 0);
  d[A.Chop] = s.sites.wood.length ? 0.1 + 1.6 * clamp01(1 - st[G.Wood] / Math.max(1, woodTarget)) : 0;

  const lack = (g: Good, base: number, list: number[]) => {
    const target = base + s.wanted[g];
    return list.length && target > 0 ? clamp01(1 - st[g] / target) : 0;
  };
  const mineNeed = Math.max(
    lack(G.Flint, adults * 0.4, s.sites.flint),
    lack(G.Stone, s.knows[T.masonry] ? n * 0.5 : s.sites.flint.length ? 0 : 6, s.sites.stone),
    lack(G.Clay, s.knows[T.pottery] ? n * 0.4 : 0, s.sites.clay),
    s.knows[T.copper] ? lack(G.Copper, 8, s.sites.copper) : 0,
    s.knows[T.bronze] ? lack(G.Tin, 3, s.sites.tin) : 0,
    s.knows[T.iron] ? lack(G.IronOre, 16, s.sites.iron) : 0,
    s.knows[T.steam] ? lack(G.Coal, n, s.sites.coal) : 0,
  );
  d[A.Mine] = 0.8 * mineNeed;
  d[A.Build] = unbuilt ? 1.2 + Math.min(1.5, unbuilt * 0.12) : 0;

  const tools = st[G.Tools] + st[G.MetalTools] * 2;
  d[A.Toolmaking] = tools < adults * 0.8 ? 0.4 + clamp01(1 - tools / adults) : 0.08;
  const cloth = st[G.Hide] >= 1.5 || (s.knows[T.weaving] && st[G.Fiber] >= 2);
  d[A.Tailor] = cloth && st[G.Clothing] < n * 0.9 ? (season === 'Autumn' || season === 'Winter' ? 1.3 : 0.7) : 0.03;
  d[A.Pottery] = s.knows[T.pottery] && st[G.Clay] > 2 && st[G.Pottery] < n * 0.5 ? 0.55 : 0;
  const ore = st[G.Copper] >= 1 || (s.knows[T.iron] && st[G.IronOre] >= 2) || st[G.Metal] >= 1;
  d[A.Smith] = s.knows[T.copper] && ore && st[G.MetalTools] < adults * 0.9 ? 0.9 : 0;
  d[A.Preserve] = s.knows[T.preserving] && st[G.Meat] + st[G.Fish] > n * 0.5 ? 1.3 : 0;
  d[A.Cook] = 0.14;
  d[A.Herbs] = s.knows[T.herbs] && st[G.Herbs] < n * 0.2 ? 0.3 : 0;
  let sick = 0;
  for (const id of s.members) {
    const p = sim.people.get(id)!;
    if (p.disease >= 0 || p.injury > 0.2) sick++;
  }
  d[A.Heal] = s.knows[T.herbs] && sick ? Math.min(1.6, (sick / adults) * 8) : 0;
  d[A.Teach] = 0.06 + 0.12 * clamp01((n - adults) / adults);
  d[A.Study] = s.knows[T.writing] ? 0.07 + 0.06 * surplus + (scholarShare(sim, s) - 0.025) : 0;
  d[A.Experiment] = 0.06 + 0.08 * surplus;
  d[A.Explore] = s.nomadic ? 0.12 : 0.05;
  d[A.Worship] = s.religionId >= 0 ? 0.07 + 0.05 * surplus : 0;
  d[A.Story] = 0.05 + 0.08 * surplus;
}

/* ---------- Moving, splitting, merging ---------- */

function spacedFromOthers(sim: Sim, x: number, y: number, self: Settlement, min: number): boolean {
  for (const o of sim.settlements.values()) {
    if (o !== self && dist(o.x, o.y, x, y) < min) return false;
  }
  return true;
}

function scout(sim: Sim, s: Settlement, near: number, far: number, spacing: number): { x: number; y: number; score: number } | null {
  const world = sim.world;
  const region = world.region[world.at(s.x, s.y)];
  let best: { x: number; y: number; score: number } | null = null;
  for (let k = 0; k < 70; k++) {
    const a = sim.rng.next() * Math.PI * 2;
    const r = sim.rng.range(near, far);
    const x = Math.round(s.x + Math.cos(a) * r);
    const y = Math.round(s.y + Math.sin(a) * r);
    if (x < 6 || y < 6 || x >= world.w - 6 || y >= world.h - 6) continue;
    if (world.region[world.idx(x, y)] !== region || world.building[world.idx(x, y)] >= 0) continue;
    if (!spacedFromOthers(sim, x, y, s, spacing)) continue;
    let { score } = siteScore(sim, x, y);
    // Prefer ground that has not been picked clean.
    let fill = 0;
    for (let j = 0; j < 12; j++) {
      const i = world.at(x + sim.rng.range(-10, 10), y + sim.rng.range(-10, 10));
      fill += world.forageMax[i] > 0 ? world.forage[i] / world.forageMax[i] : 0;
    }
    score *= 0.5 + fill / 12;
    if (score > 0 && (!best || score > best.score)) best = { x, y, score };
  }
  return best;
}

function maybeMove(sim: Sim, s: Settlement): void {
  if (sim.day - s.lastMove < 50) return;
  if (s.sites.richness > 0.42 && s.foodDays > 3) return;
  if (s.buildings.some((id) => sim.buildings.get(id)!.type === BT.Field)) return;
  const spot = scout(sim, s, 14, 45, 18);
  if (!spot) return;
  for (const id of s.buildings.slice()) {
    const b = sim.buildings.get(id)!;
    if (b.type === BT.Tent || b.type === BT.Fire) removeBuilding(sim, b);
  }
  s.x = spot.x;
  s.y = spot.y;
  s.lastMove = sim.day;
  planCamp(sim, s);
  assignHomes(sim, s);
  refreshSites(sim, s);
  sim.chronicle.add(sim.day, 'settlement', 0, `The ${s.name} band strikes camp and walks to fresher ground.`, {
    x: s.x,
    y: s.y,
    settlementId: s.id,
  });
  for (const id of s.members) {
    const p = sim.people.get(id)!;
    if (sim.age(p) >= 4 && sim.rng.chance(0.3)) remember(sim, p, 'Walked with everyone to a new camp.', 'travel');
  }
}

export function splitLimit(s: Settlement): number {
  if (s.knows[T.electricity]) return 1600;
  if (s.knows[T.engineering]) return 750;
  if (s.knows[T.law]) return 480;
  if (s.knows[T.writing]) return 320;
  // Roomy enough that a farming village can grow into the first town.
  if (!s.nomadic) return 210;
  return 68;
}

function maybeSplit(sim: Sim, s: Settlement): void {
  const n = s.members.length;
  if (n <= splitLimit(s) || sim.day - s.lastFission < 500) return;
  if (sim.settlements.size >= 60) return;
  const spot = scout(sim, s, 26, 80, 22);
  if (!spot) return;
  s.lastFission = sim.day;
  const parent = sim.cultures[s.cultureId];
  let cultureId = s.cultureId;
  if (sim.rng.chance(0.55) && sim.cultures.length < 200) {
    const child = driftCulture(sim.rng, parent, sim.cultures.length);
    sim.cultures.push(child);
    cultureId = child.id;
  }
  const next = foundSettlement(sim, spot.x, spot.y, cultureId);
  next.nomadic = s.nomadic;
  next.religionId = s.religionId;
  next.archive.set(s.archive);
  next.knows.set(s.knows);

  const leader = sim.people.get(s.leaderId);
  const households = s.households
    .filter((hid) => hid !== leader?.householdId)
    .map((hid) => sim.households.get(hid)!)
    .sort(() => sim.rng.next() - 0.5);
  const target = Math.floor(n * sim.rng.range(0.3, 0.45));
  let moved = 0;
  const migrants: Person[] = [];
  for (const h of households) {
    if (moved >= target) break;
    remove(s.households, h.id);
    next.households.push(h.id);
    h.settlementId = next.id;
    const home = sim.buildings.get(h.homeId);
    if (home) home.householdId = -1;
    h.homeId = -1;
    for (const pid of h.members) {
      const p = sim.people.get(pid)!;
      remove(s.members, pid);
      if (s.leaderId === pid) s.leaderId = -1;
      next.members.push(pid);
      p.settlementId = next.id;
      migrants.push(p);
      moved++;
    }
  }
  if (!moved) {
    sim.settlements.delete(next.id);
    return;
  }
  next.peak = moved;
  const share = moved / n;
  for (let g = 0; g < N_GOODS; g++) {
    const amount = s.stores[g] * share;
    s.stores[g] -= amount;
    next.stores[g] = amount;
  }
  const herd = Math.floor(s.livestock * share);
  s.livestock -= herd;
  next.livestock = herd;
  s.relations.set(next.id, 0.5);
  next.relations.set(s.id, 0.5);
  refreshSites(sim, next);
  planCamp(sim, next);
  assignHomes(sim, next);
  electLeader(sim, next);
  for (const p of migrants) {
    if (sim.age(p) >= 3) remember(sim, p, `Left ${s.name} to help found ${next.name}.`, 'travel', 0.1);
  }
  const chief = sim.people.get(next.leaderId);
  sim.chronicle.add(
    sim.day,
    'settlement',
    2,
    `${chief ? `${chief.name} leads` : 'A group of families lead'} ${moved} people out of crowded ${s.name} to found ${next.name}.`,
    { x: next.x, y: next.y, settlementId: next.id },
  );
}

function maybeMerge(sim: Sim, s: Settlement): boolean {
  if (s.members.length > 7 || sim.day - s.founded < 90) return false;
  if (!sim.rng.chance(overDays(0.05, 1))) return false;
  const world = sim.world;
  const region = world.region[world.at(s.x, s.y)];
  let host: Settlement | undefined;
  let best = 140;
  for (const o of sim.settlements.values()) {
    if (o === s || o.members.length <= 7 || world.region[world.at(o.x, o.y)] !== region) continue;
    const d = dist(s.x, s.y, o.x, o.y);
    if (d < best) {
      best = d;
      host = o;
    }
  }
  if (!host) return false;
  const count = s.members.length;
  for (const hid of s.households.slice()) {
    const h = sim.households.get(hid)!;
    const home = sim.buildings.get(h.homeId);
    if (home) home.householdId = -1;
    h.homeId = -1;
    h.settlementId = host.id;
    host.households.push(hid);
  }
  s.households = [];
  for (const pid of s.members) {
    const p = sim.people.get(pid)!;
    p.settlementId = host.id;
    host.members.push(pid);
    remember(sim, p, `With ${s.name} all but empty, went to live in ${host.name}.`, 'travel', -0.2);
  }
  s.members = [];
  for (let g = 0; g < N_GOODS; g++) host.stores[g] += s.stores[g];
  host.livestock += s.livestock;
  for (let t = 0; t < s.archive.length; t++) host.archive[t] |= s.archive[t];
  sim.chronicle.add(sim.day, 'settlement', 1, `The last ${count} people of ${s.name} join ${host.name}.`, {
    x: host.x,
    y: host.y,
    settlementId: host.id,
  });
  abandon(sim, s);
  return true;
}

export function abandon(sim: Sim, s: Settlement): void {
  for (const id of s.buildings.slice()) removeBuilding(sim, sim.buildings.get(id)!);
  for (const pid of s.members) {
    const p = sim.people.get(pid);
    if (p) leaveHousehold(sim, p);
  }
  if (s.peak >= 20 && !s.members.length) {
    sim.chronicle.add(sim.day, 'settlement', 1, `${s.name} stands empty. Grass grows where its fires burned.`, { x: s.x, y: s.y });
  }
  sim.settlements.delete(s.id);
  for (const o of sim.settlements.values()) {
    o.relations.delete(s.id);
    if (o.overlordId === s.id) o.overlordId = -1;
  }
}
