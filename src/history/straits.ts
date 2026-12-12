/**
 * The narrow seas and the two canals. Which sea links pass through each is geography, found once
 * from the courses ships take. Who holds it, and whether trade may pass, is history: the state with
 * most of the shore can tax what passes, and shuts it while it fights one of those who live by it.
 *
 * The canals are dug by whoever holds the isthmus, once there are engines to dig with. Before that
 * goods are carried across on backs and wheels, which only what is light and dear can bear.
 */
import { STRAITS, STRAIT_NAMES, type StraitId } from '../shared/goods.ts';
import { EdgeKind, type Geo } from './geo.ts';
import { T } from './techs.ts';
import type { Polity, World } from './world.ts';

const SALT_TOLL = 605;
const SALT_DIG = 606;

type Point = readonly [number, number];

interface Narrows {
  /** Lines drawn across the water and on over the land at both sides: what crosses one passes the strait. */
  lines: (readonly [Point, Point])[];
  /** Points on its shores. */
  shores: Point[];
  /** Too wide to bar without guns. */
  wide?: true;
}

const NARROWS: Record<Exclude<StraitId, 'suez' | 'panama'>, Narrows> = {
  sound: { lines: [[[9, 55.6], [14.3, 55.75]]], shores: [[12.4, 55.7], [13.4, 55.8], [10.6, 55.4], [9.4, 55.4]] },
  dover: { lines: [[[1, 51.6], [2, 50.4]]], shores: [[1.1, 51.3], [2, 50.7]], wide: true },
  gibraltar: { lines: [[[-5.45, 36.8], [-5.45, 35.2]]], shores: [[-5.7, 36.2], [-5.4, 35.8]], wide: true },
  bosporus: { lines: [[[28.2, 41.5], [30.2, 40.9]], [[25.9, 40.9], [27.2, 39.8]]], shores: [[28.7, 41.1], [29.5, 41], [26.5, 40.5], [26.8, 39.9]] },
  'bab-el-mandeb': { lines: [[[42.2, 12.2], [44.2, 13.3]]], shores: [[43.5, 13.4], [42.6, 12.2]], wide: true },
  hormuz: { lines: [[[56.3, 27.6], [56.35, 25.4]]], shores: [[56.1, 27], [55.6, 25.4]], wide: true },
  malacca: { lines: [[[100.2, 1.6], [102.2, 3.4]]], shores: [[102.3, 2.4], [101.6, 1.7]], wide: true },
  sunda: { lines: [[[105.2, -5], [106.6, -6.6]]], shores: [[105.2, -5.4], [106.2, -6.2]], wide: true },
};

/** Each canal: its shores, and the polygon its farther sea lies in, to tell on which side of the isthmus a course runs. */
const CANALS: Record<'suez' | 'panama', { shores: Point[]; inside: (lon: number, lat: number) => boolean; outside: (lon: number, lat: number) => boolean }> = {
  suez: {
    shores: [[32.6, 29.9], [34.6, 31.4]],
    inside: (lon, lat) => lon > 32 && lon < 45 && lat > 12 && lat < 30 && lat > 29 - (lon - 32) * 1.7,
    outside: (lon, lat) => lon > 20 && lon < 36.5 && lat > 31,
  },
  panama: {
    shores: [[-79.6, 8.9]],
    inside: (lon, lat) => lon > -115 && lon < -76 && lat > 0 && lat < 24 && !caribbean(lon, lat),
    outside: (lon, lat) => lon > -98 && lon < -60 && lat > 7 && lat < 31 && caribbean(lon, lat),
  },
};

/** The western edge of the Caribbean and the Gulf: the spine of Central America, west to east. */
const SPINE: Point[] = [[-115, 32], [-105, 22], [-95, 16.6], [-92, 15.2], [-87.5, 13.2], [-85.5, 10.7], [-83, 8.8], [-81, 8.5], [-79.6, 9], [-78, 8.6], [-77, 7], [-76, 3]];

