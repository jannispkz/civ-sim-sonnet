/**
 * Geography the history runs on, derived once from the baked Earth and never changed by a run:
 * the habitable cells, provinces (the unit states, faiths and knowledge move in), the links
 * between them by land, river and sea, and what each cell can feed.
 *
 * Nothing here depends on the seed, so every history of the same Earth shares one copy.
 */
import { Biome, Flag, type Earth } from '../shared/earth.ts';
import { CELLS, CELL_DEGREES, HEIGHT, WIDTH, cellLat, cellLon } from '../shared/grid.ts';
import { roll } from '../shared/rng.ts';
import { Heap } from './heap.ts';
import { clamp, cos, greatCircleKm, pow, ramp } from './math.ts';

export const EdgeKind = {
  Land: 0,
  /** Land with a river running along the way. */
  River: 1,
  /** A short hop along a coast or across a strait: dugouts and rafts manage it. */
  Coast: 2,
  /** Open water within a few days: needs sails. */
  Sail: 3,
  /** An ocean: needs ocean navigation. */
  Ocean: 4,
} as const;

export const SITES = 3;

export interface Geo {
  /** Habitable cells: land that is not under ice. Arrays "per cell" below use this index. */
  n: number;
  cellOf: Int32Array;
  /** Grid cell to habitable index, -1 for sea and ice. */
  landOf: Int32Array;
  /** Eight neighbours of each cell in `AROUND` order, -1 where there is none. */
  near: Int32Array;
  area: Float32Array;
  /** The fertility layer of the Earth as it is, 0 to 1. */
  fert: Float32Array;
  /** What the soil gives a field: fertility less what hot rain washes out, more than in proportion on the best land, and never poor on silt. */
  soil: Float32Array;
  /** How much canals multiply a harvest: on a river, or on the level plain beside a large one; 0 where there is no water to lead. */
  canal: Float32Array;
  /** Share of a cell that stone tools cannot clear: much of a cool forest, nearly all of a cold grassland's sod, none of open or river land. */
  wooded: Float32Array;
  /** How much a warm field out of reach of new silt must rest for the ground to recover, 0 to 1. */
  fallow: Float32Array;
  /** Wild food for foragers, in people. */
  forage: Float32Array;
  /** People a cell feeds by herding alone at the simplest level. */
  herd: Float32Array;
  /** How much of a working year the winters leave, and the second harvest a warm climate allows on rain alone and with canals. */
  season: Float32Array;
  second: Float32Array;
  secondWet: Float32Array;
  /** 0 to 255 for each of the eight crops, 8 values per cell. */
  cropSuit: Uint8Array;
  natForest: Uint8Array;
  coastal: Uint8Array;

  P: number;
  prov: Uint16Array;
  provStart: Int32Array;
  provCells: Int32Array;
  /** Up to three settlement sites per province (cell indexes), -1 where there is none. */
  sites: Int32Array;
  pArea: Float32Array;
  pLon: Float32Array;
  pLat: Float32Array;
  pCoast: Uint8Array;
  pRugged: Float32Array;
  pRiver: Uint8Array;
  pFert: Float32Array;
  pBiome: Uint8Array;
  pDisease: Float32Array;
  pLandmass: Uint16Array;
  pPeopled: Uint8Array;
  pWildCrops: Uint8Array;
  /** Crops that grow well somewhere in the province. */
  pCropOk: Uint8Array;
  /** Per cell: a river runs through it. */
  river: Uint8Array;
  pWildBeasts: Uint8Array;
  pRes: Uint16Array;
  pTemp: Float32Array;
  /** For each link, how much of the way runs along a parallel: 1 due east or west, 0 due north or south. */
  edgeAlong: Float32Array;
  /** Which large landmass a province belongs to for independent invention, 0 for islands. */
  pGroup: Uint8Array;
  /** The `pGroup` of the largest landmass, where most of mankind has always known of each other. */
  mainland: number;
  groups: number;

  E: number;
  edgeStart: Int32Array;
  edgeTo: Int32Array;
  edgeKm: Float32Array;
  edgeKind: Uint8Array;
  /** 0 smooth to about 1.3 for mountains, jungle and desert. */
  edgeRough: Float32Array;
  edgeBack: Int32Array;
  /** Offset and length (in points) of a sea link's course in `seaPath`. */
  edgePath: Int32Array;
  edgePathLen: Uint8Array;
  seaPath: Float32Array;
}

const cache = new WeakMap<Earth, Geo>();

export function geoOf(earth: Earth): Geo {
  let geo = cache.get(earth);
  if (!geo) {
    geo = buildGeo(earth);
    cache.set(earth, geo);
  }
  return geo;
}

