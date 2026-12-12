/**
 * What the outside sees: map snapshots, the context of one place, and a cell to follow someone
 * in. Everything here only reads, so looking can never change history.
 */
import { BEASTS, CROPS, Flag } from '../shared/earth.ts';
import { stepLength } from '../shared/time.ts';
import { FRESH_YEARS } from '../shared/war.ts';
import { CELLS, cellAt, cellLat, cellLon } from '../shared/grid.ts';
import { roll } from '../shared/rng.ts';
import { Strife, TECHNIQUES, type CellLayers, type CityInfo, type FaithInfo, type Notable, type PlaceContext, type PolityInfo, type Route, type SettlementKind, type Government, type Technique, type Uprising, type WorldSnapshot, type WorldStats } from '../shared/world.ts';
import { standingLeague } from './coalitions.ts';
import { blocsOf } from './diplomacy.ts';
import { advanced, cityLand, futureInfo, seaLevel, spaceports } from './future.ts';
import { EdgeKind, SITES } from './geo.ts';
import { affairs } from './polity.ts';
import { clamp, greatCircleKm, ln, log10, ramp } from './math.ts';
import { rebuilt } from './settlements.ts';
import { childMortality } from './society.ts';
import { T } from './techs.ts';
import { placeTrade, stateTrade, worldTrade } from './tradeView.ts';
import { wildInfo } from './wild.ts';
import type { City, NotableRecord, Polity, World } from './world.ts';
import { STRIDE, scourgeAt, type Scourge } from '../shared/scourge.ts';

/** `CellLayers.wealth` runs from 200 dollars a head at 0 to 100,000 at 255, on a log scale. */
export const WEALTH_FLOOR = 200;
const WEALTH_SPAN = ln(100000 / WEALTH_FLOOR);

/** People per square kilometre times dollars a head that shows as a faint light. */
const LIGHT_UNIT = 150000;

export function wealthByte(income: number): number {
  return Math.round(clamp(ln(Math.max(WEALTH_FLOOR, income) / WEALTH_FLOOR) / WEALTH_SPAN, 0, 1) * 255);
}

/** Years a bombed town still shows it. */
const SCARRED = 400;

function scarred(w: World, city: City): boolean {
  return city.scorched !== undefined && w.s.year - city.scorched < SCARRED;
}

const cache = new WeakMap<World, { step: number; acts: number; shown: Float32Array; built: Float32Array }>();

/**
 * People per cell as the map shows them: country people where they farm, townsfolk at their
 * town, and a great city spilling into the cells around it. The total is the Field's total.
 */
function shown(w: World): { shown: Float32Array; built: Float32Array } {
  let entry = cache.get(w);
  // An act is done between steps, so the step alone does not say whether the people have changed.
  const acts = w.s.acts?.length ?? 0;
  if (entry && entry.step === w.s.step && entry.acts === acts) return entry;
  const geo = w.geo;
  if (!entry) {
    entry = { step: -1, acts: 0, shown: new Float32Array(geo.n), built: new Float32Array(geo.n) };
    cache.set(w, entry);
  }
  entry.step = w.s.step;
  entry.acts = acts;
  const out = entry.shown;
  const built = entry.built;
  built.fill(0);
  for (let p = 0; p < geo.P; p++) {
    const rural = 1 - w.cityShare[p];
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const l = geo.provCells[i];
      out[l] = w.pop[l] * rural;
    }
  }
  for (const city of w.s.cities) {
    if (city.ruined || city.pop <= 0) continue;
    const at = cityLand(w, city);
    const p = (city.site / SITES) | 0;
    // Ground a townsman takes up: tight within walls, generous once there are cars, small again in towers.
    const ground = (0.00008 + 0.00025 * w.car[p]) * (city.arcology ? 0.5 : 1);
    let core = city.pop;
    if (core > 1.2e6) {
      core = 1.2e6 + 0.3 * (city.pop - 1.2e6);
      const spill = city.pop - core;
      let ring = 0;
      for (let d = 0; d < 8; d++) if (geo.near[at * 8 + d] >= 0) ring++;
      if (ring === 0) core = city.pop;
      else {
        for (let d = 0; d < 8; d++) {
          const m = geo.near[at * 8 + d];
          if (m < 0) continue;
          out[m] += spill / ring;
          built[m] += (spill / ring) * ground;
        }
      }
    }
    out[at] += core;
    built[at] += core * ground;
  }
  return entry;
}

