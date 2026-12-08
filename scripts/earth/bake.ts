/**
 * Bakes open geographic data into the game's 0.25 degree Earth.
 *
 *   bun scripts/earth/bake.ts <folder with the raw files>
 *
 * Raw files (sources and licences in public/data/ATTRIBUTION.md):
 *   etopo5.asc     NOAA ETOPO1 through ERDDAP etopo180.esriAscii?altitude[2:5:10799][2:5:21599]
 *   ne_50m_land, ne_50m_lakes, ne_50m_rivers_lake_centerlines, ne_50m_geography_regions_polys,
 *   ne_50m_geography_marine_polys (.geojson, Natural Earth)
 *   koppen.tif     Beck et al. 2023, 1901_1930/koppen_geiger_0p1.tif
 *   climate.nc     Beck et al. 2023, 1901_1930/ensemble_mean_0p5.nc
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';
import * as h5wasm from 'h5wasm/node';
import { AROUND, CELLS, HEIGHT, WIDTH, cellAt, cellIndex, cellLat, cellLon, cellX, cellY } from '../../src/shared/grid.ts';
import { BEASTS, Biome, CROPS, Flag, RESOURCES, beastBit, cropBit, resourceBit, type Feature, type FeatureKind } from '../../src/shared/earth.ts';
import { roll } from '../../src/shared/rng.ts';
import { DEPOSITS, WILD_BEASTS, WILD_CROPS, type Patch } from './deposits.ts';

const raw = process.argv[2];
if (!raw) throw new Error('usage: bun scripts/earth/bake.ts <raw data folder>');
const out = join(import.meta.dir, '../../public/data');

type Ring = Array<[number, number]>;
interface Shape {
  properties: Record<string, unknown>;
  polygons: Ring[][];
}

function geojson(name: string): { properties: Record<string, unknown>; geometry: { type: string; coordinates: any } | null }[] {
  return JSON.parse(readFileSync(join(raw, name), 'utf8')).features;
}

function polygons(name: string): Shape[] {
  return geojson(name).flatMap((f) => {
    if (!f.geometry) return [];
    const list: Ring[][] = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    return [{ properties: f.properties, polygons: list }];
  });
}

/** Longitudes where the horizontal line at `lat` crosses a polygon's rings, sorted. */
function crossings(rings: Ring[], lat: number): number[] {
  const xs: number[] = [];
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i];
      const [bx, by] = ring[j];
      if (ay > lat !== by > lat) xs.push(ax + ((lat - ay) / (by - ay)) * (bx - ax));
    }
  }
  return xs.sort((a, b) => a - b);
}

