/**
 * The open country between towns, seen close up: the map's own ground and patchwork of fields, with
 * the street's trees and crops standing on them, and the map's seas, lakes and rivers. It is painted in
 * pieces fixed to the Earth, so it is the same wherever the view comes from.
 */
import type { Camera } from '../atlas/camera.ts';
import { wrapLon } from '../atlas/camera.ts';
import { landAt, plots, snowOver } from '../atlas/ground.ts';
import { Biome, type Earth } from '../shared/earth.ts';
import { ART_PER_DEGREE, type Geography, geographyOf, squash, toTown } from '../shared/geography.ts';
import { cellAt } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import type { Route, WorldSnapshot } from '../shared/world.ts';
import { paintProp } from './art.ts';
import type { Ground, Prop, Weather } from './place.ts';
import { halo } from './lights.ts';
import { houses } from './renderer.ts';
import { blend } from './style.ts';
import { canvas, frozenOver, ICE, rgb, WATER } from './terrain.ts';

/** Degrees of latitude one piece covers. */
const SIDE = 0.0625;
const ROWS = Math.round(180 / SIDE);
/** The most pixels of pieces kept: about a hundred megabytes. */
const KEPT = 26_000_000;
const FADE = 220;
/** Room round a piece of outskirts, for roofs and lanes that reach over its edges. */
const OVER = 90;

interface Piece {
  image: HTMLCanvasElement;
  /** The season and the state of woods and fields it was painted from. */
  look: string;
  born: number;
}

/** A town standing in the country, and how far its houses reach beyond its streets. */
export interface Sprawl {
  id: number;
  lon: number;
  lat: number;
  /** Degrees of latitude the map shows built up round it; nothing for a ruin or a camp. */
  reach: number;
  /** The map's own seed for the ragged outline of the town. */
  seed: number;
  ground: Ground;
  weather: Weather;
}

/** One piece's worth of the houses round the towns. */
interface Outskirts {
  image: HTMLCanvasElement;
  look: string;
  born: number;
  /** Windows alight after dark, in art pixels from the piece's top left corner. */
  lamps: number[];
}

/** The space between houses beyond a town's streets, in art pixels, and how often a lane runs. */
const PLOT_WIDE = 58;
const PLOT_HIGH = 46;
/** Pixels of ground a town's own props keep to themselves. */
const CLEAR = 28;

const taken = new WeakMap<Ground, Set<number>>();

/** The squares of a town's own ground that already have something on them. */
function occupied(ground: Ground): Set<number> {
  let set = taken.get(ground);
  if (!set) {
    set = new Set();
    for (const prop of ground.props) {
      // A tree or a rock stands in a back garden as well as in open country.
      if (prop.kind === 'tree' || prop.kind === 'rock') continue;
      const at = ground.project(prop.u, prop.v);
      const i = Math.round(at.x / CLEAR), j = Math.round(at.y / CLEAR);
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) set.add((i + a) * 4096 + j + b);
    }
    taken.set(ground, set);
  }
  return set;
}

interface Tile {
  id: number;
  row: number;
  col: number;
  cols: number;
  /** West and north edges, and the width, in degrees. */
  west: number;
  north: number;
  span: number;
}

