/**
 * Turns a snapshot of the world into the lists the renderer draws. No browser is needed here, so
 * it can be tested under Bun.
 */
import type { Geography } from '../shared/geography.ts';
import { CELLS, WIDTH, cellAreaKm2, cellAt, cellLat, cellLon } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import type { CityInfo, PolityInfo, Route, RouteKind, WorldSnapshot } from '../shared/world.ts';
import { Strife } from '../shared/world.ts';
import type { StaticLayers } from './bake.ts';
import { wrapLon } from './camera.ts';
import { mapColours, type ColourKind } from './colours.ts';
import { dotCrowding, dotRadius, type Towns } from './growth.ts';

const RAD = Math.PI / 180;

/** Marker kinds, in the order the marker shader numbers them. */
export const MARKER_KINDS = ['caravan', 'cart', 'train', 'ship', 'plane', 'pod', 'rocket'] as const;
const ROUTE_MARKER: Record<RouteKind, number> = { track: 0, road: 1, rail: 2, sea: 3, air: 4, maglev: 5, space: 6 };
export const ROUTE_KINDS: readonly RouteKind[] = ['sea', 'track', 'road', 'rail', 'air', 'maglev', 'space'];

/** Longitudes made continuous, so that a lane across the date line does not run round the world. */
export function unwrap(points: ArrayLike<number>): number[] {
  const out: number[] = [];
  let shift = 0;
  for (let i = 0; i + 1 < points.length; i += 2) {
    if (i > 0) {
      const step = points[i] - points[i - 2];
      if (step > 180) shift -= 360;
      else if (step < -180) shift += 360;
    }
    out.push(points[i] + shift, points[i + 1]);
  }
  return out;
}

/** Points along the shortest way round the globe between two places. */
export function greatCircle(lon1: number, lat1: number, lon2: number, lat2: number, count: number): number[] {
  const a = [Math.cos(lat1 * RAD) * Math.cos(lon1 * RAD), Math.cos(lat1 * RAD) * Math.sin(lon1 * RAD), Math.sin(lat1 * RAD)];
  const b = [Math.cos(lat2 * RAD) * Math.cos(lon2 * RAD), Math.cos(lat2 * RAD) * Math.sin(lon2 * RAD), Math.sin(lat2 * RAD)];
  const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])));
  const out: number[] = [];
  let previous = lon1;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const s = Math.sin(angle);
    const ka = s < 1e-6 ? 1 - t : Math.sin((1 - t) * angle) / s;
    const kb = s < 1e-6 ? t : Math.sin(t * angle) / s;
    const x = a[0] * ka + b[0] * kb;
    const y = a[1] * ka + b[1] * kb;
    const z = a[2] * ka + b[2] * kb;
    let lon = Math.atan2(y, x) / RAD;
    // Stay continuous with the point before.
    lon = previous + wrapLon(lon - previous);
    previous = lon;
    out.push(lon, Math.atan2(z, Math.hypot(x, y)) / RAD);
  }
  return out;
}

