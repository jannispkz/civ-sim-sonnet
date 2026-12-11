/**
 * What moves about a town besides its people, and where each thing is at a given minute: carts and
 * riders on the streets, boats on the water, herds by the pens and fields, and the chimneys that smoke.
 * All of it follows from the place, the hour and the weather and nothing is kept, so that the picture
 * and the sound agree on where everything is, and nothing here can touch history.
 */
import { mix, roll } from '../shared/rng.ts';
import type { PlaceContext } from '../shared/world.ts';
import { smokeAt } from './houses.ts';
import { EXTENT, type Point } from './layout.ts';
import type { Ground, Prop, Weather } from './place.ts';
import { frozenOver } from './terrain.ts';

export type Draught = 'horse' | 'donkey' | 'cattle' | 'camel';
export type Craft = 'canoe' | 'sail' | 'ship' | 'steamer' | 'launch' | 'container';
export type Grazer = 'sheep' | 'cattle' | 'horse' | 'camel' | 'llama' | 'donkey' | 'pig' | 'chicken';

/** Where a thing stands, in the town's art pixels, and what it stands in front of. */
export interface Spot {
  x: number;
  y: number;
  /** As for people: the sum of the street coordinates. */
  depth: number;
}

export interface Rig extends Spot {
  kind: 'cart' | 'rider' | 'handcart';
  beast: Draught | null;
  /** Which of eight ways it is heading, in street coordinates. */
  heading: number;
  frame: number;
  key: number;
}

export interface Boat extends Spot {
  craft: Craft;
  heading: number;
  /** Fades where it comes into view and where it passes out of it. */
  alpha: number;
  frame: number;
  key: number;
}

export interface Animal extends Spot {
  kind: Grazer;
  left: boolean;
  pose: 'walk' | 'graze' | 'lie';
  frame: number;
  key: number;
  /** Minding it, for the first of a herd out at pasture. */
  herder?: boolean;
}

export interface Chimney extends Spot {
  kind: 'hearth' | 'kiln' | 'forge' | 'works' | 'fire';
  key: number;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** How far the day has come: 0 at night, 1 by day. The same measure the town is heard by. */
export const daylight = (minute: number, weather: Weather) => smooth(weather.dawn - 40, weather.dawn + 40, minute) * (1 - smooth(weather.dusk - 20, weather.dusk + 80, minute));

const octant = (du: number, dv: number) => (Math.round(Math.atan2(dv, du) / (Math.PI / 4)) + 8) % 8;

interface Route {
  points: Point[];
  /** Distance travelled to reach each point. */
  at: number[];
  length: number;
  loop?: boolean;
}

function route(points: Point[], loop = false): Route {
  const at = [0];
  for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].u - points[i - 1].u, points[i].v - points[i - 1].v));
  return { points, at, length: at[at.length - 1], loop };
}

function along(way: Route, s: number): { u: number; v: number; du: number; dv: number } {
  let low = 1, high = way.at.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (way.at[mid] < s) low = mid + 1;
    else high = mid;
  }
  const a = way.points[low - 1], b = way.points[low];
  const span = way.at[low] - way.at[low - 1] || 1;
  const f = clamp01((s - way.at[low - 1]) / span);
  return { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f, du: (b.u - a.u) / span, dv: (b.v - a.v) / span };
}

// ---------------------------------------------------------------- on the streets

/** Once there are motors nothing is drawn by beasts any more. */
export const motorised = (place: PlaceContext) => place.has.car > 0 || place.techniques.includes('automobile');

/** Whether anything is pulled or ridden through these streets at all. */
export const roadsInUse = (ground: Ground) => !ground.ruined && ground.place.population > 0 && ground.radius > 0 && !ground.camp && !motorised(ground.place);

const DRAUGHT: readonly Draught[] = ['horse', 'cattle', 'donkey', 'camel'];

const streets = new WeakMap<Ground, Route[]>();

/** The stretches of street a cart can be driven along, the main ones counted twice. */
function ways(ground: Ground): Route[] {
  let found = streets.get(ground);
  if (found) return found;
  found = [];
  for (const street of ground.layout.streets) {
    let run: Point[] = [];
    const end = () => {
      if (run.length > 2) {
        const way = route(run);
        if (way.length > 5) {
          found!.push(way);
          if (street.major) found!.push(way);
        }
      }
      run = [];
    };
    for (const p of street.points) {
      if (Math.hypot(p.u, p.v) < ground.radius + 0.5 && (street.bridge || ground.depth(p.u, p.v) < -0.4)) run.push(p);
      else end();
    }
    end();
  }
  streets.set(ground, found);
  return found;
}

