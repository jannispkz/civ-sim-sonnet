/**
 * States. They form around towns, grow as far as their messengers and armies can travel, fight
 * their neighbours, and break when they are stretched too far, ruled too long by one tired
 * house, or beaten. Nothing here knows any real country: geography, numbers and the traits of
 * each ruler decide.
 */
import { Biome, Flag } from '../shared/earth.ts';
import { personName, placeName } from '../shared/names.ts';
import { hashString, mix } from '../shared/rng.ts';
import { cellAt, cellLat, cellLon } from '../shared/grid.ts';
import { STRAIT_NAMES } from '../shared/goods.ts';
import { ARMS_TECHNIQUES, BATTLE_MEMORY, armsOf, calledTo, fallenOf, fallsAt } from '../shared/war.ts';
import { Cause, PULLS, type BreakCause, type Battle, type Fall, type Government, type Jolt, type Obituary, type Peril, type Pull, type StateAffairs, type WarCause, type WarEnd, type WarRecord } from '../shared/world.ts';
import { answered, breakLeague, callAllies, congress, councils, greatCamps, names, openGreatWar, sameLeague, settle } from './coalitions.ts';
import { blocsOf, diplomacy, faithless, forgetState, mayBow, patronsOf, submit, tieBetween, tributariesOf } from './diplomacy.ts';
import { EdgeKind, SITES } from './geo.ts';
import { modern } from './future.ts';
import { Heap } from './heap.ts';
import { clamp, pow, ramp } from './math.ts';
import { dismay } from './money.ts';
import { addNotable } from './people.ts';
import { round, sack } from './settlements.ts';
import { shoresOf, straitBetween, troubledStraits } from './straits.ts';
import { T } from './techs.ts';
import { rose } from './uprisings.ts';
import { forget, ruinOfStates, unsteered } from './wild.ts';
import type { Polity, War, World } from './world.ts';

const SALT_FOUND = 61;
const SALT_ACT = 62;
const SALT_CLAIM = 63;
const SALT_ATTACK = 64;
const SALT_DECLARE = 65;
const SALT_RULER = 66;
const SALT_NAME = 67;
const SALT_SHOCK = 68;
const SALT_COLLAPSE = 69;
const SALT_UNITE = 76;
const SALT_SECEDE = 70;
const SALT_FREE = 71;
const SALT_REVOLT = 72;
const SALT_SACK = 74;
const SALT_REFORM = 75;
const SALT_FIELD = 77;
const SALT_LEAD = 78;
const SALT_BOW = 79;
const SALT_DISTRUST = 80;
const SALT_FLEET = 607;

const worst = new Float32Array(65536);
// For each state, worked out afresh every step: the strength of those who would stand by it, and of those who are doing so.
const guard = new Float64Array(65536);
const backing = new Float64Array(65536);
/** The camps as they stand this step, kept only while there is a cold war for them to be camps of. */
let camps: Map<number, number> | undefined;
let great: number[] = [];
const heap = new Heap(4096);
/** Of the attacks that fail, how large a part were armies that came and were driven off. */
const REPULSED = 0.6;

const ELECTED: Government[] = ['republic', 'democracy', 'federation'];

/** A state of this many provinces or more can break apart below this stability. */
const BREAKS_BELOW = 0.22;
const BREAKS_FROM = 6;
/** A state with this much of mankind and this many provinces may come apart however steady it is. */
const TOO_VAST = 0.22;
const VAST_FROM = 8;
/** Below this an age of print can overthrow its rulers. */
const REVOLT_BELOW = 0.4;
/** Below this its neighbours pick quarrels with it twice as readily. */
const PREY_BELOW = 0.35;
/** Rulers past these are quicker to war: any with `ZEALOUS` against another faith. */
const ZEALOUS = 0.6;
const WARLIKE = 0.67;
/** Years a setback is remembered, and how many at most. */
const JOLT_MEMORY = 30;
const JOLTS = 5;

/** Writes down that something shook (or steadied) a state. Nothing in the history reads it back. */
export function jolt(w: World, pol: Polity, what: Jolt['what'], other?: string): void {
  const kept = (pol.jolts ?? []).filter((j) => j.year > w.s.year - JOLT_MEMORY).slice(1 - JOLTS);
  kept.push({ year: w.s.year, what, ...(other ? { other } : null) });
  pol.jolts = kept;
}

function recent(w: World, pol: Polity): Jolt[] {
  return (pol.jolts ?? []).filter((j) => j.year > (pol.ended || w.s.year) - JOLT_MEMORY).map((j) => ({ ...j }));
}

export function politics(w: World, dt: number): void {
  tally(w);
  succession(w);
  found(w, dt);
  const span = diplomacy(w, dt);
  if (span) councils(w, span);
  muster(w);
  act(w, dt);
  if (w.s.straits) fleets(w, dt);
  wars(w, dt);
  order(w, dt);
}

export function createPolity(w: World, capital: number, government: Government, culture: number, faith: number, overlord = 0): Polity | undefined {
  const s = w.s;
  const id = s.polities.length + 1;
  if (id > 65000) return undefined;
  const rng = w.rng(SALT_NAME, id);
  const people = s.cultures[Math.max(1, culture) - 1];
  const city = w.cityOf(capital);
  let name = government === 'city-state' && city ? city.name : placeName(rng, people).split(' ')[0];
  for (let tries = 0; tries < 5 && s.alive.some((other) => s.polities[other - 1].name === name); tries++) name = placeName(rng, people).split(' ')[0];
  const pol: Polity = {
    id,
    name,
    hue: Math.floor(w.fixed(SALT_NAME, id) * 360),
    government,
    capital,
    ruler: '',
    rulerId: 0,
    rulerDies: 0,
    martial: 0.5,
    admin: 0.5,
    zeal: 0.5,
    curiosity: 0.5,
    founded: s.year,
    ended: 0,
    overlord,
    culture: culture || 1,
    faith,
    stability: 0.6,
    exhaustion: 0,
    wars: [],
    reigns: 0,
    rebel: -1,
    span: 110 + 240 * w.fixed(SALT_NAME, id, 1),
    renewed: s.year,
    peakArea: 0,
    hailed: 0,
    acclaimed: -1e9,
    forced: false,
    abolished: false,
    nuclear: false,
    pop: 0,
    area: 0,
    provinces: 0,
    power: 0,
    townsfolk: 0,
    income: 500,
    reach: 20,
    far: 0,
    foreign: 0,
  };
  // People go on paying with the money they had, whoever rules them now.
  const before = w.polity(overlord || w.owner[capital]);
  if (before?.money) pol.money = { ...before.money };
  s.polities.push(pol);
  s.alive.push(id);
  crown(w, pol);
  return pol;
}

/** A new ruler: a name in the people's speech and four traits that bend what the state does. */
function crown(w: World, pol: Polity): void {
  const s = w.s;
  const rng = w.rng(SALT_RULER, pol.id * 512 + pol.reigns);
  pol.reigns++;
  pol.crowned = s.year;
  const culture = s.cultures[pol.culture - 1];
  const elected = ELECTED.includes(pol.government);
  const female = rng.chance(elected && s.year > 1900 ? 0.25 : 0.1);
  pol.ruler = personName(rng, culture, female);
  pol.martial = rng.next();
  pol.admin = rng.next();
  pol.zeal = rng.next();
  pol.curiosity = rng.next();
  pol.rulerDies = s.year + (elected || pol.government === 'colony' ? 4 + rng.next() * 8 : 3 + rng.next() * 30);
  pol.rulerId = 0;
  // Only rulers of states that matter are remembered by name.
  if (pol.pop >= 0.004 * s.worldPop || pol.provinces >= 14) {
    const city = w.cityOf(pol.capital);
    const record = addNotable(w, { name: pol.ruler, female, role: 'ruler', age: rng.range(22, 50), cell: city ? w.cityCell(city) : w.cellOfProvince(pol.capital), polity: pol.id, deed: `${elected ? 'led' : 'ruled'} ${pol.name}` });
    record.dies = Math.max(record.dies, pol.rulerDies);
    pol.rulerId = record.id;
  }
}

function succession(w: World): void {
  const s = w.s;
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    if (pol.ended || s.year < pol.rulerDies) continue;
    succeed(w, pol);
  }
}

/** The ruler is gone, and the state takes another. */
export function succeed(w: World, pol: Polity): void {
  const s = w.s;
  if (pol.rulerId) s.notables[pol.rulerId - 1].dies = Math.min(s.notables[pol.rulerId - 1].dies, s.year + (ELECTED.includes(pol.government) ? 20 : 0));
  const old = pol.ruler;
  crown(w, pol);
  if (ELECTED.includes(pol.government) || pol.government === 'colony') return;
  // Thrones do not always pass quietly, least of all among the tribes.
  const shock = (pol.government === 'tribe' ? 0.25 : 0.12) * w.roll(SALT_RULER, pol.id);
  pol.stability = Math.max(0.02, pol.stability - shock);
  if (shock > 0.08) jolt(w, pol, 'succession');
  if (pol.hailed && shock > 0.08) w.log('person', 1, `${old} of ${pol.name} dies; ${pol.ruler} takes the throne against rivals.`, w.cellOfProvince(pol.capital));
}

function uses(w: World, pol: Polity, tech: number): boolean {
  return w.uses(pol.capital, tech);
}