/** Drops points that stray less than `tolerance` degrees from the line between their neighbours. */
function thin(line: number[], tolerance: number): number[] {
  const n = line.length / 2;
  if (n <= 2) return line;
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const spans = [0, n - 1];
  while (spans.length > 0) {
    const b = spans.pop()!;
    const a = spans.pop()!;
    const x = line[a * 2];
    const y = line[a * 2 + 1];
    const dx = line[b * 2] - x;
    const dy = line[b * 2 + 1] - y;
    const length = Math.hypot(dx, dy);
    let far = -1;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const px = line[i * 2] - x;
      const py = line[i * 2 + 1] - y;
      const off = length < 1e-6 ? Math.hypot(px, py) : Math.abs(dy * px - dx * py) / length;
      if (off > most) {
        most = off;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    spans.push(a, far, far, b);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(line[i * 2], line[i * 2 + 1]);
  return out;
}

/** Rounds the corners of a line, keeping both ends where they are. */
function soften(line: number[], passes: number): number[] {
  let p = line;
  for (let pass = 0; pass < passes && p.length >= 6; pass++) {
    const out = [p[0], p[1]];
    for (let i = 0; i + 3 < p.length; i += 2) {
      out.push(0.75 * p[i] + 0.25 * p[i + 2], 0.75 * p[i + 1] + 0.25 * p[i + 3], 0.25 * p[i] + 0.75 * p[i + 2], 0.25 * p[i + 1] + 0.75 * p[i + 3]);
    }
    out.push(p[p.length - 2], p[p.length - 1]);
    p = out;
  }
  return p;
}

/** How high above the planet a climb to orbit ends, as a share of its radius. */
export const ORBIT_HEIGHT = 0.17;

/** The drawn line of a route: flights follow the globe, everything else its own points. */
export function routeLine(route: Route): number[] {
  const p = unwrap(route.points);
  // A sea course is found square by square; ships do not turn in right angles.
  if (route.kind === 'sea') return soften(thin(p, 0.4), 2);
  // The climb to orbit is a curve.
  if (route.kind === 'space') return soften(p, 2);
  if (route.kind !== 'air' || p.length < 4) return p;
  const out: number[] = [];
  for (let i = 0; i + 3 < p.length; i += 2) {
    const leg = greatCircle(p[i], p[i + 1], p[i + 2], p[i + 3], 20);
    out.push(...(i === 0 ? leg : leg.slice(2)));
  }
  return out;
}

/** The same number of points for every route, evenly spaced along it. */
export function resample(line: number[], count: number, out: Float32Array, offset: number): number {
  const n = line.length / 2;
  const along = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const lat = (line[i * 2 + 1] + line[i * 2 - 1]) / 2;
    along[i] = along[i - 1] + Math.hypot((line[i * 2] - line[i * 2 - 2]) * Math.cos(lat * RAD), line[i * 2 + 1] - line[i * 2 - 1]);
  }
  const total = along[n - 1];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const want = (total * k) / (count - 1);
    while (j < n - 2 && along[j + 1] < want) j++;
    const span = along[j + 1] - along[j];
    const f = span > 0 ? Math.min(1, (want - along[j]) / span) : 0;
    out[offset + k * 2] = line[j * 2] + (line[j * 2 + 2] - line[j * 2]) * f;
    out[offset + k * 2 + 1] = line[j * 2 + 1] + (line[j * 2 + 3] - line[j * 2 + 1]) * f;
  }
  return total;
}

export interface RouteScene {
  /** Per kind: eight floats a segment (start, end, distance along, weight, height at each end). */
  segments: Record<RouteKind, Float32Array>;
  /** `samples` points for each of `rows` routes, as longitude and latitude. */
  paths: Float32Array;
  rows: number;
  samples: number;
  /** Four floats a marker: route row, phase, speed (negative runs the route backwards), kind. */
  markers: Float32Array;
  markerCount: number;
}

/** How fast each kind crosses the map, in degrees a second at world zoom. */
const SPEED = [0.22, 0.3, 0.75, 0.55, 2.6, 1.9, 4];
/** Markers per degree of route at full traffic. */
const TRAFFIC = [0.35, 0.5, 0.6, 0.3, 0.05, 0.25, 0.1];

export interface RouteOptions {
  samples: number;
  /** Rows the path picture can hold. Lighter routes beyond it get no markers. */
  maxRows: number;
  maxMarkers: number;
  /** Fill up to exactly `maxMarkers`, for measuring. */
  exact?: boolean;
}

