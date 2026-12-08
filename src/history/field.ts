/**
 * The Field: people per cell. What a cell can feed depends on its land and on what its province
 * knows; people multiply up to that, move to emptier neighbours, and take up farming where a
 * farming neighbour shows them how. This is the only authority on how many people there are.
 */
import { Biome } from '../shared/earth.ts';
import { SITES } from './geo.ts';
import { pow } from './math.ts';
import { CROP_YIELD, DRAFT_BEASTS, HERD_BEASTS, T, TECHS } from './techs.ts';
import type { World } from './world.ts';

/** People a square kilometre of perfect land feeds with the first crops and a digging stick. */
const BASE_DENSITY = 1.55;
/** What canals add to a field beside a minor, a major and a great river. */
const WATERED = [1, 1.5, 2.2, 3];
/** How fast people die back when there are more than the land feeds, a year per unit of excess. */
const DIE_BACK = 0.05;
/** Extra yearly growth of people with empty land all around them. */
const ROOM = 0.015;
const CAMEL = 1 << 4;

const SALT_FRONT = 11;

/** How much more a field yields with everything the province can use, against the first farms. */
export function farmMultiplier(w: World, p: number): number {
  let m = 1;
  // Where the fevers are at their worst, plough animals die and the farmers themselves are often too ill to work.
  const sickly = w.geo.pDisease[p];
  const draft = (w.beasts[p] & DRAFT_BEASTS) !== 0 && sickly < 0.55;
  if (w.uses(p, T.pottery)) m *= 1.06;
  if (w.uses(p, T.herding) && w.beasts[p]) m *= 1.12;
  if (w.uses(p, T.irrigation)) m *= 1.1;
  if (w.uses(p, T.plough) && draft) m *= 1.5;
  if (w.uses(p, T.wheel)) m *= 1.03;
  if (w.uses(p, T.bronze)) m *= 1.08;
  if (w.uses(p, T.iron)) m *= 1.45;
  if (w.uses(p, T.writing)) m *= 1.05;
  if (w.uses(p, T.coinage)) m *= 1.05;
  if (w.uses(p, T.roads)) m *= 1.05;
  if (w.uses(p, T.watermill)) m *= 1.1;
  if (w.uses(p, T.paper)) m *= 1.05;
  if (w.uses(p, T.compass)) m *= 1.05;
  if (w.uses(p, T.printing)) m *= 1.3;
  if (w.uses(p, T['ocean-navigation'])) m *= 1.2;
  if (w.uses(p, T.banking)) m *= 1.2;
  if (w.uses(p, T.science)) m *= 1.5;
  if (w.uses(p, T.steam)) m *= 1.15;
  if (w.uses(p, T.factories)) m *= 1.1;
  if (w.uses(p, T.railways)) m *= 1.3;
  if (w.uses(p, T.telegraph)) m *= 1.03;
  if (w.uses(p, T.electricity)) m *= 1.1;
  if (w.uses(p, T.oil)) m *= 1.05;
  if (w.uses(p, T.fertiliser)) m *= 2;
  if (w.uses(p, T.automobile)) m *= 1.3;
  if (w.uses(p, T.computing)) m *= 1.25;
  return m * (1 + w.intens[p]) * (1 - 0.6 * sickly);
}

