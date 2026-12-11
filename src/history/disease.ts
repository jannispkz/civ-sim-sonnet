/**
 * Epidemics and harvests. Crowd diseases jump from livestock to townspeople, then travel the
 * same links that carry trade; they kill most where nobody has met them before. Weather comes
 * in spells a few years long over regions about a thousand kilometres across, and now and then
 * a distant eruption cools the whole world.
 */
import { FAMINE_YEARS, PLAGUE_YEARS, STRIDE } from '../shared/scourge.ts';
import type { PlagueSeverity } from '../shared/world.ts';
import { DIE_BACK } from './field.ts';
import { MAX_DISEASES } from './world.ts';
import type { Disease, Wave, World } from './world.ts';
import { clamp, ramp } from './math.ts';
import { jolt, strike } from './polity.ts';
import { round, sack } from './settlements.ts';
import { PLAGUE_BEASTS, T } from './techs.ts';
import { darken, forget, fork, unsteered } from './wild.ts';

const SALT_EMERGE = 81;
const SALT_NAME = 82;
const SALT_WAVE = 83;
const SALT_PICK = 84;
const SALT_CATCH = 85;
const SALT_WEATHER = 86;
const SALT_LOCAL = 87;
const SALT_COLD = 88;

const KINDS = ['Pox', 'Fever', 'Plague', 'Sweat', 'Flux', 'Cough', 'Rash', 'Sickness', 'Wasting', 'Ague', 'Pestilence', 'Chill'];

/** Outbreak rounds a year: a sickness crosses about this many provinces in that time. */
const ROUNDS_PER_YEAR = 6;

/** Years the record of sickness and hunger is kept: longer than anyone lives. */
const MEMORY = 120;

/** Writes down that a province was struck. Nothing in the history reads it back (see shared/scourge.ts). */
function note(w: World, p: number, dead: number, outbreak: number, name?: string, sent?: boolean): void {
  const record = (w.s.scourges ??= { strikes: [], names: {}, sent: [] });
  record.strikes.push(w.s.year, w.cellOfProvince(p), Math.round(1.4 * Math.sqrt(w.geo.pArea[p] / Math.PI)), Math.round(dead * 1e4) / 1e4, outbreak);
  if (name) record.names[outbreak] = name;
  if (sent && !record.sent.includes(outbreak)) record.sent.push(outbreak);
}

/** Lets go of what is longer ago than anyone remembers. */
function forgetStrikes(w: World): void {
  const record = w.s.scourges;
  if (!record) return;
  const { strikes } = record;
  let old = 0;
  while (old < strikes.length && strikes[old] <= w.s.year - MEMORY) old += STRIDE;
  if (old === 0) return;
  strikes.splice(0, old);
  if (strikes.length === 0) {
    delete w.s.scourges;
    return;
  }
  const held = new Set<number>();
  for (let i = 4; i < strikes.length; i += STRIDE) held.add(strikes[i]);
  for (const id of Object.keys(record.names)) if (!held.has(Number(id))) delete record.names[Number(id)];
  record.sent = record.sent.filter((id) => held.has(id));
}

export function plagues(w: World, dt: number): void {
  forgetStrikes(w);
  emerge(w, dt);
  outbreaks(w, dt);
  const rounds = clamp(Math.round(dt * ROUNDS_PER_YEAR), 1, 12);
  const s = w.s;
  for (const wave of s.waves) for (let r = 0; r < rounds && wave.frontier.length; r++) spreadWave(w, wave, r);
  if (s.waves.some((wave) => wave.frontier.length === 0)) {
    for (const wave of s.waves) if (wave.frontier.length === 0) closeWave(w, wave);
    s.waves = s.waves.filter((wave) => wave.frontier.length > 0);
  }
}

function townsfolk(w: World, p: number): number {
  return w.cityShare[p] * w.pPop[p];
}

/** Picks a province by weight with one keyed number; the same weights always give the same pick. */
function pick(w: World, weight: (p: number) => number, r: number): number {
  const P = w.geo.P;
  let total = 0;
  for (let p = 0; p < P; p++) total += weight(p);
  if (total <= 0) return -1;
  let at = r * total;
  for (let p = 0; p < P; p++) {
    const x = weight(p);
    if (x <= 0) continue;
    at -= x;
    if (at < 0) return p;
  }
  return -1;
}

