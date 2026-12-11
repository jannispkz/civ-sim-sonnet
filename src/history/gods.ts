/**
 * What the user can do to a world. An act is asked for, checked, done between two steps and
 * written into the state, so the same seed, mode and acts at the same steps are the same history.
 *
 * To add a kind of act: add it to `Act` in the contract and give it an entry in `POWERS`. An
 * entry only does its own work (`refuse` changes nothing, `perform` changes the world); the rest
 * is done for every act here: sparing the last hundredth of humanity, counting the dead and the
 * ruins, shaking the states that were hit, telling the pace keeper what a real world lost (so
 * that it stays lost), and writing it down.
 *
 * Chance inside an act is keyed with `salt`, which carries the act's number.
 */
import { ACT_GROUPS, DELUGE, EARLY_DEATH_SOONEST, EARLY_DEATH_WITHIN, EARTHQUAKE, FATES, isChildFate, LONG_LIFE_CAP, LONG_LIFE_JITTER, LONG_LIFE_YEARS, METEOR, PLAGUE_KILLS, SEA_TOP, SUPERVOLCANO, type Blow } from '../shared/acts.ts';
import { Flag } from '../shared/earth.ts';
import { CELLS, cellLat, cellLon } from '../shared/grid.ts';
import type { Act, ActKind, ActPreview, ActRecord, ActResult } from '../shared/world.ts';
import { roomForPlague, sendPlague } from './disease.ts';
import { reckon } from './knowledge.ts';
import { cityLand, lowShare, refuge, retreat, seaLevel } from './future.ts';
import { previewSend, previewTeach, send, sendRefusal, teach, teachRefusal } from './gifts.ts';
import { SITES } from './geo.ts';
import { breakup, breakupRefusal, merge, mergeRefusal, sizeOf, stateAt, truce, truceRefusal, war, warNotes, warRefusal } from './meddling.ts';
import { clamp, greatCircleKm, ramp } from './math.ts';
import { hasten, lengthen, perish, shorten, spare } from './people.ts';
import { fragment, jolt, succeed } from './polity.ts';
import { group, round, sack } from './settlements.ts';
import { T } from './techs.ts';
import { burn, darken, forget, scar } from './wild.ts';
import type { City, World } from './world.ts';

const SALT_GOD = 401;
/** The share of the people alive before them that no act, and no heap of acts, can take. */
const SPARED = 0.01;
/** Years that what is spared stays spared, long enough for any sickness sent to burn out. */
const MERCY_YEARS = 100;

/** What an entry in `POWERS` says it did. */
interface Done {
  /** A few words: "A meteor on Memphis". */
  title: string;
  /** What the user did, as a sentence to the user. */
  deed: string;
  /** What lasts, as sentences. */
  lasts: string[];
  /** Where, -1 for the whole world. */
  cell: number;
  /** Cells where nothing lives through it: whoever history remembers there dies. */
  fire?: (cell: number) => boolean;
}

interface Power<A extends Act> {
  /** Why it cannot be done, or null. Changes nothing. */
  refuse(w: World, act: A): string | null;
  perform(w: World, act: A, salt: number): Done;
}

type Powers = { [K in ActKind]: Power<Extract<Act, { kind: K }>> };

// ---------------------------------------------------------------- the framework

export function applyAct(w: World, act: Act): ActResult {
  const power = POWERS[act.kind] as Power<Act> | undefined;
  if (!power) return { ok: false, reason: 'There is no such power.' };
  const bad = badCell(act);
  if (bad) return { ok: false, reason: bad };
  const reason = power.refuse(w, act);
  if (reason !== null) return { ok: false, reason };

  const s = w.s;
  const P = w.geo.P;
  scar(w);
  const index = s.acts?.length ?? 0;
  const salt = SALT_GOD + index * 16;

  const alive = people(w);
  const floor = SPARED * alive;
  s.mercy = { floor: s.mercy && s.year < s.mercy.until ? Math.max(s.mercy.floor, floor) : floor, until: s.year + MERCY_YEARS };
  s.worldPop = alive;
  const before = Float64Array.from(w.pPop.subarray(0, P));
  const stood = new Set(s.cities.filter((city) => !city.ruined).map((city) => city.id));

  const seats = seatsOf(w);

  // The act is the first thing told; what it breaks tells itself after.
  w.log('act', 3, '', -1);
  const event = s.events[s.events.length - 1];
  const done = power.perform(w, act, salt);
  const dead = Math.max(0, alive - people(w));
  recount(w);
  reckon(w, alive, alive - dead, harmYears(w, act, dead / Math.max(1, alive)));
  // Before the states are shaken, so that what is told of those that fall names the living.
  const mourned = done.fire ? consume(w, done.fire, seats) : '';
  const fallen = shake(w, before, salt + 15);
  const ruined = s.cities.filter((city) => city.ruined && stood.has(city.id)).sort((a, b) => b.peak - a.peak || a.id - b.id).map((city) => city.name);

  // A gift, a meddling or a fate kills nobody by itself; saying so would only be noise.
  const told = dead < 1 && ACT_GROUPS[act.kind] !== 'wrath' ? '' : toll(dead);
  const result = [told, ruins(ruined), mourned, fallen.length ? `${listed(fallen)} ${fallen.length > 1 ? 'fall' : 'falls'} apart.` : '', ...done.lasts].filter(Boolean).join(' ');
  event.text = `${done.deed} ${result}`;
  event.cell = done.cell;
  event.act = true;
  event.group = ACT_GROUPS[act.kind];
  const record: ActRecord = { act: { ...act }, year: s.year, step: s.step, title: done.title, result, event: event.id };
  (s.acts ??= []).push(record);
  return { ok: true, summary: `${done.title}. ${result}`, record: { ...record, act: { ...act } }, dead: Math.round(dead), ruined };
}