function latRange(rings: Ring[]): [number, number] {
  let lo = 90;
  let hi = -90;
  for (const [, y] of rings[0]) {
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  return [lo, hi];
}

/** How many of `n` by `n` sample points of each cell fall inside the polygons. */
function coverage(shapes: Shape[], n: number): Uint8Array {
  const hits = new Uint8Array(CELLS);
  const cols = WIDTH * n;
  const step = 0.25 / n;
  const row = new Uint8Array(cols);
  const byRow: Ring[][][] = Array.from({ length: HEIGHT * n }, () => []);
  for (const shape of shapes) {
    for (const rings of shape.polygons) {
      const [lo, hi] = latRange(rings);
      const from = Math.max(0, Math.floor((90 - hi) / step - 0.5));
      const to = Math.min(HEIGHT * n - 1, Math.ceil((90 - lo) / step - 0.5));
      for (let r = from; r <= to; r++) byRow[r].push(rings);
    }
  }
  for (let r = 0; r < HEIGHT * n; r++) {
    const lat = 90 - (r + 0.5) * step;
    row.fill(0);
    for (const rings of byRow[r]) {
      const xs = crossings(rings, lat);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const a = Math.max(0, Math.ceil((xs[i] + 180) / step - 0.5));
        const b = Math.min(cols - 1, Math.floor((xs[i + 1] + 180) / step - 0.5));
        for (let c = a; c <= b; c++) row[c] = 1;
      }
    }
    const y = (r / n) | 0;
    for (let c = 0; c < cols; c++) if (row[c]) hits[y * WIDTH + ((c / n) | 0)]++;
  }
  return hits;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

// Height: three by three samples a cell, five arc minutes apart

const FINE = WIDTH * 3;
const fine = new Int16Array(FINE * HEIGHT * 3);
{
  const lines = readFileSync(join(raw, 'etopo5.asc'), 'utf8').split('\n');
  let first = 0;
  while (/^[a-z_]/i.test(lines[first])) first++;
  for (let y = 0; y < HEIGHT * 3; y++) {
    const values = lines[first + y].trim().split(/\s+/);
    if (values.length !== FINE) throw new Error(`elevation row ${y} has ${values.length} values`);
    for (let x = 0; x < FINE; x++) fine[y * FINE + x] = clamp(Number(values[x]), -11000, 9000);
  }
}

// Land and water

const landShapes = polygons('ne_50m_land.geojson');
const lakeShapes = polygons('ne_50m_lakes.geojson');
const landCover = coverage(landShapes, 4);
const lakeCover = coverage(lakeShapes, 4);
const land = new Uint8Array(CELLS);
const lake = new Uint8Array(CELLS);
const elevation = new Int16Array(CELLS);
/** Height difference between the highest and lowest sample inside a land cell. */
const relief = new Int16Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (lakeCover[c] >= 9) lake[c] = 1;
  else if (landCover[c] >= 7) land[c] = 1;
  const samples: number[] = [];
  for (let k = 0; k < 9; k++) samples.push(fine[(cellY(c) * 3 + ((k / 3) | 0)) * FINE + cellX(c) * 3 + (k % 3)]);
  // A coastal land cell should not be pulled down by the sea bed beside it, nor the reverse.
  const own = samples.filter((v) => (land[c] || lake[c] ? v > -50 : v < 0));
  const used = own.length ? own : samples;
  elevation[c] = Math.round(used.reduce((a, b) => a + b, 0) / used.length);
  if (land[c]) relief[c] = Math.max(...used) - Math.min(...used);
  else if (!lake[c] && elevation[c] > -1) elevation[c] = -1;
}

// Climate

const koppenImage = await (await fromFile(join(raw, 'koppen.tif'))).getImage();
const [koppen] = (await koppenImage.readRasters()) as unknown as Uint8Array[];
const climate = new Uint8Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (!land[c]) continue;
  const west = cellX(c) * 0.25;
  const north = cellY(c) * 0.25;
  const votes = new Map<number, number>();
  for (let reach = 0; reach < 8 && !votes.size; reach++) {
    const span = 0.25 + reach * 0.25;
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        const lonFrom = west + 0.125 - span / 2 + ((i + 0.5) / 4) * span;
        const latFrom = north + 0.125 - span / 2 + ((j + 0.5) / 4) * span;
        const px = ((Math.floor(lonFrom * 10) % 3600) + 3600) % 3600;
        const py = clamp(Math.floor(latFrom * 10), 0, 1799);
        const v = koppen[py * 3600 + px];
        if (v) votes.set(v, (votes.get(v) ?? 0) + 1);
      }
    }
  }
  climate[c] = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (Math.abs(cellLat(c)) > 66 ? 29 : 3);
}

await h5wasm.ready;
const nc = new h5wasm.File(join(raw, 'climate.nc'), 'r');
const monthlyT = (nc.get('air_temperature') as unknown as { value: Float32Array }).value;
const monthlyP = (nc.get('precipitation') as unknown as { value: Float32Array }).value;
const COARSE = 720 * 360;

/** Fills gaps (sea, small islands) from neighbouring values so interpolation never meets them. */
function spread(values: Float32Array): Float32Array {
  const filled = values.slice();
  for (let pass = 0; pass < 24; pass++) {
    const next = filled.slice();
    for (let y = 0; y < 360; y++) {
      for (let x = 0; x < 720; x++) {
        if (!Number.isNaN(filled[y * 720 + x])) continue;
        let sum = 0;
        let n = 0;
        for (const [dx, dy] of AROUND) {
          const yy = y + dy;
          if (yy < 0 || yy >= 360) continue;
          const v = filled[yy * 720 + ((x + dx + 720) % 720)];
          if (!Number.isNaN(v)) {
            sum += v;
            n++;
          }
        }
        if (n) next[y * 720 + x] = sum / n;
      }
    }
    filled.set(next);
  }
  for (let i = 0; i < filled.length; i++) if (Number.isNaN(filled[i])) filled[i] = 0;
  return filled;
}