interface Land {
  farmed: number;
  forest: number;
  urban: number;
}

/** Shares of one cell that are farmed, wooded and built over. */
function landUse(w: World, l: number, p: number, built: number): Land {
  const geo = w.geo;
  const a = w.farm[l] / 255;
  const area = geo.area[l];
  const urban = clamp(built / area, 0, 1);
  const density = (w.pop[l] * (1 - w.cityShare[p])) / area;
  // Hectares a countryman works: less once fertiliser and machines raise yields.
  const each = w.uses(p, T.fertiliser) ? 0.4 : 0.9;
  let fields = Math.min(0.12 + 0.8 * geo.fert[l], (density * each) / 100);
  let grazing = w.uses(p, T.herding) ? 0.25 * Math.min(1, geo.herd[l] / (area * 0.8)) : 0;
  let cut = clamp(density / 500, 0, 0.5) + 0.2 * w.ind[p];
  // Food grown in towers hands the fields back to the woods.
  if (w.uses(p, T['vertical-farming'])) {
    fields = Math.min(fields, (density * 0.12) / 100);
    grazing *= 0.3;
    cut *= 0.4;
  }
  const farmed = clamp(a * Math.max(fields, grazing), 0, 1 - urban);
  const forest = clamp((geo.natForest[l] / 255) * (1 - farmed * 1.15 - urban) * (1 - cut), 0, 1);
  return { farmed, forest, urban };
}

function settlementKind(w: World, city: City): SettlementKind {
  const p = (city.site / SITES) | 0;
  const farms = w.uses(p, T.farming) || w.uses(p, T.herding);
  if (!farms || city.pop < 120) return 'camp';
  if (city.pop < 2000) return 'village';
  if (city.pop < 20000) return 'town';
  return city.pop < 1e6 ? 'city' : 'metropolis';
}

function cityInfo(w: World, city: City): CityInfo {
  const geo = w.geo;
  const p = (city.site / SITES) | 0;
  const at = cityLand(w, city);
  const pol = w.polity(w.owner[p]);
  return {
    id: city.id,
    name: city.name,
    cell: geo.cellOf[at],
    population: Math.round(city.pop),
    kind: settlementKind(w, city),
    polity: w.owner[p],
    founded: city.founded,
    capital: pol !== undefined && pol.capital === p && w.cityOf(p) === city,
    port: geo.coastal[at] === 1 && w.uses(p, T.boats),
    walled: city.walled,
    ruined: city.ruined,
    ...(scarred(w, city) ? { scorched: true, ...(city.struck ? { struck: true } : null) } : null),
    ...(w.s.future && !city.ruined ? { seawall: (city.wall ?? 0) > 0, afloat: city.afloat === true, arcology: city.arcology === true, spaceport: city.spaceport === true } : null),
  };
}

function polityInfo(w: World, pol: Polity): PolityInfo {
  const city = w.cityOf(pol.capital);
  const trade = stateTrade(w, pol);
  return {
    id: pol.id,
    name: pol.name,
    hue: pol.hue,
    government: pol.government,
    capital: city ? w.cityCell(city) : w.cellOfProvince(pol.capital),
    ruler: pol.ruler,
    founded: pol.founded,
    population: Math.round(pol.pop),
    areaKm2: Math.round(pol.area),
    overlord: pol.overlord,
    atWarWith: pol.wars.slice(),
    affairs: affairs(w, pol),
    ...(trade ? { trade } : null),
  };
}

export function worldStats(w: World): WorldStats {
  const s = w.s;
  let states = 0;
  let largest = 0;
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    if (pol.provinces < 1) continue;
    if (pol.overlord === 0) states++;
    if (pol.area > largest) largest = pol.area;
  }
  return {
    population: Math.round(s.worldPop),
    urbanShare: s.stats.urban,
    lifeExpectancy: s.stats.lifeExpectancy,
    literacy: s.stats.literacy,
    incomePerHead: s.stats.income,
    states,
    largestStateKm2: Math.round(largest),
    farmingOrigins: s.origins.length,
    internetShare: s.stats.internet,
    warming: s.warming,
    // Counted as the towns of a picture are, so that the two agree.
    millionCities: s.cities.reduce((n, city) => n + (!city.ruined && Math.round(city.pop) >= 1e6 ? 1 : 0), 0),
  };
}

