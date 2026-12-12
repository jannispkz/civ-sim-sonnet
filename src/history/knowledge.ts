/**
 * What people know. Farming is invented where wild crops grow, animals are tamed where they
 * run wild, and each technique is worked out somewhere that has what it builds on and enough
 * minds in touch with each other. Then everything travels along contact, link by link.
 */
import { GREATNESS } from '../shared/acts.ts';
import { BEASTS, CROPS } from '../shared/earth.ts';
import { personName } from '../shared/names.ts';
import { TODAY } from '../shared/time.ts';
import { canUse, cropsFor, overWater, recomputeCapacity, refreshUse, sameSky, seedField, wanting } from './field.ts';
import { EdgeKind, SITES } from './geo.ts';
import { clamp, exp, ln, pow, ramp } from './math.ts';
import { addNotable } from './people.ts';
import { modern } from './future.ts';
import { CROP_WAIT, FUTURE_TECH, NEED_HI, NEED_LO, T, TECHS, TECH_COUNT } from './techs.ts';
import { eased, shut, stretch, thinking, unsteered, wildBirths } from './wild.ts';
import type { World } from './world.ts';

const SALT_FARM = 21;
const SALT_TAME = 22;
const SALT_INVENT = 23;
const SALT_WHERE = 24;
const SALT_SPREAD = 25;
const SALT_CROP = 26;
const SALT_BEAST = 27;
const SALT_TAUGHT = 28;
const SALT_LOCAL_CROP = 29;
const SALT_PACE = 30;

/**
 * World population the keeper steers births towards: year, millions. Real figures, but for 1900 and
 * from 2000 on: growing wealth carries a world past what it is steered to, so those are set lower.
 */
const POPULATION: [number, number][] = [
  [-10000, 4.5],
  [-8000, 6],
  [-6000, 9],
  [-5000, 12],
  [-4000, 17],
  [-3000, 27],
  [-2000, 48],
  [-1000, 90],
  [-500, 140],
  [1, 230],
  [500, 245],
  [1000, 300],
  [1300, 390],
  [1500, 470],
  [1600, 580],
  [1700, 750],
  [1800, 1150],
  [1850, 1260],
  [1900, 1560],
  [1950, 2530],
  [1975, 4070],
  [2000, 5300],
  [2027, 6600],
  [2100, 10400],
];

export function referencePopulation(year: number): number {
  if (year <= POPULATION[0][0]) return POPULATION[0][1] * 1e6;
  for (let i = 1; i < POPULATION.length; i++) {
    const [y1, p1] = POPULATION[i];
    if (year <= y1) {
      const [y0, p0] = POPULATION[i - 1];
      return exp(ln(p0) + ((ln(p1) - ln(p0)) * (year - y0)) / (y1 - y0)) * 1e6;
    }
  }
  return POPULATION[POPULATION.length - 1][1] * 1e6;
}

/**
 * The pace keeper: one global pair of multipliers between a half and two, on invention and on
 * births, that pull the calendar towards the real one. It never looks at a place. The half for
 * invention is set in `invent`, from how late the ideas now in the air are running.
 *
 * A world the user has harmed is steered towards the same curve less the share of humanity the
 * harm took (`share`, see `reckon`), so the dead are not made good by large families elsewhere.
 */
export function keepPace(w: World): void {
  const s = w.s;
  if (unsteered(w)) {
    const freed = s.wild!.freed;
    // Freed after today, the keeper had long let go of births: they stay as they were.
    s.keeper.births = !freed ? wildBirths(w) : freed.capacity !== undefined ? 1 : eased(w, freed.births, wildBirths(w));
    return;
  }
  if (!(s.worldPop > 0) || s.future) return;
  const reference = referencePopulation(s.year);
  const k = s.keeper;
  const harm = k.harm;
  if (harm) {
    // While the harm goes on, whatever it takes comes off the share too, and births stay as they were.
    if (s.year < harm.until) k.share = Math.min(harm.share, s.worldPop / (reference * harm.pace));
    else delete k.harm;
  }
  k.births = clamp(pow((reference * (k.share ?? 1)) / s.worldPop, 1.5), 0.5, 2);
}

/**
 * Takes an act's harm into the pace keeper's reckoning, so that what it did stays done. `before`
 * and `after` are the people alive on either side of it; `years` is how long it goes on killing,
 * 0 if all its dying is already done.
 */