const coarse = { mean: new Float32Array(COARSE), cold: new Float32Array(COARSE), warm: new Float32Array(COARSE), rain: new Float32Array(COARSE), height: new Float32Array(COARSE) };
for (let i = 0; i < COARSE; i++) {
  let sum = 0;
  let lo = 99;
  let hi = -99;
  let rain = 0;
  let valid = true;
  for (let m = 0; m < 12; m++) {
    const t = monthlyT[m * COARSE + i];
    const p = monthlyP[m * COARSE + i];
    if (t < -9000 || p < -9000) {
      valid = false;
      break;
    }
    sum += t;
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
    rain += p;
  }
  coarse.mean[i] = valid ? sum / 12 : NaN;
  coarse.cold[i] = valid ? lo : NaN;
  coarse.warm[i] = valid ? hi : NaN;
  coarse.rain[i] = valid ? rain : NaN;
  const x = i % 720;
  const y = (i / 720) | 0;
  let h = 0;
  let n = 0;
  for (let k = 0; k < 4; k++) {
    const c = (y * 2 + (k >> 1)) * WIDTH + x * 2 + (k & 1);
    if (land[c]) {
      h += elevation[c];
      n++;
    }
  }
  coarse.height[i] = valid && n ? h / n : NaN;
}
const fields = { mean: spread(coarse.mean), cold: spread(coarse.cold), warm: spread(coarse.warm), rain: spread(coarse.rain), height: spread(coarse.height) };

/** Bilinear sample of a half degree field at a quarter degree cell centre. */
function sample(field: Float32Array, c: number): number {
  const fx = (cellLon(c) + 180) / 0.5 - 0.5;
  const fy = clamp((90 - cellLat(c)) / 0.5 - 0.5, 0, 359);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (x: number, y: number) => field[Math.min(359, y) * 720 + ((x + 720) % 720)];
  return (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
}

const tempMean = new Int8Array(CELLS);
const tempCold = new Int8Array(CELLS);
const tempWarm = new Int8Array(CELLS);
const rain = new Uint16Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (land[c] || lake[c]) {
    // Cooler higher up than the coarse climate cell, warmer lower down.
    const lapse = 0.0062 * (sample(fields.height, c) - elevation[c]);
    tempMean[c] = clamp(Math.round(sample(fields.mean, c) + lapse), -90, 60);
    tempCold[c] = clamp(Math.round(sample(fields.cold, c) + lapse), -90, 60);
    tempWarm[c] = clamp(Math.round(sample(fields.warm, c) + lapse), -90, 60);
    rain[c] = clamp(Math.round(sample(fields.rain, c)), 0, 12000);
  } else {
    // Sea temperature by latitude, for the look of the water and for sea ice.
    const lat = Math.abs(cellLat(c)) / 90;
    const t = Math.round(28 - 44 * lat * lat);
    tempMean[c] = t;
    tempCold[c] = clamp(t - Math.round(8 * lat), -40, 40);
    tempWarm[c] = clamp(t + Math.round(8 * lat), -40, 40);
  }
}

// Shape of the land

const rugged = new Uint8Array(CELLS);
const coast = new Uint8Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (!land[c]) continue;
  let most = 0;
  for (const [dx, dy] of AROUND) {
    const n = cellIndex(cellX(c) + dx, cellY(c) + dy);
    if (n < 0) continue;
    if (!land[n] && !lake[n]) coast[c] = 1;
    else most = Math.max(most, Math.abs(elevation[n] - elevation[c]));
  }
  rugged[c] = Math.min(255, Math.round(Math.max(most / 6, relief[c] / 8)));
}