export function snapshot(w: World): WorldSnapshot {
  const camps = blocsOf(w);
  const league = standingLeague(w);
  const trade = worldTrade(w, (e) => course(w, e));
  const geo = w.geo;
  const s = w.s;
  const year = s.year;
  const { shown: people, built } = shown(w);
  const cells: CellLayers = {
    population: new Float32Array(CELLS),
    polity: new Uint16Array(CELLS),
    culture: new Uint16Array(CELLS),
    faith: new Uint16Array(CELLS),
    farmed: new Uint8Array(CELLS),
    forest: new Uint8Array(CELLS),
    urban: new Uint8Array(CELLS),
    light: new Uint8Array(CELLS),
    wealth: new Uint8Array(CELLS),
    strife: new Uint8Array(CELLS),
  };
  const later = s.future !== undefined;
  const acted = s.acts !== undefined && s.acts.length > 0;
  if (acted) cells.ash = new Uint8Array(CELLS);
  // Before the future there is no flood, unless the user has brought one.
  if (later || acted) {
    cells.flood = new Uint8Array(CELLS);
    cells.advanced = new Uint8Array(CELLS);
    for (let l = 0; l < geo.n; l++) cells.flood[geo.cellOf[l]] = w.drowned[l];
    for (const flood of s.deluges ?? []) {
      // The water drains away over its years.
      const left = clamp((flood.until - year) / Math.max(1, flood.until - flood.start), 0, 1);
      for (let i = 0; i < flood.water.length; i += 2) {
        const c = geo.cellOf[flood.water[i]];
        cells.flood[c] = Math.max(cells.flood[c], Math.round(flood.water[i + 1] * left));
      }
    }
  }
  for (let p = 0; p < geo.P; p++) {
    const owner = w.owner[p];
    const culture = w.culture[p];
    const faith = w.faith[p];
    const strife = (w.warUntil[p] > year ? Strife.War : 0) | (w.plagueUntil[p] > year ? Strife.Plague : 0) | (w.famineUntil[p] > year ? Strife.Famine : 0);
    const wealth = wealthByte(w.income[p]);
    const elec = w.elec[p];
    const ahead = later ? advanced(w, p) : 0;
    // Cheap power turns up every lamp.
    const glow = elec > 0 ? elec * w.income[p] * (later && w.uses(p, T.fusion) ? 1.6 : 1) : 0;
    const empty = w.pPop[p] < 1;
    const ash = s.wild !== undefined && w.ashUntil[p] > year;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const l = geo.provCells[i];
      const c = geo.cellOf[l];
      cells.polity[c] = owner;
      if (cells.ash && ash) cells.ash[c] = 255;
      if (empty) continue;
      cells.population[c] = people[l];
      cells.culture[c] = culture;
      cells.faith[c] = faith;
      cells.strife[c] = strife;
      if (cells.advanced) cells.advanced[c] = Math.round(ahead * 255);
      const land = landUse(w, l, p, built[l]);
      cells.farmed[c] = Math.round(land.farmed * 255);
      cells.forest[c] = Math.round(land.forest * 255);
      cells.urban[c] = built[l] > 0 ? Math.max(1, Math.round(land.urban * 255)) : 0;
      if (people[l] >= 1) cells.wealth[c] = wealth;
      // Night light: lit homes per square kilometre, on a log scale. Country that is thinly
      // peopled or poor stays dark from above even where every house has a lamp.
      if (glow > 0) cells.light[c] = Math.round(clamp(log10(1 + ((people[l] / geo.area[l]) * glow) / LIGHT_UNIT) / 2.6, 0, 1) * 255);
      // Poisoned country: grey fields, bare woods and hardly a lamp.
      if (ash) {
        cells.farmed[c] = Math.round(cells.farmed[c] * 0.2);
        cells.forest[c] = Math.round(cells.forest[c] * 0.25);
        cells.light[c] = Math.round(cells.light[c] * 0.15);
      }
    }
  }
  // Forest that nobody lives in still stands.
  for (let p = 0; p < geo.P; p++) {
    if (w.pPop[p] >= 1) continue;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) cells.forest[geo.cellOf[geo.provCells[i]]] = geo.natForest[geo.provCells[i]];
  }

  const cities = s.cities
    .filter((city) => city.pop > 0 || city.ruined)
    // Bombed towns are never the ones left off, however little is left of them.
    .sort((a, b) => Number(scarred(w, b)) - Number(scarred(w, a)) || b.pop - a.pop || a.id - b.id)
    .slice(0, 6000)
    .map((city) => cityInfo(w, city));
  return {
    year,
    cells,
    polities: s.alive
      .map((id) => s.polities[id - 1])
      .filter((pol) => pol.provinces > 0)
      .map((pol) => {
        const bloc = camps.get(pol.id);
        return bloc === undefined ? polityInfo(w, pol) : { ...polityInfo(w, pol), bloc };
      }),
    cities,
    cultures: s.cultures.map((c) => ({ ...c })),
    faiths: s.faiths.map((f) => ({ ...f, followers: Math.round(f.followers) })),
    routes: later ? [...routes(w), ...futureRoutes(w)] : routes(w),
    stats: worldStats(w),
    ...(trade ? { trade } : null),
    ...(later ? { future: futureInfo(w) } : null),
    // A steered world that the user has harmed is still told by the calendar.
    ...(s.wild && !s.wild.steered ? { wild: wildInfo(w) } : null),
    ...(acted ? { acts: s.acts!.map((record) => ({ ...record, act: { ...record.act } })) } : null),
    ...(s.battles ? { battles: s.battles.slice() } : null),
    ...(s.ties?.length ? { ties: s.ties.filter((tie) => !s.polities[tie.a - 1].ended && !s.polities[tie.b - 1].ended).map((tie) => ({ ...tie })) } : null),
    ...(s.uprisings ? { uprisings: s.uprisings.slice() } : null),
    ...(s.scourges ? { scourges: { strikes: Float32Array.from(s.scourges.strikes), names: { ...s.scourges.names }, sent: s.scourges.sent.slice() } } : null),
    ...(league ? { leagues: [{ ...league, members: league.members.filter((id) => !s.polities[id - 1].ended) }] } : null),
    ...(s.warLog ? { warLog: s.warLog.map((war) => ({ ...war, taken: [...war.taken], held: [...war.held], dead: [...war.dead], ...(war.lost ? { lost: [...war.lost] } : null), ...wearOf(w, war.id) }) as typeof war) } : null),
  };
}