/** Sums over each state's provinces, its strength, and how far it can govern. */
function tally(w: World): void {
  const geo = w.geo;
  const s = w.s;
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    pol.pop = pol.area = pol.provinces = pol.townsfolk = pol.income = pol.far = pol.foreign = 0;
    pol.rebel = -1;
    worst[id] = 0;
  }
  for (let p = 0; p < geo.P; p++) {
    const id = w.owner[p];
    if (!id) continue;
    const pol = s.polities[id - 1];
    const pop = w.pPop[p];
    pol.pop += pop;
    pol.area += geo.pArea[p];
    pol.provinces++;
    pol.townsfolk += w.cityShare[p] * pop;
    pol.income += w.income[p] * pop;
    const d = w.days[p];
    if (d > pol.reach) pol.far += pop;
    const foreign = w.culture[p] !== pol.culture;
    if (foreign) pol.foreign += pop;
    if (p !== pol.capital) {
      const score = (d > 1e8 ? 3 : d / Math.max(1, pol.reach)) + (foreign ? 0.8 : 0) + 0.8 * w.roll(SALT_SECEDE, p);
      if (score > worst[id]) {
        worst[id] = score;
        pol.rebel = p;
      }
    }
  }
  let kept = 0;
  for (let i = 0; i < s.alive.length; i++) {
    const pol = s.polities[s.alive[i] - 1];
    if (pol.provinces === 0 || pol.ended) {
      finish(w, pol);
      continue;
    }
    s.alive[kept++] = pol.id;
    pol.income = pol.pop > 0 ? pol.income / pol.pop : 500;
    if (pol.area > pol.peakArea) pol.peakArea = pol.area;
    const cap = pol.capital;
    let arms = 1;
    if (w.uses(cap, T.bronze)) arms *= 1.25;
    if (w.uses(cap, T.riding)) arms *= pol.government === 'tribe' ? 2.1 : 1.35;
    if (w.uses(cap, T.iron)) arms *= 1.35;
    if (w.uses(cap, T.gunpowder)) arms *= 1.7;
    arms *= 1 + 2.5 * w.ind[cap];
    // Wild worlds: an empire that has stopped the clock, or one run by machines, has no equal.
    const unrivalled = s.wild !== undefined && (s.wild.seal === pol.id || s.wild.helm === pol.id);
    if (unrivalled) arms *= 3;
    if (w.uses(cap, T.railways)) arms *= 1.2;
    if (w.uses(cap, T.automobile)) arms *= 1.3;
    if (w.uses(cap, T.flight)) arms *= 1.25;
    if (w.uses(cap, T.robotics)) arms *= 1.4;
    pol.power = pow(Math.max(1, pol.pop), 0.85) * arms * (0.5 + pol.stability) * (0.75 + 0.5 * pol.martial) * Math.sqrt(pol.income / 600);
    // A conqueror the user sent leads it (see gifts.ts).
    if (pol.drive) pol.power *= pol.drive;
    if (w.uses(cap, T.nuclear) && pol.pop > 0.01 * s.worldPop) pol.nuclear = true;
    // How many days away a province can be and still be governed.
    let reach = 16;
    if (w.uses(cap, T.writing)) reach += 14;
    if (w.uses(cap, T.wheel)) reach += 5;
    if (w.uses(cap, T.roads)) reach += 36;
    if (w.uses(cap, T.coinage)) reach += 26;
    if (w.uses(cap, T.riding)) reach += pol.government === 'tribe' ? 30 : 8;
    if (w.uses(cap, T.paper)) reach += 8;
    if (w.uses(cap, T.printing)) reach += 10;
    if (w.uses(cap, T.gunpowder)) reach += 8;
    if (w.uses(cap, T.telegraph)) reach += 120;
    if (w.uses(cap, T.radio)) reach += 200;
    pol.reach = reach * (0.75 + 0.5 * pol.admin) * (unrivalled ? 3.5 : 1);
  }
  s.alive.length = kept;
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    const lord = w.polity(pol.overlord);
    // A colony has the mother country's fleets and soldiers behind it.
    if (lord && !lord.ended) pol.power += 0.5 * lord.power;
    else if (pol.overlord) pol.overlord = 0;
  }
  for (const tie of s.ties ?? []) {
    // Tribute is silver and soldiers for the one it is paid to.
    if (tie.kind === 'tribute' && !s.polities[tie.a - 1].ended && !s.polities[tie.b - 1].ended) s.polities[tie.a - 1].power += 0.15 * s.polities[tie.b - 1].power;
  }
  // A colony has borrowed strength and no will of its own: it is not one of the great powers.
  great = s.alive
    .filter((id) => !s.polities[id - 1].overlord)
    .sort((a, b) => s.polities[b - 1].power - s.polities[a - 1].power || a - b)
    .slice(0, 8);
}

/** Reckons who stands behind whom, before any army moves. */
function muster(w: World): void {
  const s = w.s;
  for (const id of s.alive) guard[id] = backing[id] = 0;
  for (const tie of s.ties ?? []) {
    const a = s.polities[tie.a - 1];
    const b = s.polities[tie.b - 1];
    if (tie.kind === 'rivalry' || a.ended || b.ended) continue;
    guard[b.id] += 0.3 * a.power;
    if (tie.kind === 'alliance') guard[a.id] += 0.3 * b.power;
  }
  camps = s.ties?.some((tie) => tie.why & Cause.ColdWar) ? blocsOf(w) : undefined;
  for (const war of s.wars) {
    // In a quarrel between the clients of a cold war each patron sends arms to its own.
    const patrons = camps && patronsOf(w, camps, war.a, war.b);
    if (patrons) {
      backing[war.a] += 0.2 * patrons[0].power;
      backing[war.b] += 0.2 * patrons[1].power;
    }
    if (war.aid === undefined) continue;
    const first = s.wars.find((other) => other.id === war.aid);
    if (first) backing[first.a === war.b ? first.b : first.a] += 0.2 * s.polities[war.a - 1].power;
  }
}

function finish(w: World, pol: Polity): void {
  const s = w.s;
  if (!pol.ended) {
    pol.fall ??= { how: 'landless' };
    pol.ended = s.year;
  }
  delete pol.money;
  forgetState(w, pol.id);
  for (const other of pol.wars) {
    const enemy = s.polities[other - 1];
    enemy.wars = enemy.wars.filter((x) => x !== pol.id);
  }
  pol.wars = [];
  for (const war of s.wars) if (war.a === pol.id || war.b === pol.id) closeWar(w, war.id, { how: 'gone', side: war.a === pol.id ? 0 : 1 });
  s.wars = s.wars.filter((war) => war.a !== pol.id && war.b !== pol.id);
  if (pol.rulerId) s.notables[pol.rulerId - 1].dies = Math.min(s.notables[pol.rulerId - 1].dies, s.year + 10);
}

/** New states: around a town, among mounted herders, and late on wherever people are still stateless. */
function found(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  // A world that has its press through the user comes to its age of print slowly at first (see `firstByHand`).
  const given = s.printGift;
  const come = given ? ramp(s.year - given.year, 0, given.over) : 1;
  const print = come * come;
  for (let p = 0; p < geo.P; p++) {
    if (w.owner[p] || w.pPop[p] < 2000 || w.movedAt[p] === s.step) continue;
    const city = w.cityOf(p);
    // Print lets thinly settled people found a state of their own, once it has reached them.
    const late = w.uses(p, T.printing);
    // A state lives on what farmers grow beyond their own needs, and can only gather it where
    // they live close together: in watered valleys first, later wherever the plough has filled the land.
    const density = w.pPop[p] / geo.pArea[p];
    const town = city !== undefined && city.pop >= 1000 && density >= FOUND_DENSITY && w.uses(p, T.farming);
    // A big town has the priests, the stores and the quarrels a state is made of; a small one may get there in time.
    const size = city ? Math.min(1, (city.pop / 3000) ** 2) : 0;
    const biome = geo.pBiome[p];
    // Horsemen become a power only once there is iron to arm them and towns rich enough to raid.
    const riders = s.techFirst[T.iron] !== null && w.uses(p, T.riding) && w.pPop[p] >= 3000 && (biome === Biome.Steppe || biome === Biome.Desert || biome === Biome.Grassland);
    let hazard = town ? (dt / 150) * size * (0.25 + 0.75 * ramp(density, FOUND_DENSITY, 2.5 * FOUND_DENSITY)) : riders ? dt / 250 : late && w.pPop[p] >= 1000 ? (dt / 100) * print : 0;
    if (hazard === 0) continue;
    // Next door to a state, a town is more likely to be drawn into it than to found its own.
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      if (w.owner[geo.edgeTo[e]] && geo.edgeKind[e] <= EdgeKind.River) {
        hazard *= 0.15;
        break;
      }
    }
    if (w.roll(SALT_FOUND, p) >= hazard) continue;
    const government: Government = !town && riders ? 'tribe' : w.uses(p, T.writing) && w.uses(p, T.masonry) && city && city.pop >= 5000 ? 'city-state' : late ? 'kingdom' : 'chiefdom';
    const pol = createPolity(w, p, government, w.culture[p], w.faith[p]);
    if (!pol) return;
    w.owner[p] = pol.id;
    w.movedAt[p] = s.step;
    w.days[p] = 0;
    pol.provinces = 1;
    pol.pop = w.pPop[p];
    pol.area = geo.pArea[p];
    if (s.firsts.state === undefined) {
      s.firsts.state = s.year;
      w.log('state', 3, `${pol.ruler} makes ${w.placeAndCountry(p)} the seat of the first state: ${pol.name}, where some command and the rest pay.`, w.cellOfProvince(p));
    } else w.log('state', 1, government === 'tribe' ? `The riders${w.whereabouts(p)} gather under ${pol.ruler} as the ${pol.name} horde.` : `${pol.ruler} founds the ${government} of ${pol.name} at ${w.placeName(p)}.`, w.cellOfProvince(p));
  }
}

/** People per square kilometre it takes to found a state among, and to be worth a state's while to rule. */
const FOUND_DENSITY = 10;
const HOLD_DENSITY = 4;

function atWar(a: Polity, b: Polity): boolean {
  return a.wars.includes(b.id);
}

function related(a: Polity, b: Polity): boolean {
  return a.overlord === b.id || b.overlord === a.id || (a.overlord !== 0 && a.overlord === b.overlord);
}

function truceKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/** How much of a state's strength arrives this many days from its capital. */
function arrives(days: number, reach: number): number {
  if (days > 1e8) return 0.05;
  const x = days / Math.max(1, reach);
  return 1 / (1 + x * x);
}