/** The longest an act's harm is counted against the real numbers after it is done. */
const HARM_YEARS = 40;

/**
 * For how many years an act goes on killing once done, 0 if its harm is all done or too small to
 * count: while a sickness it sent is abroad, a sky it darkened stays dim, or people it left on
 * poisoned or drowned ground are still dying or leaving.
 */
function harmYears(w: World, act: Act, share: number): number {
  const s = w.s;
  let poisoned = 0;
  let longest = 0;
  for (let p = 0; p < w.geo.P; p++) {
    const left = w.ashUntil[p] - s.year;
    if (left <= 0 || w.pPop[p] < 1) continue;
    poisoned += w.pPop[p];
    longest = Math.max(longest, left);
  }
  let years = Math.max(0, s.wild!.winterUntil - s.year);
  if (act.kind === 'plague' || (act.kind === 'sea' && act.metres > 0)) years = Math.max(years, 30);
  if (poisoned > 0.005 * s.worldPop) years = Math.max(years, longest);
  if (share > 0.002) years = Math.max(years, 20);
  return Math.min(HARM_YEARS, years);
}

/** A target that is not a cell of the grid, or null. */
function badCell(act: Act): string | null {
  const ok = (cell: number) => Number.isInteger(cell) && cell >= 0 && cell < CELLS;
  if (('cell' in act && !ok(act.cell)) || ('other' in act && !ok(act.other))) return 'That is not a place on Earth.';
  return null;
}

/** What the engine says about an act before it is done: its refusal, and in plain words who and what it concerns. Changes nothing. */
export function previewAct(w: World, act: Act): ActPreview {
  const power = POWERS[act.kind] as Power<Act> | undefined;
  const none: ActPreview = { reason: null, where: '', people: 0, states: [], notes: [] };
  if (!power) return { ...none, reason: 'There is no such power.' };
  const bad = badCell(act);
  if (bad) return { ...none, reason: bad };
  const preview: ActPreview = { ...none, reason: power.refuse(w, act) };
  if ('cell' in act) {
    preview.where = spot(w, act.cell);
    const p = w.geo.landOf[act.cell] >= 0 ? w.geo.prov[w.geo.landOf[act.cell]] : -1;
    preview.people = p >= 0 ? Math.round(w.pPop[p]) : 0;
  }
  switch (act.kind) {
    case 'teach':
      previewTeach(w, act, preview);
      break;
    case 'send':
      previewSend(w, act, preview);
      break;
    case 'war':
    case 'merge':
    case 'truce':
    case 'breakup': {
      for (const cell of 'other' in act ? [act.cell, act.other] : [act.cell]) {
        const pol = stateAt(w, cell);
        if (pol) preview.states.push(sizeOf(w, pol));
      }
      const first = stateAt(w, act.cell);
      if (act.kind === 'war' && !preview.reason) preview.notes.push(...warNotes(w, act.cell, act.other));
      if (act.kind === 'truce' && first) preview.notes.push(first.wars.length ? `${first.name} is at war with ${first.wars.map((id) => w.s.polities[id - 1].name).join(', ')}.` : `${first.name} is at peace.`);
      break;
    }
    default:
      break;
  }
  return preview;
}

function people(w: World): number {
  let sum = 0;
  for (let p = 0; p < w.geo.P; p++) sum += w.pPop[p];
  return sum;
}

/** Puts the sums right at once, so that the page need not wait for the next step to see them. */
function recount(w: World): void {
  const s = w.s;
  const geo = w.geo;
  s.worldPop = people(w);
  const towns = new Float64Array(geo.P);
  for (const city of s.cities) if (!city.ruined) towns[(city.site / SITES) | 0] += city.pop;
  for (let p = 0; p < geo.P; p++) w.cityShare[p] = w.pPop[p] > 0 ? Math.min(0.98, towns[p] / w.pPop[p]) : 0;
  for (const id of s.alive) s.polities[id - 1].pop = 0;
  for (let p = 0; p < geo.P; p++) if (w.owner[p]) s.polities[w.owner[p] - 1].pop += w.pPop[p];
}

/** Where each state's ruler holds court: the cell of its capital's town. */
function seatsOf(w: World): Map<number, number> {
  const seats = new Map<number, number>();
  for (const id of w.s.alive) {
    const pol = w.s.polities[id - 1];
    if (pol.ended) continue;
    const city = w.cityOf(pol.capital);
    seats.set(id, city ? w.cityCell(city) : w.cellOfProvince(pol.capital));
  }
  return seats;
}

/** The dead named in the chronicle before the rest are only counted. */
const NAMED = 4;

/**
 * Whoever history remembers where the fire fell dies in it, and so does a ruler who held court
 * there, remembered or not. Their states take new rulers as at any death. Says who died.
 */
