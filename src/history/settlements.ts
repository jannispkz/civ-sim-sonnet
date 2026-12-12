/**
 * Camps, villages, towns and cities. Each province has up to three sites; a settlement appears
 * on one when enough of the province's people live gathered, takes a name in the local speech,
 * and from then on grows and shrinks with the province. Names and ids are never reused.
 */
import { placeName } from '../shared/names.ts';
import { modern } from './future.ts';
import { SITES } from './geo.ts';
import { T } from './techs.ts';
import type { City, World } from './world.ts';

const SALT_NAME = 41;
const SALT_ARCOLOGY = 43;
const SHARE = [1, 0.22, 0.1];

const taken = new WeakMap<World, Set<string>>();

function names(w: World): Set<string> {
  let set = taken.get(w);
  if (!set) {
    // A town that moved inland was renamed "New ...", and its old name stays taken, as it was in the world that ran without a break.
    set = new Set(w.s.cities.map((c) => c.name));
    for (const c of w.s.cities) if (c.name.startsWith('New ')) set.add(c.name.slice(4));
    taken.set(w, set);
  }
  return set;
}

function found(w: World, p: number, k: number): City {
  const s = w.s;
  const id = s.cities.length + 1;
  const culture = s.cultures[Math.max(0, w.culture[p] - 1)];
  const rng = w.rng(SALT_NAME, p * SITES + k);
  const used = names(w);
  let name = placeName(rng, culture);
  for (let tries = 0; tries < 6 && used.has(name); tries++) name = placeName(rng, culture);
  used.add(name);
  const city: City = { id, name, site: p * SITES + k, founded: s.year, pop: 0, peak: 0, ruined: false, walled: false, vigor: 1 };
  s.cities.push(city);
  w.cityAt[p * SITES + k] = id - 1;
  return city;
}

export function settle(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  let urban = 0;
  for (let p = 0; p < geo.P; p++) {
    urban += settleProvince(w, p, dt);
  }
  s.stats.urban = s.worldPop > 0 ? urban / s.worldPop : 0;
}

/** One province of the pass above; its own function so that the engine keeps it compiled (see `province` in society.ts). */
function settleProvince(w: World, p: number, dt: number): number {
  const geo = w.geo;
  const s = w.s;
  let urban = 0;
  const pop = w.pPop[p];
  if (pop < 1) {
    for (let k = 0; k < SITES; k++) {
      const i = w.cityAt[p * SITES + k];
      if (i >= 0) s.cities[i].pop = 0;
    }
    w.cityShare[p] = 0;
    return urban;
  }
  const gathered = w.urb[p] * pop;
  const farms = w.uses(p, T.farming) || w.uses(p, T.herding);
  let weights = 0;
  for (let k = 0; k < SITES; k++) {
    const at = p * SITES + k;
    if (geo.sites[at] < 0) break;
    const i = w.cityAt[at];
    if (i >= 0) {
      if (!s.cities[i].ruined) weights += SHARE[k];
      continue;
    }
    // The first site needs a band's worth of people; further ones a village's worth.
    const would = (gathered * SHARE[k]) / (weights + SHARE[k]);
    if (k === 0 ? gathered >= 150 : farms && would >= 400) {
      found(w, p, k);
      weights += SHARE[k];
    }
  }
  let inTowns = 0;
  for (let k = 0; k < SITES; k++) {
    const i = w.cityAt[p * SITES + k];
    if (i < 0) continue;
    const city = s.cities[i];
    // Where every town has fallen, the first to rise again draws all who would live in one.
    const among = city.ruined ? weights + SHARE[k] : weights;
    const due = among > 0 ? (gathered * SHARE[k]) / among : 0;
    if (city.ruined) {
      // People drift back to a good site in the end.
      if (!city.lost && due >= Math.max(400, Math.min(0.2 * city.peak, city.razed === undefined ? REFOUNDED : Infinity)) && !(s.wild && w.ashUntil[p] > s.year) && !razed(w, city)) {
        city.ruined = false;
        weights += SHARE[k];
        city.vigor = 0.5;
        city.peak = due * 0.5;
      } else {
        city.pop = 0;
        continue;
      }
    }
    if (city.vigor < 1) city.vigor = Math.min(1, city.vigor + dt * 0.012);
    const before = city.pop;
    const now = (city.pop = due * city.vigor);
    inTowns += now;
    if (now > city.peak) {
      const was = city.peak;
      city.peak = now;
      if (was < 5000 && now >= 5000) firstCity(w, city, p);
      else if (!modern(w) && was < 100000 && now >= 100000 && now >= 0.0004 * s.worldPop) w.log('city', 1, `${city.name} now holds a hundred thousand people.`, w.cityCell(city));
      else if (was < 1e6 && now >= 1e6 && !modern(w)) {
        const first = s.firsts.million === undefined;
        if (first) s.firsts.million = s.year;
        w.log('city', first ? 3 : 1, first ? `${city.name} is the first city of a million people.` : `${city.name} passes a million people.`, w.cityCell(city));
      } else if (was < 1e7 && now >= 1e7) w.log('city', modern(w) ? 1 : 2, `${city.name} has grown into a city of ten million.`, w.cityCell(city));
    } else if (city.peak >= 2500 && now < Math.min(0.1 * city.peak, HAMLET) && before > 0) {
      city.ruined = true;
      city.pop = 0;
      inTowns -= now;
      w.log('collapse', 1, `${city.name}, once home to ${round(city.peak)}, lies abandoned.`, w.cityCell(city));
    }
    // Once built again it stays so, whatever becomes of its numbers later.
    if (city.burntFrom && rebuilt(city)) city.burntFrom = 0;
    if (!city.walled && now >= 2000 && w.uses(p, T.masonry) && !razed(w, city)) city.walled = true;
    if (!city.arcology && now >= 2e6 && w.uses(p, T.arcologies) && w.fixed(SALT_ARCOLOGY, city.id) < 0.22) {
      city.arcology = true;
      const first = s.firsts.arcology === undefined;
      if (first) s.firsts.arcology = s.year;
      if (first || now >= 1.5e7) w.log('city', first ? 3 : 1, first ? `${city.name} closes the roof on the first arcology: a town of a quarter of a million inside one building.` : `Towers as big as towns now rise over ${city.name}.`, w.cityCell(city));
    }
    if (now >= 5000) urban += now;
  }
  w.cityShare[p] = Math.min(0.98, inTowns / pop);
  return urban;
}