export function reckon(w: World, before: number, after: number, years: number): void {
  const s = w.s;
  if (unsteered(w) || s.future || !(before > 0)) return;
  const k = s.keeper;
  const was = k.share ?? 1;
  const share = (was * after) / before;
  const until = Math.max(k.harm?.until ?? 0, years > 0 ? s.year + years : -Infinity);
  if (share < 1) k.share = share;
  if (until > s.year) k.harm = { until, pace: before / (referencePopulation(s.year) * was), share };
}

/** Minds at work in a province: townsfolk above all, more so where people read. */
function minds(w: World, p: number): number {
  const pol = w.polity(w.owner[p]);
  const patron = pol ? 0.7 + 0.8 * pol.curiosity : 1;
  return (w.urb[p] * w.pPop[p] + 0.03 * w.pPop[p]) * (1 + 4 * w.literacy[p]) * patron;
}

export function discover(w: World, dt: number): void {
  inventFarming(w, dt);
  tame(w, dt);
  invent(w, dt);
}

function inventFarming(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  // Count the wild stands of each crop on each landmass, so that a crop is as likely to be
  // tamed in a small homeland as in a wide one.
  if (!cropCounts.has(geo)) {
    const counts = new Float32Array(8 * 1024);
    for (let p = 0; p < geo.P; p++) for (let k = 0; k < 8; k++) if (geo.pWildCrops[p] & (1 << k)) counts[k * 1024 + geo.pLandmass[p]]++;
    cropCounts.set(geo, counts);
  }
  const counts = cropCounts.get(geo)!;
  gatherAdd.fill(0);
  for (let p = 0; p < geo.P; p++) {
    const wild = geo.pWildCrops[p];
    if (!wild || w.pPop[p] < 40) continue;
    if (w.has(p, T.farming)) {
      // People who already farm tame the local plants much sooner than foragers would.
      const untamed = wild & ~w.crops[p];
      if (!untamed) continue;
      for (let k = 0; k < 8; k++) {
        if (!(untamed & (1 << k)) || w.roll(SALT_LOCAL_CROP, p, k) >= (dt * 6) / counts[k * 1024 + geo.pLandmass[p]] / CROP_WAIT[k]) continue;
        w.crops[p] |= 1 << k;
        w.dirty[p] = 1;
        const key = `crop${k}`;
        if (s.firsts[key] === undefined) {
          s.firsts[key] = s.year;
          w.log('farming', 1, `Farmers${w.whereabouts(p) || ` around ${w.placeName(p)}`} add a plant of their own country to their fields: ${CROPS[k]}.`, w.cellOfProvince(p));
        }
      }
      continue;
    }
    // Taming is slow selection, not one idea: the longer a plant has been gathered on a landmass,
    // the nearer it is to a crop. The chance therefore rises with the years of gathering, which
    // makes every homeland start within some centuries of its time and none wait for ever.
    let ease = 0;
    for (let k = 0; k < 8; k++) {
      if (!(wild & (1 << k))) continue;
      const at = k * 1024 + geo.pLandmass[p];
      const ripe = w.gathered[at] / CROP_WAIT[k];
      ease += (3 * ripe * ripe) / CROP_WAIT[k] / counts[at];
      gatherAdd[at] += dt / counts[at];
    }
    // Settled foragers on rich land are the ones who start planting.
    const settled = clamp(w.pPop[p] / geo.pArea[p] / 0.12, 0.3, 1.5);
    const hazard = dt * s.keeper.invention * ease * settled;
    if (w.roll(SALT_FARM, p) >= hazard) continue;
    // An origin is independent if nobody within reach already farms.
    let heard = false;
    for (const o of s.origins) if (w.km(o, p) < 1500) heard = true;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (w.farmSince[geo.edgeTo[e]] < 1e8) heard = true;
    w.learn(p, T.farming);
    w.crops[p] |= wild;
    refreshUse(w, p);
    recomputeCapacity(w, p);
    seedField(w, p);
    const first = s.techFirst[T.farming] === null;
    if (first) s.techFirst[T.farming] = s.year;
    if (heard) continue;
    s.origins.push(p);
    const crop = CROPS.filter((_, k) => wild & (1 << k)).join(' and ');
    const people = w.s.cultures[w.culture[p] - 1]?.name ?? 'Foragers';
    w.log('farming', first ? 3 : 2, first ? `The ${people} sow the first fields${w.whereabouts(p)}: wild ${crop} is planted, not just gathered.` : `Farming begins on its own${w.whereabouts(p)}: the ${people} plant ${crop}.`, w.cellOfProvince(p));
  }
  // Added after the pass, so that no province's chance depends on the order of the provinces.
  for (let i = 0; i < gatherAdd.length; i++) w.gathered[i] += gatherAdd[i];
}

