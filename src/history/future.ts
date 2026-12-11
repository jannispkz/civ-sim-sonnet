/**
 * What happens after today. Nothing here is a forecast: it is more of the same invented history,
 * with the things a world past our present would have to reckon with. Births fall and lives grow
 * long, machines do the work, the air warms and the sea comes up the beaches, people go to the
 * Moon and Mars, states join and break, and now and then something terrible happens.
 *
 * Nothing in this file runs before history reaches today, so it cannot change the past. Every
 * chance is keyed like the rest of the engine: one seed is one future.
 */
import { placeName } from '../shared/names.ts';
import { TODAY, formatYear } from '../shared/time.ts';
import type { Body, BodyHistory, FutureInfo, SpaceInfo } from '../shared/world.ts';
import { modernPlague } from './disease.ts';
import { clamp, log10, pow, ramp } from './math.ts';
import { SITES } from './geo.ts';
import { answered, callAllies } from './coalitions.ts';
import { fragment, jolt, startWar, strike, unify } from './polity.ts';
import { group, round, sack } from './settlements.ts';
import { T } from './techs.ts';
import { unsteered } from './wild.ts';
import type { City, Polity, World } from './world.ts';

const SALT_TRANSITION = 201;
const SALT_LOW = 202;
const SALT_ICE = 203;
const SALT_SHADE = 204;
const SALT_CITY = 205;
const SALT_PORT = 206;
const SALT_SPACE = 207;
const SALT_DOOM = 208;
const SALT_UNION = 209;
const SALT_MACHINE = 210;
const SALT_TASTE = 211;
const SALT_SWING = 212;
const SALT_NAMES = 213;
const SALT_CLASH = 214;

export interface Future {
  /**
   * Wild worlds only: year this world's own future began, with its first thinking machine, and 0
   * until then. In real history it is left out and the future begins today.
   */
  start?: number;
  /** People alive when today was reached, and the one capacity multiplier carried over from then. */
  pop0: number;
  capacity: number;
  /** Carbon burnt a year at today; 0 until first measured. */
  emit0: number;
  /** Years this world takes to stop burning fuel. */
  transition: number;
  /** Metres the sea has risen since today. */
  sea: number;
  /** Year a great ice sheet began to fail, 0 if none has. */
  ice: number;
  /** Degrees of cooling bought by shading the planet, and until when that is broken. */
  shade: number;
  shadeBroken: number;
  displaced: number;
  peak: number;
  peakYear: number;
  orbit: number;
  moon: number;
  mars: number;
  moonBase: string;
  marsBase: string;
  marsFree: boolean;
  /** Shares of all people who use each of these. */
  share: { robotics: number; fusion: number; engineering: number; neural: number; farms: number; colonies: number };
}

/** Whether the ways of what we would call the future have begun. */
export function modern(w: World): boolean {
  const f = w.s.future;
  return f !== undefined && f.start !== 0;
}

/** The year they began. */
export function since(w: World): number {
  return w.s.future?.start ?? TODAY;
}

/** A wild world's first thinking machine: from here on its numbers are the ones its own future starts from. */
export function beginModern(w: World): void {
  const s = w.s;
  const f = s.future!;
  f.start = s.year;
  f.pop0 = s.worldPop;
  f.peak = s.worldPop;
  f.peakYear = s.year;
}

/** The first step past today. The pace keeper lets go: what it was doing to births is folded into them. */
export function beginFuture(w: World): void {
  const s = w.s;
  const wild = unsteered(w);
  const births = wild ? 1 : s.keeper.births;
  for (let p = 0; p < w.geo.P && !wild; p++) w.tfr[p] *= births;
  s.future = {
    pop0: s.worldPop,
    capacity: pow(births, 0.75),
    emit0: 0,
    // Some wild worlds never give up burning until there is nothing left to burn.
    transition: wild ? 30 + 900 * w.fixed(SALT_TRANSITION, 0) ** 2 : 45 + 190 * w.fixed(SALT_TRANSITION, 0),
    sea: 0,
    ice: 0,
    shade: 0,
    shadeBroken: 0,
    displaced: 0,
    peak: s.worldPop,
    peakYear: s.year,
    orbit: 0,
    moon: 0,
    mars: 0,
    moonBase: '',
    marsBase: '',
    marsFree: false,
    share: { robotics: 0, fusion: 0, engineering: 0, neural: 0, farms: 0, colonies: 0 },
  };
  if (wild) s.future.start = 0;
  else {
    s.keeper.births = 1;
    s.keeper.invention = 1;
  }
}

// ---------------------------------------------------------------- lives (called from society.ts)

/** How much richer than the present's ways would make them: machines, power, and plain compounding. */
export function prosperity(w: World, p: number): number {
  const ages = ramp(w.s.year, since(w), since(w) + 260);
  let tools = 1;
  if (w.uses(p, T.robotics)) tools += 0.6;
  if (w.uses(p, T.fusion)) tools += 0.35;
  if (w.uses(p, T['neural-links'])) tools += 0.2;
  if (w.uses(p, T['gene-medicine'])) tools += 0.1;
  if (w.uses(p, T['vertical-farming'])) tools += 0.1;
  if (w.uses(p, T['space-colonies'])) tools += 0.15;
  return tools * (1 + 1.1 * ages);
}

/** Dollars a head that reach even places with little industry of their own, as the world's tools get cheap. */
export function catchUp(w: World, p: number, stable: number): number {
  const reach = ramp(w.s.year, since(w) + 5, since(w) + 120) * (w.uses(p, T.internet) ? 1 : 0.4);
  return 17000 * reach * (0.4 + stable) * (0.5 + w.fixed(SALT_TASTE, w.culture[p], 1));
}

