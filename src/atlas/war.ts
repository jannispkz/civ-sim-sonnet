/**
 * War as the map draws it: which battles are on show, where armies march, where troops stand facing
 * each other along a border, and the quads the war shader draws. Everything here reads the world
 * and changes nothing, and needs no browser, so it can be tested under Bun.
 */
import { mapColours } from './colours.ts';
import { Flag, type Earth } from '../shared/earth.ts';
import { WIDTH, cellAt, cellIndex, cellLat, cellLon, cellX, cellY, distanceKm } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import { battlesNow, bearing, type Arms } from '../shared/war.ts';
import type { Battle, WorldSnapshot } from '../shared/world.ts';
import { wrapLon, type Camera } from './camera.ts';
import { onCanal } from './canal.ts';
import { hsl, type Rgb } from './layers.ts';
import type { Place, Way } from './route.ts';
import type { Stream } from './streams.ts';

const RAD = Math.PI / 180;

// ---------------------------------------------------------------- sizes, shared with the shader

/** The map's war art is gone by here, where the houses have taken over (camera pixels per degree). */
export const WAR_FADE_FROM = 1800;
export const WAR_FADE_TO = 3600;
/** The battle mark floats this far above its town, so that the town itself can still be clicked. In screen pixels at size 1. */
export const MARK_LIFT = 33;
/** Radius of the battle mark in screen pixels at size 1. */
export const MARK_RADIUS = 12;
/** Pieces an arrow or a track is drawn in, so that it can bend with its way. */
export const RIBBON_PIECES = 32;
/** Points each way is told to the shader in. */
export const WAY_SAMPLES = 64;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const warAlpha = (px: number): number => 1 - smooth(WAR_FADE_FROM, WAR_FADE_TO, px);

/** How large the war art is drawn: small over the whole world, a little larger among the towns. */
export function warSize(px: number): number {
  const stops: [number, number][] = [
    [4, 0.85],
    [30, 1],
    [500, 1.35],
  ];
  if (px <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (px < stops[i][0]) {
      const t = Math.log(px / stops[i - 1][0]) / Math.log(stops[i][0] / stops[i - 1][0]);
      return stops[i - 1][1] + (stops[i][1] - stops[i - 1][1]) * t;
    }
  }
  return stops[stops.length - 1][1];
}

// ---------------------------------------------------------------- which battles are on show

/** Seconds a battle stays on show at least, however fast the years go by, and after it stops being fresh. */
const HOLD_SECONDS = 5;
const AFTER_SECONDS = 1.5;
/** A battle this many years old is not kept on show for any reason: the view has jumped. */
const LINGER_YEARS = 8;

export interface ShownBattle {
  battle: Battle;
  /** When it first showed and when it is gone, in the seconds of the map's clock. */
  born: number;
  until: number;
  /**
   * Kept from the first time it was placed, so that it holds still while history plays: its turn in
   * the order that settles who is shown where fights crowd, where its army passes, and those who
   * flee it.
   */
  seat?: number;
  stops?: Place[];
  flees?: { way: Way; people: number };
}

/**
 * Remembers what has been on screen. At speed a battle is history's news for under a second; here
 * it stays long enough to be seen and clicked.
 */
export class WarMemory {
  private readonly shown = new Map<string, ShownBattle>();

  update(world: Pick<WorldSnapshot, 'battles' | 'year'>, now: number): ShownBattle[] {
    const fresh = new Set<string>();
    for (const battle of battlesNow(world.battles, world.year)) {
      const key = `${battle.year}:${battle.cell}:${battle.winner}:${battle.from}`;
      fresh.add(key);
      const known = this.shown.get(key);
      if (known) known.until = Infinity;
      else this.shown.set(key, { battle, born: now, until: Infinity });
    }
    for (const [key, entry] of this.shown) {
      if (fresh.has(key)) continue;
      const age = world.year - entry.battle.year;
      if (age < 0 || age > LINGER_YEARS) this.shown.delete(key);
      else if (entry.until === Infinity) entry.until = Math.max(entry.born + HOLD_SECONDS, now + AFTER_SECONDS);
      else if (entry.until <= now) this.shown.delete(key);
    }
    return [...this.shown.values()];
  }
}

// ---------------------------------------------------------------- how large an army is

/** Where an army stands between a war band (0) and the host of an empire (1), by the log of its men. */
export function hostWeight(men: number): number {
  return Math.min(1, Math.max(0, (Math.log10(Math.max(1, men)) - 2.5) / 3.3));
}

/** How large its figures and its mark are drawn; a record that kept no count is drawn middling. */
export const hostScale = (men: number | undefined): number => (men === undefined ? 1 : 0.76 + 0.52 * hostWeight(men));

/** How many figures march in its column. */
export const columnLength = (men: number): number => 2 + Math.round(6 * hostWeight(men));

// ---------------------------------------------------------------- battles on the map

/** Where a mark stands: at a town, in open country short of one, or on open water. */
export type Where = 'town' | 'field' | 'sea';

export interface BattleMark extends ShownBattle {
  where: Where;
  /** The attackers were driven off here. */
  held: boolean;
  /** The cell it stands in, and where in it. */
  cell: number;
  lon: number;
  lat: number;
  /** Where the army set out from. */
  fromLon: number;
  fromLat: number;
  /** The army comes mostly over water. */
  sea: boolean;
  /** The zoom from which it shows, so that a crowded front does not pile up from afar. */
  minPx: number;
  /** The zoom from which its arrow and whoever leads the way show. Until then only its mark does. */
  arrowPx: number;
  /** The zoom from which its whole army is drawn. */
  fullPx: number;
  /** Degrees to the nearest fight that comes before it: its arrow is no longer than there is room for. */
  room: number;
  /** The size of its army, as `hostScale` has it. */
  scale: number;
  /** A later fight at the very same spot has the mark there; this one keeps only its army. */
  covered: boolean;
  /**
   * The way the army takes to here. Null for the mark of a fight passed through on the way on, and
   * while a long way is still being searched.
   */
  way: Way | null;
  /** Where it fought on the way, if it did and went on: its way is shown at least back to there. */
  through: { lon: number; lat: number } | null;
  /** The way of those who flee a town just taken, ending in the town, and the people it had. */
  flight: { way: Way; people: number } | null;
}

export interface Ground {
  /** Where the town of a cell stands (or would). */
  spot(cell: number): { lon: number; lat: number };
  onLand(lon: number, lat: number): boolean;
  /** Whether a cell is open water; by its middle if not said. */
  water?(cell: number): boolean;
  /** The way over the ground through these cells, once it has been found. */
  way?(stops: Place[], arms: Arms | undefined): Way | undefined;
  /** The way people leave a town taken by this battle, if there are any and it has been found. */
  flight?(battle: Battle): { way: Way; people: number } | null;
}

/** A way as the crow flies through these points, saying where it is over water. */
export function straightWay(points: readonly { lon: number; lat: number }[], onLand: Ground['onLand']): Way {
  const way: Way = [];
  let lon = points[0].lon;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const east = wrapLon(points[i].lon - a.lon);
    const rise = points[i].lat - a.lat;
    for (let k = i === 1 ? 0 : 1; k <= 8; k++) {
      const x = lon + (east * k) / 8;
      const y = a.lat + (rise * k) / 8;
      way.push(x, y, onLand(wrapLon(x), y) ? 0 : 1);
    }
    lon += east;
  }
  return way;
}