const cropCounts = new WeakMap<object, Float32Array>();
const gatherAdd = new Float32Array(8 * 1024);

/** Herders tame the animals that run wild in their province. */
function tame(w: World, dt: number): void {
  const geo = w.geo;
  for (let p = 0; p < geo.P; p++) {
    const wild = geo.pWildBeasts[p] & ~w.beasts[p];
    if (!wild || !w.has(p, T.herding) || w.pPop[p] < 100) continue;
    for (let k = 0; k < 8; k++) {
      if (!(wild & (1 << k)) || w.roll(SALT_TAME, p, k) >= dt / 400) continue;
      w.beasts[p] |= 1 << k;
      w.dirty[p] = 1;
      const key = `beast${k}`;
      if (w.s.firsts[key] === undefined) {
        w.s.firsts[key] = w.s.year;
        w.log('invention', 1, `Herders${w.whereabouts(p)} tame the ${BEASTS[k]}.`, w.cellOfProvince(p));
      }
    }
  }
}

const able = new Float64Array(TECH_COUNT * 16);
const lacking = new Float64Array(TECH_COUNT * 16);
const capable = new Float64Array(TECH_COUNT);

/** Shape of the waiting time: the higher, the more the waits bunch around their mean. */
const SHAPE = 7;
/** Mean of a Weibull waiting time of that shape, as a share of its scale. */
const SHAPE_MEAN = 0.9354;

/** The techniques that can be thought of now: everything they need has been found somewhere. */
function inPlay(w: World): number[] {
  const s = w.s;
  const live: number[] = [];
  for (const tech of TECHS) {
    if (tech.index === T.farming || (!unsteered(w) && tech.index >= FUTURE_TECH && s.year < TODAY)) continue;
    if (s.wild && shut(w, tech.index)) continue;
    if (tech.needs.every((i) => s.techFirst[i] !== null)) live.push(tech.index);
  }
  return live;
}

/** Whether a province knows what a technique rests on, and does not have it yet. */
function ripeAt(w: World, p: number, t: number): boolean {
  return !w.has(p, t) && (w.techLo[p] & NEED_LO[t]) >>> 0 === NEED_LO[t] && (w.techHi[p] & NEED_HI[t]) >>> 0 === NEED_HI[t] && canInvent(w, p, t);
}

/** The ideas a province is ready to think of now: what it knows is enough, and it has the town and the ore. */
export function ripeIdeas(w: World, p: number): number[] {
  return inPlay(w).filter((t) => ripeAt(w, p, t));
}

const SALT_GENIUS = 503;

/** The fewest and the most years over which a gifted age of print comes to those nobody rules. */
const PRINT_SOONEST = 50;
const PRINT_SLOWEST = 200;

/**
 * A first printing that is the user's doing: how far the idea still was from ripening by itself
 * is how long its age takes to arrive, so that one long before its time does not remake the
 * world in a generation, and one just before it holds little back.
 */
function easePrint(w: World): void {
  const s = w.s;
  const from = T.printing * w.geo.groups;
  const ripe = s.printUnhurried ?? s.techRipe.slice(from, from + w.geo.groups);
  s.printGift = { year: s.year, over: clamp(TECHS[T.printing].wait - Math.max(0, ...ripe), PRINT_SOONEST, PRINT_SLOWEST) };
}

/**
 * Call just before a hand of the user's gives the world its first of an art. Printing handed
 * over is eased in. An art that comes after printing, given to a world without it, hurries the
 * idea along (see `invent`): from then on it is also kept how ripe printing would be unhurried,
 * to tell whether the world's own press is the user's doing.
 */
export function firstByHand(w: World, t: number): void {
  const s = w.s;
  if (t === T.printing) easePrint(w);
  else if (t > T.printing && s.techFirst[T.printing] === null) s.printUnhurried ??= s.techRipe.slice(T.printing * w.geo.groups, (T.printing + 1) * w.geo.groups);
}