/** The carts and riders that are out. */
export function rigs(ground: Ground, weather: Weather, minute: number): Rig[] {
  if (!roadsInUse(ground)) return [];
  const place = ground.place;
  const wheel = place.techniques.includes('wheel');
  const riding = place.techniques.includes('riding') && place.keeps.includes('horse');
  if (!wheel && !riding) return [];
  const list = ways(ground);
  if (!list.length) return [];
  const beasts = DRAUGHT.filter((b) => place.keeps.includes(b));
  const out = daylight(minute, weather) * (weather.sky === 'Rain' || weather.sky === 'Snow' ? 0.65 : 1);
  const carts = wheel ? Math.min(26, Math.max(2, Math.round(ground.radius * 0.75))) : 0;
  const riders = riding ? Math.min(9, Math.max(1, Math.round(ground.radius * 0.22))) : 0;
  const found: Rig[] = [];
  for (let i = 0; i < carts + riders; i++) {
    const rider = i >= carts;
    const key = mix(ground.key, i, 211);
    // The first of each kind are out whenever anybody is.
    if (out < 0.05 || (i !== 0 && i !== carts && roll(key, 1) > out)) continue;
    const beast = rider ? 'horse' : beasts.length ? beasts[i % beasts.length] : null;
    const kind = rider ? 'rider' : beast ? 'cart' : 'handcart';
    const way = list[(i * 7 + (ground.key % 11)) % list.length];
    const speed = (rider ? 0.62 : beast === 'horse' ? 0.36 : beast === 'cattle' ? 0.22 : 0.27) * (0.85 + roll(key, 2) * 0.3);
    let s = (minute * speed + roll(key, 3) * way.length * 2) % (way.length * 2);
    const back = s > way.length;
    if (back) s = way.length * 2 - s;
    const at = along(way, s);
    const du = back ? -at.du : at.du, dv = back ? -at.dv : at.dv;
    // Each keeps to its own side of the street, so that they pass one another.
    const u = at.u - dv * 0.22, v = at.v + du * 0.22;
    const p = ground.project(u, v);
    const bridge = ground.depth(at.u, at.v) > 0 ? 4 : 0;
    found.push({ kind, beast, x: p.x, y: p.y - bridge, depth: u + v + (bridge ? 1.5 : 0), heading: octant(du, dv), frame: Math.floor(minute * speed * 9 + i) & 1, key });
  }
  return found;
}

// ---------------------------------------------------------------- on the water

const waters = new WeakMap<Ground, { way: Route; wide: boolean; river: boolean }[]>();

/** The courses boats take: down one side of a river and up the other, and along the coast. */
function courses(ground: Ground) {
  let found = waters.get(ground);
  if (found) return found;
  found = [];
  const l = ground.layout;
  const reach = Math.min(EXTENT + 4, Math.max(14, ground.apron));
  const take = (point: (s: number) => Point, from: number, to: number, step: number, wide: boolean, river: boolean, loop = false) => {
    let run: Point[] = [];
    const end = () => {
      if (run.length > 6) {
        const way = route(run, loop);
        if (way.length > 9) found!.push({ way, wide, river });
      }
      run = [];
    };
    for (let s = from; s <= to; s += step) {
      const p = point(s);
      if (Math.hypot(p.u, p.v) <= reach && ground.depth(p.u, p.v) > 0.5) run.push(p);
      else end();
    }
    end();
  };
  if (l.stream) {
    const wide = l.stream.width >= 4;
    const off = Math.max(0.35, l.stream.width * 0.2);
    take((s) => l.bank(s, -off), -reach, reach, 1, wide, true);
    take((s) => l.bank(-s, off), -reach, reach, 1, wide, true);
  }
  for (const coast of l.coasts) {
    // Outside whatever is moored along the shore.
    take((s) => l.shoreline(coast, s, 5.5), -reach, reach, 1, false, false);
    take((s) => l.shoreline(coast, -s, 8.5), -reach, reach, 1, true, false);
    take((s) => l.shoreline(coast, s, 12), -reach, reach, 1, true, false);
  }
  if (l.island) {
    for (const [out, wide] of [[5, false], [9, true]] as const) {
      take((a) => ({ u: Math.cos(a) * (l.island + out), v: Math.sin(a) * (l.island + out) }), 0, Math.PI * 2 + 0.05, 0.05, wide, false, true);
    }
  }
  waters.set(ground, found);
  return found;
}