/** How near each side of a war still being fought is to giving up. */
function wearOf(w: World, id: number): { wear?: [number, number] } {
  const war = w.s.wars.find((x) => x.id === id);
  const share = (x: number): number => Math.round(clamp(x, 0, 1) * 100) / 100;
  return war ? { wear: [share(war.wearA), share(war.wearB)] } : {};
}

/** Governments that crown, anoint or hail whoever comes to rule them. */
const CROWNS: ReadonlySet<Government> = new Set(['tribe', 'chiefdom', 'city-state', 'kingdom', 'empire', 'theocracy']);

/** A crowning in a state's capital, for as long as the history is no more than a step or a year past it. */
function crowningHere(w: World, pol: Polity | null | undefined, cell: number): { crowning?: { year: number; ruler: string } } {
  if (!pol || pol.crowned === undefined || !CROWNS.has(pol.government) || w.s.year - pol.crowned > Math.max(1, stepLength(pol.crowned))) return {};
  const city = w.cityOf(pol.capital);
  return (city ? w.cityCell(city) : w.cellOfProvince(pol.capital)) === cell ? { crowning: { year: pol.crowned, ruler: pol.ruler } } : {};
}

/** The latest revolt in a town, for as long as it is news: a few years, or a step of history where that is longer. */
function uprisingHere(w: World, cell: number): { uprising?: Uprising } {
  const found = w.s.uprisings?.findLast((u) => u.cell === cell);
  return found && w.s.year - found.year <= Math.max(FRESH_YEARS, stepLength(found.year)) ? { uprising: found } : {};
}

/**
 * What is killing in a province, or has only just stopped. A strike is written down a step after it
 * comes, and someone watching may be a step further on still, so it stays here until its time is
 * behind the history: otherwise the streets would never be seen living through it.
 */