const biome = new Uint8Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (lake[c]) biome[c] = Biome.Lake;
  else if (!land[c]) biome[c] = Biome.Ocean;
  else {
    const k = climate[c];
    const wet = rain[c];
    let b: number;
    if (k === 30) b = Biome.Ice;
    else if (elevation[c] > 4800 || (elevation[c] > 2500 && tempWarm[c] < 8)) b = Biome.Alpine;
    // High tropical country is open grazing land, not tundra.
    else if (k === 29) b = elevation[c] > 2500 ? (wet > 600 ? Biome.Grassland : Biome.Steppe) : Biome.Tundra;
    else if (k <= 2) b = Biome.Jungle;
    else if (k === 3) b = Biome.Savanna;
    else if (k <= 5) b = Biome.Desert;
    else if (k === 6) b = wet > 500 ? Biome.Savanna : Biome.Steppe;
    else if (k === 7) b = Biome.Steppe;
    else if (k <= 10) b = Biome.Mediterranean;
    else if (k <= 16) b = wet < 650 ? Biome.Grassland : Biome.Forest;
    else if (k <= 18) b = wet < 450 ? Biome.Steppe : Biome.Forest;
    else if (k === 21 || k === 22) b = wet < 620 ? Biome.Grassland : Biome.Forest;
    else if (k === 25 || k === 26) b = wet < 520 ? Biome.Grassland : Biome.Forest;
    else b = Biome.Taiga;
    biome[c] = b;
  }
}

// Names

const features: Feature[] = [{ name: '', kind: 'region', lon: 0, lat: 0, rank: 9 }];

function ringArea(ring: Ring): number {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return Math.abs(a) / 2;
}

/** A point well inside the largest part of a shape: the middle of its widest span. */
function labelPoint(list: Ring[][]): [number, number] {
  const largest = list.reduce((a, b) => (ringArea(b[0]) > ringArea(a[0]) ? b : a));
  const [lo, hi] = latRange(largest);
  let best: [number, number] = [largest[0][0][0], largest[0][0][1]];
  let width = -1;
  for (const f of [0.5, 0.4, 0.6, 0.3, 0.7]) {
    const lat = lo + (hi - lo) * f;
    const xs = crossings(largest, lat);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const w = (xs[i + 1] - xs[i]) * (f === 0.5 ? 1.25 : 1);
      if (w > width) {
        width = w;
        best = [(xs[i] + xs[i + 1]) / 2, lat];
      }
    }
  }
  return best;
}

const round = (v: number) => Math.round(v * 100) / 100;

function addFeature(name: string, kind: FeatureKind, at: [number, number], rank: number): number {
  features.push({ name, kind, lon: round(at[0]), lat: round(at[1]), rank: clamp(Math.round(rank), 0, 6) });
  return features.length - 1;
}

const REGION_KINDS: Record<string, FeatureKind> = {
  'Range/mtn': 'mountains',
  Desert: 'desert',
  Plain: 'plain',
  Basin: 'plain',
  Lowland: 'plain',
  Delta: 'plain',
  Valley: 'plain',
  Plateau: 'plateau',
  'Pen/cape': 'peninsula',
  Peninsula: 'peninsula',
  Island: 'island',
  'Island group': 'island',
  Geoarea: 'region',
  Tundra: 'region',
  Wetlands: 'region',
  Foothills: 'region',
  Gorge: 'region',
  Isthmus: 'region',
  Coast: 'region',
};

const region = new Uint16Array(CELLS);

/** Paints each shape's feature id over its cells, large shapes first so small ones win. */
function paint(list: { id: number; polygons: Ring[][] }[], allowed: (c: number) => boolean): void {
  const sized = list.map((s) => ({ ...s, area: s.polygons.reduce((a, p) => a + ringArea(p[0]), 0) })).sort((a, b) => b.area - a.area);
  for (const shape of sized) {
    for (const rings of shape.polygons) {
      const [lo, hi] = latRange(rings);
      for (let y = Math.max(0, Math.floor((90 - hi) * 4)); y <= Math.min(HEIGHT - 1, Math.ceil((90 - lo) * 4)); y++) {
        const xs = crossings(rings, 90 - (y + 0.5) * 0.25);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          for (let x = Math.max(0, Math.ceil((xs[i] + 180) * 4 - 0.5)); x <= Math.min(WIDTH - 1, Math.floor((xs[i + 1] + 180) * 4 - 0.5)); x++) {
            if (allowed(y * WIDTH + x)) region[y * WIDTH + x] = shape.id;
          }
        }
      }
    }
  }
}