/** Every province looks at one neighbour, chosen by lot, and its state claims, attacks or picks a quarrel. */
function act(w: World, dt: number): void {
  const geo = w.geo;
  const s = w.s;
  const dread = 0.5 + 3.5 * ramp(s.year - (s.greatWarAt ?? s.techFirst[T.electricity] ?? s.year), 15, 45);
  for (let p = 0; p < geo.P; p++) {
    const id = w.owner[p];
    if (!id || w.movedAt[p] === s.step) continue;
    const pol = s.polities[id - 1];
    if (pol.ended) continue;
    const deg = geo.edgeStart[p + 1] - geo.edgeStart[p];
    if (deg === 0) continue;
    const e = geo.edgeStart[p] + Math.floor(w.roll(SALT_ACT, p) * deg);
    if (w.edgeDays[e] > 1e8) continue;
    const q = geo.edgeTo[e];
    const other = w.owner[q];
    if (other === id || w.movedAt[q] === s.step) continue;
    const journey = (w.days[p] > 1e8 ? pol.reach : w.days[p]) + w.edgeDays[e];
    const overseas = isOverseas(w, pol, q, e);

    if (!other) {
      const territorial = uses(w, pol, T.gunpowder) || uses(w, pol, T.printing) || pol.government === 'colony';
      // Land is worth ruling when it holds enough people to tax. Riders rule thin grazing
      // country, guns and ledgers make thinner land pay, and only states with engines and
      // wires draw their borders across land with nobody in it. A shore across the ocean is
      // taken for what it may become.
      const need = overseas || uses(w, pol, T.steam) || uses(w, pol, T.telegraph) ? 0 : pol.government === 'colony' ? 0.3 : territorial ? 0.8 : pol.government === 'tribe' ? 0.25 : uses(w, pol, T.iron) ? 0.6 : HOLD_DENSITY;
      if (w.pPop[q] < need * geo.pArea[q] || journey > pol.reach * (overseas ? 2.5 : uses(w, pol, T.telegraph) ? 3 : 1)) continue;
      // A state that draws its borders on maps takes up nobody's land as fast as it can reach it.
      const chance = dt * (territorial ? 0.3 : 0.06) * (0.5 + pol.martial + 0.5 * pol.admin) * (w.pPop[q] < 1 ? 0.3 : 1);
      if (w.roll(SALT_CLAIM, p, q) >= chance) continue;
      const holder = overseas ? colonyOf(w, pol, q) : pol;
      if (!holder) continue;
      take(w, q, holder, holder === pol ? journey : holder.capital === q ? 0 : w.edgeDays[e]);
      continue;
    }

    const them = s.polities[other - 1];
    if (them.ended || related(pol, them)) continue;
    const strangers = fromOverSea(w, pol, them);
    const mine = pol.power * (strangers ? SHOCK : 1) * arrives(w.days[p], pol.reach);
    const city = w.cityOf(q);
    const defence = 1.25 + 0.6 * geo.pRugged[q] + (city && city.walled ? 0.4 : 0) + (them.capital === q ? 0.5 : 0);
    const theirs = them.power * arrives(w.days[q], them.reach) * defence;
    if (atWar(pol, them)) {
      const strength = mine + backing[id] * arrives(w.days[p], pol.reach);
      const odds = strength / (strength + theirs + backing[other] * arrives(w.days[q], them.reach) + 1e-9);
      const luck = w.roll(SALT_ATTACK, p, q);
      const takes = dt * 1.5 * odds * odds;
      if (luck >= takes) {
        // An army that set out and was driven off. It is only written down: nothing follows from it.
        if (luck < takes + dt * 1.5 * odds * (1 - odds) * REPULSED) repulse(w, p, q, pol, them);
        continue;
      }
      const holder = overseas ? colonyOf(w, pol, q) : pol;
      if (holder) conquer(w, p, q, holder, pol, them, holder === pol ? journey : w.edgeDays[e]);
      continue;
    }
    if (unite(w, pol, them, dt, p, q)) continue;
    // Pick a quarrel only when stronger here, rested, and not bound by a truce.
    // A colony makes war only on peoples who never met the like of it; its other quarrels are the mother country's.
    if (pol.wars.length >= 2 || pol.exhaustion > 0.5 || (pol.government === 'colony' && !strangers) || pol.government === 'stewardship') continue;
    const bond = tieBetween(w, id, other);
    // Tribute buys peace both ways. Only a hard and careless ruler turns on an ally.
    if (bond?.kind === 'tribute' || (bond?.kind === 'alliance' && (pol.martial < 0.65 || pol.admin > 0.6))) continue;
    // Once treaties are printed and known abroad, whoever would stand by them is counted too, before a blow is struck.
    const shield = uses(w, them, T.printing) ? guard[other] - (bond?.kind === 'alliance' ? 0.3 * pol.power : 0) : 0;
    const edge = mine / (theirs + Math.max(0, shield) * arrives(w.days[q], them.reach) + 1e-9);
    if (edge < 0.8) continue;
    let hazard = dt * 0.012 * (0.3 + 1.4 * pol.martial) * Math.min(1.2, (edge - 0.8) / 1.2 + 0.1);
    hazard /= 1 + pol.provinces / 30;
    if (w.culture[q] === pol.culture) hazard *= 2;
    if (pol.faith !== them.faith && pol.zeal > ZEALOUS) hazard *= 1.5;
    if (them.stability < PREY_BELOW) hazard *= 2;
    if (pol.nuclear && them.nuclear) hazard *= 0.02;
    if (uses(w, pol, T.television)) hazard *= 0.25;
    if (s.wild && s.wild.seal === id) hazard *= 5;
    // The great industrial powers watch each other, arm against each other and stumble into war.
    // Those who remember the last great war do not want another; those who never saw one think it will be short.
    if (uses(w, pol, T.electricity) && great.includes(id) && great.includes(other)) hazard *= dread * (1 + pol.provinces / 30);
    // A colony wants the whole country.
    if (pol.government === 'colony') hazard *= 6;
    if (bond?.kind === 'alliance') hazard *= 0.5;
    if (bond?.kind === 'rivalry' && !(pol.nuclear && them.nuclear)) hazard *= 1.8;
    if (sameLeague(w, id, other)) hazard *= 0.4;
    // Whoever lives by a strait wants it open, or its own.
    if (w.s.straits && straitBetween(w, other, id)) hazard *= 2.5;
    // The camps of a cold war fight each other where their patrons are not.
    if (camps && patronsOf(w, camps, id, other)) hazard *= 3;
    if (w.roll(SALT_DECLARE, p, q) >= hazard) continue;
    const until = s.truces[truceKey(id, other)];
    if (until !== undefined && until > s.year) continue;
    declare(w, pol, them, q, edge);
  }
}

/**
 * A state that lives by a strait seldom borders on whoever holds it. One with ships may go to war
 * over it from afar, if enough of its strength gets there, and while that war lasts it may land on
 * the shore and hold the way itself.
 */
export function fleets(w: World, dt: number): void {
  const s = w.s;
  for (const { strait, holder, user } of troubledStraits(w)) {
    const them = s.polities[holder - 1];
    const pol = s.polities[user - 1];
    if (them.ended || pol.ended || related(pol, them) || pol.government === 'colony' || pol.government === 'stewardship' || !uses(w, pol, T.sail)) continue;
    const shore = shoresOf(w.geo, strait.id).find((p) => w.owner[p] === them.id);
    if (shore === undefined || w.movedAt[shore] === s.step) continue;
    const war = findWar(w, pol.id, them.id);
    if (war ? !overStrait(w, war, pol) : pol.wars.length >= 2 || pol.exhaustion > 0.5) continue;
    const bond = tieBetween(w, pol.id, them.id)?.kind;
    if (!war && (bond === 'tribute' || bond === 'alliance' || (pol.nuclear && them.nuclear))) continue;
    const days = w.km(pol.capital, shore) / (uses(w, pol, T.steam) ? 400 : 120);
    const mine = pol.power * arrives(days, pol.reach);
    const shield = !war && uses(w, them, T.printing) ? Math.max(0, guard[them.id]) : 0;
    const theirs = (them.power * 1.25 + shield) * arrives(w.days[shore], them.reach);
    if (!war) {
      const edge = mine / (theirs + 1e-9);
      if (edge < 0.8) continue;
      const hazard = dt * 0.07 * (0.3 + 1.4 * pol.martial) * Math.min(1.2, (edge - 0.8) / 1.2 + 0.1) * (uses(w, pol, T.television) ? 0.25 : 1);
      if (w.roll(SALT_FLEET, pol.id, them.id) >= hazard) continue;
      const until = s.truces[truceKey(pol.id, them.id)];
      if ((until !== undefined && until > s.year) || portTowards(w, pol, shore) < 0) continue;
      declare(w, pol, them, shore, edge);
      continue;
    }
    const odds = mine / (mine + theirs + 1e-9);
    if (w.roll(SALT_FLEET, pol.id, shore) >= dt * odds * odds) continue;
    const port = portTowards(w, pol, shore);
    if (port >= 0) conquer(w, port, shore, pol, pol, them, days);
  }
}

/** Whether a state began this war over a strait. */
function overStrait(w: World, war: War, pol: Polity): boolean {
  if (war.a !== pol.id) return false;
  const why = w.s.warLog?.find((entry) => entry.id === war.id)?.why;
  return why?.by === 'quarrel' && why.strait !== undefined;
}

/** The harbour of a state that is nearest to a shore, -1 if it has none. */
function portTowards(w: World, pol: Polity, shore: number): number {
  const geo = w.geo;
  let best = -1;
  let least = Infinity;
  for (let p = 0; p < geo.P; p++) {
    if (w.owner[p] !== pol.id || !geo.pCoast[p]) continue;
    const km = w.km(p, shore);
    if (km < least) {
      least = km;
      best = p;
    }
  }
  return best;
}

/** How many times its numbers a force from over the sea is worth against people who have never met horses, steel, guns or its diseases. */
const SHOCK = 4;
/** Years after the first crossing by which the far shore has learnt to meet them. */
const SHOCK_YEARS = 350;

/** Whether one state comes with guns, from over the ocean, against a people of a continent that was cut off from the rest. */
function fromOverSea(w: World, pol: Polity, them: Polity): boolean {
  const geo = w.geo;
  const crossed = w.s.firsts.crossing;
  const there = geo.pGroup[them.capital];
  if (crossed === undefined || w.s.year - crossed >= SHOCK_YEARS || !there || there === geo.mainland) return false;
  const home = w.polity(pol.overlord)?.capital ?? pol.capital;
  return geo.pGroup[home] !== there && uses(w, pol, T.gunpowder);
}

/**
 * In the age of print small states do not last beside large ones. Those of the same speech are
 * drawn in by marriage, treaty and the wish for one country; the smallest of any speech are
 * bought, pressed or simply annexed. Once rails bind a people together, the strongest state of
 * that people gathers in its lesser kin as well.
 */
function unite(w: World, pol: Polity, them: Polity, dt: number, p: number, q: number): boolean {
  if (!uses(w, pol, T.printing) || pol.government === 'colony' || them.government === 'colony' || them.overlord === pol.id) return false;
  if (pol.stability < 0.4 || pol.wars.length > 0) return false;
  const kin = them.culture === pol.culture;
  // A state that already rules mostly strangers wins no more of them over without a fight.
  if (!kin && pol.foreign * 2 > pol.pop) return false;
  const dwarfed = them.provinces * 3 <= pol.provinces && them.pop * 3 <= pol.pop;
  let hazard = 0;
  if (dwarfed) hazard = kin ? dt / 20 : them.provinces <= 3 ? dt / 20 : dt / 80;
  else if (kin && uses(w, pol, T.railways) && them.power < 0.7 * pol.power) hazard = dt / 60;
  const s = w.s;
  // A people that reads about itself is not bought or married away to strangers, and the larger
  // a realm already is, the more its neighbours fear joining it.
  if (!kin && (w.literacy[them.capital] > 0.3 || them.pop > 0.01 * s.worldPop)) return false;
  // Small thrones are given up for one great country; a great one is not, whatever its people speak.
  if (weighty(w, them)) return false;
  const big = (pol.pop + them.pop) / Math.max(1, s.worldPop) / 0.08;
  hazard /= 1 + big * big;
  if (hazard === 0 || w.roll(SALT_UNITE, p, q) >= hazard) return false;
  const share = them.pop / Math.max(1, s.worldPop);
  them.fall = { how: kin ? 'joined' : 'annexed', into: pol.id, name: pol.name };
  absorb(w, them, pol);
  w.log('state', share >= 0.02 ? 2 : 1, kin ? `${them.name} joins ${pol.name}: one country now for the ${s.cultures[pol.culture - 1].name}.` : `${pol.name} annexes its small neighbour ${them.name} without a war.`, w.cellOfProvince(them.capital));
  return true;
}

