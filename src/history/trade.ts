/**
 * Trade. Goods go from the markets near where they are found, grown or made to the markets where
 * people want them and can pay, each by the cheapest way there is, and cost more the farther and
 * harder that way. Every market buys from whoever can land a good there cheapest. What is paid for
 * a good goes to those who make it; what is paid for the carriage is left with the markets on the
 * way. So nobody writes in a silk road: it is where the silk goes.
 *
 * The whole trade of the world is worked out afresh once in a while (`reckon`, which only reads).
 * What stays in the world between times is what each province can buy, what it has learnt to make,
 * and what it earns by trade.
 */
import { G, GOODS, GOOD_COUNT, STRAITS } from '../shared/goods.ts';
import { EdgeKind, type Geo } from './geo.ts';
import { CARRIED, GOOD_DEFS, ORE_GOODS, ableTo, breedsHorses, industryOf, lodesOf, veinLife, wantedBy, yieldOf } from './goods.ts';
import { Heap } from './heap.ts';
import { clamp, ramp } from './math.ts';
import { coinage, easeOf, partnersOf } from './money.ts';
import { LIVES_BY, crownOf, firstStraits, gatesOf, straits } from './straits.ts';
import { T } from './techs.ts';
import type { World } from './world.ts';

const SALT_CARRY = 603;

/** The part of trade that is kept in the world, besides the lists of each province. */
export interface Trade {
  /** The step of the last reckoning, and its year. */
  step: number;
  at: number;
  /** The ways have changed since: reckon again at the next chance. */
  stale?: true;
  /** Dollars a year that went between markets at the last reckoning. */
  total: number;
  /** The year each mine of silver or gold was opened, by province, as [silver, gold]; 0 for neither. */
  mines: Record<number, [number, number]>;
  /** For each good that has gone far: what it was worth there in its better days, as a share of all trade, and whether it still goes. */
  far: Record<number, { usual: number; runs: boolean }>;
}

/** Beyond this multiple of its price at home nobody buys a thing. */
const TOO_DEAR = 12;
/** How fast people buy less of a thing as it gets dearer. */
const THRIFT = 2.5;
/** What a person needs for bread and a roof; only what is above it buys goods from elsewhere. */
const NEEDS = 380;
/** Goods that go farther than this, in kilometres, have gone far. */
export const FAR = 3500;
/** Carriage over an isthmus without a canal, and a toll, in hundreds of kilometres of bad road. */
const PORTAGE = 3;
const TOLL = 2.5;
const NEVER = 1e9;
/** What carriage costs where there is neither state nor coin, against a land with good coins. */
const BARTER = 1.22;

/** Years between two reckonings. */
export function tradeEvery(year: number): number {
  return year < -4000 ? 100 : year < 1 ? 40 : year < 1500 ? 15 : year < 1800 ? 10 : year < 2030 ? 3 : 5;
}

/** The trade of the world at one moment. Marts are the larger market towns, each with the country around it. */
export interface Reckoning {
  /** Province of each mart. */
  marts: Int32Array;
  M: number;
  /** For each province its mart (an index, -1 for none), the carriage to it and the link towards it. */
  mart: Int32Array;
  dist: Float32Array;
  way: Int32Array;
  /** Lanes between marts: the two ends, the link where the country of one meets the other's, the straits passed. */
  L: number;
  laneA: Int32Array;
  laneB: Int32Array;
  laneLink: Int32Array;
  laneCost: Float32Array;
  laneGates: Uint16Array;
  /** Per good and lane, per good and mart: dollars a year that pass, are bought from elsewhere, sold elsewhere. */
  flow: Float32Array;
  buys: Float32Array;
  sells: Float32Array;
  /** Per good and mart: the mart it comes from (-1 if it cannot be had), and its price against the price at the source. */
  from: Int16Array;
  price: Float32Array;
  /** Per mart: the worth of what only passes, what the carriage leaves there, and all its people earn. */
  passing: Float64Array;
  carriage: Float64Array;
  earned: Float64Array;
  /** Per good and mart: hands that make it. */
  supply: Float32Array;
  /** Per province: the goods it brings to market. */
  offers: Uint32Array;
  /** Per good: what goes between marts in all, and how much of it far. */
  total: Float64Array;
  far: Float64Array;
  /** Per strait: what passes, and for whom. */
  gates: { trade: number; users: Map<number, number> }[];
}