/** A new disease: somewhere people live packed together with their animals. */
function emerge(w: World, dt: number): void {
  const s = w.s;
  if (s.diseases.length >= MAX_DISEASES || s.techFirst[T.herding] === null) return;
  if (w.roll(SALT_EMERGE, 0) >= dt / 280) return;
  const crowded = (p: number) => (w.beasts[p] & PLAGUE_BEASTS && townsfolk(w, p) >= 8000 ? townsfolk(w, p) : 0);
  let total = 0;
  for (let p = 0; p < w.geo.P; p++) total += crowded(p);
  // Few towns, few chances.
  if (w.roll(SALT_EMERGE, 1) >= total / 1.5e6) return;
  const origin = pick(w, crowded, w.roll(SALT_PICK, 0));
  if (origin < 0) return;
  const id = s.diseases.length;
  const rng = w.rng(SALT_NAME, id);
  const city = w.cityOf(origin);
  const disease: Disease = {
    id,
    name: `the ${city ? city.name : s.cultures[w.culture[origin] - 1].name} ${KINDS[rng.int(KINDS.length)]}`,
    born: s.year,
    virgin: 0.05 + 0.15 * rng.next(),
    seasoned: 0.012 + 0.03 * rng.next(),
    lastWave: s.year,
  };
  s.diseases.push(disease);
  w.log('plague', 2, `A new sickness passes from the herds to people in the crowded lanes of ${w.placeName(origin)}. They call it ${disease.name}.`, w.cellOfProvince(origin));
  startWave(w, disease, origin, 1);
}

const MODERN_KINDS = ['Flu', 'Fever', 'Syndrome', 'Cough', 'Palsy', 'Sleep'];

/** A sickness the world has no answer to yet, out of one of its crowded cities. */
export function modernPlague(w: World): void {
  const s = w.s;
  const origin = pick(w, (p) => townsfolk(w, p), w.roll(SALT_PICK, 99));
  if (origin < 0) return;
  const id = freeSlot(w);
  if (id < 0) return;
  const rng = w.rng(SALT_NAME, MAX_DISEASES + s.nextWave);
  const city = w.cityOf(origin);
  const r = rng.next();
  const disease: Disease = {
    id,
    name: `the ${city ? city.name : s.cultures[w.culture[origin] - 1].name} ${MODERN_KINDS[rng.int(MODERN_KINDS.length)]}`,
    born: s.year,
    virgin: 0.008 + 0.08 * r * r * r,
    seasoned: 0.004,
    lastWave: s.year,
    modern: true,
  };
  s.diseases[id] = disease;
  w.log('plague', 2, `A sickness nobody has seen before breaks out in ${w.placeName(origin)} and is on every continent within weeks. It is named ${disease.name}.`, w.cellOfProvince(origin));
  startWave(w, disease, origin, 1);
}

/** The number a new sickness can take, forgetting the longest quiet one if all are in use; -1 if none can go. */
function freeSlot(w: World): number {
  const s = w.s;
  if (s.diseases.length < MAX_DISEASES) return s.diseases.length;
  const quiet = s.diseases.filter((d) => !s.waves.some((wave) => wave.disease === d.id)).sort((a, b) => a.lastWave - b.lastWave || a.id - b.id)[0];
  if (!quiet) return -1;
  for (let p = 0; p < w.geo.P; p++) {
    w.everHit[p] &= ~(1 << quiet.id);
    w.lastHit[p * MAX_DISEASES + quiet.id] = -32000;
  }
  return quiet.id;
}

const GREAT_NAMES = ['the Grey Death', 'the Silent Fever', 'the Black Cough', 'the Long Sleep', 'the Red Wasting', 'the White Sweat'];