/** Works out again what every cell of a province can feed. */
export function recomputeCapacity(w: World, p: number): void {
  const geo = w.geo;
  const farms = w.uses(p, T.farming);
  const crops = w.crops[p];
  const mult = farms ? farmMultiplier(w, p) * BASE_DENSITY : 0;
  const irrigated = w.uses(p, T.irrigation);
  // Taking a second crop off the same field in a year is the work of long-settled, practised farmers.
  const twice = Math.min(1, w.intens[p] / 1.5);
  let herding = 0;
  if (w.uses(p, T.herding) && w.beasts[p] & HERD_BEASTS) {
    herding = 1;
    if (w.uses(p, T.riding)) herding *= 1.5;
    if (w.uses(p, T.iron)) herding *= 1.15;
    if (w.beasts[p] & CAMEL && geo.pBiome[p] === Biome.Desert) herding *= 5;
    if (w.uses(p, T.fertiliser)) herding *= 2;
  }
  let pending = false;
  let started = false;
  let best = -1;
  for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
    const l = geo.provCells[i];
    let crop = 0;
    if (mult > 0) {
      const base = l * 8;
      for (let k = 0; k < 8; k++) {
        if (!(crops & (1 << k))) continue;
        const v = geo.cropSuit[base + k] * CROP_YIELD[k];
        if (v > crop) crop = v;
      }
    }
    const canal = irrigated && geo.river[l] > 0;
    const fields = geo.area[l] * geo.fert[l] * (crop / 255) * mult * (canal ? WATERED[geo.river[l]] * (geo.season[l] + twice * geo.secondWet[l]) : geo.season[l] + twice * geo.second[l]);
    const full = Math.max(fields, geo.herd[l] * herding);
    w.farmK[l] = full;
    const a = w.farm[l] / 255;
    const wild = geo.forage[l];
    w.K[l] = wild * (1 - a) + a * Math.max(full, wild);
    if (w.farm[l] > 0) started = true;
    if (full > 2 * wild + 1) {
      if (w.farm[l] < 255) pending = true;
      if (best < 0 || full > w.farmK[best]) best = l;
    }
  }
  // A province that has heard of farming but has nobody next door to copy clears its first
  // field at the best spot, in its own time (see `spreadFarming`).
  w.bestCell[p] = !started && (farms || herding > 0) ? best : -1;
  // Nothing left to do only where people already farm and every field worth clearing is cleared.
  w.frontDone[p] = pending || !(farms || herding > 0) ? 0 : 1;
  w.dirty[p] = 0;
}

/** Clears the first field of a province that knows how to farm and has somewhere worth farming. */
export function seedField(w: World, p: number): void {
  const best = w.bestCell[p];
  if (best < 0) return;
  w.farm[best] = 24;
  w.bestCell[p] = -1;
  if (w.farmSince[p] > 1e8) w.farmSince[p] = w.s.year;
}

/** Births, deaths and the sum per province, in one pass over the cells. */
export function grow(w: World, dt: number): void {
  const { geo, pop, K, crowd } = w;
  const worldCrowd = Math.min(1.5, w.s.worldPop / Math.max(1, w.s.worldK));
  let total = 0;
  let totalK = 0;
  for (let p = 0; p < geo.P; p++) {
    const kmul = w.kmul[p];
    const n = w.growth[p];
    const integ = w.integ[p];
    let sum = 0;
    let sumK = 0;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const l = geo.provCells[i];
      const k = K[l] * kmul;
      sumK += k;
      let people = pop[l];
      if (people <= 0) {
        crowd[l] = 0;
        continue;
      }
      const c = people / k;
      // Where food is traded, a full cell is fed by emptier ones elsewhere.
      const ce = c + integ * (worldCrowd - c);
      let g: number;
      // With land to spare, families are large and their children live: an open frontier fills
      // several times faster than settled country grows.
      if (n > 0) g = ce < 1 ? n * (1 - ce * ce * ce) + ROOM * (1 - ce) * (1 - ce) : -DIE_BACK * (ce - 1);
      else g = ce > 1 ? n - DIE_BACK * (ce - 1) : n;
      if (g < -0.2) g = -0.2;
      const step = g * dt;
      people += people * (step < -0.6 ? -0.6 : step);
      if (people < 0.02) people = 0;
      pop[l] = people;
      crowd[l] = people / k;
      sum += people;
    }
    w.pPop[p] = sum;
    w.pK[p] = sumK;
    total += sum;
    totalK += sumK;
  }
  w.s.worldPop = total;
  w.s.worldK = totalK;
}

/**
 * People drift from fuller cells to emptier ones. Each step looks one way only, and every pair
 * of neighbours is settled from the numbers at the start of the step, so the order the cells
 * are visited in cannot matter.
 */
export function migrate(w: World, dt: number, turn: number): void {
  const { geo, pop, K, crowd } = w;
  const d = turn & 7;
  const rate = 0.01 * 8 * dt;
  const near = geo.near;
  const prov = geo.prov;
  const kmul = w.kmul;
  for (let l = 0; l < geo.n; l++) {
    const m = near[l * 8 + d];
    if (m < 0) continue;
    const diff = crowd[l] - crowd[m];
    if (diff === 0) continue;
    const from = diff > 0 ? l : m;
    const to = diff > 0 ? m : l;
    const gap = diff > 0 ? diff : -diff;
    let share = rate * (gap > 1.5 ? 1.5 : gap);
    if (share > 0.25) share = 0.25;
    const moved = share * crowd[from] * K[from] * kmul[prov[from]];
    if (moved < 0.01) continue;
    pop[from] -= moved;
    pop[to] += moved;
  }
  // A cell can lose to one neighbour and gain from another; rounding can leave dust below zero.
  for (let l = 0; l < geo.n; l++) if (pop[l] < 0) pop[l] = 0;
}

