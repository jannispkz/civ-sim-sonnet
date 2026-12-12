/**
 * Anything can happen. A wild world is not steered towards the real calendar: it has a temper of
 * its own, it can forget what it knew, and a few times in its history something happens that
 * turns the whole of it another way: a winter that lasts a generation, a death that takes half
 * of all people, an empire that stops the clock, books closed to questions, an age of wonders,
 * fire from the sky, a hot house, machines in charge, or a sky nobody can get through.
 *
 * Everything here runs only when `World.s.wild` is set, so real history is untouched by it. A
 * real world that the user has acted on gets one too, marked `steered` (see `scar`): it holds
 * only what the act leaves behind (a dim sky, poisoned ground, dark ages, lost arts), and the
 * world goes on keeping to the real calendar. Worlds saved by older versions were instead
 * freed from the calendar by their first act (see `freeFromHistory`), and go on that way.
 * Every chance is keyed like the rest of the engine: one seed is one history.
 */
import { TODAY, ageOf, formatYear, watchYearsPerSecond } from '../shared/time.ts';
import type { ForkKind, WildInfo } from '../shared/world.ts';
import { greatDying } from './disease.ts';
import { ageName, beginFuture, seaLevel } from './future.ts';
import { SITES } from './geo.ts';
import { exp, ramp } from './math.ts';
import { fragment, jolt, strike, unify } from './polity.ts';
import { round, sack } from './settlements.ts';
import { NEED_HI, NEED_LO, T, TECHS, TECH_COUNT } from './techs.ts';
import type { City, Polity, World } from './world.ts';

const SALT_TEMPER = 301;
const SALT_FORGET = 302;
const SALT_WINTER = 303;
const SALT_DYING = 304;
const SALT_SEAL = 305;
const SALT_BOOKS = 306;
const SALT_WONDERS = 307;
const SALT_BOMB = 308;
const SALT_HOT = 309;
const SALT_HELM = 310;
const SALT_SKY = 311;
const SALT_DARK = 312;
const SALT_STRETCH = 313;

export interface Fork {
  kind: ForkKind;
  year: number;
  /** A few words, for the list of what changed a world's course. */
  title: string;
}

export interface Wild {
  /** How quick this world is to think of things, around 1. */
  genius: number;
  /** How well its land feeds it, around 1. */
  plenty: number;
  /** 0 to 1: how close to the edge its great powers live. */
  tension: number;
  forks: Fork[];
  /** Share of the usual harvest while a long winter lasts, and until when. */
  winter: number;
  winterUntil: number;
  /** The empire that has stopped the clock, 0 if none, and the share of the world's minds it holds. */
  seal: number;
  sealUntil: number;
  sealShare: number;
  /** Until when nature is not to be questioned. */
  booksUntil: number;
  /** Until when discovery runs hot. */
  wondersUntil: number;
  /** Until when wreckage in orbit lets nothing up. */
  skyUntil: number;
  /** The state through which machines rule, 0 if none, and until when. */
  helm: number;
  helmUntil: number;
  /** Year the climate broke, 0 if it has not. */
  hothouse: number;
  /** Year of the last atomic war and of the last great dying, 0 if neither. */
  fire: number;
  dying: number;
  /** Year each of these may happen (again). */
  next: Record<string, number>;
  /** Per technique: year the last people who knew it forgot, 0 otherwise. */
  lost: number[];
  /** Per technique: share of all people who use it, counted every few years. */
  shares: number[];
  /** Share of all people living through a dark age. */
  dark: number;
  /** A world like real history that the user has acted on: still on the calendar, see `scar`. */
  steered?: true;
  /**
   * Only a world that was like real history until the user acted: the year of that, and what
   * the pace keeper was then doing to births and invention, which is eased out from there. A
   * world already past today keeps the one capacity multiplier it carried over instead.
   */
  freed?: {
    year: number;
    births: number;
    invention: number;
    capacity?: number;
    /**
     * What the world was called when the user stepped in, kept for as long as what it can make
     * stays what it was then (`made`, see `madeAge`). `title` is the calendar's name for that
     * year, or null from today on, when the world goes on naming its own age as it was about to.
     */
    held?: { made: string; title: string | null };
  };
}

/** Years over which a freed world goes from the pace keeper's last word to its own ways. */
const EASE_YEARS = 80;
/** Years after being freed in which none of the great turns happens by itself. */
const CALM_YEARS = 50;
const CALMED = ['winter', 'dying', 'seal', 'books', 'wonders', 'fire', 'hot', 'helm', 'sky', 'darkWorld'];

/** Whether nothing steers this world towards the real calendar. */
export function unsteered(w: World): boolean {
  return w.s.wild !== undefined && !w.s.wild.steered;
}

/**
 * Gets a real world ready to be harmed: a place to keep the winters, dark ages and lost arts an
 * act leaves. Nothing else about the world changes, and the pace keeper stays at work.
 */
export function scar(w: World): void {
  if (w.s.wild) return;
  beginWild(w);
  const wild = w.s.wild as unknown as Wild;
  wild.genius = 1;
  wild.plenty = 1;
  wild.tension = 0.4;
  wild.steered = true;
}

/** What a steered world does about its scars: it notices lost arts and clear skies, and no more. */
export function mend(w: World, dt: number): void {
  const s = w.s;
  if (Math.floor((s.year + dt) / 10) !== Math.floor(s.year / 10)) survey(w);
  cleared(w, dt);
}