const heap = new Heap(16384);
const MAX_LANES = 16384;
const HASH = 65536;
const scratch = {
  P: 0,
  haul: new Float32Array(0),
  own: new Float32Array(0),
  near: new Float32Array(0),
  offers: new Uint32Array(0),
  gates: new Uint16Array(0),
};

/** The lanes found so far in one reckoning, and where each pair of marts is kept among them. */
const lanes = {
  count: 0,
  a: new Int32Array(MAX_LANES),
  b: new Int32Array(MAX_LANES),
  link: new Int32Array(MAX_LANES),
  cost: new Float32Array(MAX_LANES),
  slot: new Int32Array(HASH),
};

/** What it costs to carry a load along a link: hundreds of kilometres of bad road on people's backs. */
function haulOf(w: World, p: number, e: number, q: number, fighting: Uint8Array): number {
  const geo = w.geo;
  const lo = w.useLo[p] | w.useLo[q];
  const hi = w.useHi[p] | w.useHi[q];
  const u = (t: number) => (t < 32 ? (lo >>> t) & 1 : (hi >>> (t - 32)) & 1);
  const kind = geo.edgeKind[e];
  let rate: number;
  if (kind <= EdgeKind.River) {
    rate = 1 + 1.5 * geo.edgeRough[e];
    if (u(T.herding)) rate *= 0.8;
    if (u(T.wheel)) rate *= 0.85;
    if (u(T.riding)) rate *= 0.9;
    const road = Math.min(w.road[p], w.road[q]);
    rate *= 1 - 0.4 * road;
    if (kind === EdgeKind.River && u(T.boats)) rate = Math.min(rate, u(T.oil) ? 0.1 : u(T.steam) ? 0.16 : u(T.sail) ? 0.35 : 0.45);
    if (u(T.automobile)) rate = Math.min(rate, 0.25 + 0.5 * (1 - road));
    const rail = Math.min(w.rail[p], w.rail[q]);
    if (rail > 0.05) rate = Math.min(rate, 0.1 + 0.6 * (1 - rail));
  } else {
    if (kind === EdgeKind.Coast ? !u(T.boats) : kind === EdgeKind.Sail ? !u(T.sail) : !u(T['ocean-navigation'])) return NEVER;
    rate = u(T.containers) ? 0.02 : u(T.oil) ? 0.035 : u(T.steam) ? 0.06 : u(T['ocean-navigation']) ? 0.12 : u(T.compass) ? 0.15 : u(T.sail) ? 0.2 : 0.4;
  }
  let cost = (geo.edgeKm[e] / 100) * rate;
  const a = w.owner[p];
  const b = w.owner[q];
  if (a !== b) {
    // A border is a customs house; between enemies it is worse.
    cost *= 1.15;
    if (a && b && fighting[a] && fighting[b] && w.s.polities[a - 1].wars.includes(b)) cost *= 3;
  } else if (!a) cost *= 1.25;
  if (w.warUntil[p] > w.s.year || w.warUntil[q] > w.s.year) cost *= 1.3;
  cost *= (ease[a] + ease[b]) / 2;
  return cost;
}

const fighting = new Uint8Array(65536);
/** For each state what its money does to the cost of trade; for nobody's land, barter. */
const ease = new Float32Array(65536);

function hauls(w: World, haul: Float32Array): void {
  const geo = w.geo;
  fighting.fill(0);
  // Nothing may be left here from another reckoning, or from another world.
  ease.fill(BARTER);
  for (const id of w.s.alive) {
    const pol = w.s.polities[id - 1];
    if (pol.wars.length) fighting[id] = 1;
    ease[id] = easeOf(w, pol);
  }
  const gates = gatesOf(geo);
  let shut = 0;
  let toll = 0;
  let dug = 0;
  for (const x of w.s.straits ?? []) {
    const bit = 1 << STRAITS.indexOf(x.id);
    if (x.state === 'shut') shut |= bit;
    if (x.state === 'toll') toll |= bit;
    if (x.dug !== undefined) dug |= bit;
  }
  for (let p = 0; p < geo.P; p++) haulsFrom(w, p, haul);
  scratch.gates.set(gates.mask);
  for (const [bit, times] of gates.portage) {
    for (let e = 0; e < geo.E; e++) {
      if (!times[e]) continue;
      // Once there is a canal it is a strait like the others. While it is shut the caravans cross again.
      if (dug & bit && !(shut & bit)) scratch.gates[e] |= bit;
      else haul[e] += PORTAGE * times[e];
    }
  }
  if (shut | toll) {
    for (let e = 0; e < geo.E; e++) {
      const mask = scratch.gates[e];
      if (mask & shut) haul[e] = NEVER;
      else if (mask & toll) haul[e] += TOLL;
    }
  }
}