function caribbean(lon: number, lat: number): boolean {
  for (let i = 1; i < SPINE.length; i++) {
    const [a, b] = [SPINE[i - 1], SPINE[i]];
    if (lon >= a[0] && lon <= b[0]) return lat > a[1] + ((lon - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  }
  return lon > -76;
}

export interface Gates {
  /** Per link: the straits it passes, as bits in the order of `STRAITS`. Canals count only once they are dug. */
  mask: Uint16Array;
  /** Per link: how many times its cargo is carried over an isthmus while there is no canal, per canal. */
  portage: Map<number, Uint8Array>;
  /** Provinces on the shores of each strait. */
  shores: number[][];
}

const cache = new WeakMap<Geo, Gates>();
export const bitOf = (id: StraitId): number => 1 << STRAITS.indexOf(id);
export const CANAL_BITS = bitOf('suez') | bitOf('panama');

const side = (p: Point, q: Point, r: Point): number => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
const crosses = (a: Point, b: Point, c: Point, d: Point): boolean => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;

export function gatesOf(geo: Geo): Gates {
  const known = cache.get(geo);
  if (known) return known;
  const { P, E } = geo;
  const mask = new Uint16Array(E);
  const portage = new Map<number, Uint8Array>();
  for (const id of ['suez', 'panama'] as const) portage.set(bitOf(id), new Uint8Array(E));
  // On which side of each isthmus the sea links of a province run: 1 the far sea, 2 the near one.
  const sides = { suez: new Uint8Array(P), panama: new Uint8Array(P) };
  const inner: Record<'suez' | 'panama', number[]> = { suez: [], panama: [] };
  for (let p = 0; p < P; p++) {
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      if (geo.edgeKind[e] < EdgeKind.Coast || geo.edgePath[e] < 0) continue;
      const q = geo.edgeTo[e];
      const at = geo.edgePath[e];
      const sea: Point[] = [];
      for (let i = 0; i < geo.edgePathLen[e]; i++) sea.push([geo.seaPath[(at + i) * 2], geo.seaPath[(at + i) * 2 + 1]]);
      const way: Point[] = [[geo.pLon[p], geo.pLat[p]], ...sea, [geo.pLon[q], geo.pLat[q]]];
      let bits = 0;
      for (const [id, { lines }] of Object.entries(NARROWS) as [StraitId, Narrows][]) {
        for (const [c, d] of lines) for (let i = 1; i < way.length; i++) if (Math.abs(way[i][0] - way[i - 1][0]) < 90 && crosses(way[i - 1], way[i], c, d)) bits |= bitOf(id);
      }
      mask[e] = mask[geo.edgeBack[e]] = bits;
      for (const id of ['suez', 'panama'] as const) {
        const far = sea.some(([lon, lat]) => CANALS[id].inside(lon, lat));
        if (far) inner[id].push(e);
        const kind = far ? 1 : sea.some(([lon, lat]) => CANALS[id].outside(lon, lat)) ? 2 : 0;
        sides[id][p] |= kind;
        sides[id][q] |= kind;
      }
    }
  }
  for (const id of ['suez', 'panama'] as const) {
    const carried = portage.get(bitOf(id))!;
    for (const e of inner[id]) {
      const from = geo.edgeTo[geo.edgeBack[e]];
      const times = (sides[id][from] === 3 ? 1 : 0) + (sides[id][geo.edgeTo[e]] === 3 ? 1 : 0);
      carried[e] = carried[geo.edgeBack[e]] = times;
    }
  }
  const nearest = ([lon, lat]: Point): number => {
    let best = -1;
    let least = Infinity;
    for (let p = 0; p < P; p++) {
      if (!geo.pCoast[p]) continue;
      const d = (geo.pLon[p] - lon) ** 2 * 0.6 + (geo.pLat[p] - lat) ** 2;
      if (d < least) {
        least = d;
        best = p;
      }
    }
    return best;
  };
  const shores = STRAITS.map((id) => [...new Set((id === 'suez' || id === 'panama' ? CANALS[id] : NARROWS[id]).shores.map(nearest))]);
  const made = { mask, portage, shores };
  cache.set(geo, made);
  return made;
}

/** One strait as history left it. Absent from `World.s.straits` until there is something to say of it. */
export interface Strait {
  id: StraitId;
  holder: number;
  state?: 'toll' | 'shut';
  since?: number;
  /** Dollars a year that pass, and the states that live by it with their share of that, as things last stood while it was open. */
  trade: number;
  users: [id: number, share: number][];
  /** When the chronicle last made much of it, so that a war that flares up again is not news every time. */
  told?: number;
  /** The year a canal was dug. */
  dug?: number;
}

/** The straits before anybody has looked at them. In a world from before trade was kept, canals it has long had the works for are there already. */
export function firstStraits(w: World): Strait[] {
  return STRAITS.map((id) => {
    const strait: Strait = { id, holder: 0, trade: 0, users: [] };
    if ((id === 'suez' || id === 'panama') && knowsHow(w, id, 40)) strait.dug = w.s.year;
    return strait;
  });
}

/** Whether the arts a canal takes have been known for so many years. */
function knowsHow(w: World, id: 'suez' | 'panama', years: number): boolean {
  const needs = id === 'suez' ? [T.railways] : [T.railways, T['germ-theory'], T.electricity];
  return needs.every((tech) => w.s.techFirst[tech] !== null && w.s.year >= w.s.techFirst[tech]! + years);
}

/** A colony's shore is its mother country's. */
export function crownOf(w: World, id: number): Polity | undefined {
  const pol = w.polity(id);
  if (!pol || pol.ended) return undefined;
  if (pol.government !== 'colony') return pol;
  const lord = w.polity(pol.overlord);
  return lord && !lord.ended ? lord : pol;
}

function holderOf(w: World, shores: number[]): Polity | undefined {
  const held = new Map<Polity, number>();
  for (const p of shores) {
    const pol = crownOf(w, w.owner[p]);
    if (pol) held.set(pol, (held.get(pol) ?? 0) + 1);
  }
  let best: Polity | undefined;
  let most = 0;
  for (const [pol, n] of held) {
    if (n > most || (n === most && best && (pol.power > best.power || (pol.power === best.power && pol.id < best.id)))) {
      best = pol;
      most = n;
    }
  }
  // Half the shore is enough where the other half is nobody's or a weaker state's.
  return most * 2 >= shores.length ? best : undefined;
}

/** A strait matters to the chronicle once this share of the world's trade passes it. */
const GREAT_WAY = 0.03;
/** Years before the same strait can be great news again. */
const QUIET = 120;
/** A state this deep into a strait's trade is one that lives by it. */
export const LIVES_BY = 0.08;

/** The straits as they stand, for rules elsewhere: those a state is kept from or made to pay at. */
export function straitBetween(w: World, holder: number, user: number): Strait | undefined {
  return w.s.straits?.find((x) => x.state !== undefined && x.holder === holder && x.users.some(([id, share]) => id === user && share >= LIVES_BY));
}

/** Every strait that is taxed or shut, with each state that lives by it and does not hold it. */
export function troubledStraits(w: World): { strait: Strait; holder: number; user: number }[] {
  return (w.s.straits ?? []).flatMap((strait) =>
    strait.state && strait.holder ? strait.users.filter(([id, share]) => id !== strait.holder && share >= LIVES_BY && !w.s.polities[id - 1].ended).map(([user]) => ({ strait, holder: strait.holder, user })) : [],
  );
}

export const shoresOf = (geo: Geo, id: StraitId): readonly number[] => gatesOf(geo).shores[STRAITS.indexOf(id)];

/** Looks over every strait, each step. Says whether the ways of trade have changed. */
export function straits(w: World, dt: number, worldTrade: number): boolean {
  const s = w.s;
  const list = s.straits;
  if (!list) return false;
  const gates = gatesOf(w.geo);
  let changed = false;
  /** Whether a change at a strait is news to the world, and not only to those who live by it. */
  const newsOf = (x: Strait): boolean => {
    if (x.trade < GREAT_WAY * worldTrade || s.year < (x.told ?? -Infinity) + QUIET) return false;
    x.told = s.year;
    return true;
  };
  for (const x of list) {
    const canal = x.id === 'suez' || x.id === 'panama';
    const shores = gates.shores[STRAITS.indexOf(x.id)];
    const pol = holderOf(w, shores);
    if (canal && x.dug === undefined) {
      if (!digs(w, x.id as 'suez' | 'panama', pol, shores, dt)) continue;
      x.dug = s.year;
      x.holder = pol?.id ?? 0;
      changed = true;
      w.log('trade', 3, `${STRAIT_NAMES[x.id][0].toUpperCase()}${STRAIT_NAMES[x.id].slice(1)} opens: ships pass where ${x.id === 'suez' ? 'caravans crossed the desert' : 'goods crossed the isthmus by land'}.`, w.cellOfProvince(shores[0]));
      continue;
    }
    const before = x.state;
    const holder = pol?.id ?? 0;
    const wide = !canal && NARROWS[x.id as keyof typeof NARROWS].wide === true;
    const able = pol !== undefined && w.uses(pol.capital, T.sail) && (!wide || w.uses(pol.capital, T.gunpowder));
    const foes = able ? x.users.filter(([id, share]) => share >= LIVES_BY && pol.wars.includes(id)).map(([id]) => id) : [];
    if (foes.length) {
      x.state = 'shut';
      if (before !== 'shut') {
        x.since = s.year;
        changed = true;
        const foe = s.polities[foes[0] - 1];
        w.log('trade', newsOf(x) ? 2 : 1, `${pol!.name} shuts ${STRAIT_NAMES[x.id]}, at war with ${foe.name}: trade must go round, or stop.`, w.cellOfProvince(shores[0]));
      }
    } else if (before === 'shut') {
      delete x.state;
      delete x.since;
      changed = true;
      if (x.trade >= GREAT_WAY * worldTrade) w.log('trade', 1, `Ships pass ${STRAIT_NAMES[x.id]} again.`, w.cellOfProvince(shores[0]));
    } else if (before === 'toll') {
      // A toll goes with the state that set it, and in the age of steam it goes out of use.
      const tired = w.roll(SALT_TOLL, STRAITS.indexOf(x.id), 1) < dt / (s.techFirst[T.steam] !== null ? 30 : 160);
      if (!pol || holder !== x.holder || tired) {
        delete x.state;
        delete x.since;
        changed = true;
      }
    } else if (able && !canal && x.trade > 0 && s.techFirst[T.railways] === null) {
      // Whoever rules the shore and does not itself live by the trade is tempted to take a share.
      const own = x.users.find(([id]) => id === holder)?.[1] ?? 0;
      if (own < 0.5 && w.roll(SALT_TOLL, STRAITS.indexOf(x.id), 0) < (dt / 260) * (0.4 + pol.admin) * (1 - own)) {
        x.state = 'toll';
        x.since = s.year;
        changed = true;
        w.log('trade', newsOf(x) ? 2 : 1, `${pol.name} takes a toll of every ship that passes ${STRAIT_NAMES[x.id]}.`, w.cellOfProvince(shores[0]));
      }
    }
    x.holder = holder;
  }
  return changed;
}

/** Whether a canal is finished this step: the Suez of the railway age, the Panama of an age that knows where fever comes from and has power to lift ships. */
function digs(w: World, id: 'suez' | 'panama', holder: Polity | undefined, shores: number[], dt: number): boolean {
  const s = w.s;
  if (!knowsHow(w, id, 15)) return false;
  // Nobody digs through a battlefield. The engineers may come from abroad.
  if (!holder || holder.stability < 0.25 || w.pPop[shores[0]] < 1 || w.warUntil[shores[0]] > s.year) return false;
  return w.roll(SALT_DIG, STRAITS.indexOf(id)) < dt / 12;
}