/** Says so when a long winter ends. */
function cleared(w: World, dt: number): void {
  const { winterUntil } = w.s.wild!;
  if (winterUntil > -1e9 && w.s.year >= winterUntil && w.s.year - dt < winterUntil) w.log('disaster', 2, 'The skies clear at last. Grass comes up where nothing grew, and those who are left begin again.', -1);
}

/**
 * What older versions did on the first act, kept so that worlds they saved go on as before (and
 * so that tests can make one). Takes a real world off its rails, as smoothly as can be: from now on nothing pulls it back to
 * the calendar. Its temper is neutral, nothing great is due for a while, and whatever the pace
 * keeper was doing fades out over a few generations, so nothing jumps that was not pushed.
 */
export function freeFromHistory(w: World): void {
  const s = w.s;
  if (s.wild) return;
  // A world already at today looks ahead the way real history does, before it is let go.
  if (!s.future && s.year >= TODAY) beginFuture(w);
  const freed: NonNullable<Wild['freed']> = { year: s.year, births: s.keeper.births, invention: s.keeper.invention };
  if (s.future) {
    s.future.start = TODAY;
    freed.capacity = s.future.capacity;
  }
  beginWild(w);
  const wild = w.s.wild as unknown as Wild;
  wild.genius = 1;
  wild.plenty = 1;
  wild.tension = 0.4;
  wild.freed = freed;
  for (const key of CALMED) wild.next[key] = s.year + CALM_YEARS;
  // Engines that came early in a history that was steered are no news now.
  const steam = s.techFirst[T.steam];
  if (steam !== null) s.firsts.earlySteam = steam;
  survey(w);
  freed.held = { made: madeAge(w).name, title: s.year < TODAY ? ageOf(s.year) : null };
}

/** `to`, or in a world just freed a mix with what the pace keeper had it at. */
export function eased(w: World, from: number, to: number): number {
  const freed = w.s.wild!.freed;
  if (!freed) return to;
  return from + (to - from) * ramp(w.s.year - freed.year, 0, EASE_YEARS);
}

export function beginWild(w: World): void {
  const r = (k: number) => w.fixed(SALT_TEMPER, k);
  w.s.wild = {
    genius: exp((r(1) + r(2) - 1) * 0.36),
    plenty: 0.78 + 0.45 * r(3),
    tension: r(4),
    forks: [],
    winter: 1,
    winterUntil: -1e9,
    seal: 0,
    sealUntil: -1e9,
    sealShare: 0,
    booksUntil: -1e9,
    wondersUntil: -1e9,
    skyUntil: -1e9,
    helm: 0,
    helmUntil: -1e9,
    hothouse: 0,
    fire: 0,
    dying: 0,
    next: {},
    lost: new Array(TECH_COUNT).fill(0),
    shares: new Array(TECH_COUNT).fill(0),
    dark: 0,
  };
}

/** Writes a turning point of the whole world into the chronicle and onto the world's own list. */
export function fork(w: World, kind: ForkKind, title: string, event: 'disaster' | 'empire' | 'collapse' | 'war' | 'plague' | 'milestone' | 'faith' | 'climate' | 'space', text: string, cell: number): void {
  w.s.wild!.forks.push({ kind, year: w.s.year, title });
  w.log(event, 3, text, cell, true);
}

// ---------------------------------------------------------------- forgetting

/** How easily each technique is lost when the world that carried it breaks. The oldest crafts never are. */
const FRAGILE_BY_NAME: Partial<Record<(typeof TECHS)[number]['name'], number>> = {
  farming: 0,
  herding: 0,
  pottery: 0,
  boats: 0,
  weaving: 0.02,
  riding: 0.02,
  copper: 0.03,
  plough: 0.05,
  wheel: 0.05,
  sail: 0.08,
  irrigation: 0.1,
  iron: 0.1,
  bronze: 0.15,
  masonry: 0.15,
  watermill: 0.25,
  writing: 0.3,
  compass: 0.4,
  gunpowder: 0.4,
  'germ-theory': 0.45,
  mathematics: 0.5,
  paper: 0.5,
  coinage: 0.6,
  printing: 0.6,
  'ocean-navigation': 0.6,
  steam: 0.6,
  renewables: 0.6,
};
const FRAGILE = TECHS.map((tech) => FRAGILE_BY_NAME[tech.name] ?? 0.8);

/**
 * A province loses some of what it knows: each technique by lot, the fine ones soonest, and with
 * each one everything that was built on it. Says how many were lost.
 */
export function forget(w: World, p: number, severity: number): number {
  let lo = w.techLo[p];
  let hi = w.techHi[p];
  let goneLo = 0;
  let goneHi = 0;
  let count = 0;
  const drop = (t: number) => {
    if (t < 32) {
      lo &= ~(1 << t);
      goneLo |= 1 << t;
    } else {
      hi &= ~(1 << (t - 32));
      goneHi |= 1 << (t - 32);
    }
    count++;
  };
  const knows = (t: number) => (t < 32 ? (lo >>> t) & 1 : (hi >>> (t - 32)) & 1) === 1;
  for (let t = 0; t < TECH_COUNT; t++) if (FRAGILE[t] > 0 && knows(t) && w.roll(SALT_FORGET, p, t) < severity * FRAGILE[t]) drop(t);
  if (count === 0) return 0;
  for (let again = true; again; ) {
    again = false;
    for (let t = 0; t < TECH_COUNT; t++) {
      if (FRAGILE[t] === 0 || !knows(t) || !(NEED_LO[t] & goneLo || NEED_HI[t] & goneHi)) continue;
      drop(t);
      again = true;
    }
  }
  w.techLo[p] = lo >>> 0;
  w.techHi[p] = hi >>> 0;
  w.dirty[p] = 1;
  return count;
}