/** Its own function so that the engine keeps it compiled (see `province` in society.ts). */
function haulsFrom(w: World, p: number, haul: Float32Array): void {
  const geo = w.geo;
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
    const q = geo.edgeTo[e];
    if (q < p) continue;
    haul[e] = haul[geo.edgeBack[e]] = haulOf(w, p, e, q, fighting);
  }
}

/** What a province brings to market: what lies in its ground and grows on it, as far as its people know how. */
function offersOf(w: World, p: number, found: number, suits: number): number {
  if (w.pPop[p] < 20) return 0;
  let mask = found | w.makes[p];
  if (breedsHorses(w, p, suits)) mask |= 1 << G.horses;
  mask |= industryOf(w, p);
  if (!mask) return 0;
  mask = ableTo(w, p, mask);
  const metals = mask & ((1 << G.silver) | (1 << G.gold));
  if (metals && !w.uses(p, T.steam)) {
    const mine = w.s.trade?.mines[p];
    if (mine) {
      if (metals & (1 << G.silver) && mine[0] && w.s.year > mine[0] + veinLife(w, p, G.silver)) mask &= ~(1 << G.silver);
      if (metals & (1 << G.gold) && mine[1] && w.s.year > mine[1] + veinLife(w, p, G.gold)) mask &= ~(1 << G.gold);
    }
  }
  return mask >>> 0;
}

/** Works out who buys what from where, and by which way. Reads the world and changes nothing. */
export function reckon(w: World): Reckoning {
  const geo = w.geo;
  const { P, E } = geo;
  if (scratch.P !== P) {
    scratch.P = P;
    scratch.haul = new Float32Array(E);
    scratch.own = new Float32Array(P);
    scratch.near = new Float32Array(P);
    scratch.offers = new Uint32Array(P);
    scratch.gates = new Uint16Array(E);
  }
  const { haul, own, near, offers } = scratch;
  hauls(w, haul);

  // A mart is a province whose town is the largest within two stages of it.
  for (let p = 0; p < P; p++) own[p] = w.pPop[p] < 1 ? 0 : (w.urb[p] + 0.01) * w.pPop[p];
  for (let p = 0; p < P; p++) near[p] = largestNear(w, p, own, haul);
  const mart = new Int32Array(P).fill(-1);
  const dist = new Float32Array(P).fill(NEVER);
  const way = new Int32Array(P).fill(-1);
  const list: number[] = [];
  heap.clear();
  for (let p = 0; p < P; p++) {
    if (own[p] <= 0 || own[p] < largestNear(w, p, near, haul)) continue;
    mart[p] = list.length;
    dist[p] = 0;
    list.push(p);
    heap.push(0, p);
  }
  const M = list.length;
  while (heap.size) {
    const p = heap.pop();
    if (heap.key <= dist[p]) gather(geo, p, haul, dist, mart, way);
  }

  // Where the country of one mart meets another's there is a lane between the two: the cheapest crossing.
  lanes.count = 0;
  lanes.slot.fill(-1);
  for (let p = 0; p < P; p++) if (mart[p] >= 0) meet(geo, p, haul, dist, mart);
  const L = lanes.count;
  const laneA = lanes.a.slice(0, L);
  const laneB = lanes.b.slice(0, L);
  const laneLink = lanes.link.slice(0, L);
  const laneCost = lanes.cost.slice(0, L);
  // Which straits each lane passes, on the way out of one country, across, and into the other.
  const mask = scratch.gates;
  const laneGates = new Uint16Array(L);
  for (let lane = 0; lane < L; lane++) {
    let bits = mask[laneLink[lane]];
    for (const end of [geo.edgeTo[geo.edgeBack[laneLink[lane]]], geo.edgeTo[laneLink[lane]]]) for (let p = end; way[p] >= 0; p = geo.edgeTo[way[p]]) bits |= mask[way[p]];
    laneGates[lane] = bits;
  }
  const start = new Int32Array(M + 1);
  for (let lane = 0; lane < L; lane++) {
    start[laneA[lane] + 1]++;
    start[laneB[lane] + 1]++;
  }
  for (let m = 0; m < M; m++) start[m + 1] += start[m];
  const fill = start.slice(0, M);
  const around = new Int32Array(2 * L);
  for (let lane = 0; lane < L; lane++) {
    around[fill[laneA[lane]]++] = lane;
    around[fill[laneB[lane]]++] = lane;
  }

  // What each mart's country has to sell, and what its people have over to buy with.
  const supply = new Float32Array(GOOD_COUNT * M);
  const pit = new Float32Array(GOOD_COUNT * M);
  const wealth = new Float64Array(GOOD_COUNT * M);
  const earned = new Float64Array(M);
  const { found, suits } = lodesOf(w);
  for (let p = 0; p < P; p++) {
    const mask = offersOf(w, p, found[p], suits[p]);
    offers[p] = mask;
    const m = mart[p];
    if (m >= 0) country(w, p, m, M, mask, dist[p], supply, pit, wealth, earned);
  }

  const made: Reckoning = {
    marts: Int32Array.from(list),
    M,
    mart,
    dist,
    way,
    L,
    laneA,
    laneB,
    laneLink,
    laneCost,
    laneGates,
    flow: new Float32Array(GOOD_COUNT * L),
    buys: new Float32Array(GOOD_COUNT * M),
    sells: new Float32Array(GOOD_COUNT * M),
    from: new Int16Array(GOOD_COUNT * M).fill(-1),
    price: new Float32Array(GOOD_COUNT * M).fill(NEVER),
    passing: new Float64Array(M),
    carriage: new Float64Array(M),
    earned,
    supply,
    offers: offers.slice(),
    total: new Float64Array(GOOD_COUNT),
    far: new Float64Array(GOOD_COUNT),
    gates: STRAITS.map(() => ({ trade: 0, users: new Map() })),
  };
  for (let g = 0; g < GOOD_COUNT; g++) carry(w, made, g, start, around, pit, wealth);
  return made;
}