/** Whether a state is among the larger ones of its time: one in seventy of mankind, or a million and a half square kilometres. */
function weighty(w: World, pol: Polity): boolean {
  return pol.pop > 0.014 * w.s.worldPop || pol.area > 1.5e6;
}

/** Land beyond the sea is held through a colony, once ships can cross oceans. */
function isOverseas(w: World, pol: Polity, q: number, e: number): boolean {
  const geo = w.geo;
  if (pol.government === 'colony' || geo.edgeKind[e] < EdgeKind.Sail || !uses(w, pol, T['ocean-navigation'])) return false;
  return geo.pLandmass[q] !== geo.pLandmass[pol.capital] && w.km(pol.capital, q) > 1200;
}

/** A colony is called after its motherland and the country it lies in, or else the town or the people found there: "Guhohe Amazonas", "Guhohe Chabuthland". */
function colonyName(w: World, pol: Polity, q: number, id: number): string {
  const s = w.s;
  const people = s.cultures[w.culture[q] - 1]?.name;
  const names = [w.realName(q).replace(/^the /i, ''), w.cityOf(q)?.name, people && `${people}land`].filter((name) => name && name.length <= 28).map((name) => `${pol.name} ${name}`);
  names.push(`New ${pol.name}`);
  return names.find((name) => !s.alive.some((other) => other !== id && s.polities[other - 1].name === name)) ?? names[0];
}

function colonyOf(w: World, pol: Polity, q: number): Polity | undefined {
  const geo = w.geo;
  const s = w.s;
  for (let e = geo.edgeStart[q]; e < geo.edgeStart[q + 1]; e++) {
    const near = w.polity(w.owner[geo.edgeTo[e]]);
    if (near && near.overlord === pol.id && near.government === 'colony' && geo.edgeKind[e] <= EdgeKind.Coast) return near;
  }
  const colony = createPolity(w, q, 'colony', pol.culture, pol.faith, pol.id);
  if (!colony) return undefined;
  colony.name = colonyName(w, pol, q, colony.id);
  const first = s.firsts.colony === undefined;
  if (first) s.firsts.colony = s.year;
  w.log('voyage', first ? 3 : 1, `${pol.name} plants a colony${w.whereabouts(q) || ` at ${w.placeName(q)}`}, an ocean away from home.`, w.cellOfProvince(q));
  return colony;
}

/** Moves a province to a state and keeps both states' running sums right for the rest of the step. */
function take(w: World, q: number, to: Polity, days: number): void {
  const geo = w.geo;
  const from = w.polity(w.owner[q]);
  if (from) {
    from.provinces--;
    from.pop -= w.pPop[q];
    from.area -= geo.pArea[q];
  }
  to.provinces++;
  to.pop += w.pPop[q];
  to.area += geo.pArea[q];
  w.owner[q] = to.id;
  w.movedAt[q] = w.s.step;
  w.days[q] = days;
}

/** Kills a share of a province's people, cell by cell. */
export function strike(w: World, p: number, share: number): number {
  const geo = w.geo;
  const mercy = w.s.mercy;
  // In a world the user has just been at, no dying takes it below what was spared (see gods.ts).
  const sparing = mercy !== undefined && w.s.year < mercy.until;
  let take = clamp(share, 0, 0.95);
  if (sparing && w.pPop[p] > 0) take = Math.min(take, Math.max(0, w.s.worldPop - mercy.floor) / w.pPop[p]);
  const keep = 1 - take;
  for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) w.pop[geo.provCells[i]] *= keep;
  const dead = w.pPop[p] * (1 - keep);
  w.pPop[p] -= dead;
  if (sparing) w.s.worldPop -= dead;
  return dead;
}

function findWar(w: World, a: number, b: number): War | undefined {
  return w.s.wars.find((war) => (war.a === a && war.b === b) || (war.a === b && war.b === a));
}

/** Writes an attack on province q from province p into the record of battles. Reads the world and changes nothing else. */
function record(w: World, p: number, q: number, attacker: Polity, defender: Polity, winner: number, share: number): Battle {
  const s = w.s;
  const city = w.cityOf(q);
  const from = w.cellOfProvince(p);
  const cell = city ? w.cityCell(city) : w.cellOfProvince(q);
  const men = Math.max(30, Math.min(3e6, attacker.pop * 0.006 * arrives(w.days[p], attacker.reach)));
  const foes = Math.max(20, Math.min(3e6, defender.pop * 0.004 * arrives(w.days[q], defender.reach) + (city ? city.pop * 0.04 : 0)));
  const battle: Battle = { year: s.year, from, cell, winner, loser: defender.id, dead: share, arms: armsOf(ARMS_TECHNIQUES.filter((t) => w.uses(q, T[t]))), men: Math.round(men), foes: Math.round(foes) };
  const met = meeting(w, from, cell, w.roll(SALT_FIELD, p, q) < (city?.walled ? 0.25 : 0.6));
  if (met !== undefined) battle.met = met;
  const war = findWar(w, attacker.id, defender.id);
  if (war) battle.war = war.id;
  // A ruler by birth may take the field in person; one whose capital is attacked is there anyway.
  if (attacker.rulerId && !ELECTED.includes(attacker.government) && w.roll(SALT_LEAD, p, q) < 0.15 + 0.5 * attacker.martial) battle.leader = attacker.rulerId;
  if (defender.rulerId && defender.capital === q) battle.lord = defender.rulerId;
  (s.battles ??= []).push(battle);
  return battle;
}

/**
 * Where two armies met on the way: in the open water the attackers had to cross, or, if `inField`,
 * in open country short of the town. Undefined if it came straight to the walls.
 */
function meeting(w: World, from: number, to: number, inField: boolean): number | undefined {
  const east = ((((cellLon(to) - cellLon(from)) % 360) + 540) % 360) - 180;
  const along = (t: number): number => cellAt(((cellLon(from) + east * t + 540) % 360) - 180, cellLat(from) + (cellLat(to) - cellLat(from)) * t);
  const dry = (cell: number): boolean => (w.earth.flags[cell] & Flag.Land) !== 0;
  for (const t of [0.5, 0.35, 0.65]) if (!dry(along(t))) return along(t);
  const open = along(0.65);
  return inField && open !== to && open !== from ? open : undefined;
}

/** An attack beaten off. No border moves, but the soldiers who fell are dead. */
function repulse(w: World, p: number, q: number, attacker: Polity, defender: Polity): void {
  const s = w.s;
  const city = w.cityOf(q);
  const cell = city ? w.cityCell(city) : w.cellOfProvince(q);
  // One account of a place for each step of history.
  const battles = s.battles ?? [];
  for (let i = battles.length - 1; i >= 0 && battles[i].year === s.year; i--) if (battles[i].cell === cell) return;
  const battle = record(w, p, q, attacker, defender, attacker.id, 0);
  battle.repelled = true;
  const fallen = bury(w, battle, attacker, defender);
  callNotables(w, battle, q);
  const log = battle.war === undefined ? undefined : s.warLog?.find((entry) => entry.id === battle.war);
  if (!log) return;
  const side = log.sides[0] === defender.id ? 0 : 1;
  log.held[side]++;
  countFallen(log, fallen, 1 - side);
}

/** The most of a state's people that one battle can take. */
const WORST_LOSS = 0.05;

/**
 * Takes the soldiers who fell from the people of the states that sent them, a little from every
 * province. Gives back how many died, the attackers' first.
 */
export function bury(w: World, battle: Battle, attacker: Polity, defender: Polity): [number, number] {
  const [attackers, defenders] = fallenOf(battle);
  const shares = [Math.min(WORST_LOSS, attackers / Math.max(1, attacker.pop)), Math.min(WORST_LOSS, defenders / Math.max(1, defender.pop))];
  const dead: [number, number] = [0, 0];
  for (let p = 0; p < w.geo.P; p++) {
    const side = w.owner[p] === attacker.id ? 0 : w.owner[p] === defender.id ? 1 : -1;
    if (side !== -1) dead[side] += strike(w, p, shares[side]);
  }
  attacker.pop -= dead[0];
  defender.pop -= dead[1];
  return [Math.round(dead[0]), Math.round(dead[1])];
}

/** Calls those of note who live near a battle, as it would their neighbours; some do not come home. */
export function callNotables(w: World, battle: Battle, q: number): void {
  const s = w.s;
  const seed = hashString(s.seed);
  for (const id of s.living) {
    const n = s.notables[id - 1];
    // Rulers and generals go to war in their own way, and nobody goes twice.
    if (n.female || n.served || n.role === 'ruler' || n.role === 'general') continue;
    const key = mix(seed, n.id);
    const served = calledTo(key, n.born, n.cell, battle);
    if (!served) continue;
    n.served = served;
    const fell = fallsAt(key, battle, served);
    // A life the user lengthened is not cut short on the field.
    if (fell === undefined || fell >= n.dies || n.granted) continue;
    n.fell = fell;
    n.dies = fell;
    w.log('person', 2, `${n.name} falls in the fighting for ${w.placeName(q)}.`, battle.cell);
  }
}

/** Adds the soldiers who fell in a battle to the record of its war. `side` is the attackers'. */
function countFallen(log: WarRecord, [attackers, defenders]: [number, number], side: number): void {
  const lost = (log.lost ??= [0, 0]);
  lost[side] += attackers;
  lost[1 - side] += defenders;
}