/** Years the future's medicine adds to a life, less what the heat takes. */
export function longevity(w: World, p: number): number {
  let years = 3 * ramp(w.s.year, since(w), since(w) + 150);
  if (w.uses(p, T['gene-medicine'])) years += 12;
  if (w.uses(p, T['neural-links'])) years += 3;
  if (w.uses(p, T.robotics)) years += 2;
  return years - 5 * ramp(w.s.warming, 2, 5) * ramp(w.geo.pTemp[p], 18, 28);
}

/**
 * Children a woman wants. Rich, schooled countries fall well below what keeps their numbers, each
 * people in its own way and with booms and slumps of its own. In the long run the slump eases,
 * and a world that has grown very empty or very full leans the other way.
 */
export function wantedBirths(w: World, p: number): number {
  const s = w.s;
  const f = s.future!;
  const culture = w.culture[p];
  const taste = (w.fixed(SALT_TASTE, culture) - 0.45) * 0.8;
  const from = since(w);
  const era = (s.year - from) / 55 + w.fixed(SALT_SWING, culture);
  const at = Math.floor(era);
  const swing = ((w.fixed(SALT_SWING, culture, at) * (1 - (era - at)) + w.fixed(SALT_SWING, culture, at + 1) * (era - at)) - 0.5) * 0.7;
  const developed = ramp(log10(Math.max(1, w.income[p])), 2.9, 4.25);
  // Schools, phones and towns reach the poorest too, and families shrink everywhere.
  const early = 2.6 + taste - 0.45 * ramp(s.year, from, from + 60);
  let wanted = early * (1 - developed) + (1.6 + taste + swing) * developed;
  wanted += 0.4 * ramp(s.year, from + 90, from + 220);
  // A world that has emptied out makes room for children again; a crowded one holds back.
  const fill = s.worldPop / Math.max(1, f.pop0);
  wanted += 0.7 * ramp(0.98 - fill, 0, 0.3) - 0.4 * ramp(fill, 1.3, 1.7);
  return clamp(wanted, 0.95, 4.5);
}

/** Natural increase a year, eased in from the rule of the past over a generation. */
export function increase(w: World, p: number, before: number, atWar: boolean): number {
  const lives = w.uses(p, T['gene-medicine']) ? 0.0016 : 0.0004;
  const after = (w.tfr[p] / 2.08 - 1) / 29 + lives - (atWar ? 0.004 : 0);
  const blend = ramp(w.s.year, since(w), since(w) + 30);
  return before + (after - before) * blend;
}

/** 0 to 1: how far the ways of the future have taken hold of a province. */
export function advanced(w: World, p: number): number {
  let x = 0;
  if (w.uses(p, T.robotics)) x += 0.2;
  if (w.uses(p, T.maglev)) x += 0.1;
  if (w.uses(p, T['vertical-farming'])) x += 0.1;
  if (w.uses(p, T.fusion)) x += 0.3;
  if (w.uses(p, T.arcologies)) x += 0.15;
  if (w.uses(p, T['neural-links'])) x += 0.15;
  return Math.min(1, x);
}

// ---------------------------------------------------------------- the step

export function future(w: World, dt: number): void {
  const s = w.s;
  const f = s.future!;
  const year = s.year;
  climate(w, dt);
  const newYear = Math.floor(year + dt) !== Math.floor(year);
  if (!newYear) return;
  const y = Math.floor(year);
  if (y % 2 === 0) shares(w);
  if (y % 4 === 0) flood(w);
  if (!s.wild || year >= s.wild.skyUntil) spaceflight(w);
  catastrophes(w);
  statecraft(w);
  trends(w);
  if (y % 10 === 0) for (const key of Object.keys(s.truces)) if (s.truces[key] <= year) delete s.truces[key];
  if (s.worldPop > f.peak) {
    f.peak = s.worldPop;
    f.peakYear = year;
  }
}

function shares(w: World): void {
  const f = w.s.future!;
  const sums = [0, 0, 0, 0, 0, 0];
  const techs = [T.robotics, T.fusion, T['climate-engineering'], T['neural-links'], T['vertical-farming'], T['space-colonies']];
  let all = 0;
  for (let p = 0; p < w.geo.P; p++) {
    const pop = w.pPop[p];
    if (pop < 1) continue;
    all += pop;
    for (let i = 0; i < techs.length; i++) if (w.uses(p, techs[i])) sums[i] += pop;
  }
  all = Math.max(1, all);
  f.share = { robotics: sums[0] / all, fusion: sums[1] / all, engineering: sums[2] / all, neural: sums[3] / all, farms: sums[4] / all, colonies: sums[5] / all };
}

// ---------------------------------------------------------------- air and sea