// The loops over one province's links are functions of their own for the same reason as in
// society.ts: called ten thousand times a reckoning they stay compiled.

/** Draws the neighbours of a province into the country of its mart, where that is their cheapest. */
function gather(geo: Geo, p: number, haul: Float32Array, dist: Float32Array, mart: Int32Array, way: Int32Array): void {
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
    const q = geo.edgeTo[e];
    if (haul[e] >= NEVER) continue;
    // Keys are kept as `dist` holds them (see `markets` in network.ts).
    const next = Math.fround(dist[p] + haul[e]);
    if (next < dist[q]) {
      dist[q] = next;
      mart[q] = mart[p];
      way[q] = geo.edgeBack[e];
      heap.push(next, q);
    }
  }
}

/** Notes every crossing from a province into the country of another mart, if it is the cheapest between the two so far. */
function meet(geo: Geo, p: number, haul: Float32Array, dist: Float32Array, mart: Int32Array): void {
  const a = mart[p];
  const { slot } = lanes;
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
    const q = geo.edgeTo[e];
    const b = mart[q];
    if (b <= a || haul[e] >= NEVER) continue;
    const cost = dist[p] + haul[e] + dist[q];
    let h = (Math.imul(a, 40503) ^ Math.imul(b, 9973)) & (HASH - 1);
    while (slot[h] >= 0 && (lanes.a[slot[h]] !== a || lanes.b[slot[h]] !== b)) h = (h + 1) & (HASH - 1);
    let lane = slot[h];
    if (lane < 0) {
      if (lanes.count === MAX_LANES) continue;
      lane = slot[h] = lanes.count++;
      lanes.a[lane] = a;
      lanes.b[lane] = b;
      lanes.cost[lane] = NEVER;
    }
    if (cost < lanes.cost[lane]) {
      lanes.cost[lane] = cost;
      lanes.link[lane] = e;
    }
  }
}

function largestNear(w: World, p: number, size: Float32Array, haul: Float32Array): number {
  const geo = w.geo;
  let most = size[p];
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (haul[e] < NEVER && size[geo.edgeTo[e]] > most) most = size[geo.edgeTo[e]];
  return most;
}