function conquer(w: World, p: number, q: number, holder: Polity, winner: Polity, loser: Polity, days: number): void {
  const s = w.s;
  const industrial = uses(w, winner, T.factories);
  const war = findWar(w, winner.id, loser.id);
  const share = (industrial ? 0.07 : uses(w, winner, T.gunpowder) ? 0.045 : 0.03) * (war && war.conflict ? 1.5 : 1);
  // Written before anything changes hands, so that the armies are counted as they marched.
  const battle = record(w, p, q, winner, loser, holder.id, share);
  const fallen = bury(w, battle, winner, loser);
  callNotables(w, battle, q);
  const dead = strike(w, q, share);
  w.warUntil[q] = s.year + 3;
  w.unrest[q] = 1;
  const city = w.cityOf(q);
  const log = war && s.warLog?.find((entry) => entry.id === war.id);
  if (log) {
    const side = log.sides[0] === winner.id ? 0 : 1;
    log.taken[side]++;
    log.dead[1 - side] += Math.round(dead);
    countFallen(log, fallen, side);
  }
  if (battle.war === undefined && war) battle.war = war.id;
  if (city && w.roll(SALT_SACK, q) < 0.35) {
    const size = city.pop;
    sack(w, city, 0.35 + 0.35 * w.roll(SALT_SACK, q, 1));
    if (unsteered(w) && size >= 40000) forget(w, q, 0.14);
    if (size >= 20000) w.log('war', size >= (modern(w) ? 5e6 : 300000) ? 2 : 1, `${city.name} is sacked by the armies of ${winner.name}.`, w.cityCell(city));
  }
  const wasCapital = loser.capital === q;
  // A war that goes on for a generation wears away more than walls.
  if (unsteered(w) && war && s.year - war.start > 12 && w.roll(SALT_SACK, q, 2) < 0.2) forget(w, q, 0.1);
  take(w, q, holder, days);
  if (war) {
    war.deaths += dead;
    const hit = 0.05 + 0.6 / (loser.provinces + 3) + (wasCapital ? 0.3 : 0);
    if (war.a === winner.id) {
      war.gainA++;
      war.wearB += hit;
    } else {
      war.gainB++;
      war.wearA += hit;
    }
  }
  if (!wasCapital) return;
  if (loser.provinces <= 0) {
    w.log('war', loser.hailed === 2 ? 2 : 1, `${winner.name} conquers the last of ${loser.name}.`, w.cellOfProvince(q));
    loser.fall = fallInWar('conquered', winner, loser, war);
    loser.ended = s.year;
    inherit(w, loser, winner);
    return;
  }
  moveCapital(w, loser);
  loser.stability = Math.max(0.02, loser.stability - 0.25);
  jolt(w, loser, 'capital', winner.name);
  if (loser.peakArea > 3e5) w.log('war', loser.hailed ? 2 : 1, `${w.placeName(q)}, capital of ${loser.name}, falls to ${winner.name}; the court flees to ${w.placeName(loser.capital)}.`, w.cellOfProvince(q));
}

function moveCapital(w: World, pol: Polity): void {
  const geo = w.geo;
  let best = -1;
  let bestSize = -1;
  for (let p = 0; p < geo.P; p++) {
    if (w.owner[p] !== pol.id) continue;
    const size = w.cityShare[p] * w.pPop[p] + 0.01 * w.pPop[p];
    if (size > bestSize) {
      bestSize = size;
      best = p;
    }
  }
  if (best >= 0) pol.capital = best;
}

/** A court whose town has fallen, or which never had one, goes to the greatest town of the realm. */
function reseat(w: World, pol: Polity): void {
  const s = w.s;
  const was = pol.capital;
  moveCapital(w, pol);
  const town = w.cityOf(pol.capital);
  if (!town) {
    pol.capital = was;
    return;
  }
  const share = pol.pop / Math.max(1, s.worldPop);
  if (!pol.hailed && share < 0.01) return;
  let fallen: string | undefined;
  for (let k = 0; k < SITES && !fallen; k++) {
    const i = w.cityAt[was * SITES + k];
    if (i >= 0) fallen = s.cities[i].name;
  }
  w.log('state', pol.hailed === 2 || share >= 0.03 ? 2 : 1, fallen ? `${fallen} lies in ruins, and the seat of ${pol.name} moves to ${town.name}${w.whereabouts(pol.capital)}.` : `${pol.name} takes ${town.name}${w.whereabouts(pol.capital)}, its greatest town, as its seat.`, w.cityCell(town));
}

/** Sets two states at war. `aid` is the number of the war an ally begins this one to help in. */
export function startWar(w: World, a: Polity, b: Polity, conflict: number, big: boolean, over?: number, why?: WarCause, aid?: number): War | undefined {
  if (atWar(a, b) || a === b) return undefined;
  const s = w.s;
  // Whatever was sworn between them is broken, and remembered.
  const bond = tieBetween(w, a.id, b.id);
  if (bond && bond.kind !== 'rivalry') faithless(w, a.id, b.id);
  a.wars.push(b.id);
  b.wars.push(a.id);
  const id = s.nextWar++;
  const war: War = { id, a: a.id, b: b.id, start: s.year, conflict, wearA: 0, wearB: 0, gainA: 0, gainB: 0, big, deaths: 0, ...(aid === undefined ? null : { aid }) };
  s.wars.push(war);
  (s.warLog ??= []).push({ id, sides: [a.id, b.id], names: [a.name, b.name], hues: [a.hue, b.hue], began: s.year, cell: over ?? w.cellOfProvince(b.capital), ...(conflict ? { great: conflict } : null), ...(aid === undefined ? null : { aid }), taken: [0, 0], held: [0, 0], dead: [0, 0], ...(why ? { why } : null) });
  return war;
}

/** One state turns on its own ally. Others who trusted it think again. */
function betrayal(w: World, traitor: Polity): void {
  for (const tie of (w.s.ties ?? []).slice()) {
    if (tie.kind !== 'alliance' || (tie.a !== traitor.id && tie.b !== traitor.id)) continue;
    const other = tie.a === traitor.id ? tie.b : tie.a;
    if (w.roll(SALT_DISTRUST, traitor.id, other) < 0.35) faithless(w, traitor.id, other);
  }
}

/** Notes in the record of wars that one is over. */
function closeWar(w: World, id: number, end?: WarEnd): void {
  const log = w.s.warLog?.find((entry) => entry.id === id);
  if (!log) return;
  log.ended = w.s.year;
  if (end) log.end = end;
}

function fallInWar(how: 'conquered' | 'swallowed', winner: Polity, loser: Polity, war: War | undefined): Fall {
  return { how, into: winner.id, name: winner.name, ...(war ? { war: { began: war.start, started: war.a === loser.id } } : null) };
}

/** What stood in favour of a quarrel when it was picked: the very things `act` weighs. */
function quarrel(w: World, pol: Polity, them: Polity, q: number, edge: number): WarCause {
  const zeal = pol.faith !== them.faith && pol.zeal > ZEALOUS;
  const martial = pol.martial > WARLIKE;
  const bond = tieBetween(w, pol.id, them.id)?.kind;
  const strait = straitBetween(w, them.id, pol.id)?.id;
  return {
    by: 'quarrel',
    ...(edge >= 1 ? { stronger: true } : null),
    ...(w.culture[q] === pol.culture ? { kin: true } : null),
    ...(zeal ? { zeal: true } : null),
    ...(them.stability < PREY_BELOW ? { shaky: true } : null),
    ...(martial ? { martial: true } : null),
    ...(w.s.wild?.seal === pol.id ? { endless: true } : null),
    ...(uses(w, pol, T.electricity) && great.includes(pol.id) && great.includes(them.id) ? { rivals: true } : null),
    ...(fromOverSea(w, pol, them) ? { oversea: true } : null),
    ...(pol.government === 'colony' ? { colony: true } : null),
    ...(bond === 'rivalry' ? { feud: true } : null),
    ...(strait ? { strait } : null),
    ...(bond === 'alliance' ? { betrayal: true } : null),
    ...(zeal || martial ? { ruler: pol.ruler } : null),
  };
}

function declare(w: World, pol: Polity, them: Polity, q: number, edge: number): void {
  const s = w.s;
  const big = pol.pop >= 0.03 * s.worldPop && them.pop >= 0.03 * s.worldPop;
  const cell = w.cellOfProvince(q);
  // A war of whole nations takes the industry of a late age, and a generation that did not fight the last one.
  // Two that both hold the bomb keep whatever they fight about between themselves.
  const world = uses(w, pol, T.electricity) && uses(w, them, T.factories) && great.includes(pol.id) && great.includes(them.id) && !(pol.nuclear && them.nuclear) && !s.wars.some((war) => war.conflict > 0) && s.year >= (s.greatWarAt ?? -Infinity) + 20;
  const why = quarrel(w, pol, them, q, edge);
  const broken = tieBetween(w, pol.id, them.id)?.kind === 'alliance';
  // Two of the great industrial powers at war drag the others in: their friends, and whoever must take a side.
  const sides = world ? greatCamps(w, pol, them) : undefined;
  if (!sides || sides[0].length + sides[1].length < 3) {
    const proxy = s.ties?.some((tie) => tie.why & Cause.ColdWar) ? patronsOf(w, blocsOf(w), pol.id, them.id) : undefined;
    const war = startWar(w, pol, them, 0, big, cell, why);
    if (!war) return;
    if (broken) betrayal(w, pol);
    const answer = callAllies(w, war, pol, them);
    const wide = answer.defenders.length + answer.attackers.length >= 2 && great.includes(them.id);
    const news = broken ? `${pol.name} breaks its word and falls on ${them.name}, its ally, over ${w.placeName(q)}.` : why.by === 'quarrel' && why.strait ? `${pol.name} goes to war with ${them.name}, which holds ${STRAIT_NAMES[why.strait]}, over the way through.` : `${pol.name} goes to war with ${them.name} over ${w.placeName(q)}.`;
    const behind = proxy ? ` Behind them stand ${proxy[0].name} and ${proxy[1].name}, who dare not fight each other.` : '';
    w.log('war', big || wide || broken || proxy ? 2 : 1, news + answered(answer, pol, them) + behind, cell);
    return;
  }
  const conflict = s.nextConflict++;
  s.greatWars++;
  s.greatWarAt = s.year;
  openGreatWar(w, sides, conflict, cell, why);
  if (broken) betrayal(w, pol);
  const title = s.greatWars === 1 ? 'The Great War' : s.greatWars === 2 ? 'The Second Great War' : `Great War number ${s.greatWars}`;
  const [ours, theirs] = sides.map((side) => side.slice(1));
  const beside = (list: Polity[], leader: Polity) => (list.length ? `With ${leader.name} ${list.length === 1 ? 'stands' : 'stand'} ${names(list, 4)}.` : `${leader.name} stands alone.`);
  w.log('war', 3, `${title} begins: ${pol.name} attacks ${them.name}. ${beside(ours, pol)} ${beside(theirs, them)}`, cell);
  breakLeague(w, sides);
}