/** Farming and herding spread cell by cell from those who already do it, a few hundred metres a year at first. */
export function spreadFarming(w: World, dt: number): void {
  const { geo, farm } = w;
  if (pace.length !== geo.P) pace = new Uint8Array(geo.P);
  // Chance that a cell beside a field is first cleared, for each pace of clearing.
  for (let k = 1; k < startChance.length; k++) startChance[k] = 1 - pow(0.5, (dt * k) / 80);
  const year = w.s.year;
  for (let p = 0; p < geo.P; p++) pace[p] = clearing(w, p);
  for (let p = 0; p < geo.P; p++) {
    if (w.frontDone[p]) continue;
    const ripen = Math.max(1, Math.round((255 * dt * Math.min(4, pace[p])) / 50));
    const produces = w.uses(p, T.farming) || w.uses(p, T.herding);
    if (!produces) {
      // Only worth looking if somebody next door farms.
      let near = false;
      let from = -1;
      for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
        const q = geo.edgeTo[e];
        if (!w.has(q, T.farming)) continue;
        const kind = geo.edgeKind[e];
        const since = w.farmSince[q];
        if (kind < 2 && since < 1e8) near = true;
        // Farmers also leapfrog: a few families move a valley on, upriver or along the coast,
        // once their own village is a couple of generations old.
        if (from >= 0 || w.pPop[p] < 20 || w.edgeDays[e] > 1e8 || year - since < HOP_AFTER) continue;
        const hop = (kind === 1 ? 1 / 300 : 1 / 600) * pace[q];
        if (w.roll(SALT_FRONT + 3, p, q) < dt * hop * (fitsProvince(w, p, q) ? 1 : 0.1)) from = q;
      }
      if (from >= 0) {
        adopt(w, p, from);
        seedField(w, p);
        continue;
      }
      if (!near) continue;
    } else if (w.bestCell[p] >= 0 && w.roll(SALT_FRONT + 4, p) < (dt * pace[p]) / 120) seedField(w, p);
    let changed = false;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const l = geo.provCells[i];
      const a = farm[l];
      if (a === 255) continue;
      if (a > 0) {
        const next = a + ripen > 255 ? 255 : a + ripen;
        farm[l] = next;
        const wild = geo.forage[l];
        const f = next / 255;
        w.K[l] = wild * (1 - f) + f * Math.max(w.farmK[l], wild);
        continue;
      }
      if (w.pop[l] <= 0) continue;
      const mine = w.uses(p, T.farming) || w.uses(p, T.herding);
      if (mine && w.farmK[l] <= 2 * geo.forage[l] + 1) continue;
      let teacher = -1;
      for (let d = 0; d < 8; d++) {
        const m = geo.near[l * 8 + d];
        if (m >= 0 && farm[m] >= 128) {
          teacher = m;
          break;
        }
      }
      // The land is cleared at the pace of whoever is clearing it: the farmers next door.
      if (teacher < 0 || w.roll(SALT_FRONT, l) >= startChance[pace[geo.prov[teacher]]]) continue;
      if (!mine) {
        if (!arrive(w, p, geo.prov[teacher], l)) continue;
        changed = true;
        if (w.farmK[l] <= 2 * geo.forage[l] + 1) continue;
      }
      farm[l] = 16;
      w.bestCell[p] = -1;
      if (w.farmSince[p] > 1e8) w.farmSince[p] = w.s.year;
    }
    if (changed) recomputeCapacity(w, p);
  }
}

/**
 * How fast the farmers of a province clear new land, against farmers with stone axes: iron
 * doubles it, and a settler frontier with steam and rails behind it moves many times faster.
 */