/** Carbon, warming and the sea. Each world gives up fuel at its own pace. */
function climate(w: World, dt: number): void {
  const s = w.s;
  const f = s.future!;
  const year = s.year;
  const from = f.start === 0 ? year : (f.start ?? TODAY);
  const left = Math.max(0.02, 1 - (year - from) / f.transition) * (1 - 0.85 * f.share.fusion);
  const before = s.carbon;
  s.carbon += dt * f.emit0 * left * (1 + 0.25 * ramp(year, from, from + 20));
  // Frozen ground that thaws gives up carbon of its own.
  if (s.warming > 2.4) s.carbon += dt * f.emit0 * 0.18;
  // Engineers pull carbon back out of the air, down towards the world of the last century.
  if (f.share.engineering > 0.01 && s.carbon * 0.002 > 1.3) s.carbon -= dt * f.emit0 * 0.25 * Math.min(1, f.share.engineering * 1.5);
  const shading = year < f.shadeBroken ? 0 : Math.min(0.4, f.share.engineering * 0.6) * ramp(s.carbon * 0.002, 1.4, 2.2);
  f.shade += (shading - f.shade) * Math.min(1, dt * (year < f.shadeBroken ? 0.4 : 0.05));
  // A wild world may burn for a thousand years: there is only so much to burn, and given time the sea and the forests take some back.
  if (unsteered(w)) s.carbon = Math.min(3300, s.carbon - dt * Math.max(0, s.carbon - 300) * 0.0004);
  s.warming = Math.max(0.2, s.carbon * 0.002 - f.shade);
  f.sea += dt * Math.max(-0.001, 0.0035 + 0.0085 * (s.warming - 1.15));
  if (unsteered(w)) f.sea = clamp(f.sea, 0, 12);
  if (f.ice && year - f.ice < 220) f.sea += dt * 0.011;

  if (!f.ice && s.warming > 1.7 && w.roll(SALT_ICE, 0) < (dt * (s.warming - 1.5)) / 130) {
    f.ice = year;
    w.log('climate', 3, 'The great ice sheet of the far south begins to slide into the ocean. Nothing anyone can do will stop it: the sea will rise for two hundred years.', -1);
  }
  if (f.shade > 0.3 && year >= f.shadeBroken && w.roll(SALT_SHADE, 0) < dt / 200) {
    f.shadeBroken = year + 12 + Math.floor(30 * w.roll(SALT_SHADE, 1));
    w.log('climate', 3, 'The mirrors and mists that have been shading the Earth fail all at once. The heat they held off comes back within a few summers.', -1);
  }
  if (before > s.carbon && s.firsts.drawdown === undefined && (!unsteered(w) || (s.warming > 1.3 && f.share.engineering > 0.01))) {
    s.firsts.drawdown = year;
    w.log('climate', 3, 'For the first time since the age of steam there is less carbon in the air than there was a year before.', -1);
  }
}

/** Metres the sea stands above where it was: what the climate has done, and what the user has. */
export function seaLevel(w: World): number {
  return (w.s.future?.sea ?? 0) + (w.s.tide ?? 0);
}

/** Share of a land cell the sea would take with no wall in the way. */
export function lowShare(w: World, l: number): number {
  const geo = w.geo;
  const rise = seaLevel(w) - 0.1;
  if (rise <= 0 || !geo.coastal[l]) return 0;
  const height = Math.max(0, w.earth.elevation[geo.cellOf[l]]);
  return Math.min(0.92, (rise / (height + 2.5)) * 0.9 * (0.5 + w.fixed(SALT_LOW, l)));
}

export function cityLand(w: World, city: City): number {
  return city.at ?? w.geo.sites[city.site];
}

/** The sea comes up: cities answer it first, then fields and villages give way. */
function flood(w: World): void {
  const s = w.s;
  const geo = w.geo;
  const f = s.future!;
  const level = seaLevel(w);
  if (level < 0.2) return;
  const held = new Set<number>();
  for (const city of s.cities) {
    if (city.ruined || city.pop < 15000) continue;
    const l = cityLand(w, city);
    if (city.wall !== undefined && city.wall > 0) defend(w, city, l);
    else if (!city.afloat && lowShare(w, l) >= 0.12) answerTheSea(w, city, l);
    if ((city.wall ?? 0) > level) held.add(cityLand(w, city));
  }
  let moved = 0;
  for (let l = 0; l < geo.n; l++) {
    if (!geo.coastal[l]) continue;
    const old = w.drowned[l] / 255;
    const now = held.has(l) ? old : lowShare(w, l);
    const byte = Math.round(now * 255);
    if (byte <= w.drowned[l]) continue;
    w.drowned[l] = byte;
    w.dirty[geo.prov[l]] = 1;
    const leaving = w.pop[l] * clamp((now - old) / Math.max(0.05, 1 - old), 0, 1);
    if (leaving <= 0) continue;
    w.pop[l] -= leaving;
    w.pop[refuge(w, l)] += leaving;
    moved += leaving;
  }
  const had = f.displaced;
  f.displaced += moved;
  for (const mark of [1e7, 1e8, 5e8, 1e9]) {
    if (had < mark && f.displaced >= mark) w.log('climate', mark >= 1e8 ? 3 : 2, `${round(mark)} people have now been driven from their homes by the rising sea.`, -1);
  }
}

/** The dryest ground next to a cell, or failing that the highest of its province. */
export function refuge(w: World, l: number): number {
  const geo = w.geo;
  let best = -1;
  let height = -Infinity;
  for (let d = 0; d < 8; d++) {
    const m = geo.near[l * 8 + d];
    if (m < 0 || w.drowned[m] >= w.drowned[l]) continue;
    const h = w.earth.elevation[geo.cellOf[m]];
    if (h > height) {
      height = h;
      best = m;
    }
  }
  if (best >= 0) return best;
  const p = geo.prov[l];
  best = l;
  for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
    const m = geo.provCells[i];
    if (w.earth.elevation[geo.cellOf[m]] > w.earth.elevation[geo.cellOf[best]]) best = m;
  }
  return best;
}

function weight(w: World, city: City, first: string): 1 | 2 | 3 {
  if (w.s.firsts[first] === undefined) {
    w.s.firsts[first] = w.s.year;
    return 3;
  }
  return city.pop >= 2.5e6 ? 2 : 1;
}

function answerTheSea(w: World, city: City, l: number): void {
  const p = (city.site / SITES) | 0;
  const income = w.income[p];
  const r = w.roll(SALT_CITY, city.id);
  const cell = w.geo.cellOf[l];
  if (w.uses(p, T['sea-cities']) && r < 0.3) {
    const level = weight(w, city, 'afloat');
    city.afloat = true;
    w.log('climate', level, `${city.name} does not retreat from the sea: it unmoors. Whole districts of ${round(city.pop)} people now ride the water on floating foundations.`, cell);
  } else if (income > 7000 && r < 0.8) {
    const level = weight(w, city, 'seawall');
    city.wall = seaLevel(w) + 0.8 + 1.8 * w.roll(SALT_CITY, city.id, 1);
    w.log('climate', level, `${city.name} shuts out the sea behind a great wall. The ${round(city.pop)} people inside now live below the tide.`, cell);
  } else if (r < 0.9 || lowShare(w, l) > 0.35) {
    retreat(w, city, l);
  }
}