function consume(w: World, fire: (cell: number) => boolean, seats: Map<number, number>): string {
  const s = w.s;
  const doomed = new Set(s.living.filter((id) => fire(s.notables[id - 1].cell)));
  const dead: string[] = [];
  const headless = [...seats.keys()]
    .map((id) => s.polities[id - 1])
    .filter((pol) => !pol.ended && (fire(seats.get(pol.id)!) || doomed.has(pol.rulerId)))
    .sort((a, b) => b.pop - a.pop || a.id - b.id);
  for (const pol of headless) {
    dead.push(`${pol.ruler}, who ${pol.government === 'republic' || pol.government === 'democracy' || pol.government === 'federation' ? 'led' : 'ruled'} ${pol.name}`);
    if (pol.rulerId) {
      doomed.delete(pol.rulerId);
      perish(w, pol.rulerId);
    }
    succeed(w, pol);
  }
  for (const id of doomed) {
    const n = s.notables[id - 1];
    dead.push(`${n.name}, ${/^[aeio]/.test(n.role) ? 'an' : 'a'} ${n.role}`);
    perish(w, id);
  }
  if (dead.length === 0) return '';
  if (dead.length === 1) return `${dead[0]}, died in the fire.`;
  const rest = dead.length - NAMED;
  const names = rest > 0 ? `${dead.slice(0, NAMED).join('; ')}; and ${group(rest)} more of note` : `${dead.slice(0, -1).join('; ')}; and ${dead[dead.length - 1]}`;
  return `Among those who died in the fire: ${names}.`;
}

/** States that lost many of their people totter, and some of them fall. Gives back who fell. */
function shake(w: World, before: Float64Array, salt: number): string[] {
  const s = w.s;
  const geo = w.geo;
  const lost = new Map<number, [number, number]>();
  for (let p = 0; p < geo.P; p++) {
    const id = w.owner[p];
    if (!id) continue;
    const sum = lost.get(id) ?? [0, 0];
    sum[0] += Math.max(0, before[p] - w.pPop[p]);
    sum[1] += before[p];
    lost.set(id, sum);
  }
  const fallen: string[] = [];
  for (const id of s.alive.slice()) {
    const pol = s.polities[id - 1];
    const sum = lost.get(id);
    if (!sum || pol.ended || sum[1] <= 0) continue;
    const share = sum[0] / sum[1];
    if (share < 0.01) continue;
    pol.stability = Math.max(0.02, pol.stability - 0.9 * share);
    if (share >= 0.05) jolt(w, pol, 'disaster');
    const headless = share > 0.1 && before[pol.capital] > 0 && w.pPop[pol.capital] < 0.5 * before[pol.capital];
    if ((share < 0.3 && !headless) || pol.provinces < 4 || w.roll(salt, id) >= share + 0.35) continue;
    const name = pol.name;
    fragment(w, pol, 'disaster');
    if (fallen.length < 12) fallen.push(name);
  }
  return fallen;
}

function toll(dead: number): string {
  if (dead < 1) return 'Nobody died of it at once.';
  if (dead < 100) return 'A handful died at once.';
  return `${round(dead)} died at once.`;
}

function ruins(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length <= 3) return `${listed(names)} ${names.length > 1 ? 'lie' : 'lies'} in ruins.`;
  return `${names[0]}, ${names[1]} and ${group(names.length - 2)} other towns lie in ruins.`;
}

function listed(names: string[]): string {
  if (names.length > 3) return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
}

// ---------------------------------------------------------------- places

function kmFrom(cell: number): (other: number) => number {
  const lon = cellLon(cell);
  const lat = cellLat(cell);
  // A degree of latitude is 111 km whatever the longitude, which rules out most of the world cheaply.
  return (other) => greatCircleKm(lon, lat, cellLon(other), cellLat(other));
}

function atSea(w: World, cell: number): boolean {
  return !(w.earth.flags[cell] & Flag.Land);
}

/** The largest standing town within so many kilometres of a cell. */
function townNear(w: World, cell: number, km: number): City | undefined {
  const far = kmFrom(cell);
  let best: City | undefined;
  for (const city of w.s.cities) {
    if (city.ruined || city.pop <= 0 || (best && city.pop <= best.pop)) continue;
    if (far(w.cityCell(city)) <= km) best = city;
  }
  return best;
}

/** The province a cell is in, or the nearest one to it, and how far that is. */
function nearestProvince(w: World, cell: number): { p: number; km: number } {
  const l = w.geo.landOf[cell];
  if (l >= 0) return { p: w.geo.prov[l], km: 0 };
  const far = kmFrom(cell);
  let p = 0;
  let km = Infinity;
  for (let q = 0; q < w.geo.P; q++) {
    const d = far(w.cellOfProvince(q));
    if (d < km) {
      km = d;
      p = q;
    }
  }
  return { p, km };
}

/** "Memphis", "the Nile", "the sea off Tyre": what to call a target. */
function spot(w: World, cell: number): string {
  const town = townNear(w, cell, 45);
  if (town) return town.name;
  const { p, km } = nearestProvince(w, cell);
  if (atSea(w, cell)) return km > 1500 ? 'the open ocean' : `the sea off ${w.placeName(p)}`;
  return w.geo.landOf[cell] < 0 ? `the ice beyond ${w.placeName(p)}` : w.placeName(p);
}

// ---------------------------------------------------------------- doing harm

/**
 * Kills by place: `share` of the people standing in each cell. Townsfolk stand in their town,
 * though the field counts them across their whole province. Never past what is spared.
 */
