/**
 * Trade as the outside sees it: the lanes and what they carry, the straits, and the books of a
 * state or a town. It reads the last reckoning (trade.ts) and changes nothing.
 */
import { GOODS, GOOD_COUNT, goodsIn, type Flow, type Lane, type Origin, type Purse, type Source, type StraitId, type TradeInfo, type WorldTrade } from '../shared/goods.ts';
import { EdgeKind } from './geo.ts';
import { wantedBy, yieldOf } from './goods.ts';
import { LIVES_BY, crownOf } from './straits.ts';
import { tradeOf, type Reckoning } from './trade.ts';
import type { Polity, World } from './world.ts';

/** Lanes shown at most, the busiest first. */
const LANES = 420;
/** Share of income from trade at which a state, and a town, can be said to live by it. */
const STATE_LIVES = 0.06;
const TOWN_LIVES = 0.12;
/** Goods listed on a card. */
const LISTED = 5;
/** Markets named as the source of a good. */
const SOURCES = 5;

/** Three figures are as exact as any of this is. */
function round(x: number): number {
  if (x < 1) return 0;
  let unit = 1;
  while (x / unit >= 1000) unit *= 10;
  return Math.round(x / unit) * unit;
}

export function worldTrade(w: World, course: (e: number) => number[]): WorldTrade | undefined {
  const r = tradeOf(w);
  if (!r) return undefined;
  const { L } = r;
  const total = new Float64Array(L);
  for (let g = 0; g < GOOD_COUNT; g++) for (let lane = 0; lane < L; lane++) total[lane] += Math.abs(r.flow[g * L + lane]);
  const order = [...total.keys()].filter((lane) => total[lane] > 0).sort((a, b) => total[b] - total[a] || a - b).slice(0, LANES);
  const lanes = order.map((lane): Lane => {
    const goods: Flow[] = [];
    for (let g = 0; g < GOOD_COUNT; g++) {
      const value = r.flow[g * L + lane];
      if (Math.abs(value) > 0.002 * r.total[g] && round(Math.abs(value)) > 0) goods.push([g, round(Math.abs(value)) * Math.sign(value)]);
    }
    goods.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    return { points: wayOf(w, r, lane, course), sea: w.geo.edgeKind[r.laneLink[lane]] >= EdgeKind.Coast, goods };
  });
  return {
    lanes: lanes.filter((lane) => lane.goods.length > 0 && lane.points.length >= 4),
    straits: (w.s.straits ?? [])
      .filter((x) => x.trade > 0 || x.state || x.dug !== undefined)
      .map((x) => ({ id: x.id, holder: x.holder, trade: round(x.trade), ...(x.state ? { state: x.state } : null), ...(x.since === undefined ? null : { since: x.since }) })),
    canals: (w.s.straits ?? []).filter((x) => x.dug !== undefined).map((x) => x.id),
    goods: GOODS.map((_, g): Flow => [g, round(r.total[g])]).filter(([, value]) => value > 0),
    sources: GOODS.flatMap((_, g) => sourcesOf(w, r, g)),
  };
}

/** The markets that send out most of a good. */
function sourcesOf(w: World, r: Reckoning, g: number): Source[] {
  const base = g * r.M;
  const sellers: number[] = [];
  for (let m = 0; m < r.M; m++) if (r.sells[base + m] > 0.04 * r.total[g]) sellers.push(m);
  return sellers
    .sort((a, b) => r.sells[base + b] - r.sells[base + a] || a - b)
    .slice(0, SOURCES)
    .flatMap((m): Source[] => {
      const value = round(r.sells[base + m]);
      const p = r.marts[m];
      return value > 0 ? [{ good: g, place: w.placeName(p), lon: Math.round(w.geo.pLon[p] * 100) / 100, lat: Math.round(w.geo.pLat[p] * 100) / 100, value }] : [];
    });
}