function scourgesHere(w: World, p: number): { scourges?: Scourge[] } {
  const record = w.s.scourges;
  if (!record) return {};
  const cell = w.cellOfProvince(p);
  const here: Scourge[] = [];
  for (let i = 0; i < record.strikes.length; i += STRIDE) {
    if (record.strikes[i + 1] !== cell) continue;
    const scourge = scourgeAt(record, i);
    if (scourge.year + Math.max(scourge.lasts, stepLength(scourge.year)) >= w.s.year) here.push(scourge);
  }
  return here.length ? { scourges: here } : {};
}

function site(w: World, p: number): [number, number] {
  return [w.geo.pLon[p], w.geo.pLat[p]];
}

/** The course of a link as longitude and latitude pairs, starting at `from`. */
function course(w: World, e: number): number[] {
  const geo = w.geo;
  const to = geo.edgeTo[e];
  const from = geo.edgeTo[geo.edgeBack[e]];
  const points = [...site(w, from)];
  // Sea links keep their course on the link that runs from the lower numbered province.
  const forward = geo.edgePath[e] >= 0;
  const holder = forward ? e : geo.edgeBack[e];
  if (geo.edgePath[holder] >= 0) {
    const start = geo.edgePath[holder];
    const count = geo.edgePathLen[holder];
    for (let i = 0; i < count; i++) {
      const j = forward ? start + i : start + count - 1 - i;
      points.push(geo.seaPath[j * 2], geo.seaPath[j * 2 + 1]);
    }
  }
  points.push(...site(w, to));
  // One unbroken line even across the date line: longitudes may run past 180.
  for (let i = 2; i < points.length; i += 2) {
    while (points[i] - points[i - 2] > 180) points[i] -= 360;
    while (points[i - 2] - points[i] > 180) points[i] += 360;
  }
  return points;
}

function routes(w: World): Route[] {
  const geo = w.geo;
  const out: Route[] = [];
  const ranked: number[] = [];
  for (let p = 0; p < geo.P; p++) if (w.parent[p] >= 0 && w.flow[p] >= 1500) ranked.push(p);
  ranked.sort((a, b) => w.flow[b] - w.flow[a] || a - b);
  for (const p of ranked.slice(0, 2600)) {
    const e = w.parent[p];
    const q = geo.edgeTo[e];
    const sea = geo.edgeKind[e] >= EdgeKind.Coast;
    const kind = sea ? 'sea' : Math.min(w.rail[p], w.rail[q]) > 0.3 ? 'rail' : Math.min(w.road[p], w.road[q]) > 0.3 ? 'road' : 'track';
    out.push({ kind, points: course(w, e), weight: clamp((log10(w.flow[p]) - 3) / 4, 0.05, 1) });
  }
  // Between markets: the busiest link across each frontier of two trading worlds.
  const between = new Map<number, number>();
  for (let p = 0; p < geo.P; p++) {
    if (w.pPop[p] < 1) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const q = geo.edgeTo[e];
      if (q < p || w.hub[q] === w.hub[p] || w.edgeDays[e] > 1e8 || w.pPop[q] < 1) continue;
      const key = Math.min(w.hub[p], w.hub[q]) * 65536 + Math.max(w.hub[p], w.hub[q]);
      const old = between.get(key);
      if (old === undefined || Math.min(w.access[p], w.access[q]) > Math.min(w.access[geo.edgeTo[geo.edgeBack[old]]], w.access[geo.edgeTo[old]])) between.set(key, e);
    }
  }
  const links = [...between.values()]
    .map((e) => ({ e, size: Math.min(w.access[geo.edgeTo[geo.edgeBack[e]]], w.access[geo.edgeTo[e]]) }))
    .filter((x) => x.size >= 3000)
    .sort((a, b) => b.size - a.size || a.e - b.e)
    .slice(0, 300);
  for (const { e, size } of links) {
    const p = geo.edgeTo[geo.edgeBack[e]];
    const q = geo.edgeTo[e];
    const sea = geo.edgeKind[e] >= EdgeKind.Coast;
    const kind = sea ? 'sea' : Math.min(w.rail[p], w.rail[q]) > 0.3 ? 'rail' : Math.min(w.road[p], w.road[q]) > 0.3 ? 'road' : 'track';
    out.push({ kind, points: course(w, e), weight: clamp((log10(size) - 3) / 4, 0.05, 1) });
  }
  // Air: every great city that flies is joined to the two nearest cities greater than itself.
  const flying = w.s.cities.filter((city) => city.pop >= 400000 && !city.ruined && w.uses((city.site / SITES) | 0, T.flight)).sort((a, b) => b.pop - a.pop || a.id - b.id).slice(0, 160);
  flying.forEach((city, i) => {
    const p = (city.site / SITES) | 0;
    const nearest = flying
      .slice(0, i)
      .map((other) => ({ other, km: greatCircleKm(geo.pLon[p], geo.pLat[p], geo.pLon[(other.site / SITES) | 0], geo.pLat[(other.site / SITES) | 0]) }))
      .filter((x) => x.km > 150)
      .sort((a, b) => a.km - b.km)
      .slice(0, 2);
    for (const { other } of nearest) {
      const q = (other.site / SITES) | 0;
      const points = [...site(w, p), ...site(w, q)];
      if (points[2] - points[0] > 180) points[2] -= 360;
      if (points[0] - points[2] > 180) points[2] += 360;
      out.push({ kind: 'air', points, weight: clamp((log10(city.pop) - 5) / 2.5, 0.05, 1) });
    }
  });
  return out;
}