{
  const lands: { id: number; polygons: Ring[][] }[] = [];
  for (const shape of polygons('ne_50m_geography_regions_polys.geojson')) {
    const p = shape.properties;
    const kind = REGION_KINDS[p.FEATURECLA as string];
    const name = (p.NAME_EN ?? p.NAME) as string | null;
    if (!kind || !name) continue;
    lands.push({ id: addFeature(name, kind, labelPoint(shape.polygons), p.SCALERANK as number), polygons: shape.polygons });
  }
  paint(lands, (c) => land[c] === 1);
  const seas: { id: number; polygons: Ring[][] }[] = [];
  for (const shape of polygons('ne_50m_geography_marine_polys.geojson')) {
    const p = shape.properties;
    const cla = p.featurecla as string;
    const name = (p.name_en ?? p.name) as string | null;
    if (!name || cla === 'reef' || cla === 'river') continue;
    seas.push({ id: addFeature(name, cla === 'ocean' ? 'ocean' : 'sea', labelPoint(shape.polygons), p.scalerank as number), polygons: shape.polygons });
  }
  paint(seas, (c) => !land[c]);
}

for (const shape of lakeShapes) {
  const name = (shape.properties.name_en ?? shape.properties.name) as string | null;
  if (!name) continue;
  const rank = shape.properties.scalerank as number;
  const id = addFeature(name, 'lake', labelPoint(shape.polygons), rank + 1);
  paint([{ id, polygons: shape.polygons }], (c) => lake[c] === 1);
}

// Rivers

const river = new Uint8Array(CELLS);
const riverName = new Uint16Array(CELLS);
const rivers: { feature: number; size: number; points: number[] }[] = [];
{
  const named = new Map<string, { rank: number; longest: Ring; segments: { line: Ring; size: number }[] }>();
  let anonymous = 0;
  for (const f of geojson('ne_50m_rivers_lake_centerlines.geojson')) {
    if (!f.geometry) continue;
    const lines: Ring[] = (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : (f.geometry.coordinates as Ring[])).filter((line: Ring) => line?.length > 1);
    if (!lines.length) continue;
    const rank = f.properties.scalerank as number;
    const size = rank <= 2 ? 3 : rank <= 5 ? 2 : 1;
    const name = ((f.properties.name_en ?? f.properties.name) as string | null) ?? `#${anonymous++}`;
    const entry = named.get(name) ?? { rank, longest: lines[0], segments: [] };
    entry.rank = Math.min(entry.rank, rank);
    for (const line of lines) {
      if (line.length > entry.longest.length) entry.longest = line;
      entry.segments.push({ line, size });
    }
    named.set(name, entry);
  }
  for (const [name, entry] of [...named].sort((a, b) => b[1].rank - a[1].rank)) {
    const mid = entry.longest[entry.longest.length >> 1];
    const id = name.startsWith('#') ? 0 : addFeature(name, 'river', [mid[0], mid[1]], entry.rank);
    for (const { line, size } of entry.segments) {
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1];
        const [bx, by] = line[i];
        const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / 0.1));
        for (let s = 0; s <= steps; s++) {
          const c = cellAt(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
          if (land[c] && size >= river[c]) {
            river[c] = size;
            if (id) riverName[c] = id;
          }
        }
      }
      rivers.push({ feature: id, size, points: line.flatMap(([x, y]) => [round(x), round(y)]) });
    }
  }
}

// What the land offers

const BASE_FERTILITY = [0, 0, 0, 0.01, 0.12, 0.6, 0.7, 0.62, 0.3, 0.03, 0.45, 0.32, 0.06];
const inBox = (c: number, west: number, east: number, south: number, north: number) => {
  const lon = cellLon(c);
  const lat = cellLat(c);
  return lon >= west && lon <= east && lat >= south && lat <= north;
};