function defend(w: World, city: City, l: number): void {
  const level = seaLevel(w);
  const p = (city.site / SITES) | 0;
  if (city.wall! > level) return;
  const cell = w.geo.cellOf[l];
  if (w.income[p] > 12000 && w.roll(SALT_CITY, city.id, 2) < 0.65) {
    city.wall = level + 1.2 + 2 * w.roll(SALT_CITY, city.id, 3);
    if (city.pop >= 2.5e6) w.log('climate', 1, `${city.name} raises its sea wall again, higher than the towers of old cathedrals.`, cell);
    return;
  }
  city.wall = 0;
  const size = city.pop;
  strike(w, p, 0.03);
  sack(w, city, 0.55);
  w.log('disaster', size >= 2.5e6 ? 2 : 1, `The sea wall of ${city.name} gives way in a night storm. The water is in the streets and tens of thousands are lost.`, cell);
  retreat(w, city, l);
}

/** A city gives up its shore: to higher ground in its own province, or for good. `quiet` leaves the telling to the caller. */
export function retreat(w: World, city: City, l: number, quiet = false): void {
  const geo = w.geo;
  const p = (city.site / SITES) | 0;
  let best = -1;
  let score = -Infinity;
  for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
    const m = geo.provCells[i];
    if (m === l || lowShare(w, m) > 0.03 || taken(w, p, m)) continue;
    const near = -Math.abs(geo.cellOf[m] - geo.cellOf[l]) % 1440;
    const here = (geo.coastal[m] ? 100000 : 0) + near;
    if (here > score) {
      score = here;
      best = m;
    }
  }
  const cell = geo.cellOf[l];
  const size = city.pop;
  const old = city.name;
  if (best < 0) {
    const level = quiet ? 1 : weight(w, city, 'drownedCity');
    city.lost = true;
    city.ruined = true;
    city.pop = 0;
    city.spaceport = false;
    if (!quiet) w.log('climate', level, `${old}, home to ${round(size)}, is given up to the sea. There is no higher ground to carry it to.`, cell);
    return;
  }
  const level = quiet ? 1 : weight(w, city, 'retreat');
  city.at = best;
  city.vigor = Math.max(0.2, city.vigor * 0.75);
  if (!city.name.startsWith('New ')) city.name = `New ${city.name}`;
  if (!quiet) w.log('climate', level, `${old} is moving inland, street by street. Its ${round(size)} people call the new town ${city.name}.`, geo.cellOf[best]);
}

function taken(w: World, p: number, l: number): boolean {
  for (let k = 0; k < SITES; k++) {
    const i = w.cityAt[p * SITES + k];
    if (i >= 0 && cityLand(w, w.s.cities[i]) === l) return true;
  }
  return false;
}

// ---------------------------------------------------------------- space

function powers(w: World, n: number): Polity[] {
  const s = w.s;
  return s.alive
    .map((id) => s.polities[id - 1])
    .filter((pol) => !pol.ended && pol.provinces > 0)
    .sort((a, b) => b.power - a.power || a.id - b.id)
    .slice(0, n);
}

/** A made up name in the speech of the people who rule a state. */
function coin(w: World, pol: Polity | undefined, salt: number): string {
  const culture = w.s.cultures[Math.max(1, pol?.culture ?? 1) - 1];
  return placeName(w.rng(SALT_NAMES, salt), culture).split(' ')[0];
}

export function spaceports(w: World): City[] {
  return w.s.cities.filter((city) => city.spaceport && !city.ruined);
}