const BULK = Float64Array.from(GOOD_DEFS, (d) => d.bulk);
const SHARE = Float64Array.from(GOOD_DEFS, (d) => d.share);
const ENOUGH = Float64Array.from(GOOD_DEFS, (d) => d.enough ?? Infinity);
/** How much of what people with enough of the old goods do not spend on them goes on things made in factories. The rest they spend at home. */
const ON_MACHINES = 0.5;
const wants = { lo: -1, hi: -1, mask: 0 };

/** Adds one province to the country of its mart. */
function country(w: World, p: number, m: number, M: number, offers: number, dist: number, supply: Float32Array, pit: Float32Array, wealth: Float64Array, earned: Float64Array): void {
  const pop = w.pPop[p];
  if (pop < 1) return;
  const income = w.income[p];
  const spare = pop * Math.max(20, income - NEEDS);
  earned[m] += pop * income;
  // Neighbours mostly know the same arts, so what the last province wanted is mostly what this one wants.
  if (w.useLo[p] !== wants.lo || w.useHi[p] !== wants.hi) {
    wants.lo = w.useLo[p];
    wants.hi = w.useHi[p];
    wants.mask = wantedBy(wants.lo, wants.hi);
  }
  let kept = 0;
  for (let left = wants.mask; left; left &= left - 1) {
    const g = 31 - Math.clz32(left & -left);
    const would = spare * SHARE[g];
    const enough = pop * ENOUGH[g];
    // Somebody ten times as rich does not eat ten times the pepper.
    const spends = would <= enough ? would : enough * (2 - enough / would);
    wealth[g * M + m] += spends;
    kept += would - spends;
  }
  if ((wants.mask >>> G.machines) & 1) wealth[G.machines * M + m] += kept * ON_MACHINES;
  for (let left = offers; left; left &= left - 1) {
    const g = 31 - Math.clz32(left & -left);
    const at = g * M + m;
    const hands = yieldOf(w, p, g);
    if (hands <= 0) continue;
    // The price at the mart is that of the best placed pit, less where there are many.
    const price = 1 + BULK[g] * dist;
    pit[at] = supply[at] > 0 ? Math.min(pit[at], price) : price;
    supply[at] += hands;
  }
}

let cost = new Float64Array(0);
let via = new Int32Array(0);
let mass = new Float64Array(0);
let passed = new Uint16Array(0);
let queue = new Int32Array(0);

/** One good: who can land it where for what, and back along each way the money that pays for it. */
function carry(w: World, r: Reckoning, g: number, start: Int32Array, around: Int32Array, pit: Float32Array, wealth: Float64Array): void {
  const { M, L, laneA, laneB, laneCost, laneGates, from, price, supply, flow } = r;
  const base = g * M;
  const { bulk } = GOOD_DEFS[g];
  if (cost.length < M) {
    cost = new Float64Array(M * 2);
    via = new Int32Array(M * 2);
    mass = new Float64Array(M * 2);
    passed = new Uint16Array(M * 2);
    queue = new Int32Array(M * 2);
  }
  heap.clear();
  for (let m = 0; m < M; m++) {
    cost[m] = NEVER;
    via[m] = -1;
    mass[m] = 0;
    passed[m] = 0;
    if (supply[base + m] <= 0) continue;
    // A handful of hands cannot feed the world: where little is made it is dearer.
    cost[m] = pit[base + m] + 0.5 / supply[base + m];
    from[base + m] = m;
    heap.push(cost[m], m);
  }
  let count = 0;
  while (heap.size) {
    const m = heap.pop();
    if (heap.key > cost[m]) continue;
    queue[count++] = m;
    for (let i = start[m]; i < start[m + 1]; i++) {
      const lane = around[i];
      const next = cost[m] + bulk * laneCost[lane];
      const to = laneA[lane] === m ? laneB[lane] : laneA[lane];
      if (next >= cost[to] || next > TOO_DEAR) continue;
      cost[to] = next;
      via[to] = lane;
      from[base + to] = from[base + m];
      passed[to] = passed[m] | laneGates[lane];
      heap.push(next, to);
    }
  }
  // Back from the farthest buyer: each lane carries what is bought at its end and everything beyond.
  for (let i = count - 1; i >= 0; i--) {
    const m = queue[i];
    price[base + m] = cost[m];
    const lane = via[m];
    if (lane < 0) {
      r.sells[base + m] += mass[m];
      continue;
    }
    r.passing[m] += mass[m];
    const back = laneA[lane] === m ? laneB[lane] : laneA[lane];
    const paid = wealth[base + m] / (1 + (cost[m] - 1) / THRIFT);
    if (paid > 0) {
      r.buys[base + m] = paid;
      r.total[g] += paid;
      const source = from[base + m];
      if (w.km(r.marts[source], r.marts[m]) >= FAR) r.far[g] += paid;
      if (passed[m]) through(w, r, passed[m], r.marts[m], r.marts[source], paid);
    }
    const all = mass[m] + paid;
    if (all <= 0) continue;
    flow[g * L + lane] = laneB[lane] === m ? all : -all;
    mass[back] += all;
    // What this stretch adds to the price is wages and profit for the carriers of both its ends.
    const added = all * (1 - cost[back] / cost[m]);
    r.carriage[m] += added / 2;
    r.carriage[back] += added / 2;
  }
}