function endWar(w: World, war: War, end?: WarEnd): void {
  const s = w.s;
  const a = s.polities[war.a - 1];
  const b = s.polities[war.b - 1];
  a.wars = a.wars.filter((x) => x !== b.id);
  b.wars = b.wars.filter((x) => x !== a.id);
  s.wars = s.wars.filter((x) => x !== war);
  closeWar(w, war.id, end);
  s.truces[truceKey(a.id, b.id)] = s.year + 15 + 20 * w.roll(SALT_DECLARE, war.id);
  // Those who came to help go home with it.
  for (const other of s.wars.filter((x) => x.aid === war.id)) if (s.wars.includes(other)) endWar(w, other, { how: 'ally' });
}

/** Whether two states hold land that meets, by land, river or a short hop along the coast. */
export function touch(w: World, a: Polity, b: Polity): boolean {
  const geo = w.geo;
  for (let p = 0; p < geo.P; p++) {
    if (w.owner[p] !== a.id) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (w.owner[geo.edgeTo[e]] === b.id && geo.edgeKind[e] <= EdgeKind.Coast) return true;
  }
  return false;
}

/**
 * The weakest state next door that a state could fight: not its overlord, subject or kin, not
 * already at war with it, and (if `truces`) not under a truce. Ties go to the older state.
 */
export function weakestNeighbour(w: World, pol: Polity, truces: boolean): Polity | undefined {
  const geo = w.geo;
  const s = w.s;
  let best: Polity | undefined;
  const seen = new Set<number>();
  for (let p = 0; p < geo.P; p++) {
    if (w.owner[p] !== pol.id) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const id = w.owner[geo.edgeTo[e]];
      if (!id || id === pol.id || seen.has(id) || geo.edgeKind[e] > EdgeKind.Coast) continue;
      seen.add(id);
      const them = s.polities[id - 1];
      if (them.ended || them.government === 'colony' || related(pol, them) || atWar(pol, them)) continue;
      const until = s.truces[truceKey(pol.id, id)];
      if (truces && until !== undefined && until > s.year) continue;
      if (!best || them.power < best.power || (them.power === best.power && them.id < best.id)) best = them;
    }
  }
  return best;
}

/** Whether two states are bound together as one realm: one rules the other, or both have the same lord. */
export function kin(a: Polity, b: Polity): boolean {
  return related(a, b);
}

/** Whether two states are at war with each other. */
export function fighting(a: Polity, b: Polity): boolean {
  return atWar(a, b);
}

/** Ends every war a state is in, and rests it and those it fought. Says who it was at war with. */
export function makePeace(w: World, pol: Polity, end?: WarEnd): Polity[] {
  const s = w.s;
  const foes: Polity[] = [];
  for (const war of s.wars.slice()) {
    if (war.a !== pol.id && war.b !== pol.id) continue;
    const foe = s.polities[(war.a === pol.id ? war.b : war.a) - 1];
    if (!foes.includes(foe)) foes.push(foe);
    // The war of an ally who came to help is over already, with the one it came for.
    if (s.wars.includes(war)) endWar(w, war, end);
  }
  pol.exhaustion = 0;
  for (const foe of foes) if (foe.wars.length === 0) foe.exhaustion = 0;
  return foes;
}

function wars(w: World, dt: number): void {
  const s = w.s;
  if (s.battles) {
    const kept = s.battles.findIndex((battle) => battle.year > s.year - BATTLE_MEMORY);
    if (kept < 0) delete s.battles;
    else if (kept > 0) s.battles.splice(0, kept);
  }
  const forgotten = (entry: WarRecord): boolean => entry.ended !== undefined && entry.ended <= s.year - BATTLE_MEMORY;
  if (s.warLog?.some(forgotten)) s.warLog = s.warLog.filter((entry) => !forgotten(entry));
  for (const war of s.wars.slice()) {
    if (!s.wars.includes(war)) continue;
    const a = s.polities[war.a - 1];
    const b = s.polities[war.b - 1];
    if (a.ended || b.ended || a.provinces <= 0 || b.provinces <= 0) {
      endWar(w, war, { how: 'gone', side: a.ended || a.provinces <= 0 ? 0 : 1 });
      continue;
    }
    // Members of one body are pressed by the others to stop.
    const tired = dt * 0.04 * (1 + (s.year - war.start) / 20) * (sameLeague(w, war.a, war.b) ? 1.6 : 1);
    war.wearA += tired;
    war.wearB += tired;
    a.exhaustion = Math.max(a.exhaustion, Math.min(1, war.wearA * 0.8));
    b.exhaustion = Math.max(b.exhaustion, Math.min(1, war.wearB * 0.8));
    if (war.wearA < 1 && war.wearB < 1) continue;
    const loser = war.wearA > war.wearB ? a : b;
    const winner = loser === a ? b : a;
    const gains = loser === a ? war.gainB : war.gainA;
    const years = Math.max(1, Math.round(s.year - war.start));
    const span = years === 1 ? 'a year' : `${years} years`;
    loser.stability = Math.max(0.02, loser.stability - 0.12 - (war.conflict ? 0.2 : 0));
    winner.stability = Math.min(1, winner.stability + 0.04);
    jolt(w, loser, 'war-lost', winner.name);
    jolt(w, winner, 'war-won', loser.name);
    const beaten = loser === a ? 0 : 1;
    if (war.conflict) {
      const parts = s.wars.filter((other) => other.conflict === war.conflict);
      // The great war lasts as long as the war of the two who began it. Anyone else who tires drops out alone.
      if (parts[0] !== war) {
        endWar(w, war, { how: 'worn', side: beaten });
        if (great.includes(loser.id) && !loser.wars.some((id) => parts.some((other) => (other.a === id && other.b === loser.id) || (other.b === id && other.a === loser.id)))) w.log('peace', 2, `${loser.name} can bear no more of the great war and makes its own peace.`, w.cellOfProvince(loser.capital));
        continue;
      }
      const side = (of: 'a' | 'b') => [...new Set(parts.map((other) => other[of]))].map((id) => s.polities[id - 1]);
      const winners = side(winner === a ? 'a' : 'b');
      const losers = side(winner === a ? 'b' : 'a');
      let dead = 0;
      for (const entry of s.warLog ?? []) if (entry.great === war.conflict) dead += entry.dead[0] + entry.dead[1] + (entry.lost ? entry.lost[0] + entry.lost[1] : 0);
      for (const other of parts) if (s.wars.includes(other)) endWar(w, other, { how: 'great', beaten: loser.name });
      w.log('peace', 3, `The great war ends after ${span} with ${loser.name} beaten. About ${round(dead)} are dead, and borders across the world have moved.`, w.cellOfProvince(loser.capital));
      congress(w, winner, loser, winners, losers);
      continue;
    }
    // Those who fought beside either, before they go home.
    const helpers = s.wars.filter((other) => other.aid === war.id).map((other) => s.polities[other.a - 1]);
    if (helpers.length >= 2) settle(w, winner, loser, [winner, loser, ...helpers]);
    // A large country whose people follow what is done in its name loses provinces, but can no longer be taken whole and held.
    const small = loser.provinces <= Math.max(3, 0.4 * winner.provinces) && !(weighty(w, loser) && political(w, loser.capital));
    // Under a crown without engines, one beaten may be left its own house for tribute. One small enough to swallow seldom is.
    const bows = war.aid === undefined && gains >= 1 && (small || gains >= 2) && mayBow(w, loser, winner) && tributariesOf(w, loser.id).length === 0 && w.roll(SALT_BOW, war.id) < (small ? 0.08 : 0.4);
    // A beaten state much smaller than its conqueror is taken whole.
    const whole = !bows && gains >= 1 && loser.government !== 'colony' && small;
    endWar(w, war, { how: whole ? 'swallowed' : 'worn', side: beaten });
    if (bows) {
      submit(w, loser, winner, Cause.Beaten | Cause.Might);
      w.log('treaty', loser.pop >= 0.01 * s.worldPop ? 2 : 1, `Beaten, ${loser.name} keeps its own house and sends tribute to ${winner.name}.`, w.cellOfProvince(loser.capital));
    } else if (whole) {
      loser.fall = fallInWar('swallowed', winner, loser, war);
      absorb(w, loser, winner);
      w.log('war', loser.hailed === 2 ? 2 : 1, `${winner.name} swallows what is left of ${loser.name}.`, w.cellOfProvince(loser.capital));
    } else if (war.big) w.log('peace', gains >= 8 && loser.pop >= 0.03 * s.worldPop ? 2 : 1, gains > 0 ? `After ${span} of war ${loser.name} sues for peace; ${winner.name} keeps ${gains === 1 ? 'one province' : `${gains} provinces`}.` : `${winner.name} and ${loser.name} make peace after ${span} with nothing changed but the graves.`, w.cellOfProvince(loser.capital));
  }
}

function absorb(w: World, loser: Polity, winner: Polity): void {
  const geo = w.geo;
  for (let p = 0; p < geo.P; p++) if (w.owner[p] === loser.id) take(w, p, winner, w.days[p]);
  loser.ended = w.s.year;
  inherit(w, loser, winner);
}

/** The colonies of a state that is gone pass to the state that took its place. */
function inherit(w: World, gone: Polity, heir: Polity): void {
  for (const id of w.s.alive) {
    const pol = w.s.polities[id - 1];
    if (pol.overlord === gone.id && pol !== heir) pol.overlord = heir.id;
  }
}

/** One state joins another of its own free will, with its colonies. */
export function unify(w: World, joining: Polity, into: Polity, how?: Fall['how']): void {
  if (how) joining.fall = { how, into: into.id, name: into.name };
  absorb(w, joining, into);
}

/** The stability a state with nothing pulling at it drifts to, and that of one nothing can shake. */
const SETTLED = 0.72;
const UNSHAKEN = 0.95;

/** How much peoples ruled by strangers mind it: more once they can read about themselves. */
function strangeness(w: World, cap: number): number {
  return w.uses(cap, T.radio) ? 0.6 : w.uses(cap, T.printing) ? 0.35 : 0.15;
}

/** What pulls a state's stability up or down. `order` adds these up, and the page shows them. */
export function leanings(w: World, pol: Polity): Record<Pull, number> {
  const cap = pol.capital;
  const year = w.s.year;
  const pop = Math.max(1, pol.pop);
  const elected = ELECTED.includes(pol.government);
  return {
    ruler: 0.15 * (pol.admin - 0.5),
    distance: -(0.5 * (pol.far / pop)),
    war: -(0.3 * pol.exhaustion),
    strangers: -(strangeness(w, cap) * (pol.foreign / pop)),
    age: -((elected ? 0.08 : 0.28) * ramp(year - pol.renewed, pol.span, pol.span * 1.6)),
    hardship: w.plagueUntil[cap] > year || w.famineUntil[cap] > year ? -0.1 : 0,
    faith: w.faith[cap] === pol.faith ? 0.05 : 0,
    wealth: 0.1 * ramp(pol.income, 5000, 25000),
    money: -0.12 * dismay(pol, year),
  };
}