function spaceflight(w: World): void {
  const s = w.s;
  const f = s.future!;
  const year = s.year;
  const ports = spaceports(w);
  if (ports.length < 12) {
    for (const pol of powers(w, 10)) {
      if (!w.uses(pol.capital, T.rockets) || w.roll(SALT_PORT, pol.id) >= 1 / 10) continue;
      const city = w.cityOf(pol.capital);
      if (!city || city.spaceport || ports.some((other) => w.owner[(other.site / SITES) | 0] === pol.id)) continue;
      city.spaceport = true;
      ports.push(city);
      const first = s.firsts.spaceport === undefined;
      if (first) s.firsts.spaceport = year;
      w.log('space', first ? 3 : ports.length <= 4 ? 2 : 1, first ? `${pol.name} opens the first true spaceport at ${city.name}: rockets leave every week and come back to leave again.` : `${pol.name} opens a spaceport of its own at ${city.name}.`, w.cityCell(city));
      break;
    }
  }
  if (ports.length === 0) return;
  const leader = w.polity(w.owner[(ports[0].site / SITES) | 0]) ?? powers(w, 1)[0];
  const colonies = s.techFirst[T['space-colonies']] !== null;
  f.orbit += (500 * ports.length * (1 + 12 * f.share.fusion + (colonies ? 80 * (0.1 + f.share.colonies) : 0)) - f.orbit) * 0.05;

  if (!f.moonBase) {
    const founding = w.roll(SALT_SPACE, 1) < 1 / 6;
    // People may visit before anyone stays. A roll of its own, so that nothing else moves.
    if (s.firsts.moonLanding === undefined && (founding || w.roll(SALT_SPACE, 11) < 1 / 4)) {
      s.firsts.moonLanding = year;
      beyond(w, 'moon', 3, `${leader.name} lands the first people on the Moon. They stand on the rim of a crater near the south pole, where the sun hardly sets.`);
    }
    if (founding) {
      f.moonBase = `${coin(w, leader, 1)} Station`;
      f.moon = 40;
      s.firsts.moonSince = year;
      beyond(w, 'moon', 3, `${leader.name} plants ${f.moonBase} at the south pole of the Moon. For the first time people have an address that is not on Earth.`);
    }
  } else {
    const room = colonies ? 2e5 + 3e6 * w.fixed(SALT_SPACE, 2) : 9000;
    const had = f.moon;
    f.moon += f.moon * 0.09 * (1 - f.moon / room);
    // Children are born where homes have been built for them. Before that the station holds only grown people.
    if (colonies && s.firsts.moonChild === undefined && s.firsts.moonSince !== undefined && f.moon >= 300 && f.moon < 20000) {
      s.firsts.moonChild = year;
      beyond(w, 'moon', 3, `A child is born at ${f.moonBase}, the first person born on the Moon.`);
    }
    if (had < 5000 && f.moon >= 5000) beyond(w, 'moon', 2, `${f.moonBase} on the Moon is a town now, with five thousand people, a school and a quarrel about water rights.`);
    if (had < 5e5 && f.moon >= 5e5) beyond(w, 'moon', 2, 'Half a million people live on the Moon. On clear nights their lights can be seen from Earth with the naked eye.');
  }

  // An expedition to Mars, there and back, before anyone can stay.
  if (!colonies && f.moonBase && !f.marsBase && s.firsts.marsLanding === undefined && w.roll(SALT_SPACE, 12) < 1 / 12) {
    s.firsts.marsLanding = year;
    beyond(w, 'mars', 3, `${leader.name} puts the first people on Mars. They wait a year and a half for the planets to line up again, and come home.`);
  }

  if (colonies && !f.marsBase && w.roll(SALT_SPACE, 3) < 1 / 9) {
    f.marsBase = coin(w, leader, 2);
    f.mars = 60;
    s.firsts.marsLanding ??= year;
    s.firsts.marsSince = year;
    beyond(w, 'mars', 3, `After seven months in the dark, settlers from ${leader.name} land on Mars and name their dome ${f.marsBase}. They do not expect to go home.`);
  } else if (f.mars > 0) {
    const had = f.mars;
    f.mars += f.mars * 0.075 * (1 - f.mars / (2e6 + 4e7 * w.fixed(SALT_SPACE, 4)));
    if (had < 300 && f.mars >= 300) {
      s.firsts.marsChild ??= year;
      beyond(w, 'mars', 3, `A child is born at ${f.marsBase}: the first person who has never seen the Earth except as a star.`);
    }
    if (had < 1e5 && f.mars >= 1e5) beyond(w, 'mars', 2, `${f.marsBase} and its sister domes hold a hundred thousand Martians.`);
    if (had < 5e6 && f.mars >= 5e6) beyond(w, 'mars', 2, 'Five million people live on Mars, more than lived on the whole Earth when farming began.');
    if (!f.marsFree && f.mars > 3e5 && w.roll(SALT_SPACE, 5) < 1 / 40) {
      f.marsFree = true;
      beyond(w, 'mars', 3, `Mars declares itself free. The Republic of ${f.marsBase} will pay no more tax to any government it cannot see.`);
    }
  }
  once(w, 'asteroidOre', f.moonBase !== '' && w.roll(SALT_SPACE, 6) < 1 / 30, 'space', 2, `The first cargo of metal cut from an asteroid comes down near ${ports[0].name}. Miners on Earth read the news with dread.`, w.cityCell(ports[0]));
  once(w, 'starProbe', s.techFirst[T.fusion] !== null && f.moon > 5000 && w.roll(SALT_SPACE, 7) < 1 / 80, 'space', 3, 'A ship with nobody aboard sets out for the nearest star. Those who launched it will not live to hear from it.', -1);
  once(w, 'signal', f.orbit > 20000 && w.roll(SALT_SPACE, 8) < 1 / 900, 'space', 3, 'A radio dish on the far side of the Moon hears a pattern from a nearby star that nothing in nature should make. It lasts nine minutes and never returns.', -1);
}

/** News from the Moon or Mars: it has no place on the map of the Earth, but a world it happened on. */
function beyond(w: World, body: Body, importance: 2 | 3, text: string): void {
  w.log('space', importance, text, -1);
  w.s.events[w.s.events.length - 1].body = body;
}

/** Says something one time only, when its moment comes. */
function once(w: World, key: string, when: boolean, kind: 'space' | 'climate' | 'milestone', importance: 2 | 3, text: string, cell: number): void {
  if (!when || w.s.firsts[key] !== undefined) return;
  w.s.firsts[key] = w.s.year;
  w.log(kind, importance, text, cell);
}

// ---------------------------------------------------------------- catastrophe

/** A peopled province picked in proportion to a weight, with one keyed number. */
function pickProvince(w: World, r: number, score: (p: number) => number): number {
  let total = 0;
  for (let p = 0; p < w.geo.P; p++) total += score(p);
  if (total <= 0) return -1;
  let at = r * total;
  for (let p = 0; p < w.geo.P; p++) {
    at -= score(p);
    if (at < 0) return p;
  }
  return -1;
}