/** Zoom levels at which a tile of this many degrees may show one more battle. */
const TIERS: readonly [number, number][] = [
  [12, 0],
  [6, 8],
  [3, 18],
  [1.4, 40],
  [0.6, 85],
];
const LAST_TIER = 170;
/** A fight of another war needs this much less of a tile, so that no war goes unseen under another's. */
const OTHER_WAR = 0.5;
/** Fights nearer than this, in degrees, are at one spot, and one mark does for them. */
const SAME_SPOT = 0.04;
/** Screen pixels between a fight on the way and the town's mark before both show. */
const APART = 36;
/**
 * Screen pixels a fight needs to the ones before it: for its mark, for its arrow and leader, and for
 * all its soldiers. By `ALL_ARMIES` every army is drawn, and by `ALL_ARROWS` every arrow.
 */
const MARK_ROOM = 30;
/** Camera pixels per degree that no view of the whole map is much under. */
const FAR_OUT = 8;
const ARROW_ROOM = 60;
const ARMY_ROOM = 120;
const ALL_ARROWS = 400;
const ALL_ARMIES = 600;
/** A way longer than this, in degrees, is not guessed at as the crow flies while it is searched. */
const GUESS = 6;
/** Screen pixels of its way each figure of a column wants, and the figures that march however short the way. */
const FIGURE_ROOM = 22;
const ALWAYS_MARCH = 2;
/** By this zoom a column on a long enough way is whole. */
const WHOLE_COLUMN = 220;

const degreesApart = (a: { lon: number; lat: number }, b: { lon: number; lat: number }): number => Math.hypot(wrapLon(a.lon - b.lon) * Math.cos(a.lat * RAD), a.lat - b.lat);

/**
 * The places an army passes through: where it set out from, where it was met on the way, and where it
 * stopped. Anyone shown marching with it takes the same way.
 */
export function armyStops(battle: Pick<Battle, 'cell' | 'from' | 'met' | 'repelled'>, spot: Ground['spot']): Place[] {
  const met = battle.met === battle.cell || battle.met === battle.from ? undefined : battle.met;
  const placed = (cell: number): Place => ({ cell, lon: spot(cell).lon, lat: spot(cell).lat });
  const middle = (cell: number): Place => ({ cell, lon: cellLon(cell), lat: cellLat(cell) });
  const town = placed(battle.cell);
  // A province taken from itself, or from a neighbour with the same town, still needs a way in.
  const from = battle.from === battle.cell ? { cell: battle.from, lon: town.lon - 0.5, lat: town.lat } : placed(battle.from);
  if (met === undefined) return [from, town];
  // An army beaten on the way never reached the town.
  return battle.repelled ? [from, middle(met)] : [from, middle(met), town];
}

/** Which war a battle is part of, as near as its record tells. */
const warOf = (battle: Battle): number => battle.war ?? -pairKey(battle.winner, battle.loser);

export function battleMarks(shown: readonly ShownBattle[], ground: Ground): BattleMark[] {
  const water = (cell: number): boolean => ground.water?.(cell) ?? !ground.onLand(cellLon(cell), cellLat(cell));
  /** Fights passed through on the way, with the mark their army goes on to. */
  const passed: [BattleMark, BattleMark][] = [];
  const entries = new Map<BattleMark, ShownBattle>();
  const marks = shown.map((entry): BattleMark => {
    const { battle, born, until } = entry;
    const held = battle.repelled === true;
    const met = battle.met === battle.cell || battle.met === battle.from ? undefined : battle.met;
    const stops = (entry.stops ??= armyStops(battle, ground.spot));
    const from = stops[0];
    const end = stops[stops.length - 1];
    const local = battle.from === battle.cell;
    const found = local ? undefined : ground.way?.(stops, battle.arms);
    const guess = found ?? straightWay(stops, ground.onLand);
    // Better no arrow for a moment than one straight across a continent.
    const way = !found && !local && ground.way && degreesApart(from, end) > GUESS ? null : guess;
    let wet = 0;
    for (let i = 2; i < guess.length; i += 3) wet += guess[i];
    const where: Where = held && met !== undefined ? (water(met) ? 'sea' : 'field') : 'town';
    const common = { battle, born, until, held, fromLon: wrapLon(from.lon), fromLat: from.lat, sea: wet > guess.length / 3 / 3, minPx: LAST_TIER, scale: hostScale(battle.men), arrowPx: 0, fullPx: 0, room: Infinity, flight: null, covered: false, through: null };
    const mark: BattleMark = { ...common, where, cell: end.cell, lon: end.lon, lat: end.lat, way };
    entries.set(mark, entry);
    if (!held && met !== undefined) {
      if (way) mark.through = { lon: cellLon(met), lat: cellLat(met) };
      passed.push([{ ...common, where: water(met) ? 'sea' : 'field', cell: met, lon: cellLon(met), lat: cellLat(met), way: null }, mark]);
    }
    return mark;
  });
  const newest = marks.slice().sort((a, b) => b.battle.year - a.battle.year || b.battle.dead - a.battle.dead || a.battle.cell - b.battle.cell);
  /** The marks at one spot, the latest first: it has the mark there. */
  const spots: BattleMark[][] = [];
  const told = new Set<number>();
  for (const mark of newest) {
    const spot = spots.find((s) => degreesApart(mark, s[0]) < SAME_SPOT);
    mark.covered = spot !== undefined;
    if (spot) spot.push(mark);
    else spots.push([mark]);
    // People stream out of a town only if the latest fight for it was lost.
    if (mark.where === 'town' && !told.has(mark.cell)) {
      told.add(mark.cell);
      const entry = entries.get(mark)!;
      if (!mark.held) {
        entry.flees ??= ground.flight?.(mark.battle) || undefined;
        mark.flight = entry.flees ?? null;
      }
    }
  }
  // Who is shown where fights crowd. A spot that has had its turn keeps it, so that nothing swaps
  // places while history plays; new ones come after, one of each war first, then newest and bloodiest.
  const seat = (spot: BattleMark[]): number => spot.reduce((least, m) => Math.min(least, entries.get(m)!.seat ?? Infinity), Infinity);
  const wars = new Set(spots.filter((s) => seat(s) < Infinity).map((s) => warOf(s[0].battle)));
  const fresh = spots.filter((s) => seat(s) === Infinity);
  const first = new Set<BattleMark[]>();
  for (const spot of fresh) {
    if (wars.has(warOf(spot[0].battle))) continue;
    wars.add(warOf(spot[0].battle));
    first.add(spot);
  }
  const order = [...spots.filter((s) => seat(s) < Infinity).sort((a, b) => seat(a) - seat(b)), ...fresh.filter((s) => first.has(s)), ...fresh.filter((s) => !first.has(s))];
  let turn = order.reduce((most, s) => (seat(s) < Infinity ? Math.max(most, seat(s) + 1) : most), 0);

  const taken: BattleMark[][] = TIERS.map(() => []);
  const roomed: BattleMark[] = [];
  const settle = (mark: BattleMark, least: number): void => {
    const near = Math.max(SAME_SPOT, roomed.reduce((n, o) => Math.min(n, degreesApart(mark, o)), Infinity));
    // Marks far enough apart for any view are left to the tiles.
    mark.minPx = Math.max(least, MARK_ROOM / near > FAR_OUT ? MARK_ROOM / near : 0);
    mark.arrowPx = Math.max(mark.minPx, Math.min(ALL_ARROWS, ARROW_ROOM / near));
    mark.fullPx = Math.max(mark.arrowPx, Math.min(ALL_ARMIES, ARMY_ROOM / near));
    mark.room = near;
  };
  for (const spot of order) {
    const [mark] = spot;
    for (const m of spot) {
      const entry = entries.get(m)!;
      entry.seat ??= seat(spot) < Infinity ? seat(spot) : turn++;
    }
    let tier = LAST_TIER;
    for (let t = 0; t < TIERS.length; t++) {
      const [size, px] = TIERS[t];
      if (taken[t].some((o) => degreesApart(mark, o) < size * (warOf(o.battle) === warOf(mark.battle) ? 1 : OTHER_WAR))) continue;
      tier = px;
      for (let finer = t; finer < TIERS.length; finer++) taken[finer].push(mark);
      break;
    }
    settle(mark, tier);
    roomed.push(mark);
    // The earlier fights at the same spot keep only their armies, and those once there is room.
    for (const older of spot.slice(1)) {
      older.minPx = mark.minPx;
      older.arrowPx = older.fullPx = Math.min(ALL_ARMIES, Math.max(mark.fullPx, ARMY_ROOM));
      older.room = SAME_SPOT;
    }
  }
  for (const [mark, onward] of passed) {
    mark.covered = spots.some((s) => degreesApart(mark, s[0]) < SAME_SPOT);
    settle(mark, Math.max(onward.minPx, APART / Math.max(0.01, degreesApart(mark, onward))));
    if (!mark.covered) roomed.push(mark);
  }
  return [...marks, ...passed.map(([mark]) => mark)];
}