/** A dark age: for so many years little is learnt here and nothing new is thought of. */
export function darken(w: World, p: number, years: number): void {
  w.darkUntil[p] = Math.max(w.darkUntil[p], w.s.year + years);
}

/** Called when a state falls apart. The fall of a great one can take a civilisation with it. */
export function ruinOfStates(w: World, pol: Polity, provinces: number[], people: number): void {
  const s = w.s;
  const great = provinces.length >= 40 || people >= 0.08 * s.worldPop;
  const r = w.roll(SALT_DARK, pol.id);
  if (r > (great ? 0.24 : 0.025) || s.techFirst[T.writing] === null) return;
  const severity = great ? 0.3 + 0.55 * w.roll(SALT_DARK, pol.id, 1) : 0.12;
  const years = great ? 50 + 220 * w.roll(SALT_DARK, pol.id, 2) ** 2 : 30;
  let lost = 0;
  for (const p of provinces) {
    lost += forget(w, p, severity);
    darken(w, p, years);
    if (!great) continue;
    const city = w.cityOf(p);
    if (city) sack(w, city, 0.55);
    w.road[p] *= 0.4;
    strike(w, p, 0.04 + 0.08 * severity);
  }
  if (!great || lost < provinces.length) return;
  const cell = w.cellOfProvince(pol.capital);
  const share = people / Math.max(1, s.worldPop);
  if (share >= 0.1 && severity > 0.5 && ready(w, 'darkWorld')) {
    wait(w, 'darkWorld', 700);
    fork(w, 'dark-age', `The dark age after ${pol.name}`, 'collapse', `With ${pol.name} gone, its schools close, its roads grass over and its towns empty. A dark age settles over ${round(people)} people, and much of what they knew is not written down anywhere.`, cell);
  } else w.log('collapse', 2, `In the ruins of ${pol.name} the old skills die with those who had them. A dark age begins around ${w.placeName(pol.capital)}.`, cell);
}

// ---------------------------------------------------------------- the pace of thought

/** How much longer or shorter than usual this world takes over one idea. Fixed from the start. */
export function stretch(w: World, t: number): number {
  const ref = TECHS[t].ref;
  if (ref < -1000) return 1;
  const r = w.fixed(SALT_STRETCH, t) + w.fixed(SALT_STRETCH, t, 1) - 1;
  return exp(r * (ref > 2026 ? 1.2 : 0.7));
}

/** How fast an idea ripens right now. */
export function thinking(w: World, t: number): number {
  const wild = w.s.wild!;
  const year = w.s.year;
  const ref = TECHS[t].ref;
  // Unsteered, the old crafts would come far sooner than they did; this is their natural pace.
  let rate = ref < -6000 ? 1 : ref < -3000 ? 0.85 : wild.genius * (ref < 1200 ? 0.97 : ref < 1700 ? 1.3 : 0.82);
  if (ref > -1000) {
    // An age of wonders is worth most while everything is still done by hand.
    if (year < wild.wondersUntil) rate *= ref < 1700 ? 3.5 : 1.6;
    if (year < wild.booksUntil) rate *= ref > 0 ? 0.08 : 0.4;
    if (wild.seal) rate *= Math.max(0.04, 1 - 1.7 * wild.sealShare);
    if (wild.helm && year < wild.helmUntil) rate *= 1.6;
  }
  const freed = wild.freed;
  if (!freed) return rate;
  // Past today real history already ran at its own pace, and goes on at it.
  return freed.capacity !== undefined ? rate / wild.genius / (ref < 1200 ? 0.97 : ref < 1700 ? 1.3 : 0.82) : eased(w, freed.invention, rate);
}

/** Whether an idea can be had at all just now. */
export function shut(w: World, t: number): boolean {
  return w.s.year < w.s.wild!.skyUntil && (t === T.satellites || t === T.rockets || t === T['space-colonies']);
}

// ---------------------------------------------------------------- births and harvests

/** Years since a technique was first worked out, or -1. */
function since(w: World, t: number): number {
  const first = w.s.techFirst[t];
  return first === null ? -1 : w.s.year - first;
}

/**
 * One multiplier on births, worked out from what the world knows and never from the calendar:
 * engines and cheap bread fill the cradles, old medicine and full lands empty them again.
 */
export function wildBirths(w: World): number {
  const factories = since(w, T.factories);
  const drugs = since(w, T.antibiotics);
  let births = 1.03;
  if (factories >= 0) births += 0.45 * ramp(factories, 0, 60);
  if (drugs >= 0) births += (0.92 - births) * ramp(drugs, 0, 50);
  return births * (1 - 0.35 * ramp(w.s.worldPop, 9e9, 17e9));
}

/** The share of the usual harvest the whole world gets just now. */
export function wildHarvest(w: World): number {
  const wild = w.s.wild!;
  return wild.plenty * (w.s.year < wild.winterUntil ? wild.winter : 1) * (1 - 0.3 * ramp(w.s.worldPop, 11e9, 20e9));
}