const fertility = new Uint8Array(CELLS);
const disease = new Uint8Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (!land[c]) continue;
  let f = BASE_FERTILITY[biome[c]];
  if (tempWarm[c] < 10) f *= 0.15;
  else if (tempWarm[c] < 14) f *= 0.55;
  if (rain[c] > 2800) f *= 0.8;
  f *= 1 - (rugged[c] / 255) * 0.7;
  if (biome[c] !== Biome.Ice && tempWarm[c] >= 14) f += [0, 0.08, 0.2, 0.42][river[c]] * (1 - rugged[c] / 400);
  if (inBox(c, 105, 119, 33, 40)) f += 0.15;
  if (inBox(c, 28, 55, 47, 54) && biome[c] === Biome.Grassland) f += 0.14;
  if (inBox(c, 105, 115, -9, -6)) f += 0.22;
  if (inBox(c, 76, 90, 22, 28)) f += 0.12;
  if (coast[c]) f += 0.03;
  // Flood plains reach past the one cell a river line crosses, which matters where it is dry.
  if (!river[c] && (biome[c] === Biome.Desert || biome[c] === Biome.Steppe)) {
    let near = 0;
    for (const [dx, dy] of AROUND) {
      const n = cellIndex(cellX(c) + dx, cellY(c) + dy);
      if (n >= 0) near = Math.max(near, river[n]);
    }
    f += [0, 0, 0.1, 0.24][near] * (1 - rugged[c] / 400);
  }
  fertility[c] = Math.round(clamp(f, 0, 1) * 255);

  let d = clamp((tempCold[c] - 8) / 16, 0, 1) * clamp((rain[c] - 400) / 1400, 0, 1);
  if (inBox(c, -18, 45, -22, 18) && biome[c] !== Biome.Desert) d += 0.35;
  if (tempMean[c] > 20) d += river[c] * 0.05;
  if (elevation[c] > 1500) d *= 0.4;
  disease[c] = Math.round(clamp(d, 0, 1) * 255);
}

const inPatches = (c: number, patches: Patch[]) => {
  const lon = cellLon(c);
  const lat = cellLat(c);
  return patches.some(([x, y, w, h]) => ((lon - x) / w) ** 2 + ((lat - y) / h) ** 2 <= 1);
};

const crops = new Uint8Array(CELLS);
const beasts = new Uint8Array(CELLS);
const resources = new Uint16Array(CELLS);
for (let c = 0; c < CELLS; c++) {
  if (!land[c] || biome[c] === Biome.Ice) continue;
  const barren = (biome[c] === Biome.Desert && !river[c]) || biome[c] === Biome.Tundra;
  if (!barren) for (const crop of CROPS) if (inPatches(c, WILD_CROPS[crop])) crops[c] |= cropBit(crop);
  for (const beast of BEASTS) if (inPatches(c, WILD_BEASTS[beast])) beasts[c] |= beastBit(beast);

  const x = cellX(c);
  const y = cellY(c);
  // Patchy at a scale of a couple of degrees, so common materials are not everywhere at once.
  const patch = (salt: number) => roll(salt, x >> 3, y >> 3);
  if (river[c] || (rain[c] > 400 && rugged[c] < 60 && patch(11) < 0.5)) resources[c] |= resourceBit('clay');
  if (rugged[c] > 25 || patch(12) < 0.18) resources[c] |= resourceBit('stone');
  if (patch(13) < 0.22) resources[c] |= resourceBit('flint');
  if (patch(14) < 0.07 || (biome[c] === Biome.Taiga && patch(15) < 0.2)) resources[c] |= resourceBit('iron');
  if (coast[c] && tempMean[c] > 8 && patch(16) < 0.5) resources[c] |= resourceBit('salt');
  for (const resource of RESOURCES) {
    const list = DEPOSITS[resource];
    if (!list) continue;
    const lon = cellLon(c);
    const lat = cellLat(c);
    if (list.some(([fx, fy, r]) => (lon - fx) ** 2 + (lat - fy) ** 2 <= r * r) && roll(17 + RESOURCES.indexOf(resource), x, y) < 0.55) {
      resources[c] |= resourceBit(resource);
    }
  }
}

// Landmasses, and which of them already have people

const landmass = new Uint16Array(CELLS);
const sizes: number[] = [];
const members: number[][] = [];
{
  const seen = new Int32Array(CELLS).fill(-1);
  for (let c = 0; c < CELLS; c++) {
    if (!land[c] || seen[c] >= 0) continue;
    const id = members.length;
    const stack = [c];
    const cells: number[] = [];
    seen[c] = id;
    while (stack.length) {
      const at = stack.pop()!;
      cells.push(at);
      for (const [dx, dy] of AROUND) {
        const n = cellIndex(cellX(at) + dx, cellY(at) + dy);
        if (n >= 0 && land[n] && seen[n] < 0) {
          seen[n] = id;
          stack.push(n);
        }
      }
    }
    members.push(cells);
  }
  members.sort((a, b) => b.length - a.length);
  members.forEach((cells, i) => {
    sizes.push(cells.length);
    for (const c of cells) landmass[c] = Math.min(65535, i + 1);
  });
}