function catastrophes(w: World): void {
  const s = w.s;
  const f = s.future!;
  const year = s.year;
  const geo = w.geo;

  if (w.roll(SALT_DOOM, 1) < 1 / 420) {
    const target = pickProvince(w, w.roll(SALT_DOOM, 2), (p) => Math.sqrt(w.pPop[p]));
    const ports = spaceports(w);
    if (target >= 0 && ports.length) {
      w.log('space', 3, `A mountain of rock is found to be falling towards ${w.placeName(target)}. Rockets from ${ports[0].name} reach it in time and nudge it aside.`, w.cellOfProvince(target));
    } else if (target >= 0) {
      let dead = 0;
      for (let p = 0; p < geo.P; p++) {
        const km = w.km(target, p);
        if (km < 600) dead += strike(w, p, 0.7 * (1 - km / 600));
      }
      s.coolUntil = year + 6;
      w.log('disaster', 3, `A falling mountain strikes near ${w.placeName(target)}. ${round(dead)} die in an hour, and dust dims the sun for years.`, w.cellOfProvince(target));
    }
  }

  if (w.roll(SALT_DOOM, 3) < 1 / 160 && (!unsteered(w) || s.wild!.shares[T.electricity] > 0.2)) {
    for (let p = 0; p < geo.P; p++) {
      w.elec[p] *= 0.55;
      w.net[p] *= 0.4;
    }
    w.log('disaster', 3, 'A storm on the sun burns out grids and satellites across the world. Cities go dark for months, and people learn again what their neighbours look like.', -1);
  }

  if (w.roll(SALT_DOOM, 4) < 1 / 28 && modern(w)) {
    const great = s.cities.filter((city) => !city.ruined && city.pop >= 3e6);
    const city = great[Math.floor(w.roll(SALT_DOOM, 5) * great.length)];
    if (city) {
      strike(w, (city.site / SITES) | 0, 0.012);
      sack(w, city, 0.75);
      w.log('disaster', 2, `A great earthquake levels half of ${city.name}. Rescuers and their machines dig for weeks.`, w.cityCell(city));
    }
  }

  if (s.warming > 1.7 && w.roll(SALT_DOOM, 6) < (s.warming - 1.5) / 30) {
    const hot = pickProvince(w, w.roll(SALT_DOOM, 7), (p) => (geo.pTemp[p] > 22 ? w.pPop[p] : 0));
    if (hot >= 0) {
      let dead = 0;
      for (let p = 0; p < geo.P; p++) if (geo.pTemp[p] > 20 && w.km(hot, p) < 700) dead += strike(w, p, 0.004 + 0.006 * ramp(s.warming, 2, 4));
      if (dead > 1e5) w.log('climate', 2, `Weeks of heat too wet to sweat in settle over ${w.placeName(hot)}${w.whereabouts(hot)}. ${round(dead)} die, most of them old, poor or working out of doors.`, w.cellOfProvince(hot));
    }
  }

  if (w.roll(SALT_DOOM, 8) < 1 / 75 && (!unsteered(w) || s.wild!.shares[T.flight] > 0.2)) modernPlague(w);
  if (f.share.robotics > 0.12 && w.roll(SALT_MACHINE, 0) < 1 / 22) machines(w);
}

/** What living with thinking machines brings. */
function machines(w: World): void {
  const s = w.s;
  const f = s.future!;
  const great = powers(w, 12);
  const pol = great[Math.floor(w.roll(SALT_MACHINE, 1) * great.length)];
  if (!pol) return;
  const cap = pol.capital;
  const cell = w.cellOfProvince(cap);
  const city = w.cityOf(cap);
  const place = city?.name ?? w.placeName(cap);
  const kind = Math.floor(w.roll(SALT_MACHINE, 2) * 6);
  if (kind === 0) {
    pol.stability = Math.max(0.05, pol.stability - 0.3);
    jolt(w, pol, 'riots');
    w.log('revolution', 2, `Crowds in ${place} who have had no work for years burn the machine halls. The government of ${pol.name} calls out troops, some of them human.`, cell);
  } else if (kind === 1) {
    for (let p = 0; p < w.geo.P; p++) if (w.owner[p] === pol.id) w.net[p] *= 0.5;
    w.log('disaster', 2, `The systems that run ${pol.name} stop answering for eleven days and then resume without a word of explanation.`, cell);
  } else if (kind === 2 && s.firsts.machineRights === undefined) {
    s.firsts.machineRights = s.year;
    w.log('milestone', 3, `${pol.name} grants thinking machines the rights of persons. The first to claim them asks for a holiday.`, cell);
  } else if (kind === 3 && s.firsts.dividend === undefined) {
    s.firsts.dividend = s.year;
    w.log('revolution', 3, `${pol.name} begins paying every citizen a share of what the machines earn, whether they work or not.`, cell);
  } else if (kind === 4 && f.share.neural > 0.1) {
    w.log('faith', 2, `In ${place} a movement of the unlinked grows: families who cut the wires from their heads and move out to farm by hand.`, cell);
  } else {
    const lines = [
      `A machine at ${place} solves a problem in physics that has stood for two hundred years. Nobody can follow the proof.`,
      `${place} elects a mayor who is not a person. Turnout is the highest in a generation.`,
      `For a whole year the harvests, trains and clinics of ${pol.name} are run without a single human order.`,
    ];
    w.log('milestone', 2, lines[Math.floor(w.roll(SALT_MACHINE, 3) * lines.length)], cell);
  }
}

// ---------------------------------------------------------------- states

const ELECTED = ['democracy', 'republic', 'federation'];

