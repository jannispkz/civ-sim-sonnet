/**
 * War as the map draws it: which battles are on show, where armies march, where troops stand facing
 * each other along a border, and the quads the war shader draws. Everything here reads the world
 * and changes nothing, and needs no browser, so it can be tested under Bun.
 */
import { WIDTH, cellIndex, cellLat, cellLon, cellX, cellY } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import { battlesNow, type Arms } from '../shared/war.ts';
import type { Battle, WorldSnapshot } from '../shared/world.ts';
import { wrapLon, type Camera } from './camera.ts';
import { hsl, type Rgb } from './layers.ts';

const RAD = Math.PI / 180;

// ---------------------------------------------------------------- sizes, shared with the shader

/** The map's war art is gone by here, where the houses have taken over (camera pixels per degree). */
export const WAR_FADE_FROM = 1800;
export const WAR_FADE_TO = 3600;
/** The battle mark floats this far above its town, so that the town itself can still be clicked. In screen pixels at size 1. */
export const MARK_LIFT = 33;
/** Radius of the battle mark in screen pixels at size 1. */
export const MARK_RADIUS = 12;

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

// ---------------------------------------------------------------- battles on the map

export interface BattleMark extends ShownBattle {
  /** Where it is fought, and where the army set out from. */
  lon: number;
  lat: number;
  fromLon: number;
  fromLat: number;
  /** The army comes over water. */
  sea: boolean;
  /** The zoom from which it shows, so that a crowded front does not pile up from afar. */
  minPx: number;
}

export interface Ground {
  /** Where the town of a cell stands (or would). */
  spot(cell: number): { lon: number; lat: number };
  onLand(lon: number, lat: number): boolean;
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

export function battleMarks(shown: readonly ShownBattle[], ground: Ground): BattleMark[] {
  const marks = shown.map((entry): BattleMark => {
    const { battle } = entry;
    const to = ground.spot(battle.cell);
    // A province taken from itself, or from a neighbour with the same town, still needs a way in.
    const from = battle.from === battle.cell ? { lon: to.lon - 0.5, lat: to.lat } : ground.spot(battle.from);
    const across = wrapLon(from.lon - to.lon);
    let water = 0;
    for (const t of [0.3, 0.5, 0.7]) if (!ground.onLand(wrapLon(to.lon + across * t), to.lat + (from.lat - to.lat) * t)) water++;
    return { ...entry, lon: to.lon, lat: to.lat, fromLon: wrapLon(to.lon + across), fromLat: from.lat, sea: water >= 2, minPx: LAST_TIER };
  });
  // Newest first, then bloodiest: from far off a stretch of front is stood for by one of its fights.
  const order = marks.slice().sort((a, b) => b.battle.year - a.battle.year || b.battle.dead - a.battle.dead || a.battle.cell - b.battle.cell);
  const taken: { lon: number; lat: number }[][] = TIERS.map(() => []);
  for (const mark of order) {
    for (let t = 0; t < TIERS.length; t++) {
      const [size, px] = TIERS[t];
      const crowded = taken[t].some((o) => Math.hypot(wrapLon(o.lon - mark.lon) * Math.cos(mark.lat * RAD), o.lat - mark.lat) < size);
      if (crowded) continue;
      mark.minPx = px;
      for (let finer = t; finer < TIERS.length; finer++) taken[finer].push(mark);
      break;
    }
  }
  return marks;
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

/** Where troops gather: spread along each shared border of the wars in `quiet`. */
export function frontStations(owner: Uint16Array, land: ArrayLike<number>, quiet: ReadonlySet<number>): FrontStation[] {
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
  const apart = (p: Edge, q: Edge): number => Math.hypot(wrapLon(p.lon - q.lon) * Math.cos(p.lat * RAD), p.lat - q.lat);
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
    let pick = edges.reduce((best, e) => (apart(e, centre) < apart(best, centre) ? e : best), mid);
    const nearest = edges.map(() => Infinity);
    let room = Infinity;
    for (let k = 0; k < most; k++) {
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
      room = nearest[far];
      if (room < STATION_APART) break;
      pick = edges[far];
    }
  }
  return stations;
}

// ---------------------------------------------------------------- what is drawn

/** What fighting looks like in a year of real history (or the year a wild world most resembles). */
export function armsLike(year: number): Arms {
  return year < -1200 ? 'bronze' : year < 1450 ? 'iron' : year < 1800 ? 'powder' : year < 1915 ? 'rifle' : year < 2045 ? 'motor' : 'drone';
}

/** The little pictures of the war atlas, in the order they are drawn into it (see warArt.ts). */
export const SPRITES = ['spearman', 'standard', 'rider', 'musketeer', 'cannon', 'rifleman', 'fieldgun', 'tank', 'plane', 'drone', 'hovertank', 'ship', 'swords', 'flag'] as const;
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

/** Kinds of quad, as the shader numbers them. */
export const Quad = { Arrow: 0, March: 1, Stand: 2, Mark: 3, Smoke: 4, Flash: 5, Fly: 6, Front: 7 } as const;
/** Floats per quad: place (4), kind, sprite, size, seed, colour (3), least zoom, offset (2), born, until. */
export const WAR_STRIDE = 16;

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
}