function kill(w: World, share: (cell: number) => number): void {
  const geo = w.geo;
  const s = w.s;
  const at = new Float64Array(geo.n);
  for (let l = 0; l < geo.n; l++) at[l] = clamp(share(geo.cellOf[l]), 0, 0.97);
  const towns = new Float64Array(geo.P);
  const townDead = new Float64Array(geo.P);
  for (const city of s.cities) {
    const p = (city.site / SITES) | 0;
    if (city.ruined || city.pop <= 0 || w.pPop[p] <= 0) continue;
    const weight = city.pop / w.pPop[p];
    towns[p] += weight;
    townDead[p] += weight * at[cityLand(w, city)];
  }
  const dying = new Float64Array(geo.n);
  let would = 0;
  for (let p = 0; p < geo.P; p++) {
    const scale = towns[p] > 0.98 ? 0.98 / towns[p] : 1;
    const country = 1 - towns[p] * scale;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const l = geo.provCells[i];
      dying[l] = country * at[l] + townDead[p] * scale;
      would += w.pop[l] * dying[l];
    }
  }
  if (would <= 0) return;
  const room = Math.max(0, people(w) - s.mercy!.floor * 1.0001);
  const mercy = Math.min(1, room / would);
  for (let p = 0; p < geo.P; p++) {
    let sum = 0;
    let touched = false;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const l = geo.provCells[i];
      if (dying[l] > 0) {
        w.pop[l] -= w.pop[l] * dying[l] * mercy;
        touched = true;
      }
      sum += w.pop[l];
    }
    if (touched) w.pPop[p] = sum;
  }
  for (const city of s.cities) if (!city.ruined && city.pop > 0) city.pop *= 1 - at[cityLand(w, city)] * mercy;
  s.worldPop = people(w);
}

/** How the dying fades with distance: nearly everyone within `core`, nobody past `edge`. */
function blast(d: number, core: number, edge: number, worst: number): number {
  if (d <= core) return worst;
  if (d >= edge) return 0;
  const left = (edge - d) / (edge - core);
  return worst * left * left;
}

/** Leaves a town in ruins, to stay so for some years. */
function raze(w: World, city: City, years: number): void {
  city.ruined = true;
  city.pop = 0;
  city.walled = false;
  city.vigor = 0.3;
  city.spaceport = false;
  city.arcology = false;
  city.afloat = false;
  city.wall = undefined;
  city.razed = Math.max(city.razed ?? -1e9, w.s.year + years);
}

function poison(w: World, p: number, years: number): void {
  w.ashUntil[p] = Math.max(w.ashUntil[p], w.s.year + years);
}

/** Some of what was known here dies with those who knew it, and a dark age follows. */
function lose(w: World, p: number, severity: number, years: number): void {
  if (severity > 0 && w.pPop[p] >= 1 && forget(w, p, severity) > 0) darken(w, p, years);
}

/** Roads, rails and wires within reach: `keep` is the share of them left. */
function wreck(w: World, p: number, keep: number): void {
  w.road[p] *= keep;
  w.rail[p] *= keep;
  w.elec[p] *= keep;
  w.net[p] *= keep;
}

/** A dark sky over the whole world. Of two at once the darker rules, until the later has passed. */
function dim(w: World, share: number, years: number): void {
  if (share >= 1 || years <= 0) return;
  const wild = w.s.wild!;
  const dark = w.s.year < wild.winterUntil;
  wild.winter = dark ? Math.min(wild.winter, share) : share;
  wild.winterUntil = dark ? Math.max(wild.winterUntil, w.s.year + years) : w.s.year + years;
  for (let p = 0; p < w.geo.P; p++) if (w.pPop[p] >= 1 && w.uses(p, T.farming)) w.famineUntil[p] = Math.max(w.famineUntil[p], w.s.year + years);
}

/** The harm a blow from the sky or from below does around itself, apart from the dying. */
function aftermath(w: World, cell: number, blow: Blow, salt: number, ruinKm: number): void {
  const far = kmFrom(cell);
  const home = nearestProvince(w, cell);
  for (const city of w.s.cities) {
    if (city.ruined) continue;
    const d = far(w.cityCell(city));
    if (d <= ruinKm) raze(w, city, blow.ruinYears);
    else if (d < blow.edge) sack(w, city, 0.5 + 0.4 * (d / blow.edge));
  }
  for (let p = 0; p < w.geo.P; p++) {
    // The province struck counts as at the heart of it, however far off its first town is.
    const d = p === home.p && home.km === 0 ? 0 : far(w.cellOfProvince(p));
    if (d < blow.edge) wreck(w, p, 0.15 + 0.75 * (d / blow.edge));
    const reach = blow.ash * (0.75 + 0.5 * w.roll(salt + 1, p));
    if (d < reach) poison(w, p, blow.ashYears * (1 - 0.5 * (d / reach)) * (0.8 + 0.4 * w.roll(salt + 2, p)));
    if (d < blow.forget) lose(w, p, blow.forgetting * (1 - 0.5 * (d / blow.forget)), 40 + 200 * (1 - d / blow.forget) * w.roll(salt + 3, p));
  }
}

function lasting(blow: Blow, what: string): string[] {
  const out = [`The ground ${what} is poisoned for about ${blow.ashYears} years.`];
  if (blow.winterYears) out.push(`Dust dims the sun, and harvests fail across the world for ${blow.winterYears} years.`);
  if (blow.forgetting >= 0.5) out.push('Much of what was known near it is lost.');
  return out;
}

// ---------------------------------------------------------------- the powers

/** How hard the wave from a rock in the sea hits a coast, by how low it lies. */
function wave(w: World, cell: number): number {
  if (!(w.earth.flags[cell] & Flag.Coast)) return 0;
  const height = w.earth.elevation[cell];
  return height <= 15 ? 1 : height <= 60 ? 0.55 : 0.2;
}

const ROCKS = { city: 'a meteor', country: 'a falling mountain', extinction: 'a world ending rock' };