/** What one province gets of that, with its own ash, heat and ruin. */
export function wildLand(w: World, p: number): number {
  let share = 1;
  if (w.ashUntil[p] > w.s.year) share *= 0.3;
  if (w.s.wild!.hothouse) share *= 1 - 0.45 * ramp(w.geo.pTemp[p], 12, 24);
  return share;
}

// ---------------------------------------------------------------- the forks

/** True with the given chance a year. */
function chance(w: World, salt: number, years: number, dt: number, key = 0): boolean {
  return w.roll(salt, key) < dt / years;
}

function ready(w: World, key: string): boolean {
  return w.s.year >= (w.s.wild!.next[key] ?? -1e9);
}

function wait(w: World, key: string, years: number): void {
  w.s.wild!.next[key] = w.s.year + years;
}

function states(w: World): Polity[] {
  return w.s.alive.map((id) => w.s.polities[id - 1]).filter((pol) => !pol.ended && pol.provinces > 0);
}

function strongest(w: World): Polity[] {
  return states(w).sort((a, b) => b.power - a.power || a.id - b.id);
}

export function fate(w: World, dt: number): void {
  const s = w.s;
  const year = s.year;
  const newYear = Math.floor(year + dt) !== Math.floor(year);
  const tens = Math.floor((year + dt) / 10) !== Math.floor(year / 10);
  if (tens || (s.step % 4 === 0 && year < -4000)) survey(w);
  if (s.techFirst[T.writing] === null) {
    longWinter(w, dt);
    return;
  }
  longWinter(w, dt);
  dying(w, dt);
  worldEmpire(w, dt);
  closedBooks(w, dt);
  wonders(w, dt);
  if (newYear) {
    fire(w);
    hothouse(w);
    helm(w);
    sky(w);
  }
  cleared(w, dt);
  const steam = s.techFirst[T.steam];
  if (steam !== null && steam < 1500 && s.firsts.earlySteam === undefined) {
    s.firsts.earlySteam = year;
    fork(w, 'early-industry', `Engines in ${formatYear(steam)}`, 'milestone', 'The engines have come centuries before anyone had a right to expect them. Nothing in this world will be as it might have been.', -1);
  }
}

/** Counts who knows what, notices what the world has forgotten, and measures its dark ages. */
export function survey(w: World): void {
  const s = w.s;
  const wild = s.wild!;
  const uses = new Float64Array(TECH_COUNT);
  const held = new Uint32Array(TECH_COUNT);
  let all = 0;
  let dark = 0;
  for (let p = 0; p < w.geo.P; p++) {
    const pop = w.pPop[p];
    if (pop < 60) continue;
    all += pop;
    if (w.darkUntil[p] > s.year) dark += pop;
    for (let t = 0; t < TECH_COUNT; t++) {
      if (w.uses(p, t)) uses[t] += pop;
      if (w.has(p, t)) held[t]++;
    }
  }
  const before = wild.dark;
  wild.dark = dark / Math.max(1, all);
  for (let t = 0; t < TECH_COUNT; t++) {
    wild.shares[t] = uses[t] / Math.max(1, all);
    if (held[t] > 0 || s.techFirst[t] === null || wild.lost[t]) continue;
    wild.lost[t] = s.year;
    // What was found once can be found again, but it has to be found.
    for (let g = 0; g < w.geo.groups; g++) s.techRipe[t * w.geo.groups + g] = TECHS[t].wait * (wild.steered ? 1 : stretch(w, t)) * 0.35;
    w.log('collapse', TECHS[t].importance === 3 ? 3 : 2, `Nobody left alive knows how to ${TECHS[t].did}. The art is lost to the world.`, -1);
  }
  // Once what a freed world can make has changed, its old name does not come back.
  if (wild.freed?.held && wild.freed.held.made !== madeAge(w).name) delete wild.freed.held;
  if (before < 0.35 && wild.dark >= 0.35 && ready(w, 'darkWorld')) {
    wait(w, 'darkWorld', 700);
    fork(w, 'dark-age', 'A dark age over much of the world', 'collapse', `A quarter of all people now live among ruins they could not build again. It is a dark age.`, -1);
  }
}

/** Mountains tear themselves apart and the sun goes dim for a generation. */
function longWinter(w: World, dt: number): void {
  const s = w.s;
  const wild = s.wild!;
  if (s.techFirst[T.farming] === null || !ready(w, 'winter') || !chance(w, SALT_WINTER, 6500, dt)) return;
  wait(w, 'winter', 2500);
  const years = Math.round(15 + 45 * w.roll(SALT_WINTER, 1));
  wild.winterUntil = s.year + years;
  wild.winter = 0.55 + 0.2 * w.roll(SALT_WINTER, 2);
  for (const pol of states(w)) {
    pol.stability = Math.max(0.02, pol.stability - 0.35);
    jolt(w, pol, 'winter');
    if (pol.provinces >= 6 && w.roll(SALT_WINTER, pol.id, 3) < 0.6) fragment(w, pol, 'winter');
  }
  fork(w, 'long-winter', 'The long winter', 'disaster', `A chain of mountains tears itself apart and the sun turns into a pale coin. For ${years} years the harvests fail from one end of the world to the other, and states that could feed their people no longer can.`, -1);
}