/** Whether a point lies within a ring of lon, lat pairs. */
function inside(ring: number[], lon: number, lat: number): boolean {
  let within = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    if (ring[i + 1] > lat !== ring[j + 1] > lat && lon < ((ring[j] - ring[i]) * (lat - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) within = !within;
  }
  return within;
}

export const seasonAt = (month: number, lat: number) => ['Winter', 'Spring', 'Summer', 'Autumn'][(Math.floor((month % 12) / 3) + Number(lat < 0) * 2) % 4];

export class Countryside {
  private readonly geography: Geography;
  private readonly pieces = new Map<string, Piece>();
  private readonly sprites = new Map<string, HTMLCanvasElement>();
  private readonly bounds: Float32Array[] = [];
  private readonly routeBounds = new WeakMap<Route, [number, number, number, number]>();
  /** Which parts of a leg of road lie on land, by its ends. */
  private readonly legs = new Map<string, [number, number][]>();
  private pixels = 0;
  private readonly outskirts = new Map<number, Outskirts>();
  /** The pieces of outskirts drawn this frame, and where. */
  private lit: { piece: Outskirts; x: number; y: number; z: number }[] = [];

  constructor(private readonly earth: Earth) {
    this.geography = geographyOf(earth);
    for (const ring of [...earth.coasts, ...earth.lakes]) {
      const box = new Float32Array([180, 90, -180, -90]);
      for (let i = 0; i < ring.length; i += 2) {
        box[0] = Math.min(box[0], ring[i]);
        box[1] = Math.min(box[1], ring[i + 1]);
        box[2] = Math.max(box[2], ring[i]);
        box[3] = Math.max(box[3], ring[i + 1]);
      }
      this.bounds.push(box);
    }
  }

  /**
   * Draws the country in view. `c` draws in device pixels. New pieces are painted for at most
   * `budget` milliseconds; the rest follow in later frames, and until then the map shows through.
   * Returns whether the whole view is covered.
   */
  draw(c: CanvasRenderingContext2D, camera: Camera, world: WorldSnapshot, month: number, now: number, dpr: number, budget: number): boolean {
    const z = camera.px / ART_PER_DEGREE;
    const detail = z * dpr < 0.4 ? 0.25 : z * dpr < 1 ? 0.5 : 1;
    const wanted = this.tiles(camera, dpr).map((seen) => {
      const { tile } = seen;
      const middle = tile.north - SIDE / 2;
      const corner = cellAt(tile.west + tile.span / 2, middle);
      const look = `${seasonAt(month, middle)}:${world.cells.forest[corner] >> 5}:${world.cells.farmed[corner] >> 5}:${world.cells.urban[corner] >> 5}`;
      return { ...seen, look };
    });
    wanted.sort((a, b) => a.away - b.away);
    const started = performance.now();
    let covered = true;
    let painted = 0;
    c.imageSmoothingEnabled = true;
    for (const { tile, look, x0, y0, x1, y1 } of wanted) {
      const key = `${tile.id}:${detail}`;
      let piece = this.pieces.get(key);
      const other = piece ?? [1, 0.5, 0.25].map((d) => this.pieces.get(`${tile.id}:${d}`)).find(Boolean);
      if (piece?.look !== look && (painted === 0 || performance.now() - started < budget)) {
        painted++;
        if (piece) this.pixels -= piece.image.width * piece.image.height;
        // A piece that takes another's place does not fade: the old one was there a moment ago.
        piece = { image: this.paint(tile, detail, world, month), look, born: other ? -FADE : now };
        this.pixels += piece.image.width * piece.image.height;
      }
      const shown = piece ?? other;
      if (!shown) {
        covered = false;
        continue;
      }
      if (piece) {
        // Kept in the order last used.
        this.pieces.delete(key);
        this.pieces.set(key, piece);
      }
      const alpha = Math.min(1, (now - shown.born) / FADE);
      if (alpha < 1) covered = false;
      c.globalAlpha = Math.max(0, alpha);
      c.drawImage(shown.image, x0, y0, x1 - x0, y1 - y0);
    }
    c.globalAlpha = 1;
    for (const [key, piece] of this.pieces) {
      if (this.pixels <= KEPT || this.pieces.size <= wanted.length * 2) break;
      this.pixels -= piece.image.width * piece.image.height;
      this.pieces.delete(key);
    }
    return covered;
  }

  /** The pieces in view, with the device pixels each covers. */
  private tiles(camera: Camera, dpr: number): { tile: Tile; x0: number; y0: number; x1: number; y1: number; away: number }[] {
    const [west, north] = camera.toWorld(0, 0);
    const [, south] = camera.toWorld(0, camera.height);
    const across = camera.width / camera.scaleX;
    const first = Math.max(0, Math.floor((90 - north) / SIDE));
    const last = Math.min(ROWS - 1, Math.floor((90 - south) / SIDE));
    const seen: { tile: Tile; x0: number; y0: number; x1: number; y1: number; away: number }[] = [];
    for (let row = first; row <= last; row++) {
      const middle = 90 - (row + 0.5) * SIDE;
      const cols = Math.max(1, Math.round((360 * squash(middle)) / SIDE));
      const span = 360 / cols;
      const from = Math.floor((west + 180) / span);
      const count = Math.floor((west + 180 + across) / span) - from + 1;
      for (let k = 0; k < count; k++) {
        const col = (((from + k) % cols) + cols) % cols;
        const left = -180 + col * span;
        const tile: Tile = { id: row * 100000 + col, row, col, cols, west: left, north: 90 - row * SIDE, span };
        const x = camera.width / 2 + wrapLon(left - camera.lon) * camera.scaleX;
        const y = camera.height / 2 - (tile.north - camera.lat) * camera.scale;
        const x0 = Math.round(x * dpr), y0 = Math.round(y * dpr);
        const x1 = Math.round((x + span * camera.scaleX) * dpr), y1 = Math.round((y + SIDE * camera.scale) * dpr);
        const away = Math.hypot((x0 + x1) / 2 - (camera.width * dpr) / 2, (y0 + y1) / 2 - (camera.height * dpr) / 2);
        seen.push({ tile, x0, y0, x1, y1, away });
      }
    }
    return seen;
  }

  /**
   * Draws the houses that carry a town on as far as the map shows it built up: its own houses, on
   * ground its streets have not taken. Painted in pieces like the country, and laid over the towns'
   * ground but under what stands in them.
   */
  drawOutskirts(c: CanvasRenderingContext2D, camera: Camera, towns: readonly Sprawl[], now: number, dpr: number, budget: number): void {
    const z = camera.px / ART_PER_DEGREE;
    const detail = z * dpr < 0.4 ? 0.25 : z * dpr < 1 ? 0.5 : 1;
    const started = performance.now();
    let painted = 0;
    this.lit = [];
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.imageSmoothingEnabled = true;
    const seen = this.tiles(camera, dpr).sort((a, b) => a.away - b.away);
    // North first, so that a house overlaps the one behind it across the join of two pieces.
    const shown: { piece: Outskirts; x0: number; y0: number; x1: number; y1: number; wide: number }[] = [];
    for (const { tile, x0, y0, x1, y1 } of seen) {
      const middle = tile.north - SIDE / 2;
      const k = squash(middle);
      const near = towns.filter((t) => {
        const dx = wrapLon(t.lon - tile.west - tile.span / 2) * k, dy = t.lat - middle;
        return Math.abs(dx) < t.reach * 1.3 + SIDE && Math.abs(dy) < t.reach * 1.3 + SIDE;
      });
      if (!near.some((t) => t.reach > 0)) continue;
      const look = `${detail}:${near.map((t) => `${t.id}.${Math.round(t.reach * 100)}.${t.weather.season}`).sort().join()}`;
      let piece = this.outskirts.get(tile.id);
      if (piece?.look !== look && (painted === 0 || performance.now() - started < budget)) {
        painted++;
        piece = { ...this.settle(tile, detail, near), look, born: piece ? -FADE : now };
      }
      if (!piece) continue;
      this.outskirts.delete(tile.id);
      this.outskirts.set(tile.id, piece);
      shown.push({ piece, x0, y0, x1, y1, wide: tile.span * k * ART_PER_DEGREE });
    }
    for (const { piece, x0, y0, x1, y1, wide } of shown.sort((a, b) => a.y0 - b.y0)) {
      c.globalAlpha = Math.max(0, Math.min(1, (now - piece.born) / FADE));
      // Roofs reach a little above their own piece.
      const up = ((y1 - y0) * OVER) / (SIDE * ART_PER_DEGREE);
      const side = ((x1 - x0) * OVER) / wide;
      c.drawImage(piece.image, x0 - side, y0 - up, x1 - x0 + side * 2, y1 - y0 + up * 2);
      this.lit.push({ piece, x: x0, y: y0, z: (x1 - x0) / wide });
    }
    c.globalAlpha = 1;
    let pixels = 0;
    for (const piece of this.outskirts.values()) pixels += piece.image.width * piece.image.height;
    for (const [id, piece] of this.outskirts) {
      if (pixels <= KEPT / 2 || this.outskirts.size <= seen.length * 2) break;
      pixels -= piece.image.width * piece.image.height;
      this.outskirts.delete(id);
    }
  }

  /** Lights in the windows of the outskirts last drawn. */
  drawLamps(c: CanvasRenderingContext2D, minute: number, strength: number): void {
    c.setTransform(1, 0, 0, 1, 0, 0);
    // Out here too most are abed long before midnight.
    const share = minute < 720 ? (minute < 330 ? 0.2 : 0.5) : minute < 1260 ? 1 : minute < 1360 ? 0.55 : 0.2;
    const pool = halo('#ffa845');
    c.globalAlpha = strength;
    c.fillStyle = '#ffc46a';
    for (const { piece, x, y, z } of this.lit) {
      const size = Math.max(1, 2.6 * z), wide = 15 * z;
      for (let i = 0; i < piece.lamps.length; i += 3) {
        if (piece.lamps[i + 2] > share) continue;
        const px = x + piece.lamps[i] * z, py = y + piece.lamps[i + 1] * z;
        c.globalAlpha = strength * 0.45;
        c.drawImage(pool, px - wide, py - wide * 0.35, wide * 2, wide);
        c.globalAlpha = strength;
        c.fillRect(px, py, size, size * 1.3);
      }
    }
    c.globalAlpha = 1;
  }

  /** Paints one piece of outskirts, with room round it for what reaches over its edges. */
  private settle(tile: Tile, detail: number, towns: readonly Sprawl[]): { image: HTMLCanvasElement; lamps: number[] } {
    const middle = tile.north - SIDE / 2;
    const k = squash(middle) * ART_PER_DEGREE;
    const wide = tile.span * k;
    const high = SIDE * ART_PER_DEGREE;
    const image = canvas(Math.ceil((wide + OVER * 2) * detail), Math.ceil((high + OVER * 2) * detail));
    const c = image.getContext('2d')!;
    c.scale(image.width / (wide + OVER * 2), image.height / (high + OVER * 2));
    c.translate(OVER, OVER);
    const band = tile.row >> 6;
    const grid = squash(90 - (band + 0.5) * 64 * SIDE) * ART_PER_DEGREE;
    const rivers = this.geography.riversNear(tile.west + tile.span / 2, middle, SIDE * 2);
    const coastal = this.geography.shores(tile.west + tile.span / 2, middle, SIDE).length > 0 || !this.geography.onLand(tile.west + tile.span / 2, middle);
    const wet = (lon: number, lat: number): boolean => {
      if (coastal && !this.geography.onLand(lon, lat)) return true;
      // Where a town's own ground lies over the country, its shore is the one that is seen.
      for (const t of towns) {
        const { u, v } = toTown(t, lon, lat);
        if (Math.hypot(u, v) < t.ground.apron + 2 && t.ground.depth(u, v) > -0.6) return true;
      }
      return rivers.some((s) => {
        const ax = (s.ax - lon) * k, ay = (s.ay - lat) * ART_PER_DEGREE;
        const dx = (s.bx - s.ax) * k, dy = (s.by - s.ay) * ART_PER_DEGREE;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        return Math.hypot(ax + dx * t, ay + dy * t) < (1.8 + s.size * 1.15) * 8.5 + 26;
      });
    };
    /** Whether anything of a house or a lane `x` wide and `y` deep would stand in water. */
    const soaked = (lon: number, lat: number, x: number, y: number): boolean =>
      [[0, 0], [x, 0], [-x, 0], [0, y], [0, -y]].some(([dx, dy]) => wet(lon + dx / k, lat - dy / ART_PER_DEGREE));
    /** The town a point is part of, if any: the map's own ragged outline, thinning to the edge. */
    const townAt = (lon: number, lat: number, key: number): Sprawl | null => {
      let found: Sprawl | null = null;
      let best = 1.7;
      for (const t of towns) {
        if (!t.reach) continue;
        const east = wrapLon(lon - t.lon) * squash(lat), north = lat - t.lat;
        const angle = Math.atan2(north, east);
        const outline = t.reach * 1.25 * (0.8 + 0.11 * Math.sin(angle * 3 + t.seed * 40) + 0.07 * Math.sin(angle * 7 + t.seed * 91));
        const rr = Math.hypot(east, north) / outline;
        if (rr < best && roll(key, 31) < 1.7 - rr * rr * 1.6) {
          best = rr;
          found = t;
        }
      }
      return found;
    };
    const built = (lon: number, lat: number): boolean =>
      towns.some((t) => {
        const x = wrapLon(lon - t.lon) * squash(t.lat) * ART_PER_DEGREE, y = (t.lat - lat) * ART_PER_DEGREE;
        return Math.abs(x) < 4000 && Math.abs(y) < 4000 && occupied(t.ground).has(Math.round(x / CLEAR) * 4096 + Math.round(y / CLEAR));
      });
    // Points of a grid over the whole band, bent so that the lanes never run like squared paper.
    const spot = (i: number, j: number): [number, number] => {
      const x = i * PLOT_WIDE, y = j * PLOT_HIGH;
      return [x + 34 * Math.sin(y / 330 + x / 970), y + 30 * Math.sin(x / 410 - y / 1130)];
    };
    const west = (tile.west + 180) * grid, top = (90 - tile.north) * ART_PER_DEGREE;
    const fromI = Math.floor((west - 40) / PLOT_WIDE) - 1, toI = Math.ceil((west + wide + 40) / PLOT_WIDE) + 1;
    const fromJ = Math.floor((top - 40) / PLOT_HIGH) - 1, toJ = Math.ceil((top + high + 40) / PLOT_HIGH) + 1;
    const here = (px: number, py: number): [number, number] => [px / grid - 180, 90 - py / ART_PER_DEGREE];
    const local = (px: number, py: number): [number, number] => [(px / grid - 180 - tile.west) * k, py - top];
    const park = (i: number, j: number) => roll(mix(41, band, Math.floor(i / 5), Math.floor(j / 4)), 2) < 0.09;

    c.lineCap = 'round';
    c.lineWidth = 13;
    for (let j = fromJ; j <= toJ; j++) {
      for (let i = fromI; i <= toI; i++) {
        const across = j % 4 === 0, down = i % 5 === 0;
        // Not every lane goes through, so that the blocks are of many sizes.
        if ((!across && !down) || park(i, j) || roll(mix(53, band, Math.floor(i / 3), Math.floor(j / 3)), 4) < 0.22) continue;
        const [px, py] = spot(i, j);
        const [lon, lat] = here(px, py);
        const town = townAt(lon, lat, mix(43, band, i, j));
        if (!town || soaked(lon, lat, 16, 12) || built(lon, lat)) continue;
        const { style, modern, paved } = town.ground;
        c.strokeStyle = modern && paved ? blend('#7c807c', style.road, 0.18) : blend('#a9a28c', style.road, 0.45);
        const [x, y] = local(px, py);
        c.beginPath();
        for (const [goes, to] of [[across, spot(i + 1, j)], [down, spot(i, j + 1)]] as const) {
          // A lane that would run into the water stops short of it.
          if (!goes || [0.5, 1].some((f) => soaked(...here(px + (to[0] - px) * f, py + (to[1] - py) * f), 12, 10))) continue;
          c.moveTo(x, y);
          c.lineTo(...local(...to));
        }
        c.stroke();
      }
    }

    const lamps: number[] = [];
    for (let j = fromJ; j <= toJ; j++) {
      if (j % 4 === 0) continue;
      for (let i = fromI; i <= toI; i++) {
        if (i % 5 === 0 || park(i, j)) continue;
        const key = mix(47, band, i, j);
        const [bx, by] = spot(i, j);
        const px = bx + (roll(key, 1) - 0.5) * 26, py = by + (roll(key, 2) - 0.5) * 18;
        // Here and there a plot is empty.
        if (roll(key, 9) < 0.07) continue;
        // Each house belongs to one piece only: the one its feet stand on.
        const [x, y] = local(px, py);
        if (x < 0 || x >= wide || y < 0 || y >= high) continue;
        const [lon, lat] = here(px, py);
        const town = townAt(lon, lat, key);
        if (!town || soaked(lon, lat, 34, 24) || built(lon, lat)) continue;
        const kinds = houses(town.ground, town.weather);
        if (!kinds.length) continue;
        const house = kinds[key % kinds.length];
        c.drawImage(house.image, x + house.x, y + house.y);
        if (roll(key, 8) < (town.ground.modern ? 0.5 : 0.3)) lamps.push(x - 6, y - 14, roll(key, 10));
      }
    }
    return { image, lamps };
  }

  /** The stretches of a leg between two points that lie on land, as shares of its length. The map draws its lines straight across a bay. */
  private ashore(ax: number, ay: number, bx: number, by: number): [number, number][] {
    const key = `${ax},${ay},${bx},${by}`;
    let runs = this.legs.get(key);
    if (runs) return runs;
    runs = [];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 0.002));
    for (let i = 0; i <= n; i++) {
      if (!this.geography.onLand(ax + (bx - ax) * i / n, ay + (by - ay) * i / n)) continue;
      const last = runs[runs.length - 1];
      if (last && Math.round(last[1] * n) === i - 1) last[1] = i / n;
      else runs.push([i / n, i / n]);
    }
    if (this.legs.size > 2000) this.legs.clear();
    this.legs.set(key, runs);
    return runs;
  }

  /** Roads, tracks and rails between places, along the same lines as on the map, up to the shore. */
  drawRoutes(c: CanvasRenderingContext2D, camera: Camera, routes: readonly Route[], dpr: number): void {
    const [west, north] = camera.toWorld(0, 0);
    const [, south] = camera.toWorld(0, camera.height);
    const across = camera.width / camera.scaleX;
    const z = (camera.px / ART_PER_DEGREE) * dpr;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const route of routes) {
      const kind = route.kind;
      if (kind !== 'road' && kind !== 'rail' && kind !== 'track') continue;
      let box = this.routeBounds.get(route);
      if (!box) {
        box = [180, 90, -180, -90];
        for (let i = 0; i < route.points.length; i += 2) {
          box = [Math.min(box[0], route.points[i]), Math.min(box[1], route.points[i + 1]), Math.max(box[2], route.points[i]), Math.max(box[3], route.points[i + 1])];
        }
        this.routeBounds.set(route, box);
      }
      if (box[3] < south || box[1] > north || wrapLon(box[2] - west) < 0 || wrapLon(box[0] - west) > across) continue;
      c.beginPath();
      const p = route.points;
      let on = false;
      for (let i = 2; i < p.length; i += 2) {
        const east = wrapLon(p[i - 2] - west);
        if (Math.abs(p[i] - p[i - 2]) > 180 || Math.max(p[i - 1], p[i + 1]) < south || Math.min(p[i - 1], p[i + 1]) > north || Math.max(east, east + p[i] - p[i - 2]) < 0 || Math.min(east, east + p[i] - p[i - 2]) > across) {
          on = false;
          continue;
        }
        const x = (camera.width / 2 + wrapLon(p[i - 2] - camera.lon) * camera.scaleX) * dpr, y = (camera.height / 2 - (p[i - 1] - camera.lat) * camera.scale) * dpr;
        const dx = (p[i] - p[i - 2]) * camera.scaleX * dpr, dy = (p[i - 1] - p[i + 1]) * camera.scale * dpr;
        const runs = this.ashore(p[i - 2], p[i - 1], p[i], p[i + 1]);
        for (const [from, to] of runs) {
          if (!on || from > 0) c.moveTo(x + dx * from, y + dy * from);
          c.lineTo(x + dx * to, y + dy * to);
        }
        on = runs.length > 0 && runs[runs.length - 1][1] === 1;
      }
      const stroke = (width: number, color: string, dash: number[] = []) => {
        c.lineWidth = Math.max(dpr * 0.8, width * z);
        c.strokeStyle = color;
        c.setLineDash(dash.map((v) => v * z));
        c.stroke();
      };
      if (kind === 'rail') {
        stroke(15, '#9b9380');
        stroke(13, '#6f6350', [3, 6]);
        stroke(1.6, '#d8d2bc');
      } else if (kind === 'road') {
        stroke(17, 'rgba(124, 108, 78, 0.55)');
        stroke(13, 'rgba(196, 176, 132, 0.9)');
      } else stroke(7, 'rgba(176, 152, 104, 0.75)', [14, 8]);
      c.setLineDash([]);
    }
  }

  private sprite(kind: 'tree' | 'rock' | 'field', variant: number, biome: number, season: string, cold: number, crop = ''): HTMLCanvasElement {
    const winter = season === 'Winter';
    const key = `${kind}:${variant}:${biome}:${season}:${winter && cold < 7}:${crop}`;
    let image = this.sprites.get(key);
    if (!image) {
      image = canvas(160, 130);
      const c = image.getContext('2d')!;
      c.translate(80, 90);
      const weather = { season, temperature: winter ? cold : 18 } as Weather;
      const prop: Prop = { kind, u: 0, v: 0, key: mix(variant, 17), variant: roll(variant, 3), label: crop };
      paintProp(c, { biome, style: {} } as unknown as Ground, prop, weather);
      this.sprites.set(key, image);
    }
    return image;
  }

  private paint(tile: Tile, detail: number, world: WorldSnapshot, month: number): HTMLCanvasElement {
    const middle = tile.north - SIDE / 2;
    const k = squash(middle) * ART_PER_DEGREE;
    const wide = tile.span * k;
    const high = SIDE * ART_PER_DEGREE;
    const image = canvas(Math.ceil(wide * detail), Math.ceil(high * detail));
    const c = image.getContext('2d')!;
    const season = seasonAt(month, middle);
    const here = cellAt(tile.west + tile.span / 2, middle);
    const cold = this.earth.tempCold[here];
    const frozen = frozenOver(cold, season);

    // The ground, as a soft wash between the colours of the cells.
    const n = 5;
    const wash = canvas(n, n);
    const w = wash.getContext('2d')!;
    const data = w.createImageData(n, n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const lon = tile.west + (tile.span * i) / (n - 1), lat = tile.north - (SIDE * j) / (n - 1);
        const [r, g, b] = snowOver(landAt(this.earth, world, lon, lat).colour, this.earth, cellAt(lon, lat), season);
        data.data.set([r, g, b, 255], (j * n + i) * 4);
      }
    }
    w.putImageData(data, 0, 0);
    c.imageSmoothingEnabled = true;
    c.drawImage(wash, 0.5, 0.5, n - 1, n - 1, 0, 0, image.width, image.height);

    // From here on in art pixels from the piece's top left corner.
    c.scale(image.width / wide, image.height / high);
    const x = (lon: number) => (lon - tile.west) * k;
    const y = (lat: number) => (tile.north - lat) * ART_PER_DEGREE;

    /** Calls back for the points of a loose grid fixed to the Earth that reach into this piece. */
    // The grid is one for a whole band of rows, or what reaches over from the row above would not match.
    const band = tile.row >> 6;
    const grid = squash(90 - (band + 0.5) * 64 * SIDE) * ART_PER_DEGREE;
    const scatter = (step: number, margin: number, salt: number, each: (px: number, py: number, key: number, lon: number, lat: number) => void) => {
      const dLat = step / ART_PER_DEGREE;
      const dLon = step / grid;
      const over = margin / ART_PER_DEGREE;
      const sideways = margin / k;
      for (let j = Math.floor((90 - tile.north - over) / dLat); j <= (90 - tile.north + SIDE + over) / dLat; j++) {
        for (let i = Math.floor((tile.west - sideways + 180) / dLon); i <= (tile.west + tile.span + sideways + 180) / dLon; i++) {
          const key = mix(salt, band, i, j);
          const lon = -180 + (i + roll(key, 1)) * dLon;
          const lat = 90 - (j + roll(key, 2)) * dLat;
          each(x(lon), y(lat), key, lon, lat);
        }
      }
    };

    scatter(150, 180, 5, (px, py, key) => {
      c.fillStyle = key & 1 ? 'rgba(246, 236, 190, 0.05)' : 'rgba(52, 66, 38, 0.045)';
      c.beginPath();
      c.ellipse(px, py, 60 + (key % 110), 28 + (key % 47), 0, 0, Math.PI * 2);
      c.fill();
    });
    const sand = this.earth.biome[here] === Biome.Desert;
    scatter(detail < 0.5 ? 56 : 24, 4, 7, (px, py, key) => {
      c.fillStyle = sand ? '#b9955c66' : '#3f5a2c44';
      c.fillRect(px, py, 2 + (key % 3), 1.5);
      c.fillRect(px + 1, py - 1.5, 1.5, 1.5);
      if (key % 3 === 0) {
        c.fillStyle = '#efe4a85c';
        c.fillRect(px + 4, py, 2.5, 1.5);
      }
    });

    // The map's own patchwork, with the furrows and the crops of the season on it.
    const wet = this.earth.rain[here] > 1100 && this.earth.tempMean[here] > 20;
    const crops = wet ? ['rice', 'yam'] : ['wheat', 'wheat', 'millet', 'maize'];
    const sown = plots(this.earth, world, tile.west, tile.north - SIDE, tile.west + tile.span, tile.north);
    for (const plot of sown) {
      const [r, g, b] = snowOver(plot.colour, this.earth, here, season);
      c.beginPath();
      for (let i = 0; i < plot.ring.length; i += 2) c.lineTo(x(plot.ring[i]), y(plot.ring[i + 1]));
      c.closePath();
      c.fillStyle = rgb(r, g, b);
      c.fill();
      c.strokeStyle = rgb(r * 0.9, g * 0.9, b * 0.9);
      c.lineWidth = 7;
      c.stroke();
    }
    const inPlot = (lon: number, lat: number) => sown.find((p) => inside(p.ring, lon, lat));
    c.globalAlpha = 0.7;
    scatter(86, 90, 11, (px, py, key, lon, lat) => {
      const plot = sown.length ? inPlot(lon, lat) : undefined;
      if (!plot || roll(key, 6) > 0.9) return;
      const crop = crops[mix(plot.id[0], plot.id[1]) % crops.length];
      c.drawImage(this.sprite('field', key % 3, this.earth.biome[here], season, cold, crop), px - 80, py - 90);
    });
    c.globalAlpha = 1;
    scatter(36, 40, 13, (px, py, key, lon, lat) => {
      const cell = cellAt(lon, lat);
      const forest = Math.min(0.93, Math.max(0.03, world.cells.forest[cell] / 255));
      const grove = 0.55 + 0.75 * Math.sin(lon * 190 + Math.sin(lat * 130)) * Math.sin(lat * 230);
      const biome = this.earth.biome[cell];
      if (sown.length && inPlot(lon, lat)) return;
      if (roll(key, 6) < forest * grove) c.drawImage(this.sprite('tree', key % 12, biome, season, cold), px - 80, py - 90);
      else if (key % (biome === Biome.Alpine || biome === Biome.Desert ? 7 : 61) === 0) c.drawImage(this.sprite('rock', key % 5, biome, season, cold), px - 80, py - 90);
    });

    this.water(c, tile, x, y, frozen);
    scatter(44, 4, 17, (px, py, key, lon, lat) => {
      if (px < 0 || py < 0 || px > wide || py > high || this.geography.onLand(lon, lat)) return;
      c.fillStyle = key % 5 === 0 ? '#d9ead27a' : '#b4d8cf55';
      c.fillRect(px, py, 4 + (key % 12), 1.6);
    });
    return image;
  }

  private water(c: CanvasRenderingContext2D, tile: Tile, x: (lon: number) => number, y: (lat: number) => number, frozen: boolean): void {
    const shades = frozen ? ICE : WATER;
    const beach = frozen ? '#dfe3dc' : '#d9c795';
    const east = tile.west + tile.span;
    const south = tile.north - SIDE;
    const margin = 0.01;
    const rings = [...this.earth.coasts, ...this.earth.lakes];
    const trace = (path: Path2D, ring: Float32Array) => {
      for (let i = 0; i < ring.length; i += 2) {
        if (i) path.lineTo(x(ring[i]), y(ring[i + 1]));
        else path.moveTo(x(ring[i]), y(ring[i + 1]));
      }
      path.closePath();
    };
    const land = new Path2D();
    const lakes = new Path2D();
    let lake = false;
    for (let r = 0; r < rings.length; r++) {
      const box = this.bounds[r];
      if (box[0] > east + margin || box[2] < tile.west - margin || box[1] > tile.north + margin || box[3] < south - margin) continue;
      if (r < this.earth.coasts.length) trace(land, rings[r]);
      else {
        trace(lakes, rings[r]);
        lake = true;
      }
    }
    // The sea is whatever of the piece no coast ring holds.
    const sea = new Path2D();
    sea.rect(x(tile.west) - 4, y(tile.north) - 4, x(east) - x(tile.west) + 8, y(south) - y(tile.north) + 8);
    sea.addPath(land);
    c.lineJoin = 'round';
    const shore = (edges: Path2D, area: Path2D, rule: CanvasFillRule) => {
      c.strokeStyle = beach;
      c.lineWidth = 40;
      c.stroke(edges);
      c.fillStyle = shades[2];
      c.fill(area, rule);
      c.save();
      c.clip(area, rule);
      c.strokeStyle = shades[1];
      c.lineWidth = 130;
      c.stroke(edges);
      c.strokeStyle = shades[0];
      c.lineWidth = 44;
      c.stroke(edges);
      c.restore();
    };
    shore(land, sea, 'evenodd');
    if (lake) shore(lakes, lakes, 'nonzero');

    const rivers = this.geography.riversNear((tile.west + east) / 2, tile.north - SIDE / 2, SIDE);
    if (!rivers.length) return;
    c.lineCap = 'round';
    for (const [grow, color] of [
      [26, frozen ? beach : '#b3a77a'],
      [0, shades[0]],
      [-24, shades[1]],
    ] as const) {
      c.strokeStyle = color;
      for (const size of [1, 2, 3]) {
        // As wide as the same river is drawn through a town.
        c.lineWidth = Math.max(4, (1.8 + size * 1.15) * 17 + grow);
        c.beginPath();
        for (const s of rivers) {
          if (s.size !== size) continue;
          c.moveTo(x(s.ax), y(s.ay));
          c.lineTo(x(s.bx), y(s.by));
        }
        c.stroke();
      }
    }
  }
}