/** What people here can put on the water, in the manner of their age. */
export function craft(place: PlaceContext, wide: boolean): Craft[] {
  const has = (t: PlaceContext['techniques'][number]) => place.techniques.includes(t);
  if (!has('boats') && !has('sail')) return [];
  const small: Craft = motorised(place) ? 'launch' : 'canoe';
  if (has('containers')) return wide ? ['container', small, small] : [small];
  if (has('automobile')) return wide ? ['steamer', small] : [small];
  if (has('steam')) return wide ? ['steamer', 'ship', small] : [small, 'sail'];
  if (has('ocean-navigation')) return wide ? ['ship', 'sail', small] : [small, 'sail'];
  if (has('sail')) return wide ? ['sail', small] : [small, 'sail'];
  return [small];
}

const PACE: Record<Craft, number> = { canoe: 0.2, sail: 0.3, ship: 0.27, steamer: 0.36, launch: 0.7, container: 0.18 };

export function boats(ground: Ground, weather: Weather, minute: number): Boat[] {
  const place = ground.place;
  if (ground.ruined || place.population <= 0 || ground.radius <= 0 || !ground.layout.water) return [];
  if (frozenOver(ground.earth.tempCold[place.cell], weather.season)) return [];
  const list = courses(ground);
  if (!list.length) return [];
  const bridges = ground.layout.streets.filter((s) => s.bridge).flatMap((s) => s.points);
  // By night most boats are drawn up.
  const out = 0.25 + 0.75 * daylight(minute, weather);
  const busy = place.transport.port ? 1 : 0.45;
  const found: Boat[] = [];
  let n = 0;
  for (const [i, { way, wide, river }] of list.entries()) {
    const kinds = craft(place, wide);
    if (!kinds.length) continue;
    const count = Math.min(3, Math.max(1, Math.round((way.length / 26) * (river ? 1 : 0.8) * (place.transport.port ? 1.4 : 1))));
    for (let k = 0; k < count && n < 14; k++) {
      const key = mix(ground.key, i, k, 223);
      if (!(i < 2 && k === 0) && (roll(key, 1) > out * (busy + 0.35))) continue;
      const kind = kinds[(k + i) % kinds.length];
      // A whole number of passages in a day, so that nothing jumps at midnight.
      const trips = Math.max(1, Math.round((PACE[kind] * 1440) / way.length));
      const s = (((minute / 1440) * trips + k / count + roll(ground.key, i, 7)) % 1) * way.length;
      const at = along(way, s);
      const p = ground.project(at.u, at.v);
      let alpha = way.loop ? 1 : clamp01(Math.min(s, way.length - s) / 3);
      // Out of sight while it passes under a bridge.
      for (const b of bridges) alpha = Math.min(alpha, clamp01((Math.hypot(b.u - at.u, b.v - at.v) - 1.1) / 0.9));
      if (alpha <= 0.02) continue;
      n++;
      found.push({ craft: kind, x: p.x, y: p.y, depth: at.u + at.v, heading: octant(at.du, at.dv), alpha, frame: Math.floor(minute * 1.5 + k) & 1, key });
    }
  }
  return found;
}

// ---------------------------------------------------------------- herds

const ROAMING: readonly Grazer[] = ['sheep', 'cattle', 'horse', 'camel', 'llama', 'donkey'];

interface Fold {
  /** Pens, in art pixels, and the pasture grounds, in street coordinates. */
  pens: { prop: Prop; x: number; y: number }[];
  pastures: Point[];
  yards: Point[];
}

const folds = new WeakMap<Ground, Fold>();