/** The whole way of a lane: out of one mart's country, over the crossing, and in to the other mart. */
function wayOf(w: World, r: Reckoning, lane: number, course: (e: number) => number[]): number[] {
  const geo = w.geo;
  const link = r.laneLink[lane];
  const out: number[] = [];
  const add = (points: number[]) => {
    for (let i = 0; i < points.length; i += 2) {
      let lon = points[i];
      const n = out.length;
      if (n) {
        while (lon - out[n - 2] > 180) lon -= 360;
        while (out[n - 2] - lon > 180) lon += 360;
        if (Math.abs(lon - out[n - 2]) + Math.abs(points[i + 1] - out[n - 1]) < 0.02) continue;
      }
      out.push(Math.round(lon * 100) / 100, Math.round(points[i + 1] * 100) / 100);
    }
  };
  const inward: number[] = [];
  for (let p = geo.edgeTo[geo.edgeBack[link]]; r.way[p] >= 0; p = geo.edgeTo[r.way[p]]) inward.push(r.way[p]);
  for (const e of inward.reverse()) add(course(geo.edgeBack[e]));
  add(course(link));
  for (let p = geo.edgeTo[link]; r.way[p] >= 0; p = geo.edgeTo[r.way[p]]) add(course(r.way[p]));
  return out;
}

interface Book {
  sells: Float64Array;
  buys: Float64Array;
  passing: number;
  carriage: number;
  earned: number;
  trade: number;
  /** Per good, the mart most of it comes from and what is paid there. */
  from: Map<number, [mart: number, paid: number, to: number]>;
  partners: Map<number, number>;
}

const shelf = new WeakMap<Reckoning, Map<number, Book>>();

/** What each state buys from and sells to others, added up from its provinces. */
function booksOf(w: World, r: Reckoning): Map<number, Book> {
  const known = shelf.get(r);
  if (known) return known;
  const { M } = r;
  const geo = w.geo;
  const books = new Map<number, Book>();
  const bookOf = (id: number): Book => {
    let book = books.get(id);
    if (!book) books.set(id, (book = { sells: new Float64Array(GOOD_COUNT), buys: new Float64Array(GOOD_COUNT), passing: 0, carriage: 0, earned: 0, trade: 0, from: new Map(), partners: new Map() }));
    return book;
  };
  const owner = (m: number): number => w.owner[r.marts[m]];
  // What each mart sells to lands under another state.
  const abroad = new Float64Array(GOOD_COUNT * M);
  for (let g = 0; g < GOOD_COUNT; g++) {
    for (let m = 0; m < M; m++) {
      const source = r.from[g * M + m];
      const paid = r.buys[g * M + m];
      if (source < 0 || paid <= 0 || owner(source) === owner(m)) continue;
      abroad[g * M + source] += paid;
      const seller = owner(source);
      const buyer = owner(m);
      if (!seller || !buyer) continue;
      for (const [a, b] of [
        [seller, buyer],
        [buyer, seller],
      ]) bookOf(a).partners.set(b, (bookOf(a).partners.get(b) ?? 0) + paid);
    }
  }
  for (let m = 0; m < M; m++) {
    if (!owner(m)) continue;
    const book = bookOf(owner(m));
    book.passing += r.passing[m];
    book.carriage += r.carriage[m];
  }
  for (let p = 0; p < geo.P; p++) {
    const id = w.owner[p];
    const m = r.mart[p];
    if (!id || m < 0 || w.pPop[p] < 1) continue;
    const book = bookOf(id);
    const earned = w.pPop[p] * w.income[p];
    book.earned += earned;
    book.trade += earned * w.trade[p];
    const share = Math.min(1, earned / Math.max(1, r.earned[m]));
    for (let g = 0; g < GOOD_COUNT; g++) {
      const at = g * M + m;
      if ((r.offers[p] >>> g) & 1 && abroad[at] > 0 && r.supply[at] > 0) book.sells[g] += (abroad[at] * Math.min(r.supply[at], yieldOf(w, p, g))) / r.supply[at];
      const source = r.from[at];
      if (source < 0 || r.buys[at] <= 0 || owner(source) === id) continue;
      const paid = r.buys[at] * share;
      book.buys[g] += paid;
      const best = book.from.get(g);
      if (!best || (best[0] === source ? best[1] + paid : paid) > best[1]) book.from.set(g, [source, best?.[0] === source ? best[1] + paid : paid, m]);
    }
  }
  shelf.set(r, books);
  return books;
}

/** The greatest of some values by good. What is not a hundredth of the whole is left out. */
function greatest(values: ArrayLike<number>): Flow[] {
  let all = 0;
  for (let g = 0; g < GOOD_COUNT; g++) all += values[g];
  const out: Flow[] = [];
  for (let g = 0; g < GOOD_COUNT; g++) if (values[g] > 0.01 * all && round(values[g]) > 0) out.push([g, round(values[g])]);
  return out.sort((a, b) => b[1] - a[1]).slice(0, LISTED);
}