const meteor: Power<Extract<Act, { kind: 'meteor' }>> = {
  refuse: (_, act) => (METEOR[act.size] ? null : 'Choose how large a rock.'),
  perform(w, act, salt) {
    const m = METEOR[act.size];
    const ocean = atSea(w, act.cell);
    const where = spot(w, act.cell);
    const far = kmFrom(act.cell);
    // Water takes much of the blow, and hands it to the coasts as a wave.
    const core = ocean ? 0.4 * m.core : m.core;
    const edge = ocean ? 0.5 * m.edge : m.edge;
    let drowned = 0;
    const before = people(w);
    if (ocean) {
      kill(w, (c) => {
        const d = far(c);
        return d < m.waveKm ? m.wave * (1 - d / m.waveKm) * wave(w, c) : 0;
      });
      drowned = before - people(w);
      // Towns on low shores near enough go with it.
      for (const city of w.s.cities) {
        if (city.ruined) continue;
        const c = w.cityCell(city);
        const d = far(c);
        if (d < m.waveKm && m.wave * (1 - d / m.waveKm) * wave(w, c) > 0.3) raze(w, city, m.ruinYears / 2);
      }
    }
    const worldly = m.worldDead;
    const geo = w.geo;
    kill(w, (c) => {
      const l = geo.landOf[c];
      return Math.max(blast(far(c), core, edge, 0.96), worldly > 0 ? worldly * (0.6 + 0.8 * w.roll(salt, geo.prov[l])) : 0);
    });
    aftermath(w, act.cell, ocean ? { ...m, edge, ash: 0.4 * m.ash, forget: 0.5 * m.forget } : m, salt, ocean ? 0.4 * m.ruin : m.ruin);
    if (m.worldForgetting > 0) {
      for (let p = 0; p < geo.P; p++) lose(w, p, m.worldForgetting * w.roll(salt + 4, p), 30 + 150 * w.roll(salt + 5, p));
      for (const id of w.s.alive) w.s.polities[id - 1].stability = Math.max(0.02, w.s.polities[id - 1].stability - 0.45);
    }
    dim(w, m.winter, m.winterYears);
    const lasts = ocean ? (drowned >= 100 ? [`The wave it raised swept low coasts up to ${group(m.waveKm)} km away.`] : []) : [];
    if (!ocean) lasts.push(...lasting(m, `for ${group(m.ash)} km around`));
    else if (m.winterYears) lasts.push(`Steam and dust dim the sun, and harvests fail across the world for ${m.winterYears} years.`);
    const rock = ROCKS[act.size];
    return { title: `${rock.charAt(0).toUpperCase()}${rock.slice(1)} on ${where}`, deed: `You brought ${rock} down on ${where}.`, lasts, cell: act.cell, fire: (c) => far(c) <= core };
  },
};

const supervolcano: Power<Extract<Act, { kind: 'supervolcano' }>> = {
  refuse: (w, act) => (atSea(w, act.cell) ? 'A supervolcano has to open on land.' : null),
  perform(w, act, salt) {
    const v = SUPERVOLCANO;
    const where = spot(w, act.cell);
    const far = kmFrom(act.cell);
    kill(w, (c) => {
      const d = far(c);
      // Under the ash fall roofs give way and the wells foul.
      return Math.max(blast(d, v.core, v.edge, 0.95), d < v.ash ? 0.15 * (1 - d / v.ash) : 0);
    });
    aftermath(w, act.cell, v, salt, v.ruin);
    dim(w, v.winter, v.winterYears);
    for (const id of w.s.alive) w.s.polities[id - 1].stability = Math.max(0.02, w.s.polities[id - 1].stability - 0.08);
    return { title: `A supervolcano at ${where}`, deed: `You opened a supervolcano under ${where}.`, lasts: [`Ash buries the country for ${group(v.ash)} km around for about ${v.ashYears} years.`, `The sky stays dim and harvests fail across the world for ${v.winterYears} years.`], cell: act.cell, fire: (c) => far(c) <= v.core };
  },
};

const plague: Power<Extract<Act, { kind: 'plague' }>> = {
  refuse(w, act) {
    const l = w.geo.landOf[act.cell];
    if (l < 0 || w.pPop[w.geo.prov[l]] < 50) return 'A plague needs a place with people to start in.';
    if (!PLAGUE_KILLS[act.severity]) return 'Choose how bad a plague.';
    return roomForPlague(w) ? null : 'Too many sicknesses are abroad already. Wait for one to burn out.';
  },
  perform(w, act, salt) {
    const p = w.geo.prov[w.geo.landOf[act.cell]];
    const where = spot(w, act.cell);
    const name = sendPlague(w, p, act.severity, 1000 + salt);
    return {
      title: `${act.severity === 'mild' ? 'A mild' : act.severity === 'bad' ? 'A bad' : 'A terrible'} plague at ${where}`,
      deed: `You set a sickness loose at ${where}. They call it ${name}.`,
      lasts: [`It kills ${PLAGUE_KILLS[act.severity]} of those who have never met it, and is now travelling the roads and sea lanes.`],
      cell: act.cell,
    };
  },
};