function clearing(w: World, p: number): number {
  return 1 + (w.uses(p, T.iron) ? 1 : 0) + (w.uses(p, T.printing) ? 2 : 0) + (w.uses(p, T.steam) ? 4 : 0) + (w.uses(p, T.railways) ? 8 : 0);
}

const startChance = new Float64Array(17);
let pace = new Uint8Array(0);

/** Farmers cross into a province that did not farm, bringing crops, animals and sometimes themselves. */
function arrive(w: World, p: number, from: number, cell: number): boolean {
  const geo = w.geo;
  // Only where something they grow or herd will do well here.
  let fits = false;
  for (let k = 0; k < 8; k++) if (w.crops[from] & (1 << k) && geo.cropSuit[cell * 8 + k] >= 70) fits = true;
  const herders = w.uses(from, T.herding) && (w.beasts[from] & HERD_BEASTS) !== 0;
  if (!fits && !(herders && geo.herd[cell] > 2 * geo.forage[cell] + 1)) return false;
  adopt(w, p, from);
  return true;
}

/** Years a village stands before its children found the next one a province away. */
const HOP_AFTER = 200;

/** Whether anything the farmers of one province grow or herd would do well in another. */
function fitsProvince(w: World, p: number, from: number): boolean {
  const geo = w.geo;
  if (w.crops[from] & geo.pCropOk[p]) return true;
  const site = geo.sites[p * SITES];
  return w.uses(from, T.herding) && (w.beasts[from] & HERD_BEASTS) !== 0 && geo.herd[site] > 2 * geo.forage[site] + 1;
}

/** A province takes up farming from another: the knowledge, the crops, the animals. */
function adopt(w: World, p: number, from: number): void {
  const geo = w.geo;
  if (w.has(from, T.farming)) w.learn(p, T.farming);
  w.crops[p] |= w.crops[from];
  if (w.has(from, T.herding)) {
    w.learn(p, T.herding);
    w.beasts[p] |= w.beasts[from];
  }
  refreshUse(w, p);
  recomputeCapacity(w, p);
  // Demic spread: where the newcomers far outnumber the foragers, their speech wins.
  const density = w.pPop[p] / geo.pArea[p];
  const theirs = w.pPop[from] / geo.pArea[from];
  if (w.culture[from] && w.culture[p] !== w.culture[from] && theirs > 6 * density && w.fixed(SALT_FRONT + 1, p) < 0.55) {
    w.culture2[p] = w.culture[p];
    w.cshare[p] = 0.3;
    w.culture[p] = w.culture[from];
    if (w.faith[from] && w.fixed(SALT_FRONT + 2, p) < 0.5) w.faith[p] = w.faith[from];
  }
}

/** Which of the known techniques a province can actually put to use. */
export function refreshUse(w: World, p: number): void {
  const geo = w.geo;
  let lo = w.techLo[p];
  let hi = w.techHi[p];
  for (let t = 0; t < CONDITIONS.length; t++) {
    const c = CONDITIONS[t];
    if (!c) continue;
    const known = t < 32 ? (lo >>> t) & 1 : (hi >>> (t - 32)) & 1;
    if (!known) continue;
    const ok = (!c.beasts || (w.beasts[p] & c.beasts) !== 0) && (!c.ores || (w.ores[p] & c.ores) !== 0) && (c.water === 0 || (c.water === 1 ? geo.pCoast[p] === 1 || geo.pRiver[p] >= 2 : geo.pRiver[p] >= 1));
    if (ok) continue;
    if (t < 32) lo &= ~(1 << t);
    else hi &= ~(1 << (t - 32));
  }
  w.useLo[p] = lo >>> 0;
  w.useHi[p] = hi >>> 0;
}

const CONDITIONS = TECHS.map((tech) => (tech.beasts || tech.ores || tech.water ? { beasts: tech.beasts, ores: tech.ores, water: tech.water } : null));

/** Whether a province meets what a technique needs to be of use (animals, ores, water). */
export function canUse(w: World, p: number, tech: number): boolean {
  const c = CONDITIONS[tech];
  if (!c) return true;
  const geo = w.geo;
  return (!c.beasts || (w.beasts[p] & c.beasts) !== 0) && (!c.ores || (w.ores[p] & c.ores) !== 0) && (c.water === 0 || (c.water === 1 ? geo.pCoast[p] === 1 || geo.pRiver[p] >= 2 : geo.pRiver[p] >= 1));
}