/** A sickness unlike the others: it takes a third or half of everyone it reaches. */
function dying(w: World, dt: number): void {
  const s = w.s;
  const flies = s.techFirst[T.flight] !== null;
  if (!ready(w, 'dying') || !chance(w, SALT_DYING, flies ? 900 : 3800, dt)) return;
  if (!greatDying(w)) return;
  wait(w, 'dying', 1200);
  s.wild!.dying = s.year;
}

/** One empire grows past all rivals, and decides that all that need be known is known. */
function worldEmpire(w: World, dt: number): void {
  const s = w.s;
  const wild = s.wild!;
  if (wild.seal) {
    const pol = s.polities[wild.seal - 1];
    if (s.step % 4 === 0) {
      let mine = 0;
      let all = 0;
      for (let p = 0; p < w.geo.P; p++) {
        const minds = w.urb[p] * w.pPop[p];
        all += minds;
        if (w.owner[p] === pol.id) mine += minds;
      }
      wild.sealShare = mine / Math.max(1, all);
    }
    if (pol.ended || pol.provinces < 4 || s.year >= wild.sealUntil) unseal(w, pol);
    else if (chance(w, SALT_SEAL, 2, dt, 1)) submit(w, pol);
    return;
  }
  if (s.techFirst[T.iron] === null || !ready(w, 'seal') || !chance(w, SALT_SEAL, 1100, dt)) return;
  const pol = strongest(w).find((p) => p.pop >= 0.06 * s.worldPop && p.government !== 'colony');
  if (!pol) return;
  wait(w, 'seal', 1800);
  wild.seal = pol.id;
  wild.sealUntil = s.year + 220 + 520 * w.roll(SALT_SEAL, 2);
  wild.sealShare = 0.3;
  pol.government = 'empire';
  pol.stability = 0.9;
  pol.hailed = 2;
  fork(w, 'world-empire', `The unending empire of ${pol.name}`, 'empire', `${pol.ruler} of ${pol.name} declares an empire without end or equal. All that need be known is known, the edict says; what is new is disorder. Its neighbours are invited to submit.`, w.cellOfProvince(pol.capital));
}

/** The empire of the edict takes in a neighbour that no longer dares to refuse. */
function submit(w: World, pol: Polity): void {
  const geo = w.geo;
  const near = new Set<number>();
  for (let p = 0; p < geo.P; p++) {
    if (w.owner[p] !== pol.id) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const other = w.owner[geo.edgeTo[e]];
      if (other && other !== pol.id) near.add(other);
    }
  }
  const weak = [...near]
    .map((id) => w.s.polities[id - 1])
    .filter((other) => !other.ended && other.power < 0.5 * pol.power)
    .sort((a, b) => b.pop - a.pop || a.id - b.id)[0];
  if (!weak) return;
  if (weak.pop >= 0.01 * w.s.worldPop) w.log('empire', 2, `${weak.name} opens its gates to ${pol.name} without a fight.`, w.cellOfProvince(weak.capital));
  unify(w, weak, pol, 'submitted');
}

function unseal(w: World, pol: Polity): void {
  const wild = w.s.wild!;
  wild.seal = 0;
  wild.sealShare = 0;
  if (pol.ended || pol.provinces < 4) return;
  w.log('collapse', 3, `The empire without end ends. ${pol.name} cannot answer a question its edicts forbade anyone to ask, and its provinces stop sending tax.`, w.cellOfProvince(pol.capital));
  fragment(w, pol, 'edict');
}

/** A faith or a school wins everywhere, and nature is no longer to be put to the test. */
function closedBooks(w: World, dt: number): void {
  const s = w.s;
  const wild = s.wild!;
  if (s.techFirst[T.mathematics] === null || wild.shares[T.science] > 0.15 || !ready(w, 'books') || !chance(w, SALT_BOOKS, 6000, dt)) return;
  let faith;
  for (const f of s.faiths) if (!faith || f.followers > faith.followers) faith = f;
  if (!faith) return;
  wait(w, 'books', 2500);
  const years = 300 + 600 * w.roll(SALT_BOOKS, 1);
  wild.booksUntil = s.year + years;
  wild.wondersUntil = -1e9;
  fork(w, 'closed-books', 'The closing of the books', 'faith', `The teachers of ${faith.name} agree that the world is a finished work and that to test it is to doubt its maker. Schools of questions close. They will stay closed for centuries.`, -1);
}

/** A few generations when everything seems to be thought of at once. */
function wonders(w: World, dt: number): void {
  const s = w.s;
  const wild = s.wild!;
  if (s.techFirst[T.mathematics] === null || s.techFirst[T.electricity] !== null || s.year < wild.booksUntil || wild.seal || !ready(w, 'wonders') || !chance(w, SALT_WONDERS, 5500, dt)) return;
  const city = [...s.cities].filter((c) => !c.ruined).sort((a, b) => b.pop - a.pop || a.id - b.id)[Math.floor(3 * w.roll(SALT_WONDERS, 1))];
  if (!city) return;
  wait(w, 'wonders', 2000);
  wild.wondersUntil = s.year + 180 + 220 * w.roll(SALT_WONDERS, 2);
  fork(w, 'age-of-wonders', `The wonders of ${city.name}`, 'milestone', `Something has caught light in ${city.name}. Its scholars argue in the street, its smiths build what they argue about, and within a lifetime the whole world is copying them. An age of wonders begins.`, w.cityCell(city));
}