const earthquake: Power<Extract<Act, { kind: 'earthquake' }>> = {
  refuse(w, act) {
    if (atSea(w, act.cell)) return 'An earthquake needs ground under it: choose a place on land.';
    const l = w.geo.landOf[act.cell];
    return (l >= 0 && w.pPop[w.geo.prov[l]] >= 1) || townNear(w, act.cell, EARTHQUAKE.edge) ? null : 'There is nobody and nothing there to shake.';
  },
  perform(w, act, salt) {
    const q = EARTHQUAKE;
    const town = townNear(w, act.cell, 45);
    const where = spot(w, act.cell);
    const heart = town ? w.cityCell(town) : act.cell;
    const far = kmFrom(heart);
    const geo = w.geo;
    kill(w, (c) => {
      const l = geo.landOf[c];
      // Steel and concrete stand up better than mud brick.
      const worst = (w.uses(geo.prov[l], T.electricity) ? 0.14 : 0.28) * (0.75 + 0.5 * w.roll(salt, geo.prov[l]));
      return blast(far(c), q.core, q.edge, worst);
    });
    if (town) raze(w, town, q.ruinYears);
    for (const city of w.s.cities) {
      if (city.ruined) continue;
      const d = far(w.cityCell(city));
      if (d >= q.edge) continue;
      sack(w, city, 0.5 + 0.45 * (d / q.edge));
      city.walled = false;
      city.razed = Math.max(city.razed ?? -1e9, w.s.year + q.ruinYears);
    }
    const home = geo.landOf[heart] >= 0 ? geo.prov[geo.landOf[heart]] : -1;
    for (let p = 0; p < geo.P; p++) {
      const d = p === home ? 0 : far(w.cellOfProvince(p));
      if (d >= q.edge) continue;
      wreck(w, p, 0.2 + 0.7 * (d / q.edge));
      w.income[p] *= 0.75 + 0.2 * (d / q.edge);
    }
    return { title: `An earthquake at ${where}`, deed: `You shook the ground under ${where}.`, lasts: [`Walls, roads and bridges are down for ${q.edge} km around, and fires burn for days.`], cell: heart };
  },
};

/** The land by water near a target that a flood would start from, or -1. */
function shore(w: World, cell: number): number {
  const geo = w.geo;
  const far = kmFrom(cell);
  let best = -1;
  let near = 90;
  for (let l = 0; l < geo.n; l++) {
    if (!geo.river[l] && !geo.coastal[l]) continue;
    const c = geo.cellOf[l];
    if (Math.abs(cellLat(c) - cellLat(cell)) > 1) continue;
    const d = far(c);
    if (d < near) {
      near = d;
      best = l;
    }
  }
  return best;
}

/** The cells a flood from `start` reaches, and the share of each under water, 0 to 1. */
function floodPlain(w: World, start: number): Map<number, number> {
  const geo = w.geo;
  const far = kmFrom(geo.cellOf[start]);
  const level = w.earth.elevation[geo.cellOf[start]];
  const water = new Map<number, number>();
  const queue = [start];
  const seen = new Set(queue);
  for (let i = 0; i < queue.length; i++) {
    const l = queue[i];
    const c = geo.cellOf[l];
    const wet = geo.river[l] ? 0.85 : geo.coastal[l] ? 0.7 : 0.45;
    water.set(l, wet * (1 - 0.5 * ramp(far(c), 0, DELUGE.km)));
    for (let d = 0; d < 8; d++) {
      const m = geo.near[l * 8 + d];
      if (m < 0 || seen.has(m)) continue;
      const to = geo.cellOf[m];
      // Along the river and the coast, and out over the low ground beside them.
      const low = w.earth.elevation[to] <= level + (geo.river[m] || geo.coastal[m] ? 60 : 15);
      if (!low || far(to) > DELUGE.km || (!geo.river[m] && !geo.coastal[m] && !geo.river[l] && !geo.coastal[l])) continue;
      seen.add(m);
      queue.push(m);
    }
  }
  return water;
}

const deluge: Power<Extract<Act, { kind: 'deluge' }>> = {
  refuse: (w, act) => (shore(w, act.cell) >= 0 ? null : 'There is no river or coast there to overflow.'),
  perform(w, act) {
    const geo = w.geo;
    const s = w.s;
    const start = shore(w, act.cell);
    const where = spot(w, act.cell);
    const water = floodPlain(w, start);
    kill(w, (c) => 0.4 * (water.get(geo.landOf[c]) ?? 0));
    for (const city of s.cities) {
      if (city.ruined) continue;
      const share = water.get(cityLand(w, city)) ?? 0;
      if (share >= 0.5) raze(w, city, DELUGE.years);
      else if (share > 0.2) sack(w, city, 0.65);
    }
    let area = 0;
    const marks: number[] = [];
    for (const [l, share] of water) {
      const p = geo.prov[l];
      w.farm[l] = Math.round(w.farm[l] * (1 - 0.8 * share));
      w.famineUntil[p] = Math.max(w.famineUntil[p], s.year + DELUGE.years / 2);
      w.road[p] *= 0.8;
      w.intens[p] *= 0.9;
      w.dirty[p] = 1;
      area += geo.area[l] * share;
      marks.push(l, Math.round(share * 255));
    }
    s.deluges = [...(s.deluges ?? []).filter((flood) => flood.until > s.year), { start: s.year, until: s.year + DELUGE.years, water: marks }];
    return { title: `A deluge at ${where}`, deed: `You let the waters loose over the country around ${where}.`, lasts: [`${group(Math.round(area / 100) * 100)} square kilometres go under. The water drains over about ${DELUGE.years} years and leaves the fields ruined.`], cell: geo.cellOf[start] };
  },
};