export function buildRoutes(routes: readonly Route[], options: RouteOptions): RouteScene {
  const lines = routes.map(routeLine);
  const counts: Record<RouteKind, number> = { track: 0, road: 0, rail: 0, sea: 0, air: 0, maglev: 0, space: 0 };
  routes.forEach((r, i) => (counts[r.kind] += Math.max(0, lines[i].length / 2 - 1)));
  const segments = Object.fromEntries(ROUTE_KINDS.map((k) => [k, new Float32Array(counts[k] * 8)])) as Record<RouteKind, Float32Array>;
  const cursor: Record<RouteKind, number> = { track: 0, road: 0, rail: 0, sea: 0, air: 0, maglev: 0, space: 0 };

  // The heaviest routes get the rows, so that when there are too many the busy ones still move.
  const order = routes.map((_, i) => i).sort((a, b) => routes[b].weight - routes[a].weight);
  const rows = Math.min(order.length, options.maxRows);
  const paths = new Float32Array(Math.max(1, rows) * options.samples * 2);
  const lengths = new Float32Array(rows);
  const wanted = new Float32Array(rows);
  let total = 0;

  for (let i = 0; i < routes.length; i++) {
    const route = routes[i];
    const line = lines[i];
    const target = segments[route.kind];
    let o = cursor[route.kind];
    let along = 0;
    // Only the climb to orbit leaves the ground; its height shows on the planet.
    let length = 0;
    if (route.kind === 'space') for (let k = 0; k + 3 < line.length; k += 2) length += Math.hypot(line[k + 2] - line[k], line[k + 3] - line[k + 1]);
    const height = (at: number): number => (length > 0 ? ORBIT_HEIGHT * Math.sin((at / length) * (Math.PI / 2)) : 0);
    for (let k = 0; k + 3 < line.length; k += 2) {
      target[o] = line[k];
      target[o + 1] = line[k + 1];
      target[o + 2] = line[k + 2];
      target[o + 3] = line[k + 3];
      target[o + 4] = along;
      target[o + 5] = route.weight;
      target[o + 6] = height(along);
      along += Math.hypot(line[k + 2] - line[k], line[k + 3] - line[k + 1]);
      target[o + 7] = height(along);
      o += 8;
    }
    cursor[route.kind] = o;
  }
  for (let row = 0; row < rows; row++) {
    const i = order[row];
    if (lines[i].length < 4) continue;
    lengths[row] = resample(lines[i], options.samples, paths, row * options.samples * 2);
    const kind = ROUTE_MARKER[routes[i].kind];
    // Flights and launches go by how busy they are, not by how far they reach.
    wanted[row] = kind === 4 || kind === 6 ? 0.6 + routes[i].weight * 2.4 : lengths[row] * TRAFFIC[kind] * (0.25 + routes[i].weight);
    total += wanted[row];
  }

  const scale = total > options.maxMarkers || (options.exact && total > 0) ? options.maxMarkers / total : 1;
  const markers = new Float32Array(Math.ceil(Math.min(total * scale, options.maxMarkers) + rows) * 4);
  let count = 0;
  let carry = 0;
  for (let row = 0; row < rows && count < options.maxMarkers; row++) {
    if (lengths[row] <= 0) continue;
    const i = order[row];
    const kind = ROUTE_MARKER[routes[i].kind];
    // Fractions are carried over, so that many short routes still add up to the right number.
    carry += wanted[row] * scale;
    const n = Math.floor(carry);
    carry -= n;
    for (let k = 0; k < n && count < options.maxMarkers; k++) {
      const key = mix(i, k, 77);
      const speed = (SPEED[kind] * (0.8 + 0.4 * roll(key, 1))) / lengths[row];
      markers[count * 4] = row;
      markers[count * 4 + 1] = roll(key, 2);
      // Rockets only ever go up.
      markers[count * 4 + 2] = kind === 6 || roll(key, 3) < 0.5 ? speed : -speed;
      markers[count * 4 + 3] = kind;
      count++;
    }
  }
  return { segments, paths, rows, samples: options.samples, markers, markerCount: count };
}

/** A cheap fingerprint of the routes: snapshots arrive as fresh copies, so identity says nothing. */
export function routeSignature(routes: readonly Route[]): number {
  let h = routes.length;
  for (let i = 0; i < routes.length; i++) {
    const r = routes[i];
    h = mix(h, r.points.length, r.kind.charCodeAt(0) + r.kind.length * 131, (r.weight * 1000) | 0);
    if (r.points.length >= 2) h = mix(h, (r.points[0] * 100) | 0, (r.points[r.points.length - 1] * 100) | 0);
  }
  return h;
}