/** Places nobody had reached in 10,000 BCE: [west, east, south, north]. */
const EMPTY: [number, number, number, number][] = [
  [-180, 180, -90, -56], // Antarctica
  [-74, -11, 59, 84], // Greenland
  [-25, -13, 63, 67], // Iceland
  [43, 51, -26, -11.5], // Madagascar
  [165, 180, -48, -34], // New Zealand
  [155, 180, -30, 22], // western Pacific
  [-180, -130, -30, 30], // Polynesia and Hawaii
  [-130, -86, -35, 5], // eastern Pacific
  [-85, -59, 10, 27], // Caribbean islands (the mainland is handled by size)
  [-35, -10, 14, 41], // Atlantic islands
  [45, 80, -52, -3], // Indian Ocean islands
  [-62, -34, -60, -50], // Falklands and South Georgia
  [8, 70, 74, 83], // Svalbard and Franz Josef Land
];
const peopled = new Uint8Array(CELLS);
members.forEach((cells) => {
  const c = cells[cells.length >> 1];
  const huge = cells.length > 6000;
  const empty = !huge && EMPTY.some(([w, e, s, n]) => inBox(c, w, e, s, n));
  const antarctic = cellLat(c) < -56;
  const greenland = inBox(c, -74, -11, 59, 84) && cells.length > 2000;
  if (!empty && !antarctic && !greenland) for (const cell of cells) peopled[cell] = 1;
});

const flags = new Uint8Array(CELLS);
for (let c = 0; c < CELLS; c++) flags[c] = (land[c] ? Flag.Land : 0) | (coast[c] ? Flag.Coast : 0) | (peopled[c] ? Flag.Peopled : 0);

// Write

const layers = { elevation, flags, biome, climate, tempMean, tempCold, tempWarm, rain, rugged, river, fertility, disease, crops, beasts, resources, region, riverName, landmass };
const header: { name: string; type: string; offset: number }[] = [];
let offset = 0;
for (const [name, array] of Object.entries(layers)) {
  header.push({ name, type: array.constructor.name, offset });
  offset += Math.ceil(array.byteLength / 8) * 8;
}
const json = new TextEncoder().encode(JSON.stringify({ width: WIDTH, height: HEIGHT, layers: header }));
const start = Math.ceil((8 + json.length) / 8) * 8;
const bytes = new Uint8Array(start + offset);
bytes.set([0x48, 0x52, 0x54, 0x48]);
new DataView(bytes.buffer).setUint32(4, json.length, true);
bytes.set(json, 8);
Object.values(layers).forEach((array, i) => bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength), start + header[i].offset));

const simplify = (ring: Ring) => {
  const points: number[] = [round(ring[0][0]), round(ring[0][1])];
  for (let i = 1; i < ring.length; i++) {
    const [x, y] = ring[i];
    if (i === ring.length - 1 || Math.hypot(x - points[points.length - 2], y - points[points.length - 1]) > 0.06) points.push(round(x), round(y));
  }
  return points;
};
const vectors = {
  features,
  coasts: landShapes.flatMap((s) => s.polygons.flatMap((p) => p.map(simplify))),
  lakes: lakeShapes.filter((s) => (s.properties.scalerank as number) <= 3 || s.polygons.some((p) => ringArea(p[0]) > 0.3)).flatMap((s) => s.polygons.map((p) => simplify(p[0]))),
  rivers,
};

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'earth.hbin'), gzipSync(bytes, { level: 9 }));
writeFileSync(join(out, 'earth.json'), JSON.stringify(vectors));

const landCells = land.reduce((a, b) => a + b, 0);
console.log(`land cells ${landCells}, landmasses ${members.length}, largest ${sizes.slice(0, 5).join(', ')}`);
console.log(`features ${features.length}, river paths ${rivers.length}`);
console.log(`grid ${(bytes.length / 1e6).toFixed(1)} MB, packed ${(gzipSync(bytes).length / 1e6).toFixed(2)} MB, vectors ${(JSON.stringify(vectors).length / 1e6).toFixed(2)} MB`);