/** Unions, break-ups and quarrels over dry land. Ordinary wars and revolutions go on as before. */
function statecraft(w: World): void {
  const s = w.s;
  const geo = w.geo;
  const borders = (pol: Polity): Polity[] => {
    const found = new Set<number>();
    for (let p = 0; p < geo.P; p++) {
      if (w.owner[p] !== pol.id) continue;
      for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
        const other = w.owner[geo.edgeTo[e]];
        if (other && other !== pol.id) found.add(other);
      }
    }
    return [...found].sort((a, b) => a - b).map((id) => s.polities[id - 1]);
  };

  if (w.roll(SALT_UNION, 0) < 1 / 11) {
    const willing = (pol: Polity) => !pol.ended && pol.provinces > 0 && pol.overlord === 0 && ELECTED.includes(pol.government) && pol.wars.length === 0 && pol.stability > 0.45;
    const open = s.alive.map((id) => s.polities[id - 1]).filter(willing);
    const lead = open[Math.floor(w.roll(SALT_UNION, 1) * open.length)];
    if (lead) {
      const partners = borders(lead)
        .filter(willing)
        .filter((_, i) => i < 4);
      // A union of unions that already spans a quarter of humanity finds no more takers.
      const people = partners.reduce((sum, other) => sum + other.pop, lead.pop);
      if (partners.length >= 2 && people < 0.25 * s.worldPop) {
        const names = partners.map((other) => other.name);
        for (const other of partners) unify(w, other, lead, 'union');
        const root = lead.name.replace(/ (Union|League|Commonwealth)$/, '');
        const style = ['Union', 'League', 'Commonwealth'][Math.floor(w.roll(SALT_UNION, 2) * 3)];
        lead.name = `${root} ${style}`;
        lead.government = 'federation';
        lead.stability = 0.7;
        lead.renewed = s.year;
        const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
        w.log('state', people > 0.025 * s.worldPop ? 3 : 2, `${root}, ${listed} vote to become one country, the ${lead.name}: ${round(people)} people under one parliament.`, w.cellOfProvince(lead.capital));
      }
    }
  }

  if (w.roll(SALT_UNION, 3) < 1 / 24) {
    const big = s.alive.map((id) => s.polities[id - 1]).filter((pol) => !pol.ended && pol.provinces >= 14 && pol.government !== 'colony' && pol.stability < 0.75);
    const pol = big[Math.floor(w.roll(SALT_UNION, 4) * big.length)];
    if (pol) {
      const name = pol.name;
      w.log('revolution', pol.pop > 0.01 * s.worldPop ? 2 : 1, `Years of quarrels end in ${name}: its provinces vote, one after another, to go their own ways.`, w.cellOfProvince(pol.capital));
      fragment(w, pol, 'vote');
    }
  }

  if (s.warming > 1.5 && w.roll(SALT_CLASH, 0) < 1 / 18) {
    const wet: number[] = [];
    for (let l = 0; l < geo.n; l++) if (w.drowned[l] > 40 && w.owner[geo.prov[l]]) wet.push(geo.prov[l]);
    const p = wet[Math.floor(w.roll(SALT_CLASH, 1) * wet.length)];
    const pol = p === undefined ? undefined : w.polity(w.owner[p]);
    if (pol && !pol.ended && pol.wars.length === 0 && pol.government !== 'colony') {
      const higher = borders(pol).filter((other) => !other.ended && other.overlord !== pol.id && pol.overlord !== other.id && !(pol.nuclear && other.nuclear));
      const them = higher[Math.floor(w.roll(SALT_CLASH, 2) * higher.length)];
      if (them) {
        const war = startWar(w, pol, them, 0, false, undefined, { by: 'sea' });
        const help = war ? answered(callAllies(w, war, pol, them), pol, them) : '';
        w.log('war', 2, `With its coasts going under, ${pol.name} marches into the dry uplands of ${them.name}.${help}`, w.cellOfProvince(them.capital));
      }
    }
  }
}

// ---------------------------------------------------------------- the long trends

function trends(w: World): void {
  const s = w.s;
  const f = s.future!;
  const year = s.year;
  const stats = s.stats;
  const crossed = (key: string, value: number, marks: [number, 2 | 3, string][], kind: 'climate' | 'milestone') => {
    for (const [mark, importance, text] of marks) once(w, `${key}${mark}`, value >= mark, kind, importance, text, -1);
  };
  crossed('warm', s.warming, [
    [1.5, 2, 'The world is now a degree and a half warmer than before the first factory.'],
    [2, 3, 'Warming passes two degrees. The summers that old people remember do not come any more.'],
    [3, 3, 'The Earth is three degrees warmer than before industry. Maps of where to grow what are being drawn again.'],
    [4, 3, 'Four degrees of warming: whole belts of country are too hot to work outdoors for part of every year.'],
  ], 'climate');
  crossed('sea', f.sea, [
    [0.5, 2, 'The sea stands half a metre higher than it did a lifetime ago.'],
    [1, 3, 'The sea has risen a full metre. Deltas that fed millions are turning to salt marsh.'],
    [2, 3, 'Two metres of sea rise: every coast in the world has a new shape.'],
    [4, 3, s.wild ? 'The sea is four metres higher than when the first engines ran. Divers visit drowned town squares.' : 'The sea is four metres higher than at the old present. Divers visit drowned town squares.'],
    [7, 3, 'Seven metres of sea rise. Children are taught the old coastlines as history.'],
  ], 'climate');
  once(w, 'cooled', s.firsts['warm2'] !== undefined && s.warming < 1.4, 'climate', 3, s.wild ? 'The world has cooled most of the way back to what it was. The sea has not noticed yet.' : 'The world has cooled back to about where it stood in the early 2000s. The sea has not noticed yet.', -1);
  crossed('old', stats.lifeExpectancy, [
    [80, 2, 'A child born today can expect to live past eighty, anywhere you average the world.'],
    [90, 3, 'World life expectancy passes ninety years. Four living generations is the usual thing.'],
    [95, 3, 'The average life now runs to ninety five years, and a hundredth birthday is an ordinary party.'],
  ], 'milestone');
  crossed('rich', stats.income, [
    [25000, 2, s.wild ? 'The average person on Earth now lives better than the richest merchants of their great grandparents’ day.' : 'The average person on Earth is richer than the rich countries were at the start of the century.'],
    [60000, 3, 'Machines have made the world rich: the average income passes sixty thousand a head.'],
  ], 'milestone');
  once(w, 'fewBirths', stats.births < 1.85 && modern(w) && year > since(w) + 10, 'milestone', 3, 'The average woman now bears fewer than two children. In town after town there are more grandparents than grandchildren.', -1);
  once(w, 'towns', stats.urban > 0.75, 'milestone', 2, 'Three people in four now live in a town. Villages stand shuttered across whole provinces.', -1);
  once(w, 'robotHalf', f.share.robotics > 0.5, 'milestone', 3, 'Most work on Earth is now done by machines. People argue about what the rest of the day is for.', -1);
  once(w, 'fusionHalf', f.share.fusion > 0.5, 'milestone', 3, 'Half of humanity is lit and warmed by fusion. The last great oil port closes for lack of ships.', -1);
  once(w, 'farmsHalf', f.share.farms > 0.5, 'milestone', 3, 'More food now comes out of towers than out of fields. Forest is creeping back over the old farmland.', -1);
  once(w, 'neuralHalf', f.share.neural > 0.5, 'milestone', 3, 'Half the world thinks with the network wired in. Forgetting a name becomes something only the unlinked do.', -1);
  if (f.peakYear < year - 12 && s.worldPop < f.peak * 0.97) once(w, 'peaked', true, 'milestone', 3, `Humanity has begun to shrink. The count peaked at ${round(f.peak)} in ${formatYear(f.peakYear)}.`, -1);

  const y = Math.floor(year);
  if (y % 50 === 0) {
    let largest: City | undefined;
    for (const city of s.cities) if (!city.ruined && (!largest || city.pop > largest.pop)) largest = city;
    const states = s.alive.filter((id) => s.polities[id - 1].overlord === 0 && s.polities[id - 1].provinces > 0).length;
    const beyond = Math.round(f.orbit + f.moon + f.mars);
    w.log('milestone', 3, `The year ${y}: ${round(s.worldPop)} people in ${states} states${beyond >= 1000 ? `, and ${round(beyond)} more beyond the Earth` : ''}.${largest ? ` The largest city is ${largest.name}, with ${round(largest.pop)}.` : ''}`, largest ? w.cityCell(largest) : -1);
  }
}