/** What canals add to a field on a minor, a major and a great river. */
const WATERED = [1, 1.5, 2.2, 3];
/** How much more than in proportion good soil feeds. */
const SOIL_POWER = 1.2;
/** What the worst ground on a flood plain still gives: the river lays down new soil every year. */
const SILT = 0.45;
/** Share of a cool forest and of a cold grassland that axes of stone and digging sticks cannot open. */
const SHUT_FOREST = 0.65;
const SHUT_SOD = 0.95;
const FORAGE = [0, 0, 0, 0.008, 0.02, 0.06, 0.05, 0.07, 0.025, 0.003, 0.06, 0.04, 0.006];
const GRASS = [0, 0, 0, 0.03, 0.04, 0.1, 0.3, 0.25, 0.25, 0.04, 0.2, 0.05, 0.15];
const FOREST = [0, 0, 0, 0.02, 0.85, 0.9, 0.1, 0.45, 0.03, 0, 0.25, 0.97, 0.1];
const HARD_GOING = [0, 0, 0, 0.2, 0.15, 0.05, 0, 0, 0, 0.25, 0.05, 0.3, 0.35];

/** Province seeds are placed so that each holds about this much farming potential. */
const PROVINCE_WEIGHT = 11;
const ZONE = 16;

function buildGeo(earth: Earth): Geo {
  const landOf = new Int32Array(CELLS).fill(-1);
  let n = 0;
  for (let c = 0; c < CELLS; c++) if (earth.flags[c] & Flag.Land && earth.biome[c] !== Biome.Ice) landOf[c] = n++;
  const cellOf = new Int32Array(n);
  for (let c = 0; c < CELLS; c++) if (landOf[c] >= 0) cellOf[landOf[c]] = c;

  const rowCos = new Float64Array(HEIGHT);
  for (let y = 0; y < HEIGHT; y++) rowCos[y] = cos(((90 - (y + 0.5) * CELL_DEGREES) * Math.PI) / 180);
  const side = CELL_DEGREES * 111.32;

  const near = new Int32Array(n * 8).fill(-1);
  const area = new Float32Array(n);
  const fert = new Float32Array(n);
  const soil = new Float32Array(n);
  const canal = new Float32Array(n);
  const wooded = new Float32Array(n);
  const fallow = new Float32Array(n);
  const forage = new Float32Array(n);
  const herd = new Float32Array(n);
  const season = new Float32Array(n);
  const second = new Float32Array(n);
  const secondWet = new Float32Array(n);
  const cropSuit = new Uint8Array(n * 8);
  const natForest = new Uint8Array(n);
  const coastal = new Uint8Array(n);
  const river = new Uint8Array(n);
  const score = new Float32Array(n);
  const weight = new Float32Array(n);
  const DX = [1, -1, 0, 0, 1, -1, 1, -1];
  const DY = [0, 0, 1, -1, 1, 1, -1, -1];
  for (let l = 0; l < n; l++) {
    const c = cellOf[l];
    const x = c % WIDTH;
    const y = (c / WIDTH) | 0;
    for (let d = 0; d < 8; d++) {
      const ny = y + DY[d];
      if (ny < 0 || ny >= HEIGHT) continue;
      near[l * 8 + d] = landOf[ny * WIDTH + ((x + DX[d] + WIDTH) % WIDTH)];
    }
    const biome = earth.biome[c];
    const coast = (earth.flags[c] & Flag.Coast) !== 0;
    const riverSize = earth.river[c];
    const f = earth.fertility[c] / 255;
    area[l] = side * side * rowCos[y];
    fert[l] = f;
    coastal[l] = coast ? 1 : 0;
    river[l] = earth.river[c];
    forage[l] = area[l] * FORAGE[biome] * (coast ? 2.2 : 1) * (1 + 0.5 * riverSize);
    herd[l] = area[l] * GRASS[biome] * (1 - 0.8 * (earth.disease[c] / 255));
    natForest[l] = Math.round(FOREST[biome] * 255);
    score[l] = f + 0.22 * riverSize + (coast ? 0.12 : 0) - (earth.rugged[c] / 255) * 0.3 + roll(91, c) * 0.04;
    weight[l] = rowCos[y] * (0.04 + f);

    const warm = earth.tempWarm[c];
    const mean = earth.tempMean[c];
    const cold = earth.tempCold[c];
    const rain = earth.rain[c];
    const steep = earth.rugged[c] / 255;
    // Rain is worth what the sun leaves of it: the same shower that keeps a cool country green
    // is gone in a week from a hot one. `wet` is rain against what the air could take up in a
    // year, about 0.2 in a desert, 0.5 in open grassland, 1 where forest closes.
    const wetness = (heat: number) => rain / (300 + 28 * heat + 0.9 * heat * heat);
    // Where the rain comes with the summer, as under a monsoon, the crop gets nearly all of it.
    const k = earth.climate[c];
    const monsoon = k === 2 || k === 3 || (k >= 11 && k <= 13) || (k >= 21 && k <= 24) ? 1.5 : 1;
    const wet = monsoon * wetness(Math.max(0, (2 * mean + warm) / 3));
    // A crop sown in autumn grows through the cool half of the year and needs less.
    const wetWinter = wetness(Math.max(0, Math.min((2 * mean + warm) / 3, (2 * mean + cold) / 3 + 3)));
    // Level ground beside a large river is its plain: silt from every flood, and water to lead off.
    let beside = riverSize;
    if (!beside && steep < 0.2) {
      for (let dy = -2; dy <= 2 && beside < 3; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= HEIGHT) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const size = earth.river[ny * WIDTH + ((x + dx + WIDTH) % WIDTH)];
          if (size >= 2 && (size === 3 || (dx >= -1 && dx <= 1 && dy >= -1 && dy <= 1)) && size > beside) beside = size;
        }
      }
    }
    const plain = riverSize ? 1 : beside ? 0.6 : 0;
    // Leading water to a field is worth most where the sky gives none. Where rain already
    // feeds the crop, a river adds its silt and a sure harvest in a bad year, no more.
    const thirst = Math.max(0.15, 1 - ramp(wet, 0.35, 0.9));
    canal[l] = riverSize ? 1 + (WATERED[riverSize] - 1) * thirst : beside === 3 ? 1 + 0.5 * thirst : beside === 2 ? 1 + 0.25 * thirst : 0;
    // Silt beside a river is open and light. Grass, scrub and tropical forest burn off for a
    // season's planting; the great trees and heavy soil of a cool forest, and the matted sod
    // of a cold grassland, do not.
    wooded[l] = (1 - plain) * ((biome === Biome.Forest || biome === Biome.Taiga) && cold < 14 ? SHUT_FOREST : biome === Biome.Grassland && cold < 5 ? SHUT_SOD : 0);
    // Where it is hot all year and rains hard, the goodness is washed out of the ground as fast
    // as it forms. Only fresh silt and young rock from the hills make it good.
    const leached = ramp(rain, 1000, 2200) * ramp(cold, 10, 18);
    const renewed = Math.max(plain, 0.8 * ramp(steep, 0.12, 0.4));
    // Good land feeds more than in proportion: it is worked harder and fails less often.
    soil[l] = Math.max(plain * SILT, pow(f * (1 - 0.82 * leached * (1 - renewed)), SOIL_POWER));
    fallow[l] = ramp(cold, 6, 18) * (1 - renewed);
    // A river waters its own banks. In a desert the fertility layer already knows where
    // there is ground water, so a fertile cell there has water too. Steppe has only its rain.
    const dry = Math.max(plain, biome === Biome.Desert ? clamp(f * 4, 0, 1) : 0);
    const watered = (lo: number, hi: number) => Math.max(ramp(wet, lo, hi), dry);
    // Rice gives its great harvests standing in water on level, banked fields; on a hillside in the rain it is one grain among others.
    const paddy = Math.max(plain, (1 - 0.7 * ramp(steep, 0.1, 0.4)) * ramp(wet, 0.9, 1.2));
    const suit = [
      /* wheat: a summer crop in cool country, a winter crop where summers are too hot */ Math.max(ramp(warm, 12, 17) * (1 - ramp(mean, 19, 25)) * watered(0.3, 0.55), ramp(cold, 3, 8) * (1 - ramp(cold, 15, 21)) * Math.max(ramp(wetWinter, 0.3, 0.55), dry)) * (1 - 0.7 * ramp(rain, 1400, 2400)),
      /* rice */ ramp(warm, 20, 25) * Math.max(ramp(wet, 0.8, 1.1), plain ? 0.85 : 0) * (0.45 + 0.55 * paddy),
      /* millet */ ramp(warm, 17, 22) * watered(0.22, 0.42) * (1 - ramp(rain, 1100, 1800)),
      /* maize: a hot summer, or the long even season of high country in the tropics */ Math.max(ramp(warm, 18, 24), ramp(mean, 12, 16) * ramp(cold, 8, 12)) * watered(0.42, 0.72) * (1 - 0.3 * ramp(rain, 2500, 3500)),
      /* potato */ ramp(warm, 9, 13) * (1 - ramp(warm, 22, 27)) * watered(0.45, 0.75),
      /* sorghum */ ramp(mean, 17, 22) * watered(0.25, 0.48) * (1 - ramp(rain, 1200, 1800)),
      /* yam */ ramp(mean, 21, 24) * ramp(wet, 0.75, 1.05),
      /* squash */ ramp(warm, 16, 20) * watered(0.42, 0.72),
    ];
    for (let k = 0; k < 8; k++) cropSuit[l * 8 + k] = Math.round(suit[k] * 255);
    // Hard winters shorten the working year, and where the year as a whole is below freezing
    // the ground never thaws deep enough to plough. Where it never gets cold and there is
    // water, a second crop follows the first.
    // A cool summer ripens a thinner crop than a hot one.
    season[l] = (0.6 + 0.4 * ramp(cold, -15, 0)) * ramp(mean, -4, 4) * (0.4 + 0.6 * ramp(warm, 15, 25));
    second[l] = 0.9 * ramp(cold, 6, 18) * ramp(wet / monsoon, 0.6, 1);
    secondWet[l] = 0.9 * ramp(cold, 6, 18);
  }

  // Provinces: seeds from a quadtree that splits wherever the land can feed many people, then
  // every cell joins the seed it is nearest to over the terrain.
  const seeds: number[] = [];
  const placeSeeds = (x0: number, y0: number, size: number): void => {
    let total = 0;
    let count = 0;
    let best = -1;
    for (let y = y0; y < y0 + size; y++) {
      for (let x = x0; x < x0 + size; x++) {
        const l = landOf[y * WIDTH + x];
        if (l < 0) continue;
        count++;
        total += weight[l];
        if (best < 0 || score[l] > score[best]) best = l;
      }
    }
    if (!count) return;
    if (size > 4 && total > PROVINCE_WEIGHT) {
      const half = size >> 1;
      placeSeeds(x0, y0, half);
      placeSeeds(x0 + half, y0, half);
      placeSeeds(x0, y0 + half, half);
      placeSeeds(x0 + half, y0 + half, half);
      return;
    }
    // A sliver of coast inside a block joins its neighbours instead (islands are caught below).
    if (count < Math.max(2, (size * size) >> 3)) return;
    seeds.push(best);
  };
  for (let y = 0; y < HEIGHT; y += 16) for (let x = 0; x < WIDTH; x += 16) placeSeeds(x, y, 16);

  const owner = new Int32Array(n).fill(-1);
  const reach = new Float32Array(n).fill(Infinity);
  const heap = new Heap(n);
  const rugged = (l: number) => earth.rugged[cellOf[l]] / 255;
  const grow = (): void => {
    while (heap.size) {
      const l = heap.pop();
      const at = heap.key;
      if (at > reach[l]) continue;
      const cl = rowCos[(cellOf[l] / WIDTH) | 0];
      for (let d = 0; d < 8; d++) {
        const m = near[l * 8 + d];
        if (m < 0) continue;
        const length = d < 2 ? cl : d < 4 ? 1 : Math.sqrt(1 + cl * cl);
        const cost = at + length * (1 + 1.25 * (rugged(l) + rugged(m)));
        if (cost < reach[m]) {
          reach[m] = cost;
          owner[m] = owner[l];
          heap.push(cost, m);
        }
      }
    }
  };
  seeds.forEach((l, p) => {
    owner[l] = p;
    reach[l] = 0;
    heap.push(0, l);
  });
  grow();
  // Islands too small to have earned a seed become one province each.
  for (let l = 0; l < n; l++) {
    if (owner[l] >= 0) continue;
    const members = [l];
    owner[l] = -2;
    let best = l;
    for (let i = 0; i < members.length; i++) {
      const at = members[i];
      if (score[at] > score[best]) best = at;
      for (let d = 0; d < 8; d++) {
        const m = near[at * 8 + d];
        if (m >= 0 && owner[m] === -1) {
          owner[m] = -2;
          members.push(m);
        }
      }
    }
    const p = seeds.length;
    seeds.push(best);
    for (const m of members) owner[m] = p;
  }
  const P = seeds.length;
  if (P > 60000) throw new Error('too many provinces for 16 bit ids');
  const prov = new Uint16Array(n);
  for (let l = 0; l < n; l++) prov[l] = owner[l];

  const provStart = new Int32Array(P + 1);
  for (let l = 0; l < n; l++) provStart[prov[l] + 1]++;
  for (let p = 0; p < P; p++) provStart[p + 1] += provStart[p];
  const provCells = new Int32Array(n);
  {
    const fill = provStart.slice(0, P);
    for (let l = 0; l < n; l++) provCells[fill[prov[l]]++] = l;
  }

  const sites = new Int32Array(P * SITES).fill(-1);
  const pArea = new Float32Array(P);
  const pLon = new Float32Array(P);
  const pLat = new Float32Array(P);
  const pCoast = new Uint8Array(P);
  const pRugged = new Float32Array(P);
  const pRiver = new Uint8Array(P);
  const pFert = new Float32Array(P);
  const pBiome = new Uint8Array(P);
  const pDisease = new Float32Array(P);
  const pLandmass = new Uint16Array(P);
  const pPeopled = new Uint8Array(P);
  const pWildCrops = new Uint8Array(P);
  const pCropOk = new Uint8Array(P);
  const pWildBeasts = new Uint8Array(P);
  const pRes = new Uint16Array(P);
  const pTemp = new Float32Array(P);
  const apart = (a: number, b: number): number => {
    const ca = cellOf[a];
    const cb = cellOf[b];
    let dx = Math.abs((ca % WIDTH) - (cb % WIDTH));
    if (dx > WIDTH / 2) dx = WIDTH - dx;
    return Math.max(dx, Math.abs(((ca / WIDTH) | 0) - ((cb / WIDTH) | 0)));
  };
  for (let p = 0; p < P; p++) {
    const from = provStart[p];
    const to = provStart[p + 1];
    const size = to - from;
    const biomes = new Float32Array(13);
    let rug = 0;
    let dis = 0;
    let fer = 0;
    let temp = 0;
    let peopled = 0;
    for (let i = from; i < to; i++) {
      const l = provCells[i];
      const c = cellOf[l];
      pArea[p] += area[l];
      rug += rugged(l);
      dis += earth.disease[c] / 255;
      fer += fert[l] * area[l];
      temp += earth.tempMean[c];
      biomes[earth.biome[c]] += area[l];
      if (coastal[l]) pCoast[p] = 1;
      if (earth.river[c] > pRiver[p]) pRiver[p] = earth.river[c];
      if (earth.flags[c] & Flag.Peopled) peopled++;
      pWildCrops[p] |= earth.crops[c];
      for (let k = 0; k < 8; k++) if (cropSuit[l * 8 + k] >= 90) pCropOk[p] |= 1 << k;
      pWildBeasts[p] |= earth.beasts[c];
      pRes[p] |= earth.resources[c];
    }
    pRugged[p] = rug / size;
    pDisease[p] = dis / size;
    pFert[p] = fer / pArea[p];
    pTemp[p] = temp / size;
    pPeopled[p] = peopled * 2 > size ? 1 : 0;
    let top = 0;
    for (let b = 1; b < 13; b++) if (biomes[b] > biomes[top]) top = b;
    pBiome[p] = top;
    const first = seeds[p];
    sites[p * SITES] = first;
    pLon[p] = cellLon(cellOf[first]);
    pLat[p] = cellLat(cellOf[first]);
    pLandmass[p] = earth.landmass[cellOf[first]];
    // Two more places where a town may grow, kept apart from the first.
    for (let k = 1; k < SITES; k++) {
      if (size < 8 * k) break;
      let best = -1;
      for (let i = from; i < to; i++) {
        const l = provCells[i];
        let ok = true;
        for (let j = 0; j < k; j++) if (apart(l, sites[p * SITES + j]) < 2) ok = false;
        if (ok && (best < 0 || score[l] > score[best])) best = l;
      }
      if (best < 0) break;
      sites[p * SITES + k] = best;
    }
  }

  // Landmasses big enough to invent things on their own.
  const massSize = new Map<number, number>();
  for (let p = 0; p < P; p++) massSize.set(pLandmass[p], (massSize.get(pLandmass[p]) ?? 0) + provStart[p + 1] - provStart[p]);
  const groupOf = new Map<number, number>();
  [...massSize.entries()]
    .filter(([, size]) => size >= 3000)
    .sort((a, b) => a[0] - b[0])
    .forEach(([mass], i) => groupOf.set(mass, i + 1));
  const pGroup = new Uint8Array(P);
  for (let p = 0; p < P; p++) pGroup[p] = groupOf.get(pLandmass[p]) ?? 0;
  const mainland = groupOf.get([...massSize.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0]) ?? 0;

  // Links between provinces
  interface Link {
    a: number;
    b: number;
    kind: number;
    km: number;
    rough: number;
    path: number[];
  }
  const links = new Map<number, Link>();
  const siteKm = (a: number, b: number) => greatCircleKm(pLon[a], pLat[a], pLon[b], pLat[b]);
  const offer = (a: number, b: number, kind: number, km: number, path: number[]): void => {
    if (a === b) return;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    // Land and sea links between the same pair are both kept: they are different ways to travel.
    const key = (lo * 65536 + hi) * 2 + (kind >= EdgeKind.Coast ? 1 : 0);
    const old = links.get(key);
    if (old && (old.kind < kind || (old.kind === kind && old.km <= km))) return;
    const rough = kind >= EdgeKind.Coast ? 0 : (pRugged[a] + pRugged[b]) * 1.2 + (HARD_GOING[pBiome[a]] + HARD_GOING[pBiome[b]]) / 2;
    links.set(key, { a: lo, b: hi, kind, km, rough, path: a === lo ? path : reversePairs(path) });
  };
  for (let l = 0; l < n; l++) {
    for (const d of [0, 2]) {
      const m = near[l * 8 + d];
      if (m < 0 || prov[m] === prov[l]) continue;
      const river = earth.river[cellOf[l]] > 0 && earth.river[cellOf[m]] > 0;
      offer(prov[l], prov[m], river ? EdgeKind.River : EdgeKind.Land, Math.max(25, siteKm(prov[l], prov[m])), []);
    }
  }
  // A river link beats a plain one for the same pair; `offer` kept the lower kind, so fix that up.
  for (let l = 0; l < n; l++) {
    for (const d of [0, 2]) {
      const m = near[l * 8 + d];
      if (m < 0 || prov[m] === prov[l]) continue;
      if (earth.river[cellOf[l]] > 0 && earth.river[cellOf[m]] > 0) {
        const lo = Math.min(prov[l], prov[m]);
        const hi = Math.max(prov[l], prov[m]);
        const link = links.get((lo * 65536 + hi) * 2);
        if (link) link.kind = EdgeKind.River;
      }
    }
  }

  // The sea, cut into zones: connected water inside 4 degree blocks.
  const zoneOf = new Int32Array(CELLS).fill(-1);
  const zoneLon: number[] = [];
  const zoneLat: number[] = [];
  const zoneOpen: boolean[] = [];
  const zoneTouch: number[][] = [];
  const zoneBlock: number[] = [];
  {
    const stack: number[] = [];
    for (let by = 0; by < HEIGHT; by += ZONE) {
      for (let bx = 0; bx < WIDTH; bx += ZONE) {
        for (let y = by; y < by + ZONE; y++) {
          for (let x = bx; x < bx + ZONE; x++) {
            const start = y * WIDTH + x;
            if (earth.flags[start] & Flag.Land || zoneOf[start] >= 0) continue;
            const z = zoneLon.length;
            const members: number[] = [];
            const touch = new Set<number>();
            zoneOf[start] = z;
            stack.push(start);
            let sx = 0;
            let sy = 0;
            while (stack.length) {
              const c = stack.pop()!;
              members.push(c);
              const cx = c % WIDTH;
              const cy = (c / WIDTH) | 0;
              sx += cx;
              sy += cy;
              for (let d = 0; d < 8; d++) {
                const ny = cy + DY[d];
                if (ny < 0 || ny >= HEIGHT) continue;
                const nx = (cx + DX[d] + WIDTH) % WIDTH;
                const m = ny * WIDTH + nx;
                if (landOf[m] >= 0) touch.add(prov[landOf[m]]);
                if (d >= 4 || earth.flags[m] & Flag.Land || zoneOf[m] >= 0) continue;
                if (nx < bx || nx >= bx + ZONE || ny < by || ny >= by + ZONE) continue;
                zoneOf[m] = z;
                stack.push(m);
              }
            }
            const mx = sx / members.length;
            const my = sy / members.length;
            let centre = members[0];
            let bestD = Infinity;
            for (const c of members) {
              const d = (c % WIDTH - mx) ** 2 + (((c / WIDTH) | 0) - my) ** 2;
              if (d < bestD) {
                bestD = d;
                centre = c;
              }
            }
            const lat = cellLat(centre);
            zoneLon.push(cellLon(centre));
            zoneLat.push(lat);
            // Pack ice closes the polar seas.
            zoneOpen.push(lat < 72 && lat > -62);
            zoneTouch.push([...touch].sort((a, b) => a - b));
            zoneBlock.push(((by / ZONE) | 0) * (WIDTH / ZONE) + ((bx / ZONE) | 0));
          }
        }
      }
    }
  }
  const Z = zoneLon.length;
  const zoneNear: number[][] = Array.from({ length: Z }, () => []);
  {
    const seen = new Set<number>();
    for (let c = 0; c < CELLS; c++) {
      const z = zoneOf[c];
      if (z < 0) continue;
      const x = c % WIDTH;
      const y = (c / WIDTH) | 0;
      for (const m of [y * WIDTH + ((x + 1) % WIDTH), y + 1 < HEIGHT ? c + WIDTH : -1]) {
        if (m < 0) continue;
        const z2 = zoneOf[m];
        if (z2 < 0 || z2 === z) continue;
        const key = Math.min(z, z2) * 65536 + Math.max(z, z2);
        if (seen.has(key)) continue;
        seen.add(key);
        zoneNear[z].push(z2);
        zoneNear[z2].push(z);
      }
    }
    for (const list of zoneNear) list.sort((a, b) => a - b);
  }
  const zoneKm = (a: number, b: number) => greatCircleKm(zoneLon[a], zoneLat[a], zoneLon[b], zoneLat[b]);
  // How far a zone is from land, counted in zones.
  const depth = new Int32Array(Z).fill(-1);
  {
    const queue: number[] = [];
    for (let z = 0; z < Z; z++) {
      if (zoneTouch[z].length) {
        depth[z] = 0;
        queue.push(z);
      }
    }
    for (let i = 0; i < queue.length; i++) {
      for (const z2 of zoneNear[queue[i]]) {
        if (depth[z2] < 0) {
          depth[z2] = depth[queue[i]] + 1;
          queue.push(z2);
        }
      }
    }
  }
  // Each stretch of coast has one harbour: the best placed province on it.
  const port = new Int32Array(Z).fill(-1);
  const harbour = (p: number) => score[seeds[p]] + (coastal[seeds[p]] ? 0.5 : 0) + pFert[p];
  for (let z = 0; z < Z; z++) {
    if (!zoneOpen[z]) continue;
    for (const p of zoneTouch[z]) if (port[z] < 0 || harbour(p) > harbour(port[z])) port[z] = p;
  }
  const legKm = (p: number, z: number) => greatCircleKm(pLon[p], pLat[p], zoneLon[z], zoneLat[z]);
  const course = (zones: number[]) => zones.flatMap((z) => [zoneLon[z], zoneLat[z]]);
  for (let z = 0; z < Z; z++) {
    const home = port[z];
    if (home < 0) continue;
    for (const p of zoneTouch[z]) {
      if (p === home) continue;
      const km = Math.max(40, siteKm(p, home));
      offer(p, home, km <= 450 ? EdgeKind.Coast : EdgeKind.Sail, km, course([z]));
    }
    for (const z2 of zoneNear[z]) {
      if (z2 < z || port[z2] < 0) continue;
      const km = legKm(home, z) + zoneKm(z, z2) + legKm(port[z2], z2);
      offer(home, port[z2], km <= 450 ? EdgeKind.Coast : EdgeKind.Sail, km, course([z, z2]));
    }
  }
  // Under sail: any harbour within three zones over water that stays near land.
  for (let z = 0; z < Z; z++) {
    if (port[z] < 0) continue;
    const from = new Map<number, number>([[z, -1]]);
    const hops = new Map<number, number>([[z, 0]]);
    const queue = [z];
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i];
      const h = hops.get(at)!;
      if (h >= 3) continue;
      for (const z2 of zoneNear[at]) {
        if (from.has(z2) || !zoneOpen[z2] || depth[z2] > 1) continue;
        from.set(z2, at);
        hops.set(z2, h + 1);
        queue.push(z2);
      }
    }
    for (const z2 of queue) {
      if (z2 <= z || port[z2] < 0 || hops.get(z2)! < 2) continue;
      const zones: number[] = [];
      for (let at = z2; at >= 0; at = from.get(at)!) zones.push(at);
      zones.reverse();
      let km = legKm(port[z], z) + legKm(port[z2], z2);
      for (let i = 1; i < zones.length; i++) km += zoneKm(zones[i - 1], zones[i]);
      if (km <= 1600) offer(port[z], port[z2], EdgeKind.Sail, km, course(zones));
    }
  }
  // Across oceans: one great harbour per 16 degree square of coast, linked to the others it can
  // reach without a nearer one in between, so the lanes form a sparse web.
  {
    const perSuper = new Map<number, number>();
    const cols = WIDTH / ZONE;
    for (let z = 0; z < Z; z++) {
      if (port[z] < 0 || !zoneNear[z].some((z2) => zoneOpen[z2] && depth[z2] >= 1)) continue;
      const key = ((zoneBlock[z] / cols) >> 2) * 1000 + ((zoneBlock[z] % cols) >> 2);
      const old = perSuper.get(key);
      if (old === undefined || harbour(port[z]) > harbour(port[old])) perSuper.set(key, z);
    }
    const majors = [...perSuper.values()].sort((a, b) => a - b);
    const M = majors.length;
    const far = new Float32Array(M * M).fill(Infinity);
    const parents: Int32Array[] = [];
    // In full precision, like the heap's keys: rounded, a distance can come out just short of the
    // key it was pushed with, and the search then drops that stretch of sea as out of date.
    const dist = new Float64Array(Z);
    const zheap = new Heap(Z);
    for (let i = 0; i < M; i++) {
      const parent = new Int32Array(Z).fill(-1);
      dist.fill(Infinity);
      dist[majors[i]] = 0;
      zheap.clear();
      zheap.push(0, majors[i]);
      while (zheap.size) {
        const z = zheap.pop();
        const at = zheap.key;
        if (at > dist[z] || at > 9000) continue;
        for (const z2 of zoneNear[z]) {
          if (!zoneOpen[z2]) continue;
          const next = at + zoneKm(z, z2);
          if (next < dist[z2]) {
            dist[z2] = next;
            parent[z2] = z;
            zheap.push(next, z2);
          }
        }
      }
      for (let j = 0; j < M; j++) if (dist[majors[j]] <= 9000) far[i * M + j] = dist[majors[j]];
      parents.push(parent);
    }
    for (let i = 0; i < M; i++) {
      for (let j = i + 1; j < M; j++) {
        const d = far[i * M + j];
        if (d === Infinity || port[majors[i]] === port[majors[j]]) continue;
        let between = false;
        for (let k = 0; k < M && !between; k++) if (k !== i && k !== j && Math.max(far[i * M + k], far[k * M + j]) < d * 0.72) between = true;
        if (between) continue;
        const zones: number[] = [];
        for (let at = majors[j]; at >= 0; at = parents[i][at]) zones.push(at);
        zones.reverse();
        offer(port[majors[i]], port[majors[j]], EdgeKind.Ocean, d + legKm(port[majors[i]], majors[i]) + legKm(port[majors[j]], majors[j]), course(zones));
      }
    }
  }

  const list = [...links.values()].flatMap((link) => [
    { from: link.a, to: link.b, link, forward: true },
    { from: link.b, to: link.a, link, forward: false },
  ]);
  list.sort((x, y) => x.from - y.from || x.to - y.to || x.link.kind - y.link.kind);
  const E = list.length;
  const edgeStart = new Int32Array(P + 1);
  const edgeTo = new Int32Array(E);
  const edgeKm = new Float32Array(E);
  const edgeKind = new Uint8Array(E);
  const edgeRough = new Float32Array(E);
  const edgeAlong = new Float32Array(E);
  const edgeBack = new Int32Array(E);
  const edgePath = new Int32Array(E).fill(-1);
  const edgePathLen = new Uint8Array(E);
  const seaPath: number[] = [];
  const indexOf = new Map<Link, number>();
  list.forEach((entry, e) => {
    edgeStart[entry.from + 1]++;
    edgeTo[e] = entry.to;
    edgeKm[e] = entry.link.km;
    edgeKind[e] = entry.link.kind;
    edgeRough[e] = entry.link.rough;
    const north = Math.abs(pLat[entry.from] - pLat[entry.to]);
    let east = Math.abs(pLon[entry.from] - pLon[entry.to]);
    if (east > 180) east = 360 - east;
    east *= cos((((pLat[entry.from] + pLat[entry.to]) / 2) * Math.PI) / 180);
    edgeAlong[e] = east / (east + north + 1e-6);
    const other = indexOf.get(entry.link);
    if (other === undefined) indexOf.set(entry.link, e);
    else {
      edgeBack[e] = other;
      edgeBack[other] = e;
    }
    if (entry.forward && entry.link.path.length) {
      edgePath[e] = seaPath.length / 2;
      edgePathLen[e] = Math.min(255, entry.link.path.length / 2);
      // Keep a course in one piece where it crosses the date line.
      let last = pLon[entry.from];
      for (let i = 0; i < entry.link.path.length && i < 510; i += 2) {
        let lon = entry.link.path[i];
        while (lon - last > 180) lon -= 360;
        while (last - lon > 180) lon += 360;
        seaPath.push(lon, entry.link.path[i + 1]);
        last = lon;
      }
    }
  });
  for (let p = 0; p < P; p++) edgeStart[p + 1] += edgeStart[p];

  return {
    n,
    cellOf,
    landOf,
    near,
    area,
    fert,
    forage,
    herd,
    season,
    second,
    secondWet,
    cropSuit,
    soil,
    canal,
    wooded,
    fallow,
    natForest,
    coastal,
    P,
    prov,
    provStart,
    provCells,
    sites,
    pArea,
    pLon,
    pLat,
    pCoast,
    pRugged,
    pRiver,
    pFert,
    pBiome,
    pDisease,
    pLandmass,
    pPeopled,
    pWildCrops,
    pCropOk,
    river,
    pWildBeasts,
    pRes,
    pTemp,
    pGroup,
    mainland,
    groups: groupOf.size + 1,
    E,
    edgeStart,
    edgeTo,
    edgeKm,
    edgeKind,
    edgeRough,
    edgeAlong,
    edgeBack,
    edgePath,
    edgePathLen,
    seaPath: Float32Array.from(seaPath),
  };
}

function reversePairs(path: number[]): number[] {
  const out: number[] = [];
  for (let i = path.length - 2; i >= 0; i -= 2) out.push(path[i], path[i + 1]);
  return out;
}