/**
 * Geniuses the user has sent think of what their provinces are ready for, on top of the usual
 * way: at home one idea in about `geniusYears` years, next door less often. Each time it is the
 * oldest idea the place is ready for, so a genius hurries what comes next, and skips nothing.
 */
function inspire(w: World, dt: number, live: number[]): void {
  const s = w.s;
  for (const g of s.sent ?? []) {
    if (g.role !== 'genius' || g.told || !s.living.includes(g.id)) continue;
    const person = s.notables[g.id - 1];
    const home = g.home;
    for (let i = 0; i < g.reach.length; i++) {
      const p = g.reach[i];
      if (w.pPop[p] < 60) continue;
      const hazard = (dt * (i === 0 ? 1 : GREATNESS.geniusNeighbourShare)) / GREATNESS.geniusYears;
      if (w.roll(SALT_GENIUS, p, g.id) >= hazard) continue;
      const t = live.find((x) => ripeAt(w, p, x));
      if (t === undefined) continue;
      w.learn(p, t);
      if (t === T.herding) w.beasts[p] |= w.geo.pWildBeasts[p] & -w.geo.pWildBeasts[p];
      refreshUse(w, p);
      const tech = TECHS[t];
      const first = s.techFirst[t] === null;
      if (first) {
        firstByHand(w, t);
        s.techFirst[t] = s.year;
      }
      if (s.wild?.lost[t]) s.wild.lost[t] = 0;
      const name = tech.name.replace(/-/g, ' ');
      if (!g.gave.includes(name)) g.gave.push(name);
      const where = w.placeName(p);
      const text = i === 0 ? `${person.name} of ${home} ${first ? 'is the first to' : 'works out how to'} ${tech.did}${first ? '' : ', as others had elsewhere'}.` : `Pupils of ${person.name} in ${where} ${first ? 'are the first to' : 'learn to'} ${tech.did}.`;
      w.log(first && industrial(t) ? 'industry' : 'invention', first ? 2 : 1, text, w.cellOfProvince(p));
    }
  }
}