function through(w: World, r: Reckoning, mask: number, to: number, from: number, paid: number): void {
  const buyer = crownOf(w, w.owner[to])?.id;
  const seller = crownOf(w, w.owner[from])?.id;
  for (let i = 0; i < STRAITS.length; i++) {
    if (!((mask >>> i) & 1)) continue;
    const gate = r.gates[i];
    gate.trade += paid;
    if (buyer) gate.users.set(buyer, (gate.users.get(buyer) ?? 0) + paid);
    if (seller && seller !== buyer) gate.users.set(seller, (gate.users.get(seller) ?? 0) + paid);
  }
}

/** The last reckoning of each world, for those who look on. */
const last = new WeakMap<World, { step: number; made: Reckoning }>();

/** The trade of a world as of its last reckoning; worked out from how things stand if the world has only just been opened. */
export function tradeOf(w: World): Reckoning | undefined {
  if (!w.s.trade) return undefined;
  let found = last.get(w);
  if (!found || found.step !== w.s.trade.step) last.set(w, (found = { step: w.s.trade.step, made: reckon(w) }));
  return found.made;
}

/** One step of trade: the straits are watched all the time, the rest is reckoned now and then. */
export function trade(w: World, dt: number): void {
  const s = w.s;
  s.straits ??= firstStraits(w);
  const t = (s.trade ??= { step: -1, at: -Infinity, total: 0, mines: {}, far: {} });
  if (straits(w, dt, t.total)) t.stale = true;
  const since = s.year - t.at;
  // Rounding of the years must not skip a turn.
  if (!t.stale && since < tradeEvery(s.year) - 0.01) return;
  if (t.stale && since < 1 && s.year > 1800) return;
  const years = since > 1000 ? dt : since;
  const made = reckon(w);
  delete t.stale;
  t.step = s.step;
  t.at = s.year;
  last.set(w, { step: s.step, made });
  settleUp(w, made, years);
  coinage(w, made, partnersOf(w, made), years);
  news(w, made, years);
}

/** How much more of what carriage leaves behind stays in the town itself than in as many people of the country around. */
const SEAT = 4;
/** The most that trade can be of what people earn: everywhere they live mainly by what they grow and make for each other. */
const MOST_TRADE = 0.6;

/** How much of what carriage leaves at a mart comes to a person here. */
const nearness = (r: Reckoning, p: number): number => (r.way[p] < 0 ? SEAT : 1 / (1 + r.dist[p]));

/** What a province sells of a good in a year. No more than all its people earn: what is paid beyond that stays with the merchants. */
export function salesOf(w: World, r: Reckoning, p: number, g: number): number {
  const at = g * r.M + r.mart[p];
  if (r.supply[at] <= 0) return 0;
  return Math.min(w.pPop[p] * w.income[p], (r.sells[at] * Math.min(r.supply[at], yieldOf(w, p, g))) / r.supply[at]);
}

