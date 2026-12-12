/**
 * What crosses the sea: the first people on empty islands, the first ships between the
 * hemispheres, settlers to colonies, people carried off in bondage to work them, and crops
 * that take root on the far shore. Forced labour is an institution here, told in numbers.
 */
import { CROPS } from '../shared/earth.ts';
import { personName } from '../shared/names.ts';
import { TODAY } from '../shared/time.ts';
import { cropsFor } from './field.ts';
import { EdgeKind, SITES } from './geo.ts';
import { clamp, ramp } from './math.ts';
import { addNotable } from './people.ts';
import { strike } from './polity.ts';
import { round } from './settlements.ts';
import { T } from './techs.ts';
import type { Polity, World } from './world.ts';

const SALT_LAND = 91;
const SALT_CROSS = 92;
const SALT_EXPLORER = 93;
const SALT_ABOLISH = 94;

/** Voyages are looked at every few steps; nothing here is quick. */
const EVERY = 4;
/** Share of the world's people carried off in bondage in a year, at most. */
const BONDAGE_CAP = 0.00006;
/** Share of the captives who die on the passage. */
const PASSAGE_DEATHS = 0.15;

export function voyages(w: World, dt: number): void {
  const s = w.s;
  if (s.step % EVERY !== 0) return;
  const span = dt * EVERY;
  landfalls(w, span);
  if (s.techFirst[T['ocean-navigation']] === null) return;
  if (s.firsts.crossing === undefined) crossing(w, span);
  settlers(w, span);
  bondage(w, span);
  if (s.firsts.crossing !== undefined && s.firsts.exchange === undefined) exchange(w);
}

/** Puts people into a province, spread over its land by what each cell can feed. */
function land(w: World, p: number, people: number, culture: number, faith: number): void {
  const geo = w.geo;
  const before = w.pPop[p];
  let room = 0;
  for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) room += w.K[geo.provCells[i]];
  if (room > 0) for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) w.pop[geo.provCells[i]] += (people * w.K[geo.provCells[i]]) / room;
  else w.pop[geo.sites[p * SITES]] += people;
  w.pPop[p] = before + people;
  const share = people / (before + people);
  if (!w.culture[p] || before < 1) {
    w.culture[p] = culture;
    w.culture2[p] = 0;
    w.cshare[p] = 0;
    w.faith[p] = faith;
    return;
  }
  if (w.culture[p] === culture) {
    w.cshare[p] *= 1 - share;
    return;
  }
  if (w.culture2[p] === culture) w.cshare[p] = w.cshare[p] * (1 - share) + share;
  else if (!w.culture2[p] || share > w.cshare[p]) {
    w.culture2[p] = culture;
    w.cshare[p] = share;
  } else w.cshare[p] *= 1 - share;
  if (w.cshare[p] > 0.5) {
    // The newcomers are now the majority.
    w.culture2[p] = w.culture[p];
    w.culture[p] = culture;
    w.cshare[p] = 1 - w.cshare[p];
    w.faith[p] = faith;
  }
}

function carry(w: World, from: number, to: number): void {
  w.techLo[to] |= w.techLo[from];
  w.techHi[to] |= w.techHi[from];
  w.crops[to] |= w.crops[from] & cropsFor(w, to);
  w.beasts[to] |= w.beasts[from];
  w.dirty[to] = 1;
}

/** Empty shores are settled by boat from crowded ones. */
function landfalls(w: World, span: number): void {
  const geo = w.geo;
  const s = w.s;
  for (let p = 0; p < geo.P; p++) {
    if (!geo.pCoast[p] || w.pPop[p] < 400 || w.pPop[p] < 0.5 * w.pK[p] || !w.uses(p, T.boats)) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const kind = geo.edgeKind[e];
      if (kind < EdgeKind.Coast || w.edgeDays[e] > 1e8) continue;
      const q = geo.edgeTo[e];
      if (w.pPop[q] >= 1 || w.pK[q] < 20) continue;
      const rate = kind === EdgeKind.Coast ? 1 / 300 : kind === EdgeKind.Sail ? 1 / 500 : 1 / 60;
      if (w.roll(SALT_LAND, p, q) >= span * rate) continue;
      const people = Math.min(250, 0.03 * w.pPop[p]);
      strike(w, p, people / w.pPop[p]);
      carry(w, p, q);
      land(w, q, people, w.culture[p], w.faith[p]);
      const key = `land${geo.pLandmass[q]}`;
      if (s.firsts[key] !== undefined) continue;
      s.firsts[key] = s.year;
      const name = w.realName(q);
      if (name && s.year < TODAY) w.log('voyage', geo.edgeKm[e] > 700 ? 2 : 1, `Boats from ${w.placeName(p)} reach ${name}, where nobody has ever lived. The first families settle there.`, w.cellOfProvince(q));
    }
  }
}