function invent(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  const groups = geo.groups;
  able.fill(0);
  lacking.fill(0);
  capable.fill(0);
  // Techniques in play: everything they need has been found somewhere.
  const live = inPlay(w);
  for (let p = 0; p < geo.P; p++) weigh(w, p, live, groups);
  const slips: number[] = [];
  for (const t of live) {
    const tech = TECHS[t];
    // Beyond today there is no real calendar to keep: each world takes its own time over each idea.
    // A wild world has its own time for everything, old and new; one freed by the user's hand
    // keeps the times it had.
    const stretched = unsteered(w) && !s.wild!.freed ? stretch(w, t) : t < FUTURE_TECH ? 1 : 0.4 + 1.3 * w.fixed(SALT_PACE, t) * w.fixed(SALT_PACE, t, 1) + 0.4 * w.fixed(SALT_PACE, t, 2);
    const scale = (tech.wait * stretched) / SHAPE_MEAN;
    const keeping = unsteered(w) ? thinking(w, t) : s.keeper.invention;
    // An idea that later ones have already overtaken is overdue: people who print books and
    // keep banks are not long in learning to cross an ocean. Later means further down the list.
    let overtaken = 0;
    for (let i = t + 1; i < TECH_COUNT && overtaken < 3 && t < FUTURE_TECH; i++) if (s.techFirst[i] !== null) overtaken++;
    const hurry = 1 + overtaken;
    let ripest = -1;
    for (let g = 0; g < groups; g++) {
      const here = able[t * 16 + g];
      const slot = t * groups + g;
      if (lacking[t * 16 + g] <= 0 || s.techReady[slot] === null) continue;
      // An idea ripens with time, faster where more of the minds that could have it are at
      // work on one connected landmass. Waits bunch around the mean instead of scattering as
      // a plain coin toss would.
      const rate = hurry * keeping * clamp(Math.sqrt(lacking[t * 16 + g] / capable[t]), 0.2, 1);
      const ripe = (s.techRipe[slot] += dt * rate);
      // Without the art the user gave, one fewer would have overtaken it.
      const slower = (rate * (hurry - 1)) / hurry;
      const unhurried = t === T.printing && s.printUnhurried && s.techFirst[t] === null ? (s.printUnhurried[g] += dt * slower) : null;
      // The idea is in the air everywhere that has what it builds on, but it takes a town of
      // the right size, with the right ores at hand, to make it real.
      if (here <= 0) continue;
      if (ripe > ripest) ripest = ripe;
      const hazard = dt * rate * (SHAPE / scale) * pow(ripe / scale, SHAPE - 1);
      const lot = w.roll(SALT_INVENT, t, g);
      if (lot >= hazard) continue;
      // Where: among those who could, in proportion to the minds at work.
      let pick = w.roll(SALT_WHERE, t, g) * here;
      let where = -1;
      for (let p = 0; p < geo.P && where < 0; p++) {
        if (geo.pGroup[p] !== g || w.pPop[p] < 60 || w.has(p, t)) continue;
        if ((w.techLo[p] & NEED_LO[t]) >>> 0 !== NEED_LO[t] || (w.techHi[p] & NEED_HI[t]) >>> 0 !== NEED_HI[t] || !canInvent(w, p, t)) continue;
        pick -= minds(w, p);
        if (pick <= 0) where = p;
      }
      if (where < 0) continue;
      // The user's doing only if the same lot would not have fallen to the idea unhurried.
      if (unhurried !== null && lot >= dt * slower * (SHAPE / scale) * pow(unhurried / scale, SHAPE - 1)) easePrint(w);
      w.learn(where, t);
      // The first herd is of whatever runs wild here; the lowest bit is as good a choice as any.
      if (t === T.herding) w.beasts[where] |= geo.pWildBeasts[where] & -geo.pWildBeasts[where];
      refreshUse(w, where);
      announce(w, where, t);
    }
    // How late this one would be if it ripened at the usual pace from here on.
    if (s.techFirst[t] === null && ripest >= 0) slips.push(s.year + Math.max(0, tech.wait - ripest) / hurry - tech.ref);
  }
  if (s.sent) inspire(w, dt, live);
  // The keeper goes by the middle one of all the ideas now in the air, so that one which is
  // stuck for want of a town or an ore does not hurry all the others.
  const span = Math.max(8, 0.06 * (2100 - s.year));
  slips.sort((a, b) => a - b);
  const mid = slips.length >> 1;
  const slip = slips.length === 0 ? 0 : slips.length % 2 ? slips[mid] : (slips[mid - 1] + slips[mid]) / 2;
  if (unsteered(w)) s.keeper.invention = s.wild!.freed ? eased(w, s.wild!.freed.invention, 1) : 1;
  // A world that has lost much of its people to the user thinks up less, calendar or no.
  else s.keeper.invention = s.year >= TODAY ? 1 : clamp(pow(2, slip / span), 0.5, 2) * (0.3 + 0.7 * (s.keeper.share ?? 1));
}

/**
 * Counts one province's minds towards each idea in play: those who could have it, those who
 * lack it, and those placed to make it real. (A function of its own for the reason given at
 * `province` in society.ts.)
 */
function weigh(w: World, p: number, live: number[], groups: number): void {
  if (w.pPop[p] < 60) return;
  const s = w.s;
  const m = minds(w, p);
  const lo = w.techLo[p];
  const hi = w.techHi[p];
  const g = w.geo.pGroup[p];
  for (let i = 0; i < live.length; i++) {
    const t = live[i];
    // Whoever has it had what it builds on.
    if (t < 32 ? (lo >>> t) & 1 : (hi >>> (t - 32)) & 1) {
      capable[t] += m;
      continue;
    }
    if ((lo & NEED_LO[t]) >>> 0 !== NEED_LO[t] || (hi & NEED_HI[t]) >>> 0 !== NEED_HI[t]) continue;
    capable[t] += m;
    const slot = t * groups + g;
    if (s.techReady[slot] === null) s.techReady[slot] = s.year;
    lacking[t * 16 + g] += m;
    if (canInvent(w, p, t)) able[t * 16 + g] += m;
  }
}

function canInvent(w: World, p: number, t: number): boolean {
  if (w.s.wild && w.darkUntil[p] > w.s.year) return false;
  if (t === T.herding) return w.geo.pWildBeasts[p] !== 0;
  if (!canUse(w, p, t)) return false;
  const town = TECHS[t].town;
  if (town === 0) return true;
  const city = w.cityOf(p);
  return city !== undefined && city.pop >= town;
}