const hundredths = (x: number): number => Math.round(x * 100) / 100;

/** A standing state's condition, for the page. Reads the world and changes nothing. */
export function affairs(w: World, pol: Polity): StateAffairs {
  const s = w.s;
  const pop = Math.max(1, pol.pop);
  const unrivalled = s.wild !== undefined && (s.wild.seal === pol.id || s.wild.helm === pol.id);
  const pulls = leanings(w, pol);
  let heading = SETTLED;
  for (const pull of PULLS) heading += pulls[pull];
  const perils: Peril[] = [];
  if (!unrivalled && pol.government !== 'colony') {
    if (pol.stability < BREAKS_BELOW && pol.provinces >= BREAKS_FROM) perils.push('breakup');
    if (w.uses(pol.capital, T.printing) && political(w, pol.capital) && !ELECTED.includes(pol.government) && pol.stability < REVOLT_BELOW) perils.push('revolution');
    if (!ELECTED.includes(pol.government) && pol.provinces >= VAST_FROM && pol.pop > TOO_VAST * s.worldPop) perils.push('vast');
  }
  if (pol.stability < PREY_BELOW) perils.push('prey');
  const jolts = recent(w, pol);
  return {
    stability: hundredths(pol.stability),
    heading: hundredths(unrivalled ? UNSHAKEN : clamp(heading, 0.02, 1)),
    pulls: PULLS.map((pull) => hundredths(pulls[pull])),
    far: hundredths(clamp(pol.far / pop, 0, 1)),
    foreign: hundredths(clamp(pol.foreign / pop, 0, 1)),
    age: Math.max(0, Math.round(s.year - pol.renewed)),
    traits: [hundredths(pol.martial), hundredths(pol.admin), hundredths(pol.zeal), hundredths(pol.curiosity)],
    culture: pol.culture,
    faith: pol.faith,
    ...(unrivalled ? { unrivalled: true } : null),
    ...(perils.length ? { perils } : null),
    ...(jolts.length ? { jolts } : null),
    ...(pol.broke ? { broke: pol.broke } : null),
  };
}

/** What is kept of a state, standing or fallen. */
export function obituary(w: World, id: number): Obituary | null {
  const pol = w.polity(id);
  if (!pol) return null;
  const jolts = recent(w, pol);
  return {
    id,
    name: pol.name,
    hue: pol.hue,
    government: pol.government,
    ruler: pol.ruler,
    founded: pol.founded,
    ...(w.s.alive.includes(id) && !pol.ended ? null : { ended: pol.ended }),
    ...(pol.fall ? { fall: pol.fall } : null),
    ...(pol.broke ? { broke: pol.broke } : null),
    ...(jolts.length ? { jolts } : null),
  };
}

/** The heaviest of what was dragging a state down, worst first. */
function drags(w: World, pol: Polity): Pull[] {
  const pulls = leanings(w, pol);
  return PULLS.filter((pull) => pulls[pull] <= -0.05)
    .sort((a, b) => pulls[a] - pulls[b])
    .slice(0, 3);
}

/** Stability, changes of government, breakaways and collapse. */
function order(w: World, dt: number): void {
  const s = w.s;
  const year = s.year;
  const count = s.alive.length;
  for (let i = 0; i < count; i++) {
    const pol = s.polities[s.alive[i] - 1];
    if (pol.ended || pol.provinces <= 0) continue;
    if (pol.townsfolk > 0 && !w.cityOf(pol.capital)) reseat(w, pol);
    const cap = pol.capital;
    const pop = Math.max(1, pol.pop);
    const elected = ELECTED.includes(pol.government);
    const nation = strangeness(w, cap);
    const pulls = leanings(w, pol);
    let goal = SETTLED;
    for (const pull of PULLS) goal += pulls[pull];
    const unrivalled = s.wild !== undefined && (s.wild.seal === pol.id || s.wild.helm === pol.id);
    if (unrivalled) goal = UNSHAKEN;
    pol.stability += (goal - pol.stability) * Math.min(1, dt * 0.06) + (w.roll(SALT_SHOCK, pol.id) - 0.5) * 0.06 * Math.sqrt(dt);
    pol.stability = clamp(pol.stability, 0.02, 1);
    pol.exhaustion = Math.max(0, pol.exhaustion - dt * 0.04);

    rename(w, pol);

    if (unrivalled) continue;

    if (pol.government === 'colony') {
      const lord = w.polity(pol.overlord);
      if (!lord || lord.ended) {
        free(w, pol, undefined);
        continue;
      }
      // Independence waits for generations born there, and mostly for ones that read.
      if (year - pol.founded < 150 || pol.pop < 50000) continue;
      const hazard = dt * (0.0003 + 0.03 * ramp(w.literacy[cap], 0.2, 0.6) + 0.003 * lord.exhaustion + 0.003 * (1 - lord.stability) + (w.uses(cap, T.radio) ? 0.03 : 0) + 0.01 * ramp(pol.pop / Math.max(1, lord.pop), 0.1, 1));
      if (w.roll(SALT_FREE, pol.id) < hazard) free(w, pol, lord);
      continue;
    }

    if (pol.stability < BREAKS_BELOW && pol.provinces >= BREAKS_FROM && w.roll(SALT_COLLAPSE, pol.id) < dt * 0.08) {
      fragment(w, pol, 'unrest');
      continue;
    }
    if (pol.provinces >= 8 && pol.rebel >= 0 && w.owner[pol.rebel] === pol.id) {
      // Once strangers read and hear of peoples that rule themselves, no road holds them.
      const awake = w.culture[pol.rebel] !== pol.culture && w.uses(pol.rebel, T.radio) ? ramp(w.literacy[pol.rebel], 0.25, 0.7) : 0;
      // The more peoples a state holds, the more places a rising can start.
      const hazard = dt * 0.018 * (1 - pol.stability) * (2 * (pol.far / pop) + 2 * nation * (pol.foreign / pop) + 0.1) * Math.min(4, 1 + Math.max(0, pol.provinces - 800) / 600) *
        // Roads, couriers and written law hold distant peoples that custom alone would lose.
        (w.uses(pol.capital, T.roads) ? 0.15 + 2 * awake : 1) *
        // The more of mankind one government holds, the more of it wants out.
        (1 + 20 * ramp(pop / Math.max(1, s.worldPop), 0.12, 0.3));
      if (w.roll(SALT_SECEDE, pol.id, 1) < hazard) secede(w, pol, pol.rebel);
    }
    // The far end of a country as wide as a continent has towns and markets of its own. Once its
    // people read and hear the news, they begin to ask why they are ruled from the other end.
    if (pol.area > CONTINENT && w.uses(cap, T.radio) && w.roll(SALT_SECEDE, pol.id, 2) < dt * 0.05 * (1 - pol.stability) * ramp(pol.area, CONTINENT, 24e6)) {
      const end = farEnd(w, pol);
      if (end >= 0) secede(w, pol, end);
    }
    // No one government keeps hold of a quarter of mankind for long.
    if (!elected && pol.provinces >= VAST_FROM && w.roll(SALT_COLLAPSE, pol.id, 2) < dt * 0.03 * ramp(pop / Math.max(1, s.worldPop), TOO_VAST, 0.4)) {
      fragment(w, pol, 'vast');
      continue;
    }
    if (w.uses(cap, T.printing) && political(w, cap) && !elected && pol.stability < REVOLT_BELOW && w.roll(SALT_REVOLT, pol.id) < dt * 0.02 * (0.3 + w.literacy[cap])) revolution(w, pol);
    else if (!elected && pol.income > 8000 && w.literacy[cap] > 0.8 && w.roll(SALT_REFORM, pol.id) < dt / 60) {
      pol.government = pol.area > 3e6 ? 'federation' : 'democracy';
      pol.renewed = year;
      w.log('revolution', pol.pop > 0.01 * s.worldPop ? 2 : 1, `${pol.name} gives every citizen the vote and becomes a ${pol.government}.`, w.cellOfProvince(cap));
    }
  }
}

/** Titles follow size: chiefdoms become kingdoms, kingdoms that swell become empires. */
function rename(w: World, pol: Polity): void {
  const s = w.s;
  const cap = pol.capital;
  const cell = w.cellOfProvince(cap);
  const g = pol.government;
  if ((g === 'chiefdom' || g === 'city-state' || g === 'tribe') && pol.provinces >= 5 && (w.uses(cap, T.writing) || w.uses(cap, T.bronze))) {
    if (g === 'tribe' && pol.area < 4e5) return;
    pol.government = g === 'tribe' ? 'empire' : 'kingdom';
    if (pol.provinces >= 8) w.log('state', 1, `${pol.name} has outgrown its beginnings: ${pol.ruler} is now called ${g === 'tribe' ? 'great khan' : 'king'}.`, cell);
  }
  const crowned = g === 'kingdom' || g === 'theocracy' || g === 'empire' || g === 'tribe' || g === 'chiefdom';
  if (crowned && pol.area >= 1e6 && pol.hailed === 0) {
    pol.hailed = 1;
    pol.government = 'empire';
    const again = s.year - pol.acclaimed < 300;
    if (!again) pol.acclaimed = s.year;
    if (!again) w.log('empire', pol.pop >= 0.02 * s.worldPop ? 2 : 1, `${pol.name} under ${pol.ruler} now rules ${round(pol.pop)} people across ${round(pol.area)} square kilometres: an empire.`, cell);
  }
  const share = pol.pop / Math.max(1, s.worldPop);
  if (pol.hailed === 1 && (share >= 0.1 || pol.area >= 8e6)) {
    pol.hailed = 2;
    w.log('empire', 3, `The ${pol.name} Empire is one of the great powers of the age: ${round(pol.area)} square kilometres and ${share > 0.02 ? `one in ${Math.round(1 / share)} of all people` : `${round(pol.pop)} people`}.`, cell);
  }
  if (pol.government === 'empire' && pol.area < 4e5 && !ELECTED.includes(g)) pol.government = 'kingdom';
}

/** Whether enough people read, or work side by side, for the government to be their business. */
function political(w: World, p: number): boolean {
  return w.uses(p, T.factories) || w.literacy[p] > 0.3;
}