/** Wild worlds only: a death that takes a third or half of everyone it reaches. */
export function greatDying(w: World): boolean {
  const s = w.s;
  const origin = pick(w, (p) => townsfolk(w, p), w.roll(SALT_PICK, 98));
  if (origin < 0) return false;
  const id = freeSlot(w);
  if (id < 0) return false;
  const rng = w.rng(SALT_NAME, MAX_DISEASES * 2 + s.nextWave);
  const disease: Disease = { id, name: GREAT_NAMES[rng.int(GREAT_NAMES.length)], born: s.year, virgin: 0.36 + 0.22 * rng.next(), seasoned: 0.05, lastWave: s.year, modern: true, great: true };
  s.diseases[id] = disease;
  for (const pid of s.alive) s.polities[pid - 1].stability = Math.max(0.02, s.polities[pid - 1].stability - 0.2);
  for (const pid of s.alive) jolt(w, s.polities[pid - 1], 'sickness');
  fork(w, 'great-dying', cap(disease.name), 'plague', `A sickness starts in the lanes of ${w.placeName(origin)} that is like nothing before it: of every five who catch it, two or three die. They will call it ${disease.name}.`, w.cellOfProvince(origin));
  startWave(w, disease, origin, 1);
  return true;
}

/** What the user's sickness is like by how hard it was asked to be: the share it kills of those who never met it. */
const SENT: Record<PlagueSeverity, { virgin: number; seasoned: number; shaken: number }> = {
  mild: { virgin: 0.07, seasoned: 0.012, shaken: 0.04 },
  bad: { virgin: 0.24, seasoned: 0.03, shaken: 0.12 },
  terrible: { virgin: 0.55, seasoned: 0.05, shaken: 0.22 },
};

/** Whether another sickness can be let loose just now. */
export function roomForPlague(w: World): boolean {
  const s = w.s;
  return s.diseases.length < MAX_DISEASES || s.diseases.some((d) => !s.waves.some((wave) => wave.disease === d.id));
}

/**
 * A sickness the user sends: it begins where they say and from there travels like any other.
 * `salt` tells it apart from every other. Gives back its name.
 */
export function sendPlague(w: World, origin: number, severity: PlagueSeverity, salt: number): string {
  const s = w.s;
  const kind = SENT[severity];
  const id = freeSlot(w);
  const rng = w.rng(SALT_NAME, salt);
  const city = w.cityOf(origin);
  const home = city ? city.name : (s.cultures[w.culture[origin] - 1]?.name ?? 'Strange');
  const name = severity === 'mild' ? `the ${home} ${KINDS[rng.int(KINDS.length)]}` : GREAT_NAMES[rng.int(GREAT_NAMES.length)];
  const disease: Disease = { id, name, born: s.year, virgin: kind.virgin, seasoned: kind.seasoned, lastWave: s.year, modern: true, act: true, ...(severity === 'mild' ? null : { great: true }) };
  s.diseases[id] = disease;
  for (const pid of s.alive) s.polities[pid - 1].stability = Math.max(0.02, s.polities[pid - 1].stability - kind.shaken);
  if (kind.shaken >= 0.1) for (const pid of s.alive) jolt(w, s.polities[pid - 1], 'sickness');
  startWave(w, disease, origin, 1);
  return name;
}

/** Known diseases flare up again, a generation or more apart. */
function outbreaks(w: World, dt: number): void {
  const s = w.s;
  for (const disease of s.diseases) {
    const since = s.year - disease.lastWave;
    if (since < 25 || w.roll(SALT_WAVE, disease.id) >= dt / 150) continue;
    const bit = 1 << disease.id;
    const origin = pick(w, (p) => (w.everHit[p] & bit && townsfolk(w, p) >= 3000 ? townsfolk(w, p) : 0), w.roll(SALT_PICK, disease.id + 1));
    if (origin < 0) continue;
    const r = w.roll(SALT_WAVE, disease.id, 1);
    startWave(w, disease, origin, 0.15 + 3.5 * r * r * r * r * r * r);
  }
}

function startWave(w: World, disease: Disease, origin: number, power: number): void {
  const s = w.s;
  const wave: Wave = { id: s.nextWave++, disease: disease.id, started: s.year, origin, frontier: [], deaths: 0, reached: 0, crossed: false, power, fresh: 0 };
  disease.lastWave = s.year;
  s.waves.push(wave);
  infect(w, wave, origin);
}