function announce(w: World, p: number, t: number): void {
  const s = w.s;
  const tech = TECHS[t];
  const first = s.techFirst[t] === null;
  const place = w.placeName(p);
  const cell = w.cellOfProvince(p);
  const culture = s.cultures[w.culture[p] - 1];
  if (s.wild?.lost[t]) {
    const gone = Math.round(s.year - s.wild.lost[t]);
    s.wild.lost[t] = 0;
    w.log('invention', tech.importance, `People of ${place} ${tech.did} again, ${gone >= 20 ? `${gone} years after` : 'not long after'} the world forgot how.`, cell);
    return;
  }
  if (first) {
    s.techFirst[t] = s.year;
    let who = culture ? `The ${culture.name} of ${place}` : `People of ${place}`;
    // From the age of writing on, the inventor has a name.
    if (culture && s.techFirst[T.writing] !== null && t !== T.writing) {
      const rng = w.rng(SALT_INVENT, t);
      const female = rng.chance(0.2);
      const name = personName(rng, culture, female);
      addNotable(w, { name, female, role: t >= T.science ? 'inventor' : rng.chance(0.5) ? 'inventor' : 'scholar', age: rng.range(28, 55), cell: w.cityOf(p) ? w.cityCell(w.cityOf(p)!) : cell, polity: w.owner[p], deed: `was the first to ${tech.did}` });
      who = `${name} of ${place}`;
      w.log(industrial(t) ? 'industry' : 'invention', tech.importance, `${who} is the first to ${tech.did}.`, cell);
    } else w.log('invention', tech.importance, `${who} ${tech.did}.`, cell);
  } else if (tech.importance >= 2 && (unsteered(w) ? !modern(w) : s.year < TODAY)) {
    w.log('invention', 1, `Far from where it was first done, people of ${place} ${tech.did} on their own.`, cell);
  }
}

function industrial(t: number): boolean {
  return t === T.steam || t === T.factories || t === T.railways || t === T.electricity || t === T.oil;
}

/**
 * Knowledge, crops and animals pass between provinces in contact. As with `society`, only every
 * `every`th province listens in one step, and `dt` is the time since it last did.
 */
export function spread(w: World, dt: number, turn: number, every: number): void {
  const geo = w.geo;
  const pace = dt / 12;
  for (let p = turn; p < geo.P; p += every) spreadTo(w, p, dt, pace);
}

let heardLo = 0;
let heardHi = 0;

/**
 * What a province picks up from one far source (its capital, its market) at a given chance a
 * step for each thing: ideas whose groundwork is known here, then seed and breeding stock.
 * Leaves the new knowledge in `heardLo` and `heardHi` and says whether anything was learnt.
 */
function hear(w: World, p: number, lo: number, hi: number, from: number, chance: number, salt: number): boolean {
  let learnt = false;
  const missLo = (w.techLo[from] & ~lo) >>> 0;
  const missHi = (w.techHi[from] & ~hi) >>> 0;
  if (missLo | missHi) {
    for (let t = 0; t < TECH_COUNT; t++) {
      // Farming is a way of life, not news: it moves with farmers (see field.ts).
      if (t === T.farming || !(t < 32 ? (missLo >>> t) & 1 : (missHi >>> (t - 32)) & 1)) continue;
      if ((lo & NEED_LO[t]) >>> 0 !== NEED_LO[t] || (hi & NEED_HI[t]) >>> 0 !== NEED_HI[t]) continue;
      if (w.roll(SALT_TAUGHT, p, salt + t) >= chance * TECHS[t].spread || (w.s.wild && shut(w, t))) continue;
      if (t < 32) lo |= 1 << t;
      else hi |= 1 << (t - 32);
      learnt = true;
    }
  }
  // Seed from a far market comes with no knowledge of how it does in another climate.
  if ((lo >>> T.farming) & 1 && w.crops[from] & cropsFor(w, p) & ~w.crops[p] && w.roll(SALT_TAUGHT, p, salt + 100) < chance * (1 - 0.95 * ramp(Math.abs(w.geo.pTemp[p] - w.geo.pTemp[from]), 2, 8))) {
    w.crops[p] |= w.crops[from] & cropsFor(w, p);
    learnt = true;
  }
  if ((lo >>> T.herding) & 1 && w.beasts[from] & ~w.beasts[p] && w.roll(SALT_TAUGHT, p, salt + 101) < chance) {
    w.beasts[p] |= w.beasts[from];
    learnt = true;
  }
  heardLo = lo;
  heardHi = hi;
  return learnt;
}