const sea: Power<Extract<Act, { kind: 'sea' }>> = {
  refuse(w, act) {
    if (!Number.isFinite(act.metres) || Math.abs(act.metres) < 0.5 || Math.abs(act.metres) > 30) return 'Choose how far to move the sea, up to 30 metres.';
    if (act.metres > 0) return seaLevel(w) < SEA_TOP - 0.5 ? null : 'The sea stands as high as it can go.';
    return seaLevel(w) > 0.5 && w.drowned.some((byte) => byte > 0) ? null : 'No land has been lost to the sea yet, and this map has no sea bed to uncover.';
  },
  perform(w, act) {
    const s = w.s;
    const geo = w.geo;
    const was = seaLevel(w);
    const now = clamp(was + act.metres, 0, SEA_TOP);
    s.tide = (s.tide ?? 0) + (now - was);
    const metres = Math.round(Math.abs(now - was) * 10) / 10;
    const units = `${metres} ${metres === 1 ? 'metre' : 'metres'}`;
    const stands = `The sea now stands ${Math.round(now * 10) / 10} metres above its old shore.`;
    if (now < was) {
      let dried = 0;
      for (let l = 0; l < geo.n; l++) {
        const byte = Math.round(lowShare(w, l) * 255);
        if (byte >= w.drowned[l]) continue;
        dried += (geo.area[l] * (w.drowned[l] - byte)) / 255;
        w.drowned[l] = byte;
        w.dirty[geo.prov[l]] = 1;
      }
      let back = 0;
      for (const city of s.cities) {
        if (!city.lost || lowShare(w, cityLand(w, city)) >= 0.1) continue;
        city.lost = false;
        back++;
      }
      return { title: `The sea lowered ${units}`, deed: `You drew the sea of the whole world back by ${units}.`, lasts: [`${group(Math.round(dried / 100) * 100)} square kilometres come up out of the water.`, stands, ...(back ? [`The sites of ${group(back)} drowned towns are dry again.`] : [])], cell: -1 };
    }
    const leaving = new Float64Array(geo.n);
    let area = 0;
    for (let l = 0; l < geo.n; l++) {
      const share = lowShare(w, l);
      const byte = Math.round(share * 255);
      if (byte <= w.drowned[l]) continue;
      const old = w.drowned[l] / 255;
      leaving[l] = clamp((share - old) / Math.max(0.05, 1 - old), 0, 1);
      area += geo.area[l] * (share - old);
      w.drowned[l] = byte;
      w.dirty[geo.prov[l]] = 1;
    }
    // It comes all at once: some do not get away.
    kill(w, (c) => 0.08 * leaving[geo.landOf[c]]);
    let moved = 0;
    for (let l = 0; l < geo.n; l++) {
      const going = w.pop[l] * leaving[l];
      if (going <= 0) continue;
      w.pop[l] -= going;
      const to = refuge(w, l);
      w.pop[to] += going;
      w.pPop[geo.prov[l]] -= going;
      w.pPop[geo.prov[to]] += going;
      moved += going;
    }
    let inland = 0;
    let gone = 0;
    for (const city of s.cities) {
      if (city.ruined) continue;
      const l = cityLand(w, city);
      const share = lowShare(w, l);
      if (share >= 0.3) {
        city.wall = undefined;
        city.afloat = false;
        retreat(w, city, l, true);
        if (city.ruined) gone++;
        else inland++;
      } else if (share >= 0.1) sack(w, city, 0.8);
    }
    if (s.future) s.future.displaced += moved;
    const lasts = [`${group(Math.round(area / 100) * 100)} square kilometres go under the water, and ${round(moved)} people flee inland.`, stands];
    if (inland || gone) lasts.push(`${group(inland)} towns move to higher ground and ${group(gone)} are given up to the sea.`);
    return { title: `The sea raised ${units}`, deed: `You raised the sea of the whole world by ${units}.`, lasts, cell: -1 };
  },
};

const smite: Power<Extract<Act, { kind: 'smite' }>> = {
  refuse: (w, act) => (townNear(w, act.cell, 40) ? null : 'There is no town there to strike.'),
  perform(w, act, salt) {
    const city = townNear(w, act.cell, 40)!;
    const p = (city.site / SITES) | 0;
    const name = city.name;
    const size = city.pop;
    const cell = w.cityCell(city);
    // The townsfolk and some of the country round about: a fire, not a war.
    const share = clamp((0.92 * size) / Math.max(1, w.pPop[p]) + 0.03, 0, 0.95);
    burn(w, city, salt, share);
    raze(w, city, 40);
    city.scorched = w.s.year;
    city.struck = true;
    w.income[p] *= 0.7;
    const years = Math.round(w.ashUntil[p] - w.s.year);
    const sky = w.s.techFirst[T.nuclear] !== null ? 'Fire brighter than any bomb falls' : 'Fire falls out of a clear sky';
    return { title: `Fire on ${name}`, deed: `You smote ${name}. ${sky} on its ${round(size)} people and the country round about.`, lasts: [`The ground there stays burnt and barren for about ${years} years.`], cell, fire: (c) => c === cell };
  },
};

// ---------------------------------------------------------------- gifts

const teachPower: Power<Extract<Act, { kind: 'teach' }>> = {
  refuse: (w, act) => teachRefusal(w, act.cell, act.tech),
  perform: (w, act) => teach(w, act, spot(w, act.cell)),
};

const sendPower: Power<Extract<Act, { kind: 'send' }>> = {
  refuse: (w, act) => sendRefusal(w, act.cell, act.role),
  perform: (w, act, salt) => send(w, act, salt, spot(w, act.cell)),
};

// ---------------------------------------------------------------- meddling

/** The cell of a state's capital, to put its act on the map. */
const capitalOf = (w: World, cell: number): number => {
  const pol = stateAt(w, cell);
  return pol ? w.cellOfProvince(pol.capital) : cell;
};

const warPower: Power<Extract<Act, { kind: 'war' }>> = {
  refuse: (w, act) => warRefusal(w, act.cell, act.other),
  perform: (w, act) => ({ ...war(w, act), cell: capitalOf(w, act.cell) }),
};

const truces: Power<Extract<Act, { kind: 'truce' }>> = {
  refuse: (w, act) => truceRefusal(w, act.cell),
  perform: (w, act) => {
    const cell = capitalOf(w, act.cell);
    return { ...truce(w, act), cell };
  },
};