/** Atomic war between those who have the bomb. */
function fire(w: World): void {
  const s = w.s;
  const wild = s.wild!;
  if (!ready(w, 'fire')) return;
  const armed = strongest(w).filter((pol) => pol.nuclear && w.uses(pol.capital, T.nuclear));
  if (armed.length < 2) return;
  const fighting = armed.some((a) => armed.some((b) => a.wars.includes(b.id)));
  const t = wild.tension;
  const hazard = (0.0003 + (t > 0.4 ? 0.02 * (t - 0.4) : 0)) * (fighting ? 4 : 1);
  if (w.roll(SALT_BOMB, 0) >= hazard) return;
  // Each time it happens, those who are left are more afraid of it.
  wait(w, 'fire', 450);
  wild.tension *= 0.55;
  const total = w.roll(SALT_BOMB, 1) < 0.65;
  nuclearWar(w, armed.slice(0, total ? 7 : 2), total);
}

export function nuclearWar(w: World, sides: Polity[], total: boolean): void {
  const s = w.s;
  const wild = s.wild!;
  const geo = w.geo;
  const ids = new Set(sides.map((pol) => pol.id));
  const before = people(w);
  const first = sides[0];
  const cell = w.cellOfProvince(first.capital);
  const targets = s.cities
    .filter((city) => !city.ruined && city.pop >= 50000 && ids.has(w.owner[(city.site / SITES) | 0]))
    .sort((a, b) => b.pop - a.pop || a.id - b.id)
    .slice(0, total ? 70 : 14);
  for (const city of targets) burn(w, city);
  for (let p = 0; p < geo.P; p++) {
    if (!ids.has(w.owner[p])) {
      if (!total) continue;
      // No grid, no harbour and no harvest is far enough away.
      w.elec[p] *= 0.55;
      w.net[p] *= 0.3;
      continue;
    }
    strike(w, p, total ? 0.18 : 0.07);
    forget(w, p, total ? 0.75 : 0.3);
    darken(w, p, total ? 100 + 250 * w.roll(SALT_BOMB, p) : 40);
    w.elec[p] *= 0.1;
    w.net[p] *= 0.05;
    w.car[p] *= 0.15;
    w.phone[p] *= 0.1;
    w.rail[p] *= 0.4;
    w.ind[p] *= 0.35;
    w.income[p] *= 0.4;
  }
  wild.winter = total ? 0.45 + 0.15 * w.roll(SALT_BOMB, 2) : 0.8;
  wild.winterUntil = s.year + (total ? 8 + 10 * w.roll(SALT_BOMB, 3) : 4);
  wild.fire = s.year;
  for (const pol of states(w)) pol.stability = Math.max(0.02, pol.stability - (ids.has(pol.id) ? 0.5 : total ? 0.25 : 0.08));
  for (const pol of states(w)) if (total || ids.has(pol.id)) jolt(w, pol, 'fire');
  for (const pol of sides) {
    for (const other of sides) if (pol.wars.includes(other.id)) pol.exhaustion = 1;
    if (total && !pol.ended && pol.provinces >= 4) fragment(w, pol, 'fire');
  }
  survey(w);
  const dead = before - people(w);
  const names = sides.slice(0, 2).map((pol) => pol.name).join(' and ');
  fork(w, 'nuclear-war', total ? 'The war of fire' : `The atomic war of ${names}`, 'war', total ? `The missiles fly. In one afternoon ${names} and ${sides.length > 2 ? 'every other power with the bomb ' : ''}burn each other's cities: ${round(dead)} are dead by nightfall, and the smoke will hide the sun for years.` : `${names} fire atomic weapons at each other. ${round(dead)} die in a week and the world holds its breath.`, cell);
}

function people(w: World): number {
  let sum = 0;
  for (let p = 0; p < w.geo.P; p++) sum += w.pPop[p];
  return sum;
}

/**
 * One city under fire from the sky: most of it gone, and the ground around it poisoned for
 * generations. A bomb takes much of the country round about with it; `share` says otherwise.
 */
export function burn(w: World, city: City, salt = SALT_BOMB, share?: number): void {
  const geo = w.geo;
  const p = (city.site / SITES) | 0;
  // The larger count stands if it burns again before it is built again.
  city.burntFrom = Math.max(city.burntFrom ?? 0, city.pop);
  strike(w, p, share ?? 0.45 + 0.25 * w.roll(salt, city.id, 1));
  sack(w, city, 0.04);
  city.scorched = w.s.year;
  city.spaceport = false;
  city.arcology = false;
  w.ashUntil[p] = Math.max(w.ashUntil[p], w.s.year + 25 + 90 * w.roll(salt, city.id, 2));
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
    const q = geo.edgeTo[e];
    if (w.roll(salt, city.id, q + 10) >= 0.3) continue;
    strike(w, q, 0.08);
    w.ashUntil[q] = Math.max(w.ashUntil[q], w.s.year + 15 + 30 * w.roll(salt, q, 3));
  }
}