/** Whether the straight way between two places stays on dry land, but for a strait or a bay. */
function overLand(w: World, from: [number, number], to: [number, number]): boolean {
  let dLon = to[0] - from[0];
  if (dLon > 180) dLon -= 360;
  else if (dLon < -180) dLon += 360;
  let wet = 0;
  for (let i = 1; i < 12; i++) {
    const cell = cellAt(from[0] + (dLon * i) / 12, from[1] + ((to[1] - from[1]) * i) / 12);
    if (!(w.earth.flags[cell] & Flag.Land)) wet++;
  }
  return wet <= 1;
}

/** Floating trains between great cities, and the way up from each spaceport. */
function futureRoutes(w: World): Route[] {
  const geo = w.geo;
  const out: Route[] = [];
  const home = (city: City) => (city.site / SITES) | 0;
  const served = w.s.cities
    .filter((city) => city.pop >= 600000 && !city.ruined && w.uses(home(city), T.maglev))
    .sort((a, b) => b.pop - a.pop || a.id - b.id)
    .slice(0, 110);
  served.forEach((city, i) => {
    const p = home(city);
    const near = served
      .slice(0, i)
      .filter((other) => geo.pLandmass[home(other)] === geo.pLandmass[p])
      .map((other) => ({ other, km: greatCircleKm(geo.pLon[p], geo.pLat[p], geo.pLon[home(other)], geo.pLat[home(other)]) }))
      .filter((x) => x.km > 100 && x.km < 1600 && overLand(w, site(w, p), site(w, home(x.other))))
      .sort((a, b) => a.km - b.km)
      .slice(0, 2);
    for (const { other } of near) {
      const points = [...site(w, p), ...site(w, home(other))];
      if (points[2] - points[0] > 180) points[2] -= 360;
      if (points[0] - points[2] > 180) points[2] += 360;
      out.push({ kind: 'maglev', points, weight: clamp((log10(city.pop) - 5) / 2.5, 0.2, 1) });
    }
  });
  const busy = clamp(0.35 + log10(1 + w.s.future!.orbit) / 8, 0.35, 1);
  for (const city of spaceports(w)) {
    const c = w.cityCell(city);
    const lon = cellLon(c);
    const lat = cellLat(c);
    // Rockets leave eastwards, with the turn of the Earth, and bend towards the pole of their side.
    const tilt = lat >= 0 ? 1 : -1;
    out.push({ kind: 'space', points: [lon, lat, lon + 2, lat + 2.5 * tilt, lon + 6, lat + 4.6 * tilt, lon + 12, lat + 5.8 * tilt, lon + 20, lat + 6.2 * tilt], weight: busy });
  }
  return out;
}