const KIND_INDEX: Record<CityInfo['kind'], number> = { camp: 0, village: 1, town: 2, city: 3, metropolis: 4 };
const KIND_RADIUS = [2.6, 2.6, 3.6, 4.6, 5.6];
/** Zoom levels at which a tile of this many degrees may show one more settlement. */
const TIERS: readonly [number, number][] = [
  [30, 0],
  [15, 6.5],
  [7.5, 13],
  [3.75, 26],
  [1.875, 52],
  [0.9375, 105],
];
const LAST_TIER = 190;

export interface PlacedCity {
  city: CityInfo;
  lon: number;
  lat: number;
  /** Radius of its map symbol in screen pixels. */
  radius: number;
  /** Radius of its built-up ground in degrees of latitude. */
  footprint: number;
  /** The zoom (screen pixels per degree) from which it shows. */
  minPx: number;
  importance: number;
}

/** How tightly people are packed in a town, per square kilometre. Old towns are crowded. */
/** How far the built-up ground of so many people reaches from its middle, in degrees of latitude. */
const footprintOf = (people: number, density: number) => (Math.sqrt(people / density / Math.PI) * 1.7) / 111.3;

export const townReach = (people: number, year: number) => footprintOf(people, townDensity(year));

function townDensity(year: number): number {
  if (year < 1800) return 16000;
  if (year < 1950) return 16000 - ((year - 1800) / 150) * 9000;
  return Math.max(3600, 7000 - ((year - 1950) / 76) * 3400);
}

/**
 * Places every settlement on the map. Which ones show at which zoom is decided per map tile, so
 * that an empty continent shows its few camps while a crowded one shows only its great cities.
 */
export function placeCities(cities: readonly CityInfo[], year: number, geography: Geography): PlacedCity[] {
  const density = townDensity(year);
  const placed: PlacedCity[] = cities.map((city) => {
    // Towns do not sit in the middle of their cell, and the close view builds each one on this spot.
    const { lon, lat } = geography.townSpot(city.cell, city.id);
    const kind = KIND_INDEX[city.kind];
    const people = Math.max(city.population, city.ruined ? 400 : 30);
    return {
      city,
      lon,
      lat,
      // Marks of the future need a little room round the symbol.
      radius: city.scorched ? Math.max(7, KIND_RADIUS[kind] + 3) : KIND_RADIUS[kind] + (city.capital ? 0.9 : 0) + (futureFlags(city) ? 3 : 0),
      footprint: footprintOf(people, density),
      minPx: LAST_TIER,
      importance: (city.population + 50) * (city.capital ? 3 : 1) * (city.ruined ? 0.02 : 1),
    };
  });
  const order = placed.slice().sort((a, b) => b.importance - a.importance || a.city.id - b.city.id);
  const taken = TIERS.map(() => new Set<number>());
  order.forEach((p, rank) => {
    for (let t = 0; t < TIERS.length; t++) {
      const size = TIERS[t][0];
      const tile = Math.floor((p.lon + 180) / size) + 4096 * Math.floor((p.lat + 90) / size);
      if (taken[t].has(tile) && !(t === 0 && rank < 10)) continue;
      p.minPx = TIERS[t][1];
      for (let finer = t; finer < TIERS.length; finer++) {
        const s = TIERS[finer][0];
        taken[finer].add(Math.floor((p.lon + 180) / s) + 4096 * Math.floor((p.lat + 90) / s));
      }
      break;
    }
  });
  // Spaceports show from any height, and coasts that fight the sea from not much closer.
  for (const p of placed) {
    // Bombed towns show from any height too: nobody should be able to miss a war like that.
    if (p.city.spaceport || p.city.scorched) p.minPx = 0;
    else if (p.city.seawall || p.city.afloat) p.minPx = Math.min(p.minPx, 6.5);
  }
  return placed;
}