function fold(ground: Ground): Fold {
  let found = folds.get(ground);
  if (found) return found;
  const pens = ground.props.filter((p) => p.kind === 'pen' && !p.drowned);
  const fields = ground.props.filter((p) => p.kind === 'field');
  const pastures: Point[] = [];
  const wanted = Math.min(8, 2 + Math.floor(ground.radius / 5));
  for (let i = 0; i < 90 && pastures.length < wanted; i++) {
    const angle = roll(ground.key, i, 231) * Math.PI * 2;
    const r = ground.radius + 2.5 + roll(ground.key, i, 232) * 6;
    const p = { u: Math.cos(angle) * r, v: Math.sin(angle) * r };
    if (ground.depth(p.u, p.v) > -3) continue;
    // The beasts are not let in among the graves.
    if (ground.graveyard && Math.hypot(ground.graveyard.u - p.u, ground.graveyard.v - p.v) < 6.5) continue;
    // Beside the fields, not in the standing crop.
    if (i < 60 && fields.some((f) => Math.hypot(f.u - p.u, f.v - p.v) < 2.6)) continue;
    if (pastures.some((q) => Math.hypot(q.u - p.u, q.v - p.v) < 5)) continue;
    pastures.push(p);
  }
  const homes = ground.sites.get('home') ?? [];
  const yards = homes.length ? [3, 11, 19, 27, 37].map((n) => homes[mix(ground.key, n) % homes.length]) : [];
  found = {
    pens: pens.slice(0, 8).map((prop) => ({ prop, ...ground.project(prop.u, prop.v) })),
    pastures,
    yards,
  };
  folds.set(ground, found);
  return found;
}

/** Wanders for a while, then stands and feeds: the same at any minute however it was come to. */
function wander(key: number, minute: number): { x: number; y: number; left: boolean; walking: boolean } {
  const period = [18, 20, 24, 30, 36, 40, 45, 48][key % 8];
  const rounds = 1440 / period;
  const t = minute / period + roll(key, 5);
  const n = Math.floor(t);
  const spot = (m: number) => {
    const k = ((m % rounds) + rounds) % rounds;
    return { x: roll(key, k, 1) * 2 - 1, y: roll(key, k, 2) * 2 - 1 };
  };
  const from = spot(n - 1), to = spot(n);
  const f = clamp01((t - n) / 0.45);
  return { x: from.x + (to.x - from.x) * smooth(0, 1, f), y: from.y + (to.y - from.y) * smooth(0, 1, f), left: to.x < from.x, walking: f < 1 };
}

/** The beasts to be seen: in the pens, out at pasture by day, and fowl round the doors. */
export function herds(ground: Ground, weather: Weather, minute: number): Animal[] {
  const place = ground.place;
  if (ground.ruined || place.population <= 0 || !place.keeps.length) return [];
  const keeps = place.keeps.filter((k): k is Grazer => k === 'pig' || k === 'chicken' || (ROAMING as readonly string[]).includes(k));
  if (!keeps.length) return [];
  const { pens, pastures, yards } = fold(ground);
  const day = daylight(minute, weather);
  const step = Math.floor(minute * 2);
  const found: Animal[] = [];
  const add = (kind: Grazer, x: number, y: number, depth: number, key: number, w: ReturnType<typeof wander>, herder = false) => {
    const pose = day < 0.15 ? 'lie' : w.walking ? 'walk' : 'graze';
    found.push({ kind, x, y, depth, key, left: w.left, pose, frame: pose === 'walk' ? (step + key) & 1 : kind === 'chicken' ? (step + key) % 3 === 0 ? 1 : 0 : 0, ...(herder ? { herder } : null) });
  };
  for (const [i, pen] of pens.entries()) {
    for (let n = 0; n < 5; n++) {
      const key = mix(pen.prop.key, n, 241);
      const w = wander(key, minute);
      // Within the rails: the pen is a diamond standing behind the spot it is drawn from.
      const a = (n % 3) * 0.34 + 0.16 + w.x * 0.13, b = (n / 5) * 0.7 + 0.15 + w.y * 0.13;
      add(keeps[(i * 5 + n) % keeps.length], pen.x + (b - a) * 24, pen.y - (a + b) * 12, pen.prop.u + pen.prop.v, key, w);
    }
  }
  const roaming = keeps.filter((k) => (ROAMING as readonly string[]).includes(k));
  if (roaming.length && day > 0.1) {
    for (const [i, home] of pastures.entries()) {
      const key = mix(ground.key, i, 243);
      const kind = roaming[i % roaming.length];
      // The herd drifts round its ground in the course of the day.
      const turn = (minute / 1440) * Math.PI * 2;
      const cu = home.u + Math.sin(turn * (2 + (key % 3)) + key) * 1.4, cv = home.v + Math.cos(turn * (3 + (key % 2)) + key) * 1.4;
      const count = 4 + (key % 5);
      for (let n = 0; n < count; n++) {
        const one = mix(key, n);
        const w = wander(one, minute);
        const u = cu + (roll(one, 6) - 0.5) * 2.6 + w.x * 0.7, v = cv + (roll(one, 7) - 0.5) * 2.6 + w.y * 0.7;
        if (ground.depth(u, v) > -0.8) continue;
        const p = ground.project(u, v);
        add(kind, p.x, p.y, u + v, one, w, n === 0);
      }
    }
  }
  if (keeps.includes('chicken') && day > 0.15) {
    for (const [i, yard] of yards.entries()) {
      for (let n = 0; n < 3; n++) {
        const key = mix(ground.key, i, n, 251);
        const w = wander(key, minute);
        const u = yard.u + w.x * 0.5, v = yard.v + w.y * 0.5;
        const p = ground.project(u, v);
        add('chicken', p.x, p.y, u + v, key, w);
      }
    }
  }
  return found;
}