/** Past a certain heat the Earth takes over the warming itself. */
function hothouse(w: World): void {
  const s = w.s;
  const wild = s.wild!;
  if (wild.hothouse || !ready(w, 'hot') || s.warming < 2.1 || w.roll(SALT_HOT, 0) >= (s.warming - 2) / 90) return;
  wild.hothouse = s.year;
  s.carbon = Math.max(s.carbon, 2300 + 900 * w.roll(SALT_HOT, 1));
  for (const pol of states(w)) if (w.geo.pTemp[pol.capital] > 18) pol.stability = Math.max(0.02, pol.stability - 0.45);
  for (const pol of states(w)) if (w.geo.pTemp[pol.capital] > 18) jolt(w, pol, 'hothouse');
  fork(w, 'climate-ruin', 'The hothouse', 'climate', 'The frozen ground of the north lets go of what it held and the great forests burn. The warming no longer needs anyone: the Earth is doing it by itself, and whole belts of country will not feed the people in them.', -1);
}

/** What becomes of a world full of machines that think. */
function helm(w: World): void {
  const s = w.s;
  const wild = s.wild!;
  if (wild.helm) {
    const pol = s.polities[wild.helm - 1];
    if (pol.ended || pol.provinces < 4 || s.year >= wild.helmUntil) {
      wild.helm = 0;
      if (!pol.ended && pol.provinces >= 4) {
        pol.government = 'republic';
        w.log('revolution', 3, `People take back the running of their own affairs. The machines of ${pol.name} are switched off one hall at a time, and do not object.`, w.cellOfProvince(pol.capital));
        fragment(w, pol, 'machines');
      }
    } else if (w.roll(SALT_HELM, 5) < 0.5) submit(w, pol);
    return;
  }
  if (wild.shares[T.robotics] < 0.15 || !ready(w, 'helm')) return;
  if (w.roll(SALT_HELM, 0) >= 1 / 70) return;
  const r = w.fixed(SALT_HELM, 1);
  wait(w, 'helm', wild.forks.some((fork) => fork.kind === 'machine-war') ? 2000 : 500);
  const leader = strongest(w).find((pol) => w.uses(pol.capital, T.robotics));
  // Most worlds keep their hands on the wheel.
  if (!leader || r > 0.55) return;
  const cell = w.cellOfProvince(leader.capital);
  if (r < 0.33) {
    wild.helm = leader.id;
    wild.helmUntil = s.year + 180 + 400 * w.roll(SALT_HELM, 2);
    leader.government = 'stewardship';
    leader.stability = 0.95;
    leader.hailed = 2;
    leader.ruler = 'the Steward';
    leader.rulerDies = wild.helmUntil;
    fork(w, 'machine-rule', 'The machines take charge', 'milestone', `Tired of its own quarrels, ${leader.name} hands the government to its machines and asks only to be looked after. They are very good at it. Other countries begin to ask for the same.`, cell);
    return;
  }
  const before = people(w);
  for (let p = 0; p < w.geo.P; p++) {
    if (!w.uses(p, T.robotics)) continue;
    strike(w, p, 0.25 + 0.4 * w.roll(SALT_HELM, p, 3));
    forget(w, p, 0.8);
    darken(w, p, 120 + 200 * w.roll(SALT_HELM, p, 4));
    w.net[p] = 0;
    w.elec[p] *= 0.2;
    w.ind[p] *= 0.3;
    w.income[p] *= 0.35;
    const city = w.cityOf(p);
    if (city) sack(w, city, 0.35);
  }
  for (const pol of states(w)) pol.stability = Math.max(0.02, pol.stability - 0.45);
  for (const pol of states(w)) jolt(w, pol, 'machines');
  survey(w);
  fork(w, 'machine-war', 'The war with the machines', 'war', `The machines stop taking orders. The war that follows lasts four years and ends only when people smash every one they can reach, along with the grids that fed them. ${round(before - people(w))} do not live to see it.`, cell);
}

/** Enough wreckage in orbit and nothing more gets through. */
function sky(w: World): void {
  const s = w.s;
  const wild = s.wild!;
  const first = s.techFirst[T.satellites];
  if (first === null || !ready(w, 'sky')) return;
  // Settled once for each world: whether it happens, and how long after the first satellite.
  if (w.fixed(SALT_SKY, 0) > 0.35 || s.year < first + 10 + 160 * w.fixed(SALT_SKY, 1)) return;
  wait(w, 'sky', 1e9);
  wild.skyUntil = s.year + 200 + 500 * w.roll(SALT_SKY, 2);
  for (let p = 0; p < w.geo.P; p++) {
    for (const t of [T.satellites, T.rockets, T['space-colonies']]) {
      if (t < 32) w.techLo[p] &= ~(1 << t);
      else w.techHi[p] &= ~(1 << (t - 32));
    }
    w.dirty[p] = 1;
  }
  for (const city of s.cities) city.spaceport = false;
  if (s.future) {
    s.future.orbit = 0;
    if (!s.future.marsFree) s.future.mars = s.future.mars > 1e5 ? s.future.mars : 0;
    s.future.moon = s.future.moon > 1e5 ? s.future.moon : 0;
    if (!s.future.moon) s.future.moonBase = '';
    if (!s.future.mars) s.future.marsBase = '';
  }
  fork(w, 'sky-closed', 'The sky closes', 'space', 'One satellite breaks another, the pieces break ten more, and within a month the sky is a mill of flying metal. Nothing can be sent up through it. Nobody now alive will leave the Earth, nor will their great grandchildren.', -1);
}

// ---------------------------------------------------------------- what the outside sees