/** The habitable cell nearest to a grid cell, for looking at the sea or the ice. */
function nearestLand(w: World, cell: number): number {
  const geo = w.geo;
  if (geo.landOf[cell] >= 0) return geo.landOf[cell];
  const lon = cellLon(cell);
  const lat = cellLat(cell);
  let best = 0;
  let bestD = Infinity;
  for (let p = 0; p < geo.P; p++) {
    let dLon = Math.abs(geo.pLon[p] - lon);
    if (dLon > 180) dLon = 360 - dLon;
    const d = dLon * dLon + (geo.pLat[p] - lat) ** 2;
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  return geo.sites[best * SITES];
}

export function place(w: World, cell: number): PlaceContext {
  const geo = w.geo;
  const s = w.s;
  const year = s.year;
  const onLand = cell >= 0 && cell < CELLS && geo.landOf[cell] >= 0;
  const l = nearestLand(w, Math.min(CELLS - 1, Math.max(0, cell)));
  const p = geo.prov[l];
  const { shown: people, built } = shown(w);
  const population = onLand ? people[l] : 0;

  let here: City | undefined;
  for (let k = 0; k < SITES; k++) {
    const i = w.cityAt[p * SITES + k];
    if (i < 0 || !onLand || cityLand(w, s.cities[i]) !== l) continue;
    here = s.cities[i];
  }
  const settlement = here && (here.pop > 0 || here.ruined) ? cityInfo(w, here) : null;

  // The nearest town of any size, looking a few provinces around.
  let nearest: PlaceContext['nearestCity'] = null;
  const seen = new Set<number>([p]);
  const queue = [p];
  for (let i = 0; i < queue.length && i < 60; i++) {
    const at = queue[i];
    for (let k = 0; k < SITES; k++) {
      const ci = w.cityAt[at * SITES + k];
      if (ci < 0) continue;
      const city = s.cities[ci];
      if (city === here || city.ruined || city.pop < 1000) continue;
      const c = w.cityCell(city);
      const km = greatCircleKm(cellLon(cell), cellLat(cell), cellLon(c), cellLat(c));
      if (!nearest || km < nearest.distanceKm) nearest = { name: city.name, population: Math.round(city.pop), distanceKm: Math.round(km), cell: c };
    }
    for (let e = geo.edgeStart[at]; e < geo.edgeStart[at + 1]; e++) {
      const q = geo.edgeTo[e];
      if (geo.edgeKind[e] > EdgeKind.Coast || seen.has(q)) continue;
      seen.add(q);
      queue.push(q);
    }
  }

  const pol = w.polity(w.owner[p]);
  let cultureId = w.culture[p];
  if (!cultureId) for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1] && !cultureId; e++) cultureId = w.culture[geo.edgeTo[e]];
  const culture = s.cultures[(cultureId || 1) - 1];
  const faithRecord = w.faith[p] ? s.faiths[w.faith[p] - 1] : null;
  const faith: FaithInfo | null = faithRecord ? { ...faithRecord, followers: Math.round(faithRecord.followers) } : null;

  const techniques: Technique[] = [];
  if (population >= 1) for (let t = 0; t < TECHNIQUES.length; t++) if (w.uses(p, t)) techniques.push(TECHNIQUES[t]);

  // Town and country differ: split the province's averages so that they still add up.
  const townShare = w.cityShare[p];
  const inTown = here && people[l] > 0 ? clamp(here.pop / people[l], 0, 1) : 0;
  const premium = 1 + 0.5 * (1 - townShare);
  const townIncome = w.income[p] * premium;
  const countryIncome = townShare < 0.98 ? (w.income[p] - townShare * townIncome) / (1 - townShare) : w.income[p];
  const income = inTown * townIncome + (1 - inTown) * countryIncome;
  const farms = w.uses(p, T.farming) || w.uses(p, T.herding);
  const ind = w.ind[p];
  // Of those who do not live in a town nearly all work the land until machines free them.
  const countryFarm = clamp(0.94 - 0.8 * ind * ramp(w.income[p], 1500, 25000), 0.03, 0.97);
  const townFarm = farms ? clamp(0.25 - 0.3 * ind - 0.00004 * (here?.pop ?? 0), 0.01, 0.25) : 0.9;
  const farmShare = inTown * townFarm + (1 - inTown) * countryFarm;
  const craft = clamp(0.3 + 0.25 * ind - 0.3 * ramp(w.income[p], 12000, 45000), 0.12, 0.6);
  const industryShare = (1 - farmShare) * craft;

  const germ = w.uses(p, T['germ-theory']);
  const e0 = clamp(w.e0[p] + (germ ? inTown * 1.5 : -inTown * 3), 15, s.future ? 110 : 90);
  const land = onLand ? landUse(w, l, p, built[l]) : { farmed: 0, forest: 0, urban: 0 };
  const boost = (share: number) => clamp(share * (1 + 0.4 * inTown * (1 - share)), 0, 1);

  const grows: string[] = [];
  const keeps: string[] = [];
  if (onLand && w.farm[l] > 0) {
    if (w.uses(p, T.farming)) for (let k = 0; k < 8; k++) if (w.crops[p] & (1 << k) && geo.cropSuit[l * 8 + k] >= 80) grows.push(CROPS[k]);
    if (w.uses(p, T.herding)) {
      const c = geo.cellOf[l];
      for (let k = 0; k < 8; k++) {
        if (!(w.beasts[p] & (1 << k))) continue;
        // Camels belong to dry country and llamas to the heights.
        if (BEASTS[k] === 'camel' && w.earth.rain[c] > 700) continue;
        if (BEASTS[k] === 'llama' && w.earth.elevation[c] < 1200) continue;
        keeps.push(BEASTS[k]);
      }
    }
  }

  const notables: Notable[] = [];
  for (const id of s.living) {
    const n = s.notables[id - 1];
    if (n.cell === cell) notables.push(publicNotable(n));
  }

  const trade = onLand ? placeTrade(w, p) : undefined;

  return {
    seed: s.seed,
    year,
    cell,
    population: Math.round(population),
    settlement,
    nearestCity: nearest,
    polity: pol && onLand ? polityInfo(w, pol) : null,
    culture: { ...culture },
    faith,
    techniques,
    economy: { incomePerHead: Math.round(income), farmShare, industryShare, serviceShare: 1 - farmShare - industryShare },
    health: { lifeExpectancy: e0, childMortality: childMortality(e0), birthsPerWoman: w.tfr[p], literacy: clamp(w.literacy[p] * (1 + 0.6 * inTown), 0, 0.995) },
    land,
    transport: {
      road: w.road[p] > 0.3,
      rail: w.rail[p] > 0.3 && (inTown > 0 || w.rail[p] > 0.7),
      port: settlement !== null && settlement.port,
      airport: here !== undefined && here.pop >= 150000 && w.uses(p, T.flight),
    },
    has: { electricity: boost(w.elec[p]), car: w.car[p] * (1 - 0.2 * inTown), phone: boost(w.phone[p]), internet: boost(w.net[p]) },
    strife: { war: w.warUntil[p] > year, plague: w.plagueUntil[p] > year, famine: w.famineUntil[p] > year },
    ...scourgesHere(w, p),
    ...uprisingHere(w, cell),
    ...crowningHere(w, onLand ? pol : null, cell),
    ...(trade ? { trade } : null),
    grows,
    keeps,
    notables,
    ...(s.future ? { future: { seaRise: seaLevel(w), flooded: onLand ? w.drowned[l] / 255 : 0, warming: s.warming } } : null),
    ...(s.wild
      ? {
          wild: {
            burnt: here && scarred(w, here) ? year - here.scorched! : -1,
            fallout: onLand && w.ashUntil[p] > year,
            ...(here && scarred(w, here) && here.struck ? { struck: true } : null),
            ...(here && scarred(w, here) && rebuilt(here) ? { rebuilt: true } : null),
            dark: onLand && w.darkUntil[p] > year,
            peak: here ? Math.round(here.peak) : 0,
          },
        }
      : null),
  };
}

/** A cell with people in it, picked in proportion to how many live there. */
export function somewhere(w: World, salt: number): number {
  const geo = w.geo;
  const { shown: people } = shown(w);
  let total = 0;
  for (let l = 0; l < geo.n; l++) total += people[l];
  let pick = roll(w.seedHash, salt, 9001) * total;
  for (let l = 0; l < geo.n; l++) {
    pick -= people[l];
    if (pick <= 0 && people[l] >= 1) return geo.cellOf[l];
  }
  for (let l = geo.n - 1; l >= 0; l--) if (people[l] >= 1) return geo.cellOf[l];
  return geo.cellOf[0];
}

/** What the page may know of a notable: everything but the day they are going to die. */
export function publicNotable(n: NotableRecord): Notable {
  return { id: n.id, name: n.name, female: n.female, role: n.role, born: n.born, died: n.died, cell: n.cell, polity: n.polity, deed: n.deed, ...(n.served ? { served: { ...n.served } } : null), ...(n.fell === undefined ? null : { fell: n.fell }) };
}

/** One notable by number, alive or dead, or null if there is none. */
export function notableOf(w: World, id: number): Notable | null {
  const n = w.s.notables[id - 1];
  return n ? publicNotable(n) : null;
}