/** The first ships to cross between lands that did not know of each other. */
function crossing(w: World, span: number): void {
  const geo = w.geo;
  const s = w.s;
  for (let p = 0; p < geo.P; p++) {
    if (!geo.pCoast[p] || !w.uses(p, T['ocean-navigation'])) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      if (geo.edgeKind[e] < EdgeKind.Sail || w.edgeDays[e] > 1e8) continue;
      const q = geo.edgeTo[e];
      // Islands too small to count as a world of their own (group 0) do not make one half of it.
      if (!geo.pGroup[p] || !geo.pGroup[q] || geo.pGroup[q] === geo.pGroup[p] || w.pPop[q] < 1 || w.uses(q, T['ocean-navigation'])) continue;
      if (w.roll(SALT_CROSS, p, q) >= span / 25) continue;
      s.firsts.crossing = s.year;
      const rng = w.rng(SALT_EXPLORER, p);
      const name = personName(rng, s.cultures[w.culture[p] - 1], false);
      const pol = w.polity(w.owner[p]);
      addNotable(w, { name, female: false, role: 'explorer', age: rng.range(28, 45), cell: w.cellOfProvince(p), polity: pol ? pol.id : 0, deed: 'crossed the ocean and came back' });
      const there = w.realName(q) || `the land of the ${s.cultures[w.culture[q] - 1]?.name ?? 'strangers'}`;
      w.log('voyage', 3, `${name} sails from ${w.placeName(p)}${pol ? ` for ${pol.name}` : ''} across the open ocean and lands in ${there}. Two halves of the world that knew nothing of each other have met.`, w.cellOfProvince(q));
      return;
    }
  }
}

function lordOf(w: World, pol: Polity): Polity | undefined {
  const lord = w.polity(pol.overlord);
  return lord && !lord.ended ? lord : undefined;
}

/** People leave the mother country for colonies with a climate they know and land to spare. */
function settlers(w: World, span: number): void {
  const geo = w.geo;
  const left = new Map<number, number>();
  for (let p = 0; p < geo.P; p++) {
    const pol = w.polity(w.owner[p]);
    if (!pol || pol.government !== 'colony') continue;
    const lord = lordOf(w, pol);
    if (!lord) continue;
    const home = lord.capital;
    let budget = left.get(lord.id);
    if (budget === undefined) budget = Math.min(span * 0.003 * lord.pop, w.pPop[home] * 0.2);
    if (budget < 1) continue;
    carry(w, home, p);
    const room = clamp(1 - w.pPop[p] / Math.max(1, w.pK[p]), 0, 1);
    const suits = 1 - ramp(Math.abs(geo.pTemp[p] - geo.pTemp[home]), 6, 16);
    const moved = Math.min(budget, span * 0.004 * w.pK[p] * room * (0.1 + 0.9 * suits));
    if (moved < 1) continue;
    left.set(lord.id, budget - moved);
    strike(w, home, moved / w.pPop[home]);
    land(w, p, moved, lord.culture, lord.faith);
  }
}

function bits(x: number): number {
  let n = 0;
  for (; x; x &= x - 1) n++;
  return n;
}

/**
 * Forced labour. Where colonies in hot country have lost their people to imported disease, the
 * colonisers buy captives from crowded, weakly defended coasts whose people have lived with the
 * same diseases, and ship them over. It ends when the holders' own society turns against it.
 */