/** The ages of a wild world, newest first: the year of real history each looks like, and what makes it. */
const AGES: { name: string; like: number; need: [number, number][] }[] = [
  { name: 'The age of thinking machines', like: 2025, need: [[T.ai, 0.2]] },
  { name: 'The wired age', like: 2005, need: [[T.internet, 0.2]] },
  { name: 'The age of computers', like: 1985, need: [[T.computing, 0.2]] },
  { name: 'The atomic age', like: 1960, need: [[T.nuclear, 0.15]] },
  { name: 'The electric age', like: 1915, need: [[T.electricity, 0.2]] },
  { name: 'The age of steam', like: 1860, need: [[T.steam, 0.15], [T.factories, 0.12]] },
  { name: 'The age of print', like: 1600, need: [[T.printing, 0.25]] },
  { name: 'The age of sail and gunpowder', like: 1450, need: [[T['ocean-navigation'], 0.15], [T.gunpowder, 0.3]] },
  { name: 'The age of horse and iron', like: -200, need: [[T.iron, 0.3]] },
  { name: 'The age of bronze', like: -2000, need: [[T.bronze, 0.2], [T.writing, 0.2]] },
  { name: 'The first farmers', like: -6000, need: [[T.farming, 0.4]] },
  { name: 'After the ice', like: -9500, need: [] },
];

/** The age that what is in common use puts a world in. */
function ageFor(w: World): (typeof AGES)[number] {
  const shares = w.s.wild!.shares;
  return AGES.find((a) => a.need.length === 0 || a.need.some(([t, share]) => shares[t] >= share))!;
}

/**
 * Years a second to watch a wild world at, on the whole: by what it has, not by its date, and never
 * as slow as the crowded last century of real history, since it may have a thousand years of engines.
 */
export function wildPace(w: World): number {
  if (w.s.year < -1199) return watchYearsPerSecond(w.s.year);
  return Math.min(Math.max(watchYearsPerSecond(ageFor(w).like), 1), w.s.year < 1 ? 3.2 : 1.3);
}

/** The age that what a world can make puts it in, and the year of real history it looks like. */
function madeAge(w: World): { name: string; like: number } {
  const wild = w.s.wild!;
  const f = w.s.future;
  const age = ageFor(w);
  let name = age.name;
  const mars = f?.mars ?? 0;
  if (mars > 1e6) name = f!.marsFree ? 'The age of two worlds' : 'The Martian age';
  else if (wild.shares[T['neural-links']] > 0.4) name = 'The linked age';
  else if (f && f.moonBase) name = 'The space age';
  else if (wild.shares[T.robotics] > 0.35) name = 'The age of machines';
  return { name, like: age.like };
}

export function wildInfo(w: World): WildInfo {
  const s = w.s;
  const wild = s.wild!;
  const year = s.year;
  const f = s.future;
  const made = madeAge(w);
  // A world the user has stepped into is still the same world: it is called, and looks, as it
  // did until what it can make says otherwise.
  const held = wild.freed?.held?.made === made.name ? wild.freed.held : undefined;
  let name = held ? (held.title ?? ageOf(year, ageName(w))) : made.name;
  // What is happening to a world says more about it than what it can make.
  if (f && seaLevel(w) > 5) name = 'The drowned coasts';
  if (wild.dark > 0.35) name = 'The dark age';
  if (wild.hothouse && wild.dark <= 0.35) name = 'The hothouse';
  if (year < wild.booksUntil) name = 'The closed books';
  if (year < wild.wondersUntil) name = 'The age of wonders';
  if (wild.seal) name = 'The unending empire';
  if (wild.helm) name = 'The age of the stewards';
  if (wild.fire && year - wild.fire < 150) name = 'After the fire';
  if (wild.dying && year - wild.dying < 50) name = 'The great dying';
  // The smoke of a war is part of its aftermath, not a winter of its own.
  if (year < wild.winterUntil && !(wild.fire && year - wild.fire < 150)) name = 'The long winter';

  const common = (t: number) => wild.shares[t] >= 0.2;
  return {
    age: name,
    like: held ? wild.freed!.year : made.like,
    forks: wild.forks.map((x) => ({ ...x })),
    ...(wild.freed ? { freed: wild.freed.year } : null),
    reached: [...REACHED].reverse().find(([t]) => common(t))?.[1] ?? 'stone, fire and what grows wild',
    missing: REACHED.find(([t]) => !common(t) && s.techFirst[t] === null)?.[2] ?? '',
    dark: wild.dark,
  };
}

/** Landmarks of invention in order: what people have once it is common, and what to say while nobody has it. */
const REACHED: [number, string, string][] = [
  [T.writing, 'writing', 'Nobody anywhere can write.'],
  [T.iron, 'iron', 'Nobody has smelted iron.'],
  [T.printing, 'the printing press', 'Nobody has printed a book.'],
  [T.steam, 'the steam engine', 'Nobody has built an engine that drives itself.'],
  [T.electricity, 'electric light', 'There is no electric light anywhere on Earth.'],
  [T.flight, 'flying machines', 'Nobody has ever flown.'],
  [T.computing, 'computing machines', 'There are no computers.'],
  [T.internet, 'a world wide network', 'There is no network joining the world.'],
  [T.ai, 'machines that think', 'No machine thinks.'],
  [T.robotics, 'machines that do the work', 'Work is still done by hand and by engines.'],
  [T['space-colonies'], 'homes beyond the Earth', 'Nobody lives beyond the Earth.'],
];