/** What one province can buy, earns and learns. `each` is what carriage leaves per person here. */
function earn(w: World, r: Reckoning, p: number, offers: number, suits: number, all: number, near: boolean, each: number, years: number): void {
  const { M } = r;
  const m = r.mart[p];
  const pop = w.pPop[p];
  let sold = all;
  if (!near) for (let g = 0; g < GOOD_COUNT; g++) if ((all >>> g) & 1 && r.price[g * M + m] + BULK[g] * r.dist[p] > TOO_DEAR) sold &= ~(1 << g);
  let earns = each * pop;
  for (let left = offers; left; left &= left - 1) {
    const g = 31 - Math.clz32(left & -left);
    earns += salesOf(w, r, p, g) / 2;
  }
  w.sold[p] = sold;
  w.trade[p] = clamp(earns / (pop * w.income[p]), 0, MOST_TRADE);
  const wants = sold & CARRIED & suits & ~w.makes[p] & ~offers;
  if (wants) plant(w, p, wants, r, years);
  const silver = (offers >>> G.silver) & 1;
  const gold = (offers >>> G.gold) & 1;
  if (silver | gold) {
    const mine = (w.s.trade!.mines[p] ??= [0, 0]);
    if (silver && !mine[0]) mine[0] = w.s.year;
    if (gold && !mine[1]) mine[1] = w.s.year;
  }
}

/** Puts down in the world what came of a reckoning. */
function settleUp(w: World, r: Reckoning, years: number): void {
  const geo = w.geo;
  const { P } = geo;
  const { M } = r;
  const s = w.s;
  const t = s.trade!;
  const { suits } = lodesOf(w);
  const { offers } = scratch;
  // What carriage leaves behind is shared by the country around, the town itself first.
  const people = new Float64Array(M);
  for (let p = 0; p < P; p++) if (r.mart[p] >= 0) people[r.mart[p]] += w.pPop[p] * nearness(r, p);
  // What each mart has on sale at all, and how far from it every one of those things can still be had.
  const all = new Uint32Array(M);
  const everywhere = new Float64Array(M).fill(NEVER);
  for (let g = 0; g < GOOD_COUNT; g++) {
    for (let m = 0; m < M; m++) {
      const spare = TOO_DEAR - r.price[g * M + m];
      if (spare < 0) continue;
      all[m] |= 1 << g;
      everywhere[m] = Math.min(everywhere[m], spare / BULK[g]);
    }
  }
  for (let p = 0; p < P; p++) {
    const m = r.mart[p];
    if (m < 0 || w.pPop[p] < 1) w.sold[p] = w.trade[p] = 0;
    else earn(w, r, p, offers[p], suits[p], all[m], r.dist[p] <= everywhere[m], (r.carriage[m] * nearness(r, p)) / Math.max(1, people[m]), years);
  }
  t.total = 0;
  for (let g = 0; g < GOOD_COUNT; g++) t.total += r.total[g];
  for (const [i, gate] of r.gates.entries()) {
    const x = s.straits![i];
    // While it is shut it is remembered as it was: who lived by it still wants it open.
    if (x.state === 'shut') continue;
    x.trade = Math.round(gate.trade);
    x.users = [...gate.users]
      .map(([id, paid]): [number, number] => [id, Math.round((100 * paid) / gate.trade) / 100])
      .filter(([, share]) => share >= LIVES_BY)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  }
}

/** Crops and crafts go with those who trade: to the next valley, to a colony that suits them, once in a long while by a smuggler. */
function plant(w: World, p: number, wants: number, r: Reckoning, years: number): void {
  const geo = w.geo;
  const able = ableTo(w, p, wants);
  let next = 0;
  for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) if (scratch.haul[e] < NEVER) next |= scratch.offers[geo.edgeTo[e]];
  for (let g = 0; g < GOOD_COUNT; g++) {
    if (!((able >>> g) & 1)) continue;
    const source = r.from[g * r.M + r.mart[p]];
    if (source < 0) continue;
    // Planters go where their own state has land for it, and the dearer a thing is the more it is worth trying.
    const home = crownOf(w, w.owner[p])?.id ?? 0;
    const ours = home !== 0 && w.uses(p, T['ocean-navigation']);
    const dear = clamp(r.price[g * r.M + r.mart[p]] / 3, 0.4, 2);
    const ease = (next >>> g) & 1 ? 1 : ours ? 0.35 : 0.015;
    const pace = 1 + 4 * ramp(w.s.year, 1500, 1850) * (ours ? 1 : 0);
    if (w.roll(SALT_CARRY, p, g) < (years / GOOD_DEFS[g].carried!) * ease * dear * pace) w.makes[p] |= 1 << g;
  }
}