/** One province of the pass above; its own function so that the engine keeps it compiled (see `province` in society.ts). */
function spreadTo(w: World, p: number, dt: number, pace: number): void {
  const geo = w.geo;
  if (w.pPop[p] < 20) return;
  let lo = w.techLo[p];
  let hi = w.techHi[p];
  const farms = (lo >>> T.farming) & 1;
  const herds = (lo >>> T.herding) & 1;
  // News travels faster once it is printed, wired and broadcast.
  let news = w.uses(p, T.internet) ? 10 : w.uses(p, T.radio) ? 5 : w.uses(p, T.telegraph) ? 3 : w.uses(p, T.printing) ? 1.5 : 1;
  // In a dark age there is nobody to teach and little time to learn.
  if (w.s.wild) {
    if (w.darkUntil[p] > w.s.year) news *= 0.04;
    else if (w.s.wild.seal && w.owner[p] === w.s.wild.seal) news *= 0.5;
  }
  let changed = false;
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
    const c = w.contact[e];
    if (c <= 0) continue;
    const q = geo.edgeTo[e];
    const missLo = (w.techLo[q] & ~lo) >>> 0;
    const missHi = (w.techHi[q] & ~hi) >>> 0;
    if (missLo | missHi) {
      for (let t = 0; t < TECH_COUNT; t++) {
        if (!(t < 32 ? (missLo >>> t) & 1 : (missHi >>> (t - 32)) & 1)) continue;
        if ((lo & NEED_LO[t]) >>> 0 !== NEED_LO[t] || (hi & NEED_HI[t]) >>> 0 !== NEED_HI[t]) continue;
        // Farming is a way of life, not a trick: it mostly moves with farmers (see field.ts),
        // and nobody takes it up from strangers across open water or without seed that grows here.
        let ease = TECHS[t].spread * news;
        if (w.s.wild && shut(w, t)) continue;
        if (t === T.farming) {
          if (geo.edgeKind[e] > EdgeKind.Coast || !(w.crops[q] & cropsFor(w, p))) continue;
          ease = 0.1 * sameSky(geo.edgeAlong[e], geo.pLat[p]) * overWater(w, p, e) * wanting(geo, geo.sites[p * SITES]);
        }
        if (w.roll(SALT_SPREAD + t * 131, p, q) >= pace * c * ease) continue;
        if (t < 32) lo |= 1 << t;
        else hi |= 1 << (t - 32);
        changed = true;
        if (t === T.farming) w.crops[p] |= w.crops[q] & cropsFor(w, p);
      }
    }
    if (farms) {
      // Seed passes to where it will grow, and from north to south only slowly (see `sameSky`).
      let crops = w.crops[q] & ~w.crops[p];
      if (crops) crops &= cropsFor(w, p);
      if (crops) {
        const fits = 0.03 * sameSky(geo.edgeAlong[e], geo.pLat[p]);
        for (let k = 0; k < 8; k++) {
          if (!(crops & (1 << k))) continue;
          if (w.roll(SALT_CROP + k, p, q) >= dt * c * fits) continue;
          w.crops[p] |= 1 << k;
          changed = true;
        }
      }
    }
    if (herds) {
      const beasts = w.beasts[q] & ~w.beasts[p];
      if (beasts) {
        for (let k = 0; k < 8; k++) {
          if (!(beasts & (1 << k)) || w.roll(SALT_BEAST + k, p, q) >= dt * c * 0.04) continue;
          w.beasts[p] |= 1 << k;
          changed = true;
        }
      }
    }
  }
  // A state carries what its capital knows to the provinces it can reach: officials, garrisons,
  // schools. And every province hears from the market it trades at, however far by sea, as
  // loudly as that market's trade reaches it.
  const pol = w.polity(w.owner[p]);
  if (pol && pol.capital !== p && w.days[p] <= pol.reach && hear(w, p, lo, hi, pol.capital, pace * 0.2 * news, 0)) {
    lo = heardLo;
    hi = heardHi;
    changed = true;
  }
  const hub = w.hub[p];
  if (hub !== p && hear(w, p, lo, hi, hub, pace * 0.5 * news * Math.min(1, w.access[p] / Math.max(1, w.access[hub])), 200)) {
    lo = heardLo;
    hi = heardHi;
    changed = true;
  }
  if (changed) {
    w.techLo[p] = lo >>> 0;
    w.techHi[p] = hi >>> 0;
    w.dirty[p] = 1;
  }
}