function originOf(w: World, r: Reckoning, g: number, source: number, to: number): Origin {
  return [g, w.placeName(r.marts[source]), Math.round(w.km(r.marts[source], r.marts[to]) / 10) * 10];
}

export function purseOf(w: World, pol: Polity | undefined): Purse {
  const money = pol?.money;
  if (!money) return { kind: 'barter', prices: 1, worth: 1 };
  const twoPlaces = (x: number) => Math.round(x * 100) / 100;
  return {
    kind: money.kind,
    since: money.since,
    prices: twoPlaces(money.prices),
    worth: twoPlaces(money.worth),
    ...(money.why ? { why: money.why } : null),
    ...(money.crash !== undefined && money.crash > w.s.year ? { crash: money.crash } : null),
  };
}

/** A strait that is shut or taxed against a state that lives by it. */
function troubled(w: World, id: number): StraitId | undefined {
  const own = crownOf(w, id)?.id;
  return (w.s.straits ?? []).find((x) => x.state && x.holder !== own && x.users.some(([user, share]) => user === own && share >= LIVES_BY))?.id;
}

const hundredths = (x: number): number => Math.round(x * 100) / 100;

/** The books of a state, for its card. */
export function stateTrade(w: World, pol: Polity): TradeInfo | undefined {
  const r = tradeOf(w);
  if (!r) return undefined;
  const book = booksOf(w, r).get(pol.id);
  const money = purseOf(w, pol);
  if (!book) return { sells: [], buys: [], passing: 0, share: 0, money };
  const sells = greatest(book.sells);
  const buys = greatest(book.buys);
  const share = book.earned > 0 ? hundredths(book.trade / book.earned) : 0;
  const partners = [...book.partners].filter(([id]) => !w.s.polities[id - 1].ended).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 3).map(([id]) => id);
  const strait = troubled(w, pol.id);
  const best = sells[0];
  return {
    sells,
    buys,
    passing: round(book.passing),
    share,
    ...(share >= STATE_LIVES && (best || book.carriage > 0) ? { livesBy: best && best[1] / 2 >= book.carriage ? GOODS[best[0]] : 'passing' } : null),
    ...(buys.length ? { origins: buys.flatMap(([g]) => { const from = book.from.get(g); return from ? [originOf(w, r, g, from[0], from[2])] : []; }) } : null),
    ...(partners.length ? { partners } : null),
    ...(strait ? { strait } : null),
    money,
  };
}

/** The trade of one province, for the town in it: what it makes, what its market has, and what passes. */
export function placeTrade(w: World, p: number): TradeInfo | undefined {
  const r = tradeOf(w);
  if (!r) return undefined;
  const pol = w.polity(w.owner[p]);
  const m = r.mart[p];
  const money = purseOf(w, pol);
  // Things nobody here has a use for, or no longer, lie on no stall.
  const sold = goodsIn(w.sold[p] & wantedBy(w.useLo[p], w.useHi[p]));
  if (m < 0) return { sells: [], buys: [], passing: 0, share: 0, sold, money };
  const { M } = r;
  const part = Math.min(1, (w.pPop[p] * w.income[p]) / Math.max(1, r.earned[m]));
  const sells = new Float64Array(GOOD_COUNT);
  const buys = new Float64Array(GOOD_COUNT);
  for (let g = 0; g < GOOD_COUNT; g++) {
    const at = g * M + m;
    if ((r.offers[p] >>> g) & 1 && r.supply[at] > 0) sells[g] = (r.sells[at] * Math.min(r.supply[at], yieldOf(w, p, g))) / r.supply[at];
    if ((w.sold[p] >>> g) & 1) buys[g] = r.buys[at] * part;
  }
  const seat = r.way[p] < 0;
  const share = hundredths(w.trade[p]);
  const best = greatest(sells)[0];
  const bought = greatest(buys);
  const strait = pol ? troubled(w, pol.id) : undefined;
  return {
    sells: greatest(sells),
    buys: bought,
    passing: seat ? round(r.passing[m]) : 0,
    share,
    sold,
    ...(share >= TOWN_LIVES && (best || seat) ? { livesBy: best && (!seat || best[1] / 2 >= r.carriage[m] * 0.3) ? GOODS[best[0]] : 'passing' } : null),
    ...(bought.length ? { origins: bought.map(([g]) => originOf(w, r, g, r.from[g * M + m], m)) } : null),
    ...(seat ? null : { mart: w.placeName(r.marts[m]) }),
    ...(strait ? { strait } : null),
    money,
  };
}