/** Goods whose first far journey, and whose end, the chronicle tells. */
const TOLD: readonly number[] = [G.silk, G.spices, G.incense, G.sugar, G.tea, G.coffee, G.porcelain, G.rubber, G.oil, G.chips];

/** Turning points only: a good that first goes halfway round the world, and a great trade that stops. */
function news(w: World, r: Reckoning, years: number): void {
  const s = w.s;
  const t = s.trade!;
  for (const g of TOLD) {
    const far = r.far[g];
    let memory = t.far[g];
    if (!memory) {
      if (far < 0.006 * t.total || far === 0) continue;
      const ends = farthest(w, r, g);
      if (!ends) continue;
      memory = t.far[g] = { usual: far, runs: true };
      const name = GOODS[g][0].toUpperCase() + GOODS[g].slice(1);
      const many = g === G.spices || g === G.chips;
      const by = ends.sea ? 'by sea' : s.techFirst[T.railways] === null ? 'by caravan' : 'overland';
      w.log('trade', 2, `${name} from ${w.placeName(ends.from)} ${many ? 'are' : 'is'} sold in ${w.placeName(ends.to)}, brought ${Math.round(ends.km / 100) * 100} km ${by}.`, w.cellOfProvince(ends.to));
      continue;
    }
    if (memory.runs && far < 0.2 * memory.usual && memory.usual > 0.015 * t.total) {
      memory.runs = false;
      const shut = s.straits!.find((x) => x.state === 'shut');
      w.log('trade', 2, `The far trade in ${GOODS[g]} withers${shut ? ` while ${w.polity(shut.holder)?.name ?? 'an enemy'} holds the straits` : ''}: hardly any crosses the world now.`, w.cellOfProvince(r.marts[0]));
    } else if (!memory.runs && far > 0.6 * memory.usual) memory.runs = true;
    memory.usual += (far - memory.usual) * clamp(years / 60, 0, 1);
  }
}

/** The great buyer farthest from where a good comes from. */
function farthest(w: World, r: Reckoning, g: number): { from: number; to: number; km: number; sea: boolean } | undefined {
  let best = -1;
  let most = 0;
  for (let m = 0; m < r.M; m++) {
    const source = r.from[g * r.M + m];
    if (source < 0 || source === m) continue;
    const km = w.km(r.marts[source], r.marts[m]);
    if (km < FAR) continue;
    const score = r.buys[g * r.M + m];
    if (score > most) {
      most = score;
      best = m;
    }
  }
  if (best < 0) return undefined;
  const source = r.from[g * r.M + best];
  return { from: r.marts[source], to: r.marts[best], km: w.km(r.marts[source], r.marts[best]), sea: overSea(w, r, g, best) };
}

/** Whether most of the lanes a good takes to a mart are by water. */
function overSea(w: World, r: Reckoning, g: number, mart: number): boolean {
  let at = mart;
  let wet = 0;
  let dry = 0;
  const source = r.from[g * r.M + mart];
  for (let hops = 0; at !== source && hops < r.M; hops++) {
    let next = -1;
    let least = NEVER;
    let wetLane = false;
    for (let lane = 0; lane < r.L; lane++) {
      if (r.flow[g * r.L + lane] === 0 || (r.laneA[lane] !== at && r.laneB[lane] !== at)) continue;
      const other = r.laneA[lane] === at ? r.laneB[lane] : r.laneA[lane];
      if (r.from[g * r.M + other] !== source || r.price[g * r.M + other] >= r.price[g * r.M + at] || r.price[g * r.M + other] >= least) continue;
      least = r.price[g * r.M + other];
      next = other;
      wetLane = w.geo.edgeKind[r.laneLink[lane]] >= EdgeKind.Coast;
    }
    if (next < 0) break;
    const km = w.km(r.marts[at], r.marts[next]);
    if (wetLane) wet += km;
    else dry += km;
    at = next;
  }
  return wet > dry;
}

/** Ores and fuels that trade brings within reach of a province, as bits of `RESOURCES`. */
export function oresSold(w: World, p: number): number {
  const sold = w.sold[p];
  if (!sold) return 0;
  let mask = 0;
  for (const [ore, good] of ORE_GOODS) if ((sold >>> good) & 1) mask |= ore;
  return mask;
}