/** The year of real history a world's towns and lamps should look like: its own, unless it is a wild one. */
export function lookYear(world: { year: number; wild?: { like: number } }): number {
  return world.wild?.like ?? world.year;
}

/** Bits 16 to 128 of a settlement sprite: afloat, behind a sea wall, an arcology, a spaceport. */
function futureFlags(c: CityInfo): number {
  return (c.afloat ? 16 : 0) | (c.seawall ? 32 : 0) | (c.arcology ? 64 : 0) | (c.spaceport ? 128 : 0);
}

/** Twelve floats an instance, as the sprite shader reads them. */
export function citySprites(placed: readonly PlacedCity[], out: Float32Array, towns?: Pick<Towns, 'born' | 'grown'>): number {
  let o = 0;
  const crowding = dotCrowding(placed.length);
  for (const p of placed) {
    const c = p.city;
    out[o] = p.lon;
    out[o + 1] = p.lat;
    out[o + 2] = p.radius;
    out[o + 3] = p.footprint;
    out[o + 4] = KIND_INDEX[c.kind];
    out[o + 5] = (c.capital ? 1 : 0) | (c.port ? 2 : 0) | (c.walled ? 4 : 0) | (c.ruined ? 8 : 0) | futureFlags(c) | (c.scorched ? 256 : 0);
    out[o + 6] = roll(c.id, 5);
    out[o + 7] = p.minPx;
    out[o + 8] = dotRadius(c);
    out[o + 9] = towns?.born.get(c.id) ?? 0;
    out[o + 10] = towns?.grown.get(c.id) ?? 0;
    out[o + 11] = crowding;
    o += 12;
  }
  return placed.length;
}

export interface StateShape {
  polity: PolityInfo;
  lon: number;
  lat: number;
  /** Rough width and height of the territory in degrees. */
  width: number;
  height: number;
  cells: number;
}

/** Where to write each state's name: the middle of its land, and how much room there is. */
export function stateShapes(snapshot: WorldSnapshot, land: Int32Array): StateShape[] {
  const owner = snapshot.cells.polity;
  let top = 0;
  for (const p of snapshot.polities) if (p.id > top) top = p.id;
  const n = new Float64Array(top + 1);
  const ref = new Float64Array(top + 1);
  const sx = new Float64Array(top + 1);
  const sxx = new Float64Array(top + 1);
  const sy = new Float64Array(top + 1);
  const syy = new Float64Array(top + 1);
  for (let i = 0; i < land.length; i++) {
    const c = land[i];
    const id = owner[c];
    if (id === 0 || id > top) continue;
    const lon = -180 + ((c % WIDTH) + 0.5) * 0.25;
    const lat = 90 - (((c / WIDTH) | 0) + 0.5) * 0.25;
    if (n[id] === 0) ref[id] = lon;
    // Measured from the first cell seen, so that a state across the date line has one middle.
    const dx = wrapLon(lon - ref[id]);
    n[id]++;
    sx[id] += dx;
    sxx[id] += dx * dx;
    sy[id] += lat;
    syy[id] += lat * lat;
  }
  const shapes: StateShape[] = [];
  for (const polity of snapshot.polities) {
    const count = n[polity.id];
    if (!count) continue;
    const mx = sx[polity.id] / count;
    const my = sy[polity.id] / count;
    const spreadX = Math.sqrt(Math.max(0, sxx[polity.id] / count - mx * mx));
    const spreadY = Math.sqrt(Math.max(0, syy[polity.id] / count - my * my));
    let lon = wrapLon(ref[polity.id] + mx);
    let lat = my;
    // A crescent's middle can lie outside it. Fall back to the capital then.
    const x = Math.floor((lon + 180) / 0.25);
    const y = Math.min(719, Math.max(0, Math.floor((90 - lat) / 0.25)));
    if (owner[y * WIDTH + (((x % WIDTH) + WIDTH) % WIDTH)] !== polity.id) {
      lon = cellLon(polity.capital);
      lat = cellLat(polity.capital) + 0.6;
    }
    shapes.push({ polity, lon, lat, width: Math.max(0.25, spreadX * 3.46), height: Math.max(0.25, spreadY * 3.46), cells: count });
  }
  return shapes;
}