function bondage(w: World, span: number): void {
  const geo = w.geo;
  const s = w.s;
  const year = s.year;

  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    if (!pol.forced || pol.abolished) continue;
    const lord = lordOf(w, pol);
    const seat = lord ? lord.capital : pol.capital;
    const ready = (lord && lord.abolished) || w.literacy[seat] > 0.4 || w.uses(seat, T.factories);
    if (!ready || w.roll(SALT_ABOLISH, id) >= span / 35) continue;
    pol.forced = false;
    pol.abolished = true;
    if (lord) lord.abolished = true;
    const first = s.firsts.abolition === undefined;
    if (first) s.firsts.abolition = year;
    if (first || pol.pop > 0.005 * s.worldPop) w.log('revolution', 2, `${(lord ?? pol).name} outlaws the holding of people as property${first ? ', the first state to do so' : ''}. About ${round(s.shipped)} have been shipped across the ocean so far.`, w.cellOfProvince(seat));
  }

  let wanted = 0;
  const want = new Map<number, number>();
  let seasoned = 0;
  for (let p = 0; p < geo.P; p++) {
    const pol = w.polity(w.owner[p]);
    if (!pol || pol.abolished || geo.pTemp[p] < 19 || !w.uses(p, T.farming)) continue;
    const lord = lordOf(w, pol);
    if (!pol.forced && !(pol.government === 'colony' && lord && !lord.abolished)) continue;
    const room = clamp(1 - w.pPop[p] / Math.max(1, w.pK[p]), 0, 1);
    if (room < 0.3) continue;
    const amount = span * 0.003 * w.pK[p] * room;
    if (amount < 1) continue;
    want.set(p, amount);
    wanted += amount;
    seasoned = Math.max(seasoned, bits(w.everHit[(lord ?? pol).capital]));
  }
  if (wanted < 100) return;

  // Where captives are bought: hot, crowded coasts under no strong state, used to the same sicknesses.
  let supply = 0;
  let largest = -1;
  const source = (p: number): number => {
    if (!geo.pCoast[p] || geo.pTemp[p] < 18 || want.has(p) || w.pPop[p] < 4 * geo.pArea[p]) return 0;
    const pol = w.polity(w.owner[p]);
    if (pol && (pol.government === 'colony' || pol.pop > 0.01 * s.worldPop || pol.forced)) return 0;
    // Guns were often what captives were traded for. A schooled people is another matter.
    if (w.literacy[p] > 0.2) return 0;
    if (bits(w.everHit[p]) < seasoned - 2) return 0;
    return w.pPop[p];
  };
  for (let p = 0; p < geo.P; p++) {
    const x = source(p);
    if (x <= 0) continue;
    supply += x;
    if (largest < 0 || x > w.pPop[largest]) largest = p;
  }
  if (largest < 0) return;
  const total = Math.min(wanted, span * BONDAGE_CAP * s.worldPop, span * 0.004 * supply);
  if (total < 100) return;
  const culture = w.culture[largest];
  const faith = w.faith[largest];
  for (let p = 0; p < geo.P; p++) {
    const x = source(p);
    if (x <= 0) continue;
    const gone = (total * x) / supply;
    strike(w, p, gone / w.pPop[p]);
    w.taken[p] += gone;
  }
  for (const [p, amount] of want) {
    const arrive = (1 - PASSAGE_DEATHS) * total * (amount / wanted);
    land(w, p, arrive, culture, faith);
    w.held[p] += arrive;
    const pol = w.polity(w.owner[p])!;
    if (!pol.forced) pol.forced = true;
  }
  const before = s.shipped;
  s.shipped += total;
  if (s.firsts.bondage === undefined) {
    s.firsts.bondage = year;
    const dest = want.keys().next().value as number;
    const pol = w.polity(w.owner[dest])!;
    w.log('voyage', 2, `With its colonies emptied by sickness, ${(lordOf(w, pol) ?? pol).name} begins buying captives on the coast${w.whereabouts(largest)} and shipping them over the ocean to work its fields. About one in seven dies on the way.`, w.cellOfProvince(largest));
  }
  for (const mark of [1e6, 5e6, 1e7]) {
    if (before < mark && s.shipped >= mark) w.log('milestone', 2, `About ${round(mark)} people have now been carried across the ocean in bondage. The trade runs at some ${round(total / span)} a year.`, w.cellOfProvince(largest));
  }
}

/** The first crop to take root on the far side of an ocean it could not cross on its own. */
function exchange(w: World): void {
  const geo = w.geo;
  const s = w.s;
  const wild = new Uint8Array(geo.groups + 1);
  for (let p = 0; p < geo.P; p++) wild[geo.pGroup[p]] |= geo.pWildCrops[p];
  for (let p = 0; p < geo.P; p++) {
    const strange = w.crops[p] & ~wild[geo.pGroup[p]];
    // The wild plants of all small islands are lumped together, so nothing there is known to be strange.
    if (!geo.pGroup[p] || !wild[geo.pGroup[p]] || !strange || w.pPop[p] < 2000 || !w.uses(p, T.farming)) continue;
    const k = 31 - Math.clz32(strange & -strange);
    s.firsts.exchange = s.year;
    w.log('farming', 2, `Farmers${w.whereabouts(p) || ` around ${w.placeName(p)}`} plant ${CROPS[k]}, a crop from the far side of the ocean. Plants, animals and sicknesses now pass between the two halves of the world.`, w.cellOfProvince(p));
    return;
  }
}