// ---------------------------------------------------------------- smoke

/** What of a house's drawing is larger than the house is measured (see `paintProp`). */
const HOUSE = 1.45;
const HOMES = new Set(['cottage', 'adobe', 'hut', 'terrace', 'villa', 'shack', 'tent', 'apartment']);

const flues = new WeakMap<Ground, Chimney[]>();

/** Everything in a town that can smoke, found once for each time it is built. */
export function chimneys(ground: Ground): Chimney[] {
  let found = flues.get(ground);
  if (found) return found;
  found = [];
  if (!ground.ruined) {
    const add = (kind: Chimney['kind'], p: Point & { key: number }, dx: number, dy: number) => {
      const at = ground.project(p.u, p.v);
      found!.push({ kind, x: at.x + dx, y: at.y + dy, depth: p.u + p.v, key: p.key });
    };
    for (const p of ground.props) {
      if (p.drowned || p.broken) continue;
      if (p.kind === 'kiln') add('kiln', p, -6, -26);
      else if (p.kind === 'factory') {
        add('works', p, -3, -57);
        add('works', { ...p, key: mix(p.key, 1) }, 8, -66);
      } else if (p.kind === 'fire') add('fire', p, 0, -8);
      else if (HOMES.has(p.kind)) {
        if (p.kind === 'apartment' && ground.modern) continue;
        if (p.kind === 'tent') add('hearth', p, -1, -29);
        else if (p.kind === 'shack') add('hearth', p, -3, -14);
        else if (p.kind === 'apartment') add('hearth', p, 0, -34);
        else {
          const at = smokeAt(ground.style, p);
          add('hearth', p, at.x * HOUSE, at.y * HOUSE);
        }
      }
    }
    // The smiths, where there is metal and no factory has taken the work.
    const metal = ground.place.techniques.some((t) => t === 'copper' || t === 'bronze' || t === 'iron');
    if (metal && !ground.industrial && !ground.camp) {
      for (const [i, p] of (ground.sites.get('workshop') ?? []).slice(0, 2).entries()) add('forge', { ...p, key: mix(ground.key, i, 261) }, 4, -24);
    }
  }
  flues.set(ground, found);
  return found;
}

export interface Heat {
  hearth: number;
  work: number;
  fire: number;
}

/** How much is burning at this hour in this weather. */
export function heat(ground: Ground, weather: Weather, minute: number): Heat {
  const m = minute;
  const cold = clamp01((13 - weather.temperature) / 13);
  const bump = (at: number, wide: number) => clamp01(1 - Math.abs(m - at) / wide);
  const meals = Math.min(1, bump(420, 100) + 0.6 * bump(730, 80) + bump(1120, 140));
  const awake = smooth(300, 390, m) * (1 - smooth(1290, 1420, m));
  // Where the house is warmed and the supper cooked by wire or pipe there is little to see.
  const clean = ground.modern ? 1 - 0.8 * ground.place.has.electricity : 1;
  return {
    hearth: (0.03 + 0.34 * meals + cold * (0.24 + 0.42 * awake)) * clean,
    work: smooth(390, 470, m) * (1 - smooth(1030, 1120, m)),
    fire: 0.7 + 0.3 * (1 - daylight(m, weather)),
  };
}

/** How thickly one chimney smokes, 0 to 1. */
export function smoking(chimney: Chimney, ground: Ground, now: Heat): number {
  switch (chimney.kind) {
    case 'hearth':
      return clamp01((now.hearth - roll(chimney.key, 41)) * 6);
    case 'fire':
      return now.fire;
    case 'works':
      return ground.future.has('fusion') ? 0 : (0.25 + 0.75 * now.work) * (ground.place.has.electricity > 0.5 ? 0.6 : 1);
    default:
      return now.work * clamp01((0.85 - roll(chimney.key, 43)) * 6);
  }
}