/** One stretch of country that is all of one faith or culture. */
export interface Patch {
  id: number;
  lon: number;
  lat: number;
  /** Rough width and height in degrees. */
  width: number;
  height: number;
  cells: number;
}

/** A faith or culture is named in so many places at most, and only where it covers a fair part of what its largest does. */
const NAMED_PATCHES = 3;
const NAMED_SHARE = 0.2;
const NAMED_CELLS = 24;

/**
 * Where to write the names of faiths and cultures. Unlike a state, one of them often lies in several
 * pieces far apart, whose common middle may be anywhere: each large piece is named where it is.
 */
export function patches(ids: Uint16Array, land: Int32Array): Patch[] {
  const seen = new Uint8Array(CELLS);
  const queue = new Int32Array(CELLS);
  const found = new Map<number, (Patch & { members: Int32Array })[]>();
  for (let i = 0; i < land.length; i++) {
    const start = land[i];
    const id = ids[start];
    if (id === 0 || seen[start]) continue;
    seen[start] = 1;
    queue[0] = start;
    let end = 1;
    const ref = cellLon(start);
    let sx = 0, sxx = 0, sy = 0, syy = 0;
    for (let head = 0; head < end; head++) {
      const c = queue[head];
      const x = c % WIDTH;
      const dx = wrapLon(cellLon(c) - ref);
      const lat = cellLat(c);
      sx += dx;
      sxx += dx * dx;
      sy += lat;
      syy += lat * lat;
      for (const n of [x === 0 ? c + WIDTH - 1 : c - 1, x === WIDTH - 1 ? c - WIDTH + 1 : c + 1, c - WIDTH, c + WIDTH]) {
        if (n < 0 || n >= CELLS || seen[n] || ids[n] !== id) continue;
        seen[n] = 1;
        queue[end++] = n;
      }
    }
    const list = found.get(id) ?? [];
    if (!found.has(id)) found.set(id, list);
    // Only the largest few can come to be named.
    if (list.length === NAMED_PATCHES && end <= list[NAMED_PATCHES - 1].cells) continue;
    const mx = sx / end;
    const my = sy / end;
    list.push({
      id,
      lon: wrapLon(ref + mx),
      lat: my,
      width: Math.max(0.25, Math.sqrt(Math.max(0, sxx / end - mx * mx)) * 3.46),
      height: Math.max(0.25, Math.sqrt(Math.max(0, syy / end - my * my)) * 3.46),
      cells: end,
      members: queue.slice(0, end),
    });
    list.sort((a, b) => b.cells - a.cells);
    if (list.length > NAMED_PATCHES) list.pop();
  }
  const out: Patch[] = [];
  for (const list of found.values()) {
    for (const { members, ...patch } of list) {
      if (patch.cells < list[0].cells && (patch.cells < NAMED_CELLS || patch.cells < list[0].cells * NAMED_SHARE)) continue;
      // The middle of a crescent lies outside it: the name goes to the cell of it nearest by.
      if (ids[cellAt(patch.lon, patch.lat)] !== patch.id) {
        const k = Math.cos(patch.lat * RAD);
        let best = Infinity;
        let at = members[0];
        for (const c of members) {
          const d = (wrapLon(cellLon(c) - patch.lon) * k) ** 2 + (cellLat(c) - patch.lat) ** 2;
          if (d < best) {
            best = d;
            at = c;
          }
        }
        patch.lon = cellLon(at);
        patch.lat = cellLat(at);
      }
      out.push(patch);
    }
  }
  return out;
}