function infect(w: World, wave: Wave, p: number): void {
  const s = w.s;
  const geo = w.geo;
  const disease = s.diseases[wave.disease];
  const bit = 1 << disease.id;
  const slot = p * MAX_DISEASES + disease.id;
  w.waveSeen[p] = wave.id & 0xffff;
  const met = (w.everHit[p] & bit) !== 0;
  let toll: number;
  if (met) toll = disease.seasoned * wave.power * ramp(s.year - w.lastHit[slot], 8, 90);
  else toll = disease.virgin * clamp(0.6 + 0.4 * wave.power, 0.6, 1.4);
  if (disease.great) {
    if (w.uses(p, T['germ-theory'])) toll *= 0.8;
    if (w.uses(p, T['gene-medicine'])) toll *= 0.4;
  } else if (disease.modern) {
    // Masks and clean water help a little, the old drugs not at all, medicine written into genes a lot.
    if (w.uses(p, T['germ-theory'])) toll *= 0.75;
    if (w.uses(p, T['gene-medicine'])) toll *= 0.25;
  } else {
    if (w.uses(p, T['germ-theory'])) toll *= 0.45;
    if (w.uses(p, T.antibiotics)) toll *= 0.3;
  }
  // Scattered bands pass a sickness on badly.
  toll *= ramp(w.pPop[p] / geo.pArea[p], 0, 0.6) * 0.7 + 0.3;
  const people = w.pPop[p];
  const dead = strike(w, p, toll);
  if (dead > 0.01 * people) note(w, p, dead / people, wave.id, disease.name, disease.act);
  wave.deaths += dead;
  wave.reached++;
  if (!met) {
    wave.fresh += dead;
    if (geo.pGroup[p] !== geo.pGroup[wave.origin] && s.firsts.crossing !== undefined) wave.crossed = true;
  }
  // Where death is on this scale, whole crafts die with the people who had them.
  const harsh = unsteered(w) || (s.wild !== undefined && disease.act === true);
  if (harsh && toll > 0.18 && forget(w, p, (toll - 0.12) * 1.4) > 0) darken(w, p, 30 + 150 * toll * w.roll(SALT_CATCH, p, 1));
  if (harsh && disease.great) {
    const city = w.cityOf(p);
    if (city) sack(w, city, 0.6);
  }
  w.everHit[p] |= bit;
  w.lastHit[slot] = Math.round(s.year);
  if (toll > 0.01) w.plagueUntil[p] = s.year + PLAGUE_YEARS;
  // Two rounds of passing it on.
  wave.frontier.push(p * 2);
}

function spreadWave(w: World, wave: Wave, r: number): void {
  const geo = w.geo;
  const front = wave.frontier;
  wave.frontier = [];
  const mark = wave.id & 0xffff;
  for (const entry of front) {
    const p = entry >> 1;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const c = w.contact[e];
      if (c <= 0) continue;
      const q = geo.edgeTo[e];
      if (w.waveSeen[q] === mark || w.pPop[q] < 1) continue;
      // Two sicknesses abroad at once overwrite each other's marks; a crowded future would catch each one for ever.
      if (w.s.future && w.everHit[q] & (1 << wave.disease) && w.lastHit[q * MAX_DISEASES + wave.disease] >= Math.floor(wave.started)) continue;
      if (w.roll(SALT_CATCH, q, wave.id * 16 + r) >= Math.min(0.9, 2.5 * c)) continue;
      infect(w, wave, q);
    }
    if ((entry & 1) === 0) wave.frontier.push(entry | 1);
  }
  // A wave that has smouldered for a generation is over.
  if (w.s.year - wave.started > 25) wave.frontier = [];
}