// ---------------------------------------------------------------- those who flee

/** Where people leaving a taken town make for: on from where the army came, to land of their own if there is any. */
export function refugeCell(battle: Battle, earth: Pick<Earth, 'flags' | 'landmass' | 'rugged'>, owner: Uint16Array): number | null {
  const home = battle.cell;
  const away = battle.from === home ? 0 : bearing(battle.from, home);
  const narrow = Math.max(0.2, Math.cos(cellLat(home) * RAD));
  let best: number | null = null;
  let most = -Infinity;
  for (const far of [6, 4, 2]) {
    for (const turn of [0, 35, -35, 70, -70, 110, -110]) {
      const way = away + turn * RAD;
      const cell = cellAt(wrapLon(cellLon(home) + (Math.sin(way) * far * 0.25) / narrow), cellLat(home) + Math.cos(way) * far * 0.25);
      if (cell === home || !(earth.flags[cell] & Flag.Land) || earth.landmass[cell] !== earth.landmass[home]) continue;
      const rule = owner[cell];
      const safety = rule === battle.loser ? 3 : rule === battle.winner ? -3 : rule === 0 ? 1 : 0.5;
      const worth = safety - Math.abs(turn) / 70 + far / 6 - earth.rugged[cell] / 400;
      if (worth > most) {
        most = worth;
        best = cell;
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- troops along a border

export interface FrontStation {
  /** The two states at war, `a` with the lower id. */
  a: number;
  b: number;
  /** A point on their border, and the direction from a's land into b's, as degrees of longitude and latitude. */
  lon: number;
  lat: number;
  dx: number;
  dy: number;
  minPx: number;
}

const pairKey = (a: number, b: number): number => (a < b ? a * 65536 + b : b * 65536 + a);

/** Pairs of states at war that have taken nothing from each other lately. */
export function quietWars(world: Pick<WorldSnapshot, 'polities' | 'battles' | 'year'>): Set<number> {
  const overlord = new Map(world.polities.map((p) => [p.id, p.overlord]));
  const fought = new Set<number>();
  for (const battle of battlesNow(world.battles, world.year)) {
    // A province taken across the sea goes to a colony, though it is the motherland at war.
    for (const winner of [battle.winner, overlord.get(battle.winner) ?? 0]) {
      if (winner) fought.add(pairKey(winner, battle.loser));
    }
  }
  const quiet = new Set<number>();
  for (const polity of world.polities) {
    for (const other of polity.atWarWith) {
      const key = pairKey(polity.id, other);
      if (!fought.has(key)) quiet.add(key);
    }
  }
  return quiet;
}

/** The least distance between stations of one border, in degrees, and the most stations one border gets. */
const STATION_APART = 0.55;
const STATIONS = 24;
/** About the most stations in all: a world at war on every side gets fewer to each border. */
const ALL_STATIONS = 600;
/** Screen pixels two stations should be apart before the closer one shows. */
const STATION_ROOM = 92;

interface Edge {
  lon: number;
  lat: number;
  dx: number;
  dy: number;
}

/** Troops stay where they stood last time if their border still runs within this of it, in degrees. */
const STAY = 0.4;

/**
 * Where troops gather: spread along each shared border of the wars in `quiet`. Those of `before`
 * stay put as long as the border does, so that nobody hops about as it shifts.
 */
export function frontStations(owner: Uint16Array, land: ArrayLike<number>, quiet: ReadonlySet<number>, before: readonly FrontStation[] = []): FrontStation[] {
  if (quiet.size === 0) return [];
  const involved = new Set<number>();
  for (const key of quiet) involved.add(Math.floor(key / 65536)).add(key % 65536);
  const borders = new Map<number, Edge[]>();
  const look = (c: number, other: number, east: number, south: number): void => {
    if (other < 0) return;
    const a = owner[c];
    const b = owner[other];
    if (a === b || !involved.has(b)) return;
    const key = pairKey(a, b);
    if (!quiet.has(key)) return;
    const toB = a < b ? 1 : -1;
    let edges = borders.get(key);
    if (!edges) borders.set(key, (edges = []));
    edges.push({ lon: wrapLon(cellLon(c) + east * 0.125), lat: cellLat(c) - south * 0.125, dx: east * toB, dy: -south * toB });
  };
  for (let i = 0; i < land.length; i++) {
    const c = land[i];
    if (!involved.has(owner[c])) continue;
    const x = cellX(c);
    const y = cellY(c);
    look(c, cellIndex((x + 1) % WIDTH, y), 1, 0);
    look(c, cellIndex((x + WIDTH - 1) % WIDTH, y), -1, 0);
    look(c, cellIndex(x, y + 1), 0, 1);
    look(c, cellIndex(x, y - 1), 0, -1);
  }
  const stations: FrontStation[] = [];
  const most = Math.max(1, Math.min(STATIONS, Math.floor(ALL_STATIONS / Math.max(1, borders.size))));
  const apart = (p: Pick<Edge, 'lon' | 'lat'>, q: Pick<Edge, 'lon' | 'lat'>): number => Math.hypot(wrapLon(p.lon - q.lon) * Math.cos(p.lat * RAD), p.lat - q.lat);
  const stood = new Map<number, FrontStation[]>();
  for (const station of before) {
    const key = pairKey(station.a, station.b);
    if (!stood.has(key)) stood.set(key, []);
    stood.get(key)!.push(station);
  }
  for (const [key, edges] of [...borders].sort((p, q) => p[0] - q[0])) {
    // The first stands near the middle of the border, and each next one as far from the others as can be.
    const mid = edges[0];
    let sx = 0;
    let sy = 0;
    for (const e of edges) {
      sx += wrapLon(e.lon - mid.lon);
      sy += e.lat - mid.lat;
    }
    const centre = { lon: mid.lon + sx / edges.length, lat: mid.lat + sy / edges.length, dx: 0, dy: 0 };
    const nearestTo = (at: Pick<Edge, 'lon' | 'lat'>): Edge => {
      let best = mid;
      let near = apart(mid, at);
      for (const e of edges) {
        const d = apart(e, at);
        if (d < near) [best, near] = [e, d];
      }
      return best;
    };
    const kept: Edge[] = [];
    for (const station of stood.get(key) ?? []) {
      const edge = nearestTo(station);
      if (kept.length < most && apart(edge, station) <= STAY && kept.every((k) => apart(k, edge) >= STATION_APART * 0.7)) kept.push(edge);
    }
    let pick = kept[0] ?? nearestTo(centre);
    const nearest = edges.map(() => Infinity);
    let room = Infinity;
    for (let k = 0; k < most; k++) {
      if (k > 0 && k < kept.length) room = Math.min(...kept.slice(0, k).map((e) => apart(e, kept[k])));
      let dx = 0;
      let dy = 0;
      for (const e of edges) {
        if (apart(e, pick) > 0.7) continue;
        dx += e.dx;
        dy += e.dy;
      }
      const length = Math.hypot(dx, dy);
      stations.push({
        a: Math.floor(key / 65536),
        b: key % 65536,
        lon: pick.lon,
        lat: pick.lat,
        dx: length > 0.5 ? dx / length : pick.dx,
        dy: length > 0.5 ? dy / length : pick.dy,
        minPx: k === 0 ? 0 : STATION_ROOM / room,
      });
      let far = -1;
      for (let i = 0; i < edges.length; i++) {
        nearest[i] = Math.min(nearest[i], apart(edges[i], pick));
        if (far < 0 || nearest[i] > nearest[far]) far = i;
      }
      if (k + 1 < kept.length) {
        pick = kept[k + 1];
        continue;
      }
      room = nearest[far];
      if (room < STATION_APART) break;
      pick = edges[far];
    }
  }
  return stations;
}

/**
 * Screen pixels border troops need to other troops and to fights. By `ALL_FRONTS` every border has
 * its first troops out, however crowded; the rest of it waits longer beside a fight.
 */
const FRONT_ROOM = 80;
const ALL_FRONTS = 90;
const ALL_BY_FIGHTS = 400;

/**
 * Border troops stand aside from afar where a fight or another border's troops have the ground,
 * and come back as the zoom makes room.
 */
export function thinFronts(fronts: readonly FrontStation[], marks: readonly BattleMark[]): FrontStation[] {
  const placed: FrontStation[] = [];
  return fronts
    .slice()
    .sort((p, q) => p.minPx - q.minPx)
    .map((front) => {
      let least = front.minPx;
      const crowd = (other: { lon: number; lat: number }, from: number, most = ALL_FRONTS): void => {
        const px = Math.min(most, FRONT_ROOM / degreesApart(front, other));
        // What does not show yet cannot be in the way.
        if (from < px) least = Math.max(least, px);
      };
      for (const mark of marks) crowd(mark, mark.minPx, front.minPx === 0 ? ALL_FRONTS : ALL_BY_FIGHTS);
      // Those of its own border were spaced apart when they were placed.
      for (const other of placed) if (other.a !== front.a || other.b !== front.b) crowd(other, other.minPx);
      const thinned = { ...front, minPx: least };
      placed.push(thinned);
      return thinned;
    });
}

// ---------------------------------------------------------------- wars with no front

/** Two states at war that share no border: where each is nearest the other, by a sea they share if they can. */
export interface Standoff {
  /** The one that began it, and the one it was begun against. */
  a: number;
  b: number;
  from: number;
  to: number;
  /** The way from `from` to `to`, by sea where it must be. */
  way?: Way;
}

/** The most wars shown this way, and the most cells of a country looked at for its nearest coast. */
const STANDOFFS = 40;
const LOOKED_AT = 240;
/** Lands nearer than this touch (through a colony or a vassal), and troops stand there instead. */
const TOUCHING = 0.6;
/** Coasts of one sea are taken over nearer ones if they are no further than this many times, plus these degrees. */
const BY_SEA = 1.5;
const BY_SEA_SPARE = 10;

const waters = new WeakMap<ArrayLike<number>, Int32Array>();

/** Which sea each cell of water is part of, numbered from 1; 0 on land. A closed sea has its own. */
function seas(flags: ArrayLike<number>): Int32Array {
  let sea = waters.get(flags);
  if (sea) return sea;
  waters.set(flags, (sea = new Int32Array(flags.length)));
  const open: number[] = [];
  let seen = 0;
  for (let first = 0; first < flags.length; first++) {
    if (flags[first] & Flag.Land || sea[first]) continue;
    sea[first] = ++seen;
    open.push(first);
    while (open.length > 0) {
      for (const to of around(open.pop()!)) {
        if (flags[to] & Flag.Land || sea[to]) continue;
        sea[to] = seen;
        open.push(to);
      }
    }
  }
  return sea;
}

/** The cells next to a cell, round the date line too. */
function around(c: number): number[] {
  const cells: number[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const to = cellIndex((cellX(c) + dx + WIDTH) % WIDTH, cellY(c) + dy);
      if (to >= 0 && to !== c) cells.push(to);
    }
  }
  return cells;
}

/**
 * The wars in `quiet` that no border stations stand for. One shown in `before` keeps the coasts it
 * ran between while both are still held, so that its line does not leap about the map.
 */
export function standoffs(world: Pick<WorldSnapshot, 'polities' | 'warLog'>, owner: Uint16Array, land: ArrayLike<number>, flags: ArrayLike<number>, quiet: ReadonlySet<number>, fronts: readonly FrontStation[], before: readonly Standoff[] = []): { apart: Standoff[]; touching: FrontStation[] } {
  const apart: Standoff[] = [];
  const touching: FrontStation[] = [];
  const bordered = new Set(fronts.map((f) => pairKey(f.a, f.b)));
  const pairs = [...quiet].filter((key) => !bordered.has(key)).sort((a, b) => a - b);
  if (pairs.length === 0) return { apart, touching };
  const family = new Map(world.polities.map((p) => [p.id, p.overlord || p.id]));
  const lands = new Map<number, { all: number[]; coast: number[] }>();
  for (const key of pairs) for (const id of [Math.floor(key / 65536), key % 65536]) lands.set(family.get(id) ?? id, { all: [], coast: [] });
  for (let i = 0; i < land.length; i++) {
    const c = land[i];
    const of = lands.get(family.get(owner[c]) ?? owner[c]);
    if (!of) continue;
    of.all.push(c);
    if (flags[c] & Flag.Coast) of.coast.push(c);
  }
  const shore = (id: number): number[] => {
    const of = lands.get(family.get(id) ?? id);
    const cells = of?.coast.length ? of.coast : (of?.all ?? []);
    const step = Math.max(1, Math.ceil(cells.length / LOOKED_AT));
    return cells.filter((_, i) => i % step === 0);
  };
  const sea = seas(flags);
  const beside = (c: number): number[] => around(c).map((to) => sea[to]).filter((s) => s > 0);
  for (const key of pairs) {
    if (apart.length >= STANDOFFS) break;
    let a = Math.floor(key / 65536);
    let b = key % 65536;
    const war = world.warLog?.find((w) => w.ended === undefined && pairKey(w.sides[0], w.sides[1]) === key);
    if (war) [a, b] = war.sides;
    const holds = (cell: number, id: number): boolean => (family.get(owner[cell]) ?? owner[cell]) === (family.get(id) ?? id);
    const last = before.find((w) => pairKey(w.a, w.b) === key && holds(w.from, w.a) && holds(w.to, w.b));
    if (last) {
      apart.push({ a: last.a, b: last.b, from: last.from, to: last.to });
      continue;
    }
    let near = Infinity;
    let from = -1;
    let to = -1;
    // The nearest pair of coasts that a ship can sail between.
    let sail = Infinity;
    let port = -1;
    let landing = -1;
    const theirs = shore(b).map((q) => ({ q, seas: beside(q) }));
    for (const p of shore(a)) {
      const narrow = Math.cos(cellLat(p) * RAD);
      const ours = beside(p);
      for (const { q, seas: over } of theirs) {
        const d = Math.hypot(wrapLon(cellLon(q) - cellLon(p)) * narrow, cellLat(q) - cellLat(p));
        if (d < near) [near, from, to] = [d, p, q];
        if (d < sail && ours.some((s) => over.includes(s))) [sail, port, landing] = [d, p, q];
      }
    }
    if (from < 0) continue;
    if (near >= TOUCHING) {
      // A coast on a closed sea may be nearest and yet lead nowhere.
      if (sail <= near * BY_SEA + BY_SEA_SPARE) [from, to] = [port, landing];
      apart.push({ a, b, from, to });
      continue;
    }
    const [low, high, p, q] = a < b ? [a, b, from, to] : [b, a, to, from];
    const dx = wrapLon(cellLon(q) - cellLon(p));
    const dy = cellLat(q) - cellLat(p);
    const length = Math.hypot(dx, dy) || 1;
    touching.push({ a: low, b: high, lon: wrapLon(cellLon(p) + dx / 2), lat: cellLat(p) + dy / 2, dx: dx / length, dy: dy / length, minPx: 0 });
  }
  return { apart, touching };
}

/** Where a standing off fleet (or host) waits: off the enemy's coast, facing it. */
export function fleetAt(way: Way): { lon: number; lat: number; dx: number; dy: number; wet: boolean } {
  const last = way.length / 3 - 1;
  let at = last;
  for (let i = last; i >= 0; i--) {
    if (way[i * 3 + 2]) {
      at = i;
      break;
    }
  }
  const wet = way[at * 3 + 2] === 1;
  // A little further out than the last water before the shore.
  if (wet && at > 0 && way[(at - 1) * 3 + 2]) at--;
  const behind = Math.max(0, at - 2);
  const dx = way[last * 3] - way[behind * 3];
  const dy = way[last * 3 + 1] - way[behind * 3 + 1];
  const length = Math.hypot(dx, dy) || 1;
  return { lon: wrapLon(way[at * 3]), lat: way[at * 3 + 1], dx: dx / length, dy: dy / length, wet };
}

// ---------------------------------------------------------------- what it is called

type Told = Pick<WorldSnapshot, 'polities' | 'cities' | 'warLog'>;

function stateName(world: Told, id: number, war?: number): string {
  const known = world.polities.find((p) => p.id === id);
  if (known) return known.name;
  // A state that did not outlive its war is still in the war's record.
  const log = world.warLog?.find((w) => w.id === war && w.sides.includes(id)) ?? world.warLog?.find((w) => w.sides.includes(id));
  return log ? log.names[log.sides.indexOf(id)] : 'a lost state';
}

/** The town of a cell, or the nearest one within reach. */
function townNear(world: Told, cell: number, reachKm: number): { name: string; here: boolean } | null {
  let best: WorldSnapshot['cities'][number] | null = null;
  let near = reachKm;
  for (const city of world.cities) {
    const km = city.cell === cell ? 0 : distanceKm(city.cell, cell);
    if (km < near || (km === near && city.population > (best?.population ?? 0))) {
      best = city;
      near = km;
    }
  }
  return best ? { name: best.name, here: best.cell === cell } : null;
}

/** Who is fighting where, for the pointer resting on a mark. */
export function battleWords(world: Told, mark: Pick<BattleMark, 'battle' | 'where' | 'held' | 'cell'>): string {
  const { battle, where, held } = mark;
  const attacker = stateName(world, battle.winner, battle.war);
  const defender = stateName(world, battle.loser, battle.war);
  const town = townNear(world, mark.cell, where === 'town' ? 150 : 300) ?? townNear(world, battle.cell, 300);
  if (where === 'sea') {
    const off = town ? ` off ${town.name}` : '';
    return held ? `${defender} drove off the fleet of ${attacker}${off}` : `${attacker} beat the fleet of ${defender} at sea${off}`;
  }
  if (where === 'field') {
    const near = town ? ` near ${town.name}` : '';
    return held ? `${defender} drove off ${attacker} in the open${near}` : `${attacker} beat ${defender} in the open${near}`;
  }
  const at = town?.here ? town.name : null;
  if (held) return `${defender} drove off ${attacker}${at ? ` at ${at}` : town ? ` near ${town.name}` : ''}`;
  return `${attacker} attacks ${at ?? `${defender}${town ? ` near ${town.name}` : ''}`}`;
}

export function standoffWords(world: Told, standoff: Pick<Standoff, 'a' | 'b'>, wet: boolean): string {
  const a = stateName(world, standoff.a);
  const b = stateName(world, standoff.b);
  return wet ? `${a} is at war with ${b}: its fleet stands off their coast` : `${a} is at war with ${b}`;
}

// ---------------------------------------------------------------- what is drawn

/** What fighting looks like in a year of real history (or the year a wild world most resembles). */
export function armsLike(year: number): Arms {
  return year < -1200 ? 'bronze' : year < 1450 ? 'iron' : year < 1800 ? 'powder' : year < 1915 ? 'rifle' : year < 2045 ? 'motor' : 'drone';
}

/** The little pictures of the war atlas, in the order they are drawn into it (see warArt.ts). */
export const SPRITES = ['spearman', 'standard', 'rider', 'musketeer', 'cannon', 'rifleman', 'fieldgun', 'tank', 'plane', 'drone', 'hovertank', 'ship', 'swords', 'flag', 'shield', 'walker', 'cart'] as const;
export type Sprite = (typeof SPRITES)[number];

interface Host {
  /** Carries the colours. */
  lead: Sprite;
  troops: Sprite[];
  /** What flies over, if anything. */
  sky: Sprite | null;
  guns: boolean;
}

const HOSTS: Record<Arms, Host> = {
  bronze: { lead: 'standard', troops: ['spearman', 'spearman'], sky: null, guns: false },
  iron: { lead: 'standard', troops: ['rider', 'spearman', 'spearman'], sky: null, guns: false },
  powder: { lead: 'flag', troops: ['musketeer', 'musketeer', 'cannon'], sky: null, guns: true },
  rifle: { lead: 'flag', troops: ['rifleman', 'rifleman', 'fieldgun'], sky: null, guns: true },
  motor: { lead: 'tank', troops: ['rifleman', 'tank'], sky: 'plane', guns: true },
  drone: { lead: 'hovertank', troops: ['hovertank', 'rifleman'], sky: 'drone', guns: true },
};

export const hostFor = (arms: Arms): Host => HOSTS[arms];

/** Kinds of quad, as the shader numbers them. `Arrow` and `Return` and `March` follow a way. */
export const Quad = { Arrow: 0, March: 1, Stand: 2, Mark: 3, Smoke: 4, Flash: 5, Fly: 6, Front: 7, Return: 8, Settle: 9 } as const;
/** The lines drawn along ways: an advance, one beaten back, a war with no front yet, a flight, and settlers going to new land. */
export const Ribbon = { Advance: 0, Beaten: 1, War: 2, Flight: 3, Settle: 4 } as const;
/** The marks of battle. */
export const MarkLook = { Town: 0, Held: 1, Field: 2, Sea: 3, FieldHeld: 4, SeaHeld: 5 } as const;
/** Floats per quad: place (4), kind, sprite, size, seed, colour (3), least zoom, offset (2), born, until. */
export const WAR_STRIDE = 16;

export const markLook = (where: Where, held: boolean): number => (where === 'town' ? (held ? MarkLook.Held : MarkLook.Town) : where === 'field' ? (held ? MarkLook.FieldHeld : MarkLook.Field) : held ? MarkLook.SeaHeld : MarkLook.Sea);

/** A state's colour, strong enough to be told apart on a small figure. */
export function armyColor(hue: number | undefined, deep = false): Rgb {
  if (hue === undefined) return [150, 140, 128];
  const yellowish = Math.max(0, 1 - Math.abs((((hue % 360) + 360) % 360) - 62) / 50);
  return hsl(hue, 0.74, (deep ? 0.28 : 0.5) - yellowish * 0.06);
}

/** The second of two armies whose colours could be mistaken for each other is drawn darker. */
function foeColor(first: number | undefined, second: number | undefined): Rgb {
  const alike = first !== undefined && second !== undefined && Math.abs(((((first - second) % 360) + 540) % 360) - 180) < 32;
  return armyColor(second, alike);
}

export interface WarQuads {
  data: Float32Array;
  /** Quads that lie under the names, then the battle marks, which lie over them. */
  under: number;
  count: number;
  /** The ways the quads follow, `WAY_SAMPLES` points of four numbers to a row (see `sampleWay`). */
  ways: Float32Array;
  rows: number;
}

/** Of a way too long to keep whole, the points that matter most to its shape. */
function bones(way: Way): number[] {
  const n = way.length / 3;
  if (n <= WAY_SAMPLES) return Array.from({ length: n }, (_, i) => i);
  const keep = new Set([0, n - 1]);
  for (let i = 1; i < n - 1; i++) if (way[i * 3 + 2] && onCanal(way[i * 3], way[i * 3 + 1])) keep.add(i);
  // Where an army takes ship or lands.
  for (let i = 1; i < n && keep.size < WAY_SAMPLES / 2; i++) if (way[i * 3 + 2] !== way[i * 3 - 1]) keep.add(i - 1).add(i);
  // Then, as often as there is room, whatever strays furthest from the line drawn so far.
  const stray = (a: number, b: number): { a: number; b: number; at: number; far: number } => {
    const narrow = Math.cos(way[a * 3 + 1] * RAD);
    const dx = (way[b * 3] - way[a * 3]) * narrow;
    const dy = way[b * 3 + 1] - way[a * 3 + 1];
    const length = Math.hypot(dx, dy) || 1e-9;
    const span = { a, b, at: -1, far: 0 };
    for (let i = a + 1; i < b; i++) {
      const px = (way[i * 3] - way[a * 3]) * narrow;
      const py = way[i * 3 + 1] - way[a * 3 + 1];
      const far = Math.abs(dy * px - dx * py) / length;
      if (far >= span.far) [span.at, span.far] = [i, far];
    }
    return span;
  };
  const ends = [...keep].sort((a, b) => a - b);
  const spans = ends.slice(1).map((b, i) => stray(ends[i], b));
  while (keep.size < WAY_SAMPLES) {
    let worst = 0;
    for (let i = 1; i < spans.length; i++) if (spans[i].far > spans[worst].far) worst = i;
    const { a, b, at } = spans[worst];
    if (at < 0) break;
    keep.add(at);
    spans.splice(worst, 1, stray(a, at), stray(at, b));
  }
  return [...keep].sort((a, b) => a - b);
}

interface Sampled {
  /** `WAY_SAMPLES` points of three numbers (degrees east of the end, latitude, wet) and how far along each is, 0 to 1. */
  points: Float32Array;
  length: number;
}

const samples = new WeakMap<Way, Sampled>();

/** A way cut into the shader's number of points, closer together where it bends. */
function cut(way: Way): Sampled {
  let done = samples.get(way);
  if (done) return done;
  const keys = bones(way);
  const reach = keys.slice(1).map((b, i) => Math.hypot((way[b * 3] - way[keys[i] * 3]) * Math.cos(way[b * 3 + 1] * RAD), way[b * 3 + 1] - way[keys[i] * 3 + 1]));
  const length = reach.reduce((sum, d) => sum + d, 0);
  // The points to spare go to the longest stretches.
  const pieces = reach.map(() => 1);
  for (let spare = WAY_SAMPLES - keys.length; spare > 0; spare--) {
    let longest = 0;
    for (let i = 1; i < reach.length; i++) if (reach[i] / pieces[i] > reach[longest] / pieces[longest]) longest = i;
    pieces[longest]++;
  }
  const points = new Float32Array(WAY_SAMPLES * 4);
  const endLon = way[way.length - 3];
  let o = 0;
  let along = 0;
  const push = (a: number, b: number, t: number, at: number): void => {
    points[o++] = way[a * 3] + (way[b * 3] - way[a * 3]) * t - endLon;
    points[o++] = way[a * 3 + 1] + (way[b * 3 + 1] - way[a * 3 + 1]) * t;
    points[o++] = way[(t < 0.5 ? a : b) * 3 + 2];
    points[o++] = length > 0 ? at / length : 0;
  };
  for (let i = 0; i < reach.length; i++) {
    for (let k = 0; k < pieces[i]; k++) push(keys[i], keys[i + 1], k / pieces[i], along + (reach[i] * k) / pieces[i]);
    along += reach[i];
  }
  const last = way.length / 3 - 1;
  while (o < points.length) push(last, last, 0, length);
  samples.set(way, (done = { points, length }));
  return done;
}

/**
 * A way made ready for the shader, with its end and its length in degrees. Each point is four
 * numbers: degrees east of the end, latitude, 1 over water, and how far along it is (0 to 1). The
 * first and last are always 0 and 1, so their fourth numbers say other things: how far back from the
 * end must be shown however long the way is (the fight passed `through`), and the `room` it has.
 */
export function sampleWay(way: Way, into: number[], through: { lon: number; lat: number } | null = null, room = Infinity): { lon: number; lat: number; length: number } {
  const { points, length } = cut(way);
  let reach = 0;
  if (through) {
    let near = Infinity;
    for (let i = 0; i < WAY_SAMPLES; i++) {
      const d = Math.hypot(wrapLon(points[i * 4] + way[way.length - 3] - through.lon), points[i * 4 + 1] - through.lat);
      if (d < near) [near, reach] = [d, length * (1 - points[i * 4 + 3])];
    }
  }
  const from = into.length;
  for (let i = 0; i < points.length; i++) into.push(points[i]);
  into[from + 3] = reach;
  into[from + points.length - 1] = Math.min(room, 1000);
  return { lon: wrapLon(way[way.length - 3]), lat: way[way.length - 2], length: Math.max(0.01, length) };
}

/** Drab linen: the colour of people who are nobody's army. */
const CIVIL: Rgb = [201, 178, 138];
const WAR_RED: Rgb = [214, 60, 44];
/** Those who go to settle new land, if no state sent them. */
const SETTLERS: Rgb = [236, 206, 140];

export function warQuads(marks: readonly BattleMark[], fronts: readonly FrontStation[], world: Pick<WorldSnapshot, 'polities'>, arms: Arms, wars: readonly Standoff[] = [], streams: readonly Stream[] = [], still = false): WarQuads {
  // Armies wear the colour their state has on the map.
  const hues = new Map(world.polities.map((p) => [p.id, mapColours.hue('political', p)]));
  // Layers from the ground up.
  const ground: number[] = [];
  const troops: number[] = [];
  const air: number[] = [];
  const over: number[] = [];
  const ways: number[] = [];
  let rows = 0;
  const quad = (into: number[], place: number[], kind: number, sprite: Sprite | number | null, size: number, seed: number, color: Rgb, minPx: number, along: number, across: number, born: number, until: number): void => {
    const picture = typeof sprite === 'number' ? sprite : sprite ? SPRITES.indexOf(sprite) : 0;
    into.push(place[0], place[1], place[2], place[3], kind, picture, size, seed, color[0] / 255, color[1] / 255, color[2] / 255, minPx, along, across, born, Math.min(until, 1e9));
  };
  /** A way to draw along: the place its quads are given. */
  const follow = (way: Way, through: BattleMark['through'] = null, room = Infinity): number[] => {
    const end = sampleWay(way, ways, through, room);
    return [end.lon, end.lat, rows++, end.length];
  };
  const ribbon = (place: number[], look: number, width: number, seed: number, color: Rgb, minPx: number, born: number, until: number): void => {
    for (let i = 0; i < RIBBON_PIECES; i++) quad(ground, place, Quad.Arrow, look, width, seed, color, minPx, i, 0, born, until);
    if (look === Ribbon.Advance || look === Ribbon.Beaten) quad(ground, place, Quad.Arrow, look, width, seed, color, minPx, -1, 0, born, until);
  };

  for (const f of thinFronts(fronts, marks)) {
    const host = HOSTS[arms];
    // The shader reads a direction as the way from the second point to the first.
    const place = [f.lon, f.lat, -f.dx * 0.3, -f.dy * 0.3];
    const seed = roll(mix(f.a, f.b, Math.round(f.lon * 8), Math.round(f.lat * 8)), 1);
    const born = -1e4;
    quad(ground, place, Quad.Front, null, 24, seed, WAR_RED, f.minPx, 0, 0, born, 1e9);
    for (const [color, side] of [
      [armyColor(hues.get(f.a)), -1],
      [foeColor(hues.get(f.a), hues.get(f.b)), 1],
    ] as const) {
      quad(troops, place, Quad.Stand, host.troops[0], 24, (seed + side * 0.17 + 1) % 1, color, f.minPx, side * 19, 8, born, 1e9);
      quad(troops, place, Quad.Stand, host.lead, 27, (seed + side * 0.31 + 1) % 1, color, f.minPx, side * 22, -9, born, 1e9);
    }
  }

  for (const war of wars) {
    if (!war.way) continue;
    const host = HOSTS[arms];
    const seed = roll(mix(war.a, war.b), 3);
    const born = -1e4;
    ribbon(follow(war.way), Ribbon.War, 7, seed, WAR_RED, 0, born, 1e9);
    const a = armyColor(hues.get(war.a));
    const b = foeColor(hues.get(war.a), hues.get(war.b));
    const off = fleetAt(war.way);
    const facing = [-off.dx * 0.3, -off.dy * 0.3];
    const end = [wrapLon(war.way[war.way.length - 3]), war.way[war.way.length - 2], facing[0], facing[1]];
    if (off.wet) {
      // The fleet of the one who began it stands off the enemy's coast.
      const place = [off.lon, off.lat, facing[0], facing[1]];
      quad(troops, place, Quad.Stand, 'ship', 28, seed, a, 0, -6, 0, born, 1e9);
      quad(troops, place, Quad.Stand, 'ship', 24, (seed + 0.3) % 1, a, 0, -13, 17, born, 1e9);
      quad(troops, place, Quad.Stand, 'ship', 24, (seed + 0.6) % 1, a, 0, -13, -17, born, 1e9);
    } else {
      // No water between: each side musters on its own border.
      const along = [-(war.way[3] - war.way[0]), -(war.way[4] - war.way[1])];
      const scale = 0.3 / (Math.hypot(along[0], along[1]) || 1);
      const start = [wrapLon(war.way[0]), war.way[1], along[0] * scale, along[1] * scale];
      quad(troops, start, Quad.Stand, host.lead, 27, seed, a, 0, -6, -8, born, 1e9);
      quad(troops, start, Quad.Stand, host.troops[0], 24, (seed + 0.3) % 1, a, 0, -8, 10, born, 1e9);
    }
    // The enemy keeps watch on their own side.
    quad(troops, end, Quad.Stand, host.lead, 25, (seed + 0.45) % 1, b, 0, 5, -6, born, 1e9);
    quad(troops, end, Quad.Stand, host.troops[0], 23, (seed + 0.8) % 1, b, 0, 7, 12, born, 1e9);
  }

  for (const s of streams) {
    if (!s.way) continue;
    const place = follow(s.way);
    const seed = roll(mix(s.from, s.to), 4);
    const color = s.polity ? armyColor(hues.get(s.polity)) : SETTLERS;
    ribbon(place, Ribbon.Settle, s.great ? 6 : 5, seed, color, 0, s.born, s.until);
    // Where nothing is to move, the row of beads says enough.
    for (let i = 0; !still && i < (s.great ? 4 : 3); i++) quad(troops, place, Quad.Settle, i === 1 ? 'cart' : 'walker', i === 1 ? 20 : 18, seed, color, 0, i, (i % 2 === 0 ? 1 : -1) * 2, s.born, s.until);
  }

  /** Armies already drawn from a place to the spot where they fight. */
  const marched = new Set<string>();
  const latestFirst = marks.slice().sort((a, b) => Number(a.covered) - Number(b.covered));
  for (const m of latestFirst) {
    // A battle is drawn as the town below would show it; a front goes by the age.
    const host = HOSTS[m.battle.arms ?? arms];
    const winner = armyColor(hues.get(m.battle.winner));
    const loser = foeColor(hues.get(m.battle.winner), hues.get(m.battle.loser));
    const seed = roll(mix(m.battle.cell, m.battle.from, Math.round(m.battle.year * 10)), 2);
    const { born, until, minPx, arrowPx, fullPx, scale } = m;
    // Which way the army came in, for what stands and flies there.
    const back = m.way ? arrival(m.way) : [wrapLon(m.fromLon - m.lon) * 0.3, (m.fromLat - m.lat) * 0.3];
    const place = [m.lon, m.lat, back[0], back[1]];
    // Of the fights at one spot, only the latest has its soldiers standing there, and an earlier
    // one from the same side of it has nothing more to add.
    const gone = `${m.cell}:${m.battle.from}`;
    if (m.covered && marched.has(gone)) continue;
    marched.add(gone);
    if (m.way) {
      const route = follow(m.way, m.through, m.room);
      ribbon(route, m.held ? Ribbon.Beaten : Ribbon.Advance, 7 * scale, seed, winner, arrowPx, born, until);
      const men = m.battle.men;
      const column: Sprite[] = men === undefined ? [host.lead, ...host.troops] : Array.from({ length: columnLength(men) }, (_, i) => (i === 0 ? host.lead : host.troops[(i - 1) % host.troops.length]));
      column.forEach((sprite, i) => {
        // One behind the other, a little to each side of the way; a great host marches wider.
        const across = (i % 2 === 0 ? 1 : -1) * (column.length > 5 ? 6.5 : 4) * scale;
        // The leader shows with the arrow; the rest as there is room, a long column on a short way last.
        const from = i === 0 ? arrowPx : i < ALWAYS_MARCH ? fullPx : Math.max(fullPx, Math.min(WHOLE_COLUMN, (i * FIGURE_ROOM) / route[3]));
        quad(troops, route, m.held ? Quad.Return : Quad.March, sprite, (i === 0 ? 30 : 26) * scale, seed, winner, from, i, across, born, until);
      });
    }
    if (m.flight) {
      const route = follow(m.flight.way);
      ribbon(route, Ribbon.Flight, 6, seed, CIVIL, fullPx, born, until);
      const walkers = 2 + Math.round(4 * Math.min(1, Math.max(0, (Math.log10(Math.max(1, m.flight.people)) - 3) / 3)));
      for (let i = 0; i < walkers; i++) quad(troops, route, Quad.Return, i === 2 ? 'cart' : 'walker', i === 2 ? 23 : 21, seed, CIVIL, fullPx, i, (i % 2 === 0 ? 1 : -1) * 3, born, until);
    }
    if (m.covered) continue;
    const afloat = m.where === 'sea';
    const rank: Sprite = afloat ? 'ship' : host.troops[host.troops.length - 1];
    const front: Sprite = afloat ? 'ship' : host.troops[0];
    // The clash itself: attackers on one side, defenders on the other. Beaten off, only they are left.
    if (!m.held) quad(troops, place, Quad.Stand, rank, 24 * scale, (seed + 0.1) % 1, winner, fullPx, -15, 2, born, until);
    quad(troops, place, Quad.Stand, rank, 24, (seed + 0.4) % 1, loser, fullPx, 23, 4, born, until);
    quad(troops, place, Quad.Stand, front, 26, (seed + 0.7) % 1, loser, fullPx, 12, -5, born, until);
    // Smoke rises on both sides of the mark.
    const smoke = m.held || m.where !== 'town' ? 2 : 6;
    for (let i = 0; i < smoke; i++) quad(air, place, Quad.Smoke, null, 20, (seed + i * 0.17) % 1, [70, 62, 58], i < 2 ? arrowPx : fullPx, i % 2 === 0 ? -16 : 17, 0, born, until);
    if (!m.held) for (let i = 0; i < (host.guns ? 3 : 1); i++) quad(air, place, Quad.Flash, null, host.guns ? 7 : 5, (seed + i * 0.37) % 1, host.guns ? [255, 214, 110] : [255, 250, 225], i === 0 ? arrowPx : fullPx, 0, 0, born, until);
    if (host.sky && m.way && !m.sea && !m.held) quad(air, place, Quad.Fly, host.sky, 28, (seed + 0.55) % 1, winner, fullPx, 0, -9, born, until);
    // The mark's rim is the colour of whoever had the best of it there.
    quad(over, place, Quad.Mark, markLook(m.where, m.held), MARK_RADIUS * 2 * scale, seed, m.held ? loser : winner, minPx, 0, 0, born, until);
  }

  const under = (ground.length + troops.length + air.length) / WAR_STRIDE;
  const data = new Float32Array(under * WAR_STRIDE + over.length);
  let o = 0;
  for (const layer of [ground, troops, air, over]) {
    for (let i = 0; i < layer.length; i++) data[o + i] = layer[i];
    o += layer.length;
  }
  return { data, under, count: under + over.length / WAR_STRIDE, ways: Float32Array.from(ways), rows };
}

/** The way back from a way's end, a short stretch of it, in degrees. */
function arrival(way: Way): [number, number] {
  const last = way.length / 3 - 1;
  const behind = Math.max(0, last - 3);
  return [way[behind * 3] - way[last * 3], way[behind * 3 + 1] - way[last * 3 + 1]];
}

// ---------------------------------------------------------------- clicking

/** The battle mark under a point of the screen, or null. */
export function markAt(camera: Camera, marks: readonly BattleMark[], x: number, y: number, now: number): BattleMark | null {
  const px = camera.px;
  if (warAlpha(px) < 0.5) return null;
  const size = warSize(px);
  let found: BattleMark | null = null;
  let best = Infinity;
  for (const mark of marks) {
    if (mark.covered || px < mark.minPx * 0.93 || now >= mark.until - 0.5) continue;
    const at = camera.locate(mark.lon, mark.lat);
    if (at.facing <= 0.08) continue;
    const d = Math.hypot(at.x - x, at.y - MARK_LIFT * size - y);
    if (d <= MARK_RADIUS * size * mark.scale + 4 && d < best) {
      best = d;
      found = mark;
    }
  }
  return found;
}

/** The war with no front whose fleet or host is under a point of the screen, or null. */
export function standoffAt(camera: Camera, wars: readonly Standoff[], x: number, y: number): { war: Standoff; wet: boolean } | null {
  if (warAlpha(camera.px) < 0.5) return null;
  const size = warSize(camera.px);
  for (const war of wars) {
    if (!war.way) continue;
    const off = fleetAt(war.way);
    const at = camera.locate(off.lon, off.lat);
    if (at.facing > 0.08 && Math.hypot(at.x - x, at.y - y) <= 24 * size) return { war, wet: off.wet };
  }
  return null;
}