/** The colour table the shader looks ids up in: 256 by 256, id 0 is clear. */
export function fillPalette(out: Uint8Array, entries: readonly { id: number; name: string; hue: number }[], kind: ColourKind): void {
  out.fill(0);
  for (const e of entries) {
    if (e.id <= 0 || e.id > 65535) continue;
    const [r, g, b] = mapColours.rgb(kind, e);
    out[e.id * 4] = r;
    out[e.id * 4 + 1] = g;
    out[e.id * 4 + 2] = b;
    out[e.id * 4 + 3] = 255;
  }
}

/** The per-cell pictures that change with history, packed for the shader. */
export class CellPacker {
  /** Farmed, forest, built, light. */
  readonly human = new Uint8Array(CELLS * 4);
  /** War, plague, famine, wealth. */
  readonly social = new Uint8Array(CELLS * 4);
  readonly density = new Uint8Array(CELLS);
  /** Share under the risen sea, how far the ways of the future have taken hold, and poisoned ground. Zero before today and before an act. The last of the four is the glow of new fields (see growth.ts). */
  readonly ahead = new Uint8Array(CELLS * 4);
  readonly polity = new Uint16Array(CELLS);
  readonly category = new Uint16Array(CELLS);
  private readonly logArea: Float32Array;
  private readonly bits = new Uint32Array(1);
  private readonly float = new Float32Array(this.bits.buffer);

  constructor(private readonly layers: StaticLayers) {
    this.logArea = new Float32Array(CELLS / WIDTH);
    for (let y = 0; y < this.logArea.length; y++) this.logArea[y] = Math.log2(cellAreaKm2(y * WIDTH));
  }

  /** Copies each coast cell's values out to sea, so that smoothing never fades the shore. */
  private spread(data: Uint8Array | Uint16Array, width: number): void {
    const { cells, from } = this.layers.shore;
    for (let i = 0; i < cells.length; i++) {
      const to = cells[i] * width;
      const src = from[i] * width;
      for (let k = 0; k < width; k++) data[to + k] = data[src + k];
    }
  }

  packHuman(snapshot: WorldSnapshot): void {
    const { farmed, forest, urban, light } = snapshot.cells;
    const out = this.human;
    const land = this.layers.land;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const o = c * 4;
      out[o] = farmed[c];
      out[o + 1] = forest[c];
      out[o + 2] = urban[c];
      out[o + 3] = light[c];
    }
    this.spread(out, 4);
  }

  packSocial(snapshot: WorldSnapshot): void {
    const { strife, wealth, population } = snapshot.cells;
    const out = this.social;
    const density = this.density;
    const land = this.layers.land;
    const pop = new Uint32Array(population.buffer, population.byteOffset, population.length);
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const o = c * 4;
      const s = strife[c];
      out[o] = s & Strife.War ? 255 : 0;
      out[o + 1] = s & Strife.Plague ? 255 : 0;
      out[o + 2] = s & Strife.Famine ? 255 : 0;
      out[o + 3] = wealth[c];
      // The base two logarithm read straight from the float's bits: exact enough for a colour.
      const bitsOf = pop[c];
      const log = bitsOf === 0 ? -100 : (bitsOf - 0x3f800000) / 8388608 - this.logArea[(c / WIDTH) | 0];
      const v = (log + 4) * 16;
      density[c] = v <= 0 ? 0 : v >= 255 ? 255 : v;
    }
    this.spread(out, 4);
    this.spread(density, 1);
  }

  packAhead(snapshot: WorldSnapshot): void {
    const { flood, advanced, ash } = snapshot.cells;
    const out = this.ahead;
    const land = this.layers.land;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      out[c * 4] = flood ? flood[c] : 0;
      out[c * 4 + 1] = advanced ? advanced[c] : 0;
      out[c * 4 + 2] = ash ? ash[c] : 0;
    }
    this.spread(out, 4);
  }

  /** Carries one byte a square out over the shore, as the rest is. */
  carry(data: Uint8Array): void {
    this.spread(data, 1);
  }

  packIds(source: Uint16Array, into: Uint16Array): void {
    into.set(source);
    this.spread(into, 1);
  }

  /** Kept for callers that want one number the slow way, such as tests. */
  densityByte(people: number, cell: number): number {
    this.float[0] = people;
    const log = this.bits[0] === 0 ? -100 : (this.bits[0] - 0x3f800000) / 8388608 - this.logArea[(cell / WIDTH) | 0];
    return Math.min(255, Math.max(0, (log + 4) * 16)) | 0;
  }
}