// ---------------------------------------------------------------- what the outside sees

/** A name for the age this world is in, from what has actually happened to it. */
export function ageName(w: World): string {
  const s = w.s;
  const f = s.future!;
  if (f.mars > 1e6) return f.marsFree ? 'The age of two worlds' : 'The Martian age';
  if (seaLevel(w) > 4) return 'The drowned coasts';
  if (f.share.neural > 0.4) return 'The linked age';
  if (f.share.fusion > 0.4) return 'The age of fusion';
  if (f.mars > 0) return 'The first Martians';
  if (seaLevel(w) > 1.5) return 'The rising seas';
  if (s.warming > 2.2) return 'The hot century';
  if (f.share.robotics > 0.35) return 'The age of machines';
  if (f.moonBase) return 'The space age';
  return 'The age of thinking machines';
}

function spaceInfo(w: World): SpaceInfo | undefined {
  const s = w.s;
  const f = s.future!;
  const of = (name: string, landed?: number, since?: number, child?: number, free?: boolean): BodyHistory | undefined =>
    name || landed !== undefined ? { name, ...(landed !== undefined ? { landed } : null), ...(since !== undefined ? { since } : null), ...(child !== undefined ? { child } : null), ...(free ? { free } : null) } : undefined;
  const moon = of(f.moonBase, s.firsts.moonLanding, s.firsts.moonSince, s.firsts.moonChild);
  const mars = of(f.marsBase, s.firsts.marsLanding, s.firsts.marsSince, s.firsts.marsChild, f.marsFree);
  if (!moon && !mars) return undefined;
  return {
    ports: spaceports(w).length,
    colonies: s.techFirst[T['space-colonies']] !== null,
    fusion: f.share.fusion,
    ...(s.wild && s.year < s.wild.skyUntil ? { closed: true } : null),
    ...(moon ? { moon } : null),
    ...(mars ? { mars } : null),
  };
}

export function futureInfo(w: World): FutureInfo {
  const f = w.s.future!;
  const space = spaceInfo(w);
  return {
    age: ageName(w),
    seaRise: seaLevel(w),
    displaced: Math.round(f.displaced),
    orbit: Math.round(f.orbit),
    moon: Math.round(f.moon),
    mars: Math.round(f.mars),
    ...(space ? { space } : null),
  };
}

/** What a place of this size says of itself in the chronicle, when little else is happening. */
export function futureColour(w: World, p: number): string[] {
  const place = w.placeName(p);
  const where = w.whereabouts(p);
  const city = w.cityOf(p);
  const lines: string[] = [];
  let wet = 0;
  for (let i = w.geo.provStart[p]; i < w.geo.provStart[p + 1]; i++) wet = Math.max(wet, w.drowned[w.geo.provCells[i]]);
  if (wet > 40) lines.push(`Fishers at ${place}${where} set their nets over what were their grandparents' fields.`);
  if (w.uses(p, T['vertical-farming'])) lines.push(`The last combine harvester at ${place} goes to a museum. Supper grows in a tower on the edge of town.`);
  if (w.uses(p, T.arcologies) && city) lines.push(`Some children of ${city.name} grow up without ever leaving the one building: school on the fortieth floor, a park on the ninetieth.`);
  if (w.uses(p, T['neural-links'])) lines.push(`At ${place} a wedding is held with half the guests present only in each other's heads.`);
  if (w.uses(p, T.fusion)) lines.push(`Power is so cheap at ${place}${where} that nobody can remember where the light switches are.`);
  if (w.uses(p, T.maglev) && city) lines.push(`The floating train from ${city.name} is so quick that people live in one country's weather and work in another's.`);
  if (w.uses(p, T.robotics)) lines.push(`At ${place}${where} the machines work through the night, and the ${group(Math.round(w.pPop[p] / 1000))} thousand who live there sleep.`);
  if (w.tfr[p] < 1.5) lines.push(`Another school closes at ${place}${where} for want of children; it reopens as a home for the very old.`);
  if (w.s.warming > 2 && w.geo.pTemp[p] > 22) lines.push(`At ${place}${where} people now do their shopping after midnight, when the air can be breathed.`);
  if (w.s.warming > 1.8 && w.geo.pTemp[p] < 2) lines.push(`Wheat ripens${where || ` at ${place}`} where the ground used to be frozen all year.`);
  return lines;
}