export function warQuads(marks: readonly BattleMark[], fronts: readonly FrontStation[], world: Pick<WorldSnapshot, 'polities'>, arms: Arms): WarQuads {
  const hues = new Map(world.polities.map((p) => [p.id, p.hue]));
  // Layers from the ground up.
  const ground: number[] = [];
  const troops: number[] = [];
  const air: number[] = [];
  const over: number[] = [];
  const quad = (into: number[], place: number[], kind: number, sprite: Sprite | null, size: number, seed: number, color: Rgb, minPx: number, along: number, across: number, born: number, until: number): void => {
    into.push(place[0], place[1], place[2], place[3], kind, sprite ? SPRITES.indexOf(sprite) : 0, size, seed, color[0] / 255, color[1] / 255, color[2] / 255, minPx, along, across, born, Math.min(until, 1e9));
  };

  for (const f of fronts) {
    const host = HOSTS[arms];
    // The shader reads a direction as the way from the second point to the first.
    const place = [f.lon, f.lat, -f.dx * 0.3, -f.dy * 0.3];
    const seed = roll(mix(f.a, f.b, Math.round(f.lon * 8), Math.round(f.lat * 8)), 1);
    const born = -1e4;
    quad(ground, place, Quad.Front, null, 24, seed, [214, 60, 44], f.minPx, 0, 0, born, 1e9);
    for (const [color, side] of [
      [armyColor(hues.get(f.a)), -1],
      [foeColor(hues.get(f.a), hues.get(f.b)), 1],
    ] as const) {
      quad(troops, place, Quad.Stand, host.troops[0], 24, (seed + side * 0.17 + 1) % 1, color, f.minPx, side * 19, 8, born, 1e9);
      quad(troops, place, Quad.Stand, host.lead, 27, (seed + side * 0.31 + 1) % 1, color, f.minPx, side * 22, -9, born, 1e9);
    }
  }

  for (const m of marks) {
    // A battle is drawn as the town below would show it; a front goes by the age.
    const host = HOSTS[m.battle.arms ?? arms];
    const place = [m.lon, m.lat, wrapLon(m.fromLon - m.lon), m.fromLat - m.lat];
    const winner = armyColor(hues.get(m.battle.winner));
    const loser = foeColor(hues.get(m.battle.winner), hues.get(m.battle.loser));
    const seed = roll(mix(m.battle.cell, m.battle.from, Math.round(m.battle.year * 10)), 2);
    const { born, until, minPx } = m;
    quad(ground, place, Quad.Arrow, null, 7, seed, winner, minPx, 0, 0, born, until);
    const column: Sprite[] = m.sea ? ['ship', 'ship', 'ship'] : [host.lead, ...host.troops];
    column.forEach((sprite, i) => {
      // One behind the other, a little to each side of the way.
      const across = (i % 2 === 0 ? 1 : -1) * 4;
      quad(troops, place, Quad.March, sprite, sprite === 'ship' ? 27 : i === 0 ? 30 : 26, (seed + 1 - i / column.length) % 1, winner, minPx, 0, across, born, until);
    });
    // The clash in the town itself: attackers on one side, defenders on the other.
    quad(troops, place, Quad.Stand, host.troops[host.troops.length - 1], 24, (seed + 0.1) % 1, winner, minPx, -15, 2, born, until);
    quad(troops, place, Quad.Stand, host.troops[host.troops.length - 1], 24, (seed + 0.4) % 1, loser, minPx, 23, 4, born, until);
    quad(troops, place, Quad.Stand, host.troops[0], 26, (seed + 0.7) % 1, loser, minPx, 12, -5, born, until);
    // Smoke rises on both sides of the mark.
    for (let i = 0; i < 6; i++) quad(air, place, Quad.Smoke, null, 20, (seed + i * 0.17) % 1, [70, 62, 58], minPx, i % 2 === 0 ? -16 : 17, 0, born, until);
    for (let i = 0; i < (host.guns ? 3 : 1); i++) quad(air, place, Quad.Flash, null, host.guns ? 7 : 5, (seed + i * 0.37) % 1, host.guns ? [255, 214, 110] : [255, 250, 225], minPx, 0, 0, born, until);
    if (host.sky && !m.sea) quad(air, place, Quad.Fly, host.sky, 28, (seed + 0.55) % 1, winner, minPx, 0, -9, born, until);
    quad(over, place, Quad.Mark, 'swords', MARK_RADIUS * 2, seed, winner, minPx, 0, 0, born, until);
  }

  const under = (ground.length + troops.length + air.length) / WAR_STRIDE;
  const data = new Float32Array(under * WAR_STRIDE + over.length);
  let o = 0;
  for (const layer of [ground, troops, air, over]) {
    data.set(layer, o);
    o += layer.length;
  }
  return { data, under, count: under + over.length / WAR_STRIDE };
}

// ---------------------------------------------------------------- clicking

/** The battle mark under a point of the screen, or null. */
export function markAt(camera: Camera, marks: readonly BattleMark[], x: number, y: number, now: number): BattleMark | null {
  const px = camera.px;
  if (warAlpha(px) < 0.5) return null;
  const size = warSize(px);
  let found: BattleMark | null = null;
  let best = MARK_RADIUS * size + 4;
  for (const mark of marks) {
    if (px < mark.minPx * 0.93 || now >= mark.until - 0.5) continue;
    const at = camera.locate(mark.lon, mark.lat);
    if (at.facing <= 0.08) continue;
    const d = Math.hypot(at.x - x, at.y - MARK_LIFT * size - y);
    if (d <= best) {
      best = d;
      found = mark;
    }
  }
  return found;
}