const breakups: Power<Extract<Act, { kind: 'breakup' }>> = {
  refuse: (w, act) => breakupRefusal(w, act.cell),
  perform: (w, act) => {
    const cell = capitalOf(w, act.cell);
    return { ...breakup(w, act), cell };
  },
};

const merges: Power<Extract<Act, { kind: 'merge' }>> = {
  refuse: (w, act) => mergeRefusal(w, act.cell, act.other),
  perform: (w, act) => {
    const cell = capitalOf(w, act.cell);
    return { ...merge(w, act), cell };
  },
};

// ---------------------------------------------------------------- fate

/**
 * A blessing or a curse on one person. For an ordinary person the engine only writes it down:
 * the street derives their life from their identity and the acts of the world (src/street/lives.ts),
 * so the same identity with the same acts is always the same life. A notable has a place in the
 * history itself, so their death is moved here, by keyed chance, and a ruler's reign goes with it.
 */
const fate: Power<Extract<Act, { kind: 'fate' }>> = {
  refuse(w, act) {
    const info = FATES[act.fate];
    if (!info) return 'There is no such fate.';
    const p = act.person;
    if (!p || ![p.origin, p.line, p.generation, p.member].every(Number.isInteger) || p.origin < 0 || p.origin >= CELLS || p.member < 0) return 'That is not a person.';
    if (typeof act.name !== 'string' || act.name.trim() === '' || act.name.length > 80 || typeof act.place !== 'string' || act.place.length > 80) return 'That person has no name.';
    if (act.notable !== undefined && !Number.isInteger(act.notable)) return 'That is not a person.';
    if (isChildFate(act.fate)) {
      // Only the first two of a household start households of their own; history keeps no household for a notable.
      if (act.notable !== undefined) return `History keeps no household for ${act.name}, so there are no children to change.`;
      if (p.member >= 2) return `${act.name} has no household of their own, so there are no children to change.`;
    }
    const held = laidOn(w, act)[info.side];
    if (held?.fate === act.fate) return `${act.name} is already ${info.side === 'bless' ? 'blessed' : 'cursed'} with ${info.with}.`;
    if (act.notable !== undefined) {
      const n = w.s.notables[act.notable - 1];
      if (!n || n.name !== act.name) return 'That is not who they are.';
      // One whose death is due but not yet told is still alive to the page, and a long life can still save them.
      if (n.died !== -1) return `${n.name} is dead.`;
    }
    return null;
  },
  perform(w, act, salt) {
    const info = FATES[act.fate];
    const who = act.place ? `${act.name} of ${act.place}` : act.name;
    const blessed = info.side === 'bless';
    const lifted = laidOn(w, act)[info.side];
    const lasts: string[] = [];
    if (lifted) lasts.push(`It takes the place of ${FATES[lifted.fate].with}, which you ${blessed ? 'gave' : 'laid on'} them before.`);
    if (act.notable !== undefined) {
      const id = act.notable;
      const dice = w.roll(salt, id);
      // A blessing or curse that is replaced stops doing its work, as it does in the street.
      if (lifted?.fate === 'long-life') shorten(w, id, w.s.year + EARLY_DEATH_SOONEST + w.roll(salt + 1, id) * EARLY_DEATH_WITHIN);
      if (lifted?.fate === 'early-death') spare(w, id);
      if (act.fate === 'long-life') {
        const added = lengthen(w, id, LONG_LIFE_YEARS + (dice - 0.5) * 2 * LONG_LIFE_JITTER, LONG_LIFE_CAP);
        lasts.push(added > 1 ? `Their death is put off by about ${Math.round(added)} years.` : 'They are as old as anyone is let be, and the years do not grow.');
      } else if (act.fate === 'early-death') {
        const when = w.s.year + EARLY_DEATH_SOONEST + dice * EARLY_DEATH_WITHIN;
        const years = Math.max(1, Math.round(when - w.s.year));
        lasts.push(hasten(w, id, when) ? `Death comes for them within ${years} ${years === 1 ? 'year' : 'years'}.` : 'Death was already nearer than that.');
      } else lasts.push(info.gist);
    } else lasts.push(info.gist);
    return {
      title: `${act.name} ${blessed ? 'blessed' : 'cursed'} with ${info.with}`,
      deed: `You ${blessed ? 'blessed' : 'cursed'} ${who} with ${info.with}.`,
      lasts,
      cell: act.cell,
    };
  },
};

/** The blessing and the curse the user laid last on the person an act is aimed at. */
function laidOn(w: World, act: Extract<Act, { kind: 'fate' }>): { bless?: Extract<Act, { kind: 'fate' }>; curse?: Extract<Act, { kind: 'fate' }> } {
  const same = (other: Extract<Act, { kind: 'fate' }>) =>
    act.notable !== undefined
      ? other.notable === act.notable
      : other.notable === undefined && other.person.origin === act.person.origin && other.person.line === act.person.line && other.person.generation === act.person.generation && other.person.member === act.person.member;
  const found: { bless?: Extract<Act, { kind: 'fate' }>; curse?: Extract<Act, { kind: 'fate' }> } = {};
  for (const record of w.s.acts ?? []) {
    const other = record.act;
    if (other.kind === 'fate' && FATES[other.fate] && same(other)) found[FATES[other.fate].side] = other;
  }
  return found;
}

export const POWERS: Powers = { meteor, supervolcano, plague, earthquake, deluge, sea, smite, teach: teachPower, send: sendPower, war: warPower, truce: truces, breakup: breakups, merge: merges, fate };