/** How modern the built world looks, 0 for the first towns to 1 for today. */
export function eraOf(year: number): number {
  const stops: [number, number][] = [
    [-3000, 0],
    [0, 0.25],
    [1500, 0.5],
    [1850, 0.75],
    [1960, 1],
  ];
  if (year <= stops[0][0]) return 0;
  for (let i = 1; i < stops.length; i++) {
    if (year < stops[i][0]) return stops[i - 1][1] + ((year - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0])) * (stops[i][1] - stops[i - 1][1]);
  }
  return 1;
}

/** Lines are sorted into strips of longitude this wide, so that a close view draws only its own. */
const BAND_DEGREES = 5;
const BANDS = 360 / BAND_DEGREES;

export interface SortedSegments {
  /** The same records, ordered by weight class and then by longitude band. */
  data: Float32Array;
  /** Falling weights that divide the classes; lighter lines than the last make one more class. */
  thresholds: number[];
  /** Where each band of each class starts, with one more entry for the end. */
  starts: Uint32Array;
  /** The widest stretch of longitude a single segment covers. */
  reach: number;
}

/**
 * Orders line segments (eight floats each: two ends, distance, weight, two spare) so that a view
 * can skip the lines too light for its zoom and the ones off to the side without testing each.
 */
export function sortSegments(data: Float32Array, thresholds: number[]): SortedSegments {
  const count = data.length / 8;
  const classes = thresholds.length + 1;
  const keys = new Uint16Array(count);
  const starts = new Uint32Array(classes * BANDS + 1);
  let reach = 0;
  for (let i = 0; i < count; i++) {
    const west = Math.min(data[i * 8], data[i * 8 + 2]);
    const weight = data[i * 8 + 5];
    let cls = 0;
    while (cls < thresholds.length && weight < thresholds[cls]) cls++;
    const band = Math.min(BANDS - 1, Math.max(0, Math.floor((west + 180) / BAND_DEGREES)));
    keys[i] = cls * BANDS + band;
    starts[keys[i] + 1]++;
    reach = Math.max(reach, Math.abs(data[i * 8 + 2] - data[i * 8]));
  }
  for (let k = 0; k < classes * BANDS; k++) starts[k + 1] += starts[k];
  const next = starts.slice(0, classes * BANDS);
  const sorted = new Float32Array(data.length);
  for (let i = 0; i < count; i++) sorted.set(data.subarray(i * 8, i * 8 + 8), next[keys[i]]++ * 8);
  return { data: sorted, thresholds, starts, reach };
}

/**
 * The runs of segments to draw for a stretch of longitude and a least weight, as pairs of first
 * segment and count. Lines of the lightest class that qualifies may still fall below the weight.
 */
export function segmentRuns(sorted: SortedSegments, west: number, east: number, minWeight: number): number[] {
  const runs: number[] = [];
  const from = Math.floor((west - sorted.reach + 180) / BAND_DEGREES);
  const to = Math.floor((east + 180) / BAND_DEGREES);
  if (to < 0 || from >= BANDS) return runs;
  const first = Math.max(0, from);
  const last = Math.min(BANDS - 1, to);
  for (let cls = 0; cls <= sorted.thresholds.length; cls++) {
    if (cls > 0 && sorted.thresholds[cls - 1] <= minWeight) break;
    const start = sorted.starts[cls * BANDS + first];
    const end = sorted.starts[cls * BANDS + last + 1];
    if (end > start) runs.push(start, end - start);
  }
  return runs;
}
