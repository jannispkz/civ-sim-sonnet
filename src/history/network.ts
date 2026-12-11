/**
 * Travel and trade. How long each link takes with what both ends know and have built, which
 * market every province looks to (the largest in reach, shrunk by the journey), the routes that
 * carry that trade, which ores trade brings in reach, and how far each province is from the
 * capital of the state that holds it.
 */
import { EdgeKind } from './geo.ts';
import { Heap } from './heap.ts';
import { T } from './techs.ts';
import { oresSold } from './trade.ts';
import type { World } from './world.ts';

const heap = new Heap(16384);
let order = new Int32Array(0);

/** Rolls for an old supply of ore running dry. */
const SALT_ORE = 95;
/** Years a people goes on working a metal after the trade that brought it is cut. */
const ORE_MEMORY = 25;

/** `years` is the time since the last call. */
export function network(w: World, years: number): void {
  travelTimes(w);
  markets(w, years);
  capitals(w);
}

function travelTimes(w: World): void {
  const geo = w.geo;
  for (let p = 0; p < geo.P; p++) {
    linksOf(w, p);
  }
}

/** One province of the pass above; its own function so that the engine keeps it compiled (see `province` in society.ts). */
function linksOf(w: World, p: number): void {
  const geo = w.geo;
  const dp = w.pPop[p] / geo.pArea[p];
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
    const q = geo.edgeTo[e];
    // Vehicles and ships serve both ends once either has them; roads and rails must be built at both.
    const lo = w.useLo[p] | w.useLo[q];
    const hi = w.useHi[p] | w.useHi[q];
    const u = (t: number) => (t < 32 ? (lo >>> t) & 1 : (hi >>> (t - 32)) & 1);
    const kind = geo.edgeKind[e];
    let speed = 0;
    if (kind <= EdgeKind.River) {
      speed = 22 / (1 + 1.5 * geo.edgeRough[e]);
      if (u(T.wheel)) speed *= 1.15;
      const road = Math.min(w.road[p], w.road[q]);
      if (road > 0 && speed < 40) speed += road * (40 - speed);
      if (u(T.riding)) speed *= 1.3;
      if (kind === EdgeKind.River && u(T.boats)) speed = Math.max(speed, u(T.steam) ? 150 : 45);
      const rail = Math.min(w.rail[p], w.rail[q]);
      if (rail > 0.05) speed += rail * (600 - speed);
      if (u(T.automobile)) speed = Math.max(speed, 250 * (0.3 + 0.7 * road));
    } else if (kind === EdgeKind.Coast) {
      if (u(T.boats)) speed = u(T.oil) ? 500 : u(T.steam) ? 300 : u(T.sail) ? 90 : 35;
    } else if (kind === EdgeKind.Sail) {
      if (u(T.sail)) speed = u(T.oil) ? 500 : u(T.steam) ? 300 : 90;
    } else if (u(T['ocean-navigation'])) speed = u(T.oil) ? 550 : u(T.steam) ? 320 : 110;
    if (speed <= 0) {
      w.edgeDays[e] = 1e9;
      w.contact[e] = 0;
      continue;
    }
    const days = geo.edgeKm[e] / speed;
    w.edgeDays[e] = days;
    const x = days / 12;
    const crowd = Math.sqrt(dp * (w.pPop[q] / geo.pArea[q])) / 3;
    w.contact[e] = (crowd < 1 ? crowd : 1) / (1 + x + 0.5 * x * x);
  }
}

function markets(w: World, years: number): void {
  const geo = w.geo;
  const P = geo.P;
  if (order.length !== P) order = new Int32Array(P);
  heap.clear();
  for (let p = 0; p < P; p++) {
    const own = w.pPop[p] < 1 ? 0 : (w.urb[p] + 0.01) * w.pPop[p];
    w.access[p] = own;
    w.flow[p] = own;
    w.hub[p] = p;
    w.parent[p] = -1;
    // `access` holds less precision than the heap's keys, so only what it holds goes in as a key.
    // Otherwise every province whose reach was rounded up would look out of date when its turn
    // came, and be dropped: no trade would pass through it, and what lay behind would be cut off.
    if (own > 0) heap.push(-w.access[p], p);
  }
  let count = 0;
  while (heap.size) {
    const p = heap.pop();
    const at = -heap.key;
    if (at < w.access[p]) continue;
    order[count++] = p;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const days = w.edgeDays[e];
      if (days > 1e8) continue;
      const x = days / 25;
      const offer = Math.fround(at / (1 + x + 0.5 * x * x));
      const q = geo.edgeTo[e];
      if (offer > w.access[q]) {
        w.access[q] = offer;
        w.hub[q] = w.hub[p];
        w.parent[q] = geo.edgeBack[e];
        heap.push(-offer, q);
      }
    }
  }
  // Trade flows up the tree towards each market: a link carries everything behind it.
  for (let i = count - 1; i >= 0; i--) {
    const p = order[i];
    if (w.parent[p] >= 0) w.flow[geo.edgeTo[w.parent[p]]] += w.flow[p];
  }
  // Ores: your own, your neighbours', and whatever anyone trading at your market digs up.
  sphere.fill(0);
  for (let p = 0; p < P; p++) if (w.access[p] >= 0.03 * w.access[w.hub[p]] && w.pPop[p] >= 1) sphere[w.hub[p]] |= geo.pRes[p];
  for (let p = 0; p < P; p++) {
    // Metal and fuel come from farther off too, where traders can land them at a price.
    let ores = geo.pRes[p] | oresSold(w, p);
    if (w.access[p] >= 0.03 * w.access[w.hub[p]]) ores |= sphere[w.hub[p]];
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (geo.edgeKind[e] <= EdgeKind.River) ores |= geo.pRes[geo.edgeTo[e]];
    const had = w.ores[p];
    if (ores === had) continue;
    // A new supply is used at once. A lost one lingers for a generation (stocks, scrap, old
    // contacts), or a province on the edge of two markets would gain and lose bronze every year.
    let next = had | ores;
    if (had & ~ores && w.roll(SALT_ORE, p, 0) < years / ORE_MEMORY) next = ores;
    if (next !== had) {
      w.ores[p] = next;
      w.dirty[p] = 1;
    }
  }
}

const sphere = new Uint16Array(65536);

/** Days from each province to its own capital, travelling only through the state's own land and by sea. */
function capitals(w: World): void {
  const geo = w.geo;
  w.days.fill(1e9);
  heap.clear();
  for (const id of w.s.alive) {
    const pol = w.s.polities[id - 1];
    if (w.owner[pol.capital] !== id) continue;
    w.days[pol.capital] = 0;
    heap.push(0, pol.capital);
  }
  while (heap.size) {
    const p = heap.pop();
    const at = heap.key;
    // `days` holds less precision than the heap's keys, so the two are compared as it holds them.
    if (Math.fround(at) > w.days[p]) continue;
    const mine = w.owner[p];
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const q = geo.edgeTo[e];
      if (w.owner[q] !== mine) continue;
      const next = at + w.edgeDays[e];
      if (next < w.days[q]) {
        w.days[q] = next;
        heap.push(next, q);
      }
    }
  }
}