/** A shrunken great town is still a town, as Rome was after its empire: it is given up only when fewer than this are left. */
const HAMLET = 1500;
/** As many as this who would live in a town build one again on the best ruins, however great the town that fell. Where fire came from the sky it takes more to bring them back. */
const REFOUNDED = 5000;

/** The share of the people it burnt with that makes a burnt town a town again and no longer ruins. */
const REBUILT = 0.25;

/**
 * Whether a town that took fire has been built again. A save from before the count was kept is
 * measured against the town's peak, which starts afresh when people come back to a ruin.
 */
export function rebuilt(city: City): boolean {
  return !city.ruined && city.pop >= REBUILT * (city.burntFrom ?? city.peak);
}

/** Flattened by the user too lately to be built up again. */
function razed(w: World, city: City): boolean {
  return city.razed !== undefined && w.s.year < city.razed;
}

function firstCity(w: World, city: City, p: number): void {
  const s = w.s;
  const cell = w.cityCell(city);
  if (s.firsts.city === undefined) {
    s.firsts.city = s.year;
    w.log('city', 3, `${city.name}${w.whereabouts(p)} becomes the first city: five thousand people live within sight of each other.`, cell);
  } else w.log('city', 1, `${city.name}${w.whereabouts(p)} has grown from a village into a city.`, cell);
}

/** A sacked or stricken city loses most of its people for a generation. */
export function sack(w: World, city: City, keep: number): void {
  city.vigor = Math.max(0.05, city.vigor * keep);
  city.pop *= keep;
}

export function round(people: number): string {
  if (people >= 1e9) return `${(people / 1e9).toFixed(1)} billion`;
  if (people >= 1e6) return `${(people / 1e6).toFixed(people >= 1e7 ? 0 : 1)} million`;
  if (people >= 1e4) return `${group(Math.round(people / 1000))},000`;
  if (people >= 1000) return group(Math.round(people / 100) * 100);
  return `${Math.round(people / 10) * 10}`;
}

/** 1234567 as "1,234,567", without leaning on the engine's locale data. */
export function group(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