function closeWave(w: World, wave: Wave): void {
  const s = w.s;
  const disease = s.diseases[wave.disease];
  const share = wave.deaths / Math.max(1, s.worldPop + wave.deaths);
  const cell = w.cellOfProvince(wave.origin);
  const from = w.placeName(wave.origin);
  // What the user began is told to its end, however small it turned out.
  if (disease.act && s.year - disease.born < 30) {
    w.log('plague', 3, `${cap(disease.name)}, which you set loose at ${from}, has run its course through ${wave.reached} ${wave.reached === 1 ? 'province' : 'provinces'}: about ${round(wave.deaths)} died of it.`, cell);
    return;
  }
  if (wave.crossed && wave.fresh > 0.3 * wave.deaths && wave.fresh > 20000) {
    const first = s.firsts.virginSoil === undefined;
    if (first) s.firsts.virginSoil = s.year;
    w.log('plague', first || share >= 0.04 ? 3 : 2, `${cap(disease.name)} crosses the sea to peoples who have never met it. About ${round(wave.deaths)} die${first ? '; whole nations are emptied before they have seen a stranger' : ''}.`, cell);
    return;
  }
  if (share >= 0.04) w.log('plague', 3, `${cap(disease.name)} spreads from ${from} along every road and sea lane. About ${round(wave.deaths)} die, one in ${Math.max(2, Math.round(1 / share))} of all people alive.`, cell);
  else if (share >= 0.012) w.log('plague', 2, `${cap(disease.name)} returns, spreading from ${from} through ${wave.reached} provinces; about ${round(wave.deaths)} die.`, cell);
  else if (share >= 0.002) w.log('plague', 1, `An outbreak of ${disease.name} at ${from} kills about ${round(wave.deaths)}.`, cell);
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The share of a province that a spell of failed harvests will starve: what the land can no longer feed dies back year by year. */
function starving(w: World, p: number, yields: number): number {
  if (w.pK[p] <= 0) return 0;
  const crowd = w.pPop[p] / (w.pK[p] * yields);
  const worldCrowd = Math.min(1.5, w.s.worldPop / Math.max(1, w.s.worldK));
  const fed = crowd + w.integ[p] * (worldCrowd - crowd);
  return 1 - (1 - Math.min(0.2, DIE_BACK * Math.max(0, fed - 1))) ** SPELL;
}

/** Years over which one spell of weather lasts. */
const SPELL = FAMINE_YEARS;
/** More spells of weather than any history has. */
const SPELLS = 1e6;
/** Degrees of latitude and longitude that share their weather. */
const BLOCK = 12;
const BLOCKS_X = 360 / BLOCK;

const hungry = new Float64Array(BLOCKS_X * (180 / BLOCK));
const worstIn = new Int32Array(BLOCKS_X * (180 / BLOCK));

export function harvests(w: World, dt: number): void {
  const s = w.s;
  const geo = w.geo;
  const spell = Math.floor(s.year / SPELL);
  if (spell === Math.floor((s.year - dt) / SPELL) && s.step > 0) return;

  if (w.fixed(SALT_COLD, spell) < SPELL / 320) {
    const years = 2 + Math.floor(5 * w.fixed(SALT_COLD, spell, 1));
    s.coolUntil = s.year + years;
    if (s.techFirst[T.farming] !== null) w.log('disaster', 2, `Ash from a great eruption veils the sun. Summers fail across the world for ${years} years.`, -1);
  }

  hungry.fill(0);
  worstIn.fill(-1);
  for (let p = 0; p < geo.P; p++) {
    const block = Math.floor((geo.pLat[p] + 90) / BLOCK) * BLOCKS_X + (Math.floor((geo.pLon[p] + 180) / BLOCK) % BLOCKS_X);
    const r = w.fixed(SALT_WEATHER, block, spell);
    const local = w.fixed(SALT_LOCAL, p, spell);
    let harvest = r < 0.035 ? 0.62 + 0.14 * local : 1 + 0.08 * (2 * r - 1) + 0.05 * (2 * local - 1);
    // Canals even out the rain.
    if (w.uses(p, T.irrigation) && geo.pRiver[p] >= 1) harvest = 1 + (harvest - 1) * 0.6;
    // Food grown indoors does not care about the rain.
    if (w.uses(p, T['vertical-farming'])) harvest = 1;
    const last = w.harvest[p];
    w.harvest[p] = harvest;
    if (harvest >= 0.8 || !w.uses(p, T.farming) || w.pPop[p] < 2 * geo.pArea[p] || w.integ[p] > 0.6) continue;
    w.famineUntil[p] = s.year + SPELL;
    const dead = starving(w, p, harvest / last);
    // Below nought whatever the era, so that no spell is taken for a sickness.
    if (dead > 0.005) note(w, p, dead, spell - SPELLS);
    hungry[block] += w.pPop[p];
    if (worstIn[block] < 0 || w.pPop[p] > w.pPop[worstIn[block]]) worstIn[block] = p;
  }
  for (let block = 0; block < hungry.length; block++) {
    const p = worstIn[block];
    if (p < 0 || hungry[block] < 0.004 * s.worldPop) continue;
    w.log('famine', hungry[block] >= 0.04 * s.worldPop ? 2 : 1, `The rains fail for ${SPELL} years around ${w.cityOf(p) ? w.placeName(p) + w.whereabouts(p) : w.placeName(p)}. ${round(hungry[block])} people go hungry, and many of them die.`, w.cellOfProvince(p));
  }
}