function modernGovernment(w: World, p: number, area: number, salt: number): Government {
  const literate = w.literacy[p];
  const r = w.roll(SALT_REVOLT, salt, 7);
  if (!w.uses(p, T.printing)) return 'kingdom';
  // Strongmen and one-party states need a people that follows politics. Before that there are crowns and a few merchant republics.
  if (!political(w, p)) return r < 0.1 ? 'republic' : 'kingdom';
  if (w.income[p] > 4000 && literate > 0.6 && r < 0.6) return area > 3e6 ? 'federation' : 'democracy';
  if (w.uses(p, T.factories) && r > 0.8) return 'one-party state';
  if (literate > 0.3 && r < 0.45) return 'republic';
  return 'dictatorship';
}

function revolution(w: World, pol: Polity): void {
  const s = w.s;
  const before = pol.government;
  pol.government = modernGovernment(w, pol.capital, pol.area, pol.id);
  if (pol.government === 'kingdom' || pol.government === before) pol.government = 'republic';
  pol.renewed = s.year;
  pol.span = 90 + 200 * w.roll(SALT_REVOLT, pol.id, 3);
  pol.stability = 0.5;
  crown(w, pol);
  const told = w.log('revolution', pol.pop > 0.01 * s.worldPop ? 2 : 1, `Revolution in ${pol.name}: the ${before} is overthrown and ${pol.ruler} proclaims a ${pol.government}.`, w.cellOfProvince(pol.capital));
  rose(w, 'overthrow', pol, { name: pol.name, hue: pol.hue, government: before }, told);
}

function free(w: World, colony: Polity, lord: Polity | undefined): void {
  const s = w.s;
  colony.overlord = 0;
  colony.government = modernGovernment(w, colony.capital, colony.area, colony.id);
  if (colony.government === 'kingdom') colony.government = 'republic';
  colony.renewed = s.year;
  colony.stability = 0.55;
  // The colonists' children lead the new country wherever they are more than a handful.
  const here = colony.capital;
  if (w.culture[here] !== colony.culture && !(w.culture2[here] === colony.culture && w.cshare[here] > 0.15)) colony.culture = w.culture[here] || colony.culture;
  // A free country wants a name of its own.
  const rng = w.rng(SALT_FREE, colony.id);
  colony.name = placeName(rng, s.cultures[colony.culture - 1]).split(' ')[0];
  crown(w, colony);
  const first = s.firsts.independence === undefined;
  if (first) s.firsts.independence = s.year;
  const told = w.log('revolution', first ? 3 : 2, lord ? `The colonists and subjects of ${lord.name}${w.whereabouts(colony.capital)} declare themselves free: ${colony.name} is a ${colony.government} under ${colony.ruler}.` : `With its motherland gone, the colony${w.whereabouts(colony.capital)} becomes the ${colony.government} of ${colony.name}.`, w.cellOfProvince(colony.capital));
  // A motherland that is simply gone is not risen against.
  if (lord) rose(w, 'independence', colony, { name: lord.name, hue: lord.hue, government: 'colony' }, told);
  // What held half a continent together was the motherland. Each great town of the new country has
  // its own traders and its own general, and the wider the land the less they need one another.
  if (w.roll(SALT_FREE, colony.id, 5) < ramp(colony.area, 4e6, 14e6)) fragment(w, colony);
}

/** A country wider than this, in square kilometres, has a far end with towns and markets of its own. */
const CONTINENT = 14e6;

/** The province of a state's own folk, peopled and able to read, that lies longest from its capital; -1 without one. */
function farEnd(w: World, pol: Polity): number {
  let far = -1;
  for (let p = 0; p < w.geo.P; p++) {
    if (w.owner[p] !== pol.id || p === pol.capital || w.culture[p] !== pol.culture || w.pPop[p] < 10_000 || w.literacy[p] < 0.3 || w.days[p] > 1e8) continue;
    if (far < 0 || w.days[p] > w.days[far]) far = p;
  }
  return far;
}

/** A far or foreign corner of a state breaks away, taking its own people with it. */
export function secede(w: World, pol: Polity, seed: number): boolean {
  const geo = w.geo;
  const s = w.s;
  const people = w.culture[seed];
  const limit = Math.max(1, Math.floor(pol.provinces * 0.35));
  const set = [seed];
  const seen = new Set<number>(set);
  for (let i = 0; i < set.length && set.length < limit; i++) {
    const p = set[i];
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1] && set.length < limit; e++) {
      const q = geo.edgeTo[e];
      if (seen.has(q) || w.owner[q] !== pol.id || q === pol.capital || geo.edgeKind[e] > EdgeKind.Coast) continue;
      if (w.culture[q] !== people && w.days[q] < pol.reach * 0.8) continue;
      seen.add(q);
      set.push(q);
    }
  }
  // A country of the age of print needs more than one valley to stand on.
  if (w.uses(seed, T.printing) && set.length < Math.min(4, limit)) return false;
  let capital = seed;
  for (const p of set) if (w.cityShare[p] * w.pPop[p] > w.cityShare[capital] * w.pPop[capital]) capital = p;
  const government: Government = w.uses(capital, T.printing) ? modernGovernment(w, capital, 0, seed) : pol.government === 'empire' || pol.government === 'kingdom' ? 'kingdom' : 'chiefdom';
  const born = createPolity(w, capital, government, people || pol.culture, w.faith[capital] || pol.faith);
  if (!born) return false;
  for (const p of set) take(w, p, born, 0);
  pol.stability = Math.max(0.02, pol.stability - 0.05);
  jolt(w, pol, 'secession', born.name);
  s.truces[truceKey(pol.id, born.id)] = s.year + 10;
  const folk = s.cultures[born.culture - 1].name;
  const told = w.log('state', born.pop >= 0.01 * s.worldPop ? 2 : 1, born.culture === pol.culture ? `The lands around ${w.placeName(capital)} part from ${pol.name}; ${born.ruler} founds ${born.name}.` : `The ${folk} of ${w.placeName(capital)} throw off the rule of ${pol.name}; ${born.ruler} founds ${born.name}.`, w.cellOfProvince(capital));
  rose(w, 'secession', born, { name: pol.name, hue: pol.hue, government: pol.government }, told);
  return true;
}

/** The towns a state would fall apart around: its capital first, then the largest far enough from the others. */
export function fragmentSeeds(w: World, pol: Polity): number[] {
  const geo = w.geo;
  const mine: number[] = [];
  for (let p = 0; p < geo.P; p++) if (w.owner[p] === pol.id) mine.push(p);
  const size = (p: number) => w.cityShare[p] * w.pPop[p] + 0.01 * w.pPop[p];
  const ranked = mine.filter((p) => p !== pol.capital).sort((a, b) => size(b) - size(a) || a - b);
  const want = clamp(Math.round(mine.length / 10), 2, 8);
  const seeds = [pol.capital];
  for (const p of ranked) {
    if (seeds.length >= want) break;
    if (seeds.every((other) => w.km(other, p) >= 250)) seeds.push(p);
  }
  return seeds;
}

/** A state falls apart into successors around its largest towns. Gives back the successors. */
export function fragment(w: World, pol: Polity, why?: BreakCause): Polity[] {
  const geo = w.geo;
  const s = w.s;
  const mine: number[] = [];
  for (let p = 0; p < geo.P; p++) if (w.owner[p] === pol.id) mine.push(p);
  const seeds = fragmentSeeds(w, pol);
  if (seeds.length < 2) {
    pol.stability = 0.4;
    return [];
  }
  // Each province goes with the seed it can be reached from soonest.
  const label = new Map<number, number>();
  const dist = new Map<number, number>();
  heap.clear();
  seeds.forEach((p, i) => {
    label.set(p, i);
    dist.set(p, 0);
    heap.push(0, p);
  });
  while (heap.size) {
    const p = heap.pop();
    const at = heap.key;
    if (at > dist.get(p)!) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const q = geo.edgeTo[e];
      if (w.owner[q] !== pol.id || w.edgeDays[e] > 1e8) continue;
      const next = at + w.edgeDays[e];
      if (next < (dist.get(q) ?? Infinity)) {
        dist.set(q, next);
        label.set(q, label.get(p)!);
        heap.push(next, q);
      }
    }
  }
  // Written before it breaks, while the sums are still those of the whole.
  const weighed = why === 'unrest' ? drags(w, pol) : [];
  const after = recent(w, pol);
  pol.broke = { year: s.year, ...(why ? { why } : null), ...(weighed.length ? { drags: weighed } : null), ...(after.length ? { after } : null) };
  const was = pol.government;
  const before = pol.pop;
  const peak = pol.peakArea;
  const great = pol.hailed === 2;
  const heirs: Polity[] = [];
  for (let i = 1; i < seeds.length; i++) {
    const capital = seeds[i];
    const government: Government = w.uses(capital, T.printing) ? modernGovernment(w, capital, 0, capital) : w.uses(capital, T.writing) ? 'kingdom' : 'chiefdom';
    const heir = createPolity(w, capital, government, w.culture[capital] || pol.culture, pol.faith);
    if (heir) heirs.push(heir);
  }
  for (const p of mine) {
    const i = label.get(p);
    if (i === 0) continue;
    const heir = i === undefined ? undefined : heirs[i - 1];
    if (heir) take(w, p, heir, dist.get(p) ?? 0);
    else {
      // Cut off from every successor: nobody's land for now.
      pol.provinces--;
      pol.pop -= w.pPop[p];
      pol.area -= geo.pArea[p];
      w.owner[p] = 0;
      w.movedAt[p] = s.step;
    }
  }
  for (const other of pol.wars.slice()) {
    const war = findWar(w, pol.id, other);
    if (war) endWar(w, war, { how: 'broke', side: war.a === pol.id ? 0 : 1 });
  }
  pol.stability = 0.5;
  pol.exhaustion = 0;
  pol.renewed = s.year;
  pol.span = 110 + 240 * w.roll(SALT_COLLAPSE, pol.id, 2);
  pol.hailed = 0;
  pol.peakArea = pol.area;
  if (pol.government === 'empire') pol.government = 'kingdom';
  for (const heir of heirs) s.truces[truceKey(pol.id, heir.id)] = s.year + 10;
  const named = heirs
    .slice(0, 2)
    .map((h) => h.name)
    .join(' and ');
  const title = was === 'empire' ? `The ${pol.name} Empire` : pol.name;
  if (unsteered(w)) ruinOfStates(w, pol, mine, before);
  w.log('collapse', great ? 3 : peak >= 1e6 && before >= 0.03 * s.worldPop ? 2 : 1, `${title} breaks apart. ${heirs.length} successor states rise from it, among them ${named}; ${pol.ruler} keeps only the lands around ${w.placeName(pol.capital)}.`, w.cellOfProvince(pol.capital));
  return heirs;
}
