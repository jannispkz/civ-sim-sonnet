/**
 * The history engine: one world, stepped forward in time. It knows nothing about pages, workers
 * or cameras; `host.ts` runs it in a worker, and tests and scripts run it directly.
 *
 * Reading (snapshots, places, the hash) never changes it, and every chance in it is keyed to
 * what it decides, so one seed is one history. The one way to change it is `act`, which the world
 * writes down: one seed, one mode and the same acts at the same steps are one history.
 */
import type { Earth } from '../shared/earth.ts';
import { Flag } from '../shared/earth.ts';
import { stepLength, TODAY } from '../shared/time.ts';
import type { Act, ActPreview, ActRecord, ActResult, ChronicleEvent, Mode, Notable, Obituary, PlaceContext, TeachOption, WorldSnapshot, WorldStats } from '../shared/world.ts';
import { colour } from './chronicle.ts';
import { faiths, firstPeoples, peoples } from './culture.ts';
import { harvests, plagues } from './disease.ts';
import { applyAct, previewAct } from './gods.ts';
import { greats, teachOptions } from './gifts.ts';
import { grow, migrate, recomputeCapacity, refreshUse, spreadFarming } from './field.ts';
import { beginFuture, beginModern, future } from './future.ts';
import { discover, keepPace, spread } from './knowledge.ts';
import { network } from './network.ts';
import { mourn } from './people.ts';
import { obituary, politics } from './polity.ts';
import { load, save } from './save.ts';
import { settle } from './settlements.ts';
import { census, refresh, society } from './society.ts';
import { T } from './techs.ts';
import { trade } from './trade.ts';
import { notableOf, place, snapshot, somewhere, worldStats } from './view.ts';
import { voyages } from './voyages.ts';
import { beginWild, fate, mend, unsteered } from './wild.ts';
import { World } from './world.ts';

const SALT_START = 1;

export interface Engine {
  readonly seed: string;
  /** 'wild' for a world where anything can happen from the start; one that began like real history stays 'real', whatever the user has done to it. */
  readonly mode: Mode;
  readonly world: World;
  /** Milliseconds spent in each part of the step so far, for tuning. */
  readonly timings: Record<string, number>;
  readonly year: number;
  /** History has reached today. */
  readonly finished: boolean;
  readonly events: ChronicleEvent[];
  /** One step: five years early on, two from 4000 BCE, one from 1 CE, a quarter from 1800, a half after today. */
  step(): void;
  /** Steps until the year is reached; it may pass today. */
  advanceTo(year: number): void;
  /** Does something to the world, between two steps. A refused act changes nothing. */
  act(act: Act): ActResult;
  /** What the engine would say to an act, without doing it: its refusal and who it concerns. */
  preview(act: Act): ActPreview;
  /** The techniques the people at a cell could be taught. */
  teachable(cell: number): TeachOption[];
  snapshot(): WorldSnapshot;
  stats(): WorldStats;
  place(cell: number): PlaceContext;
  /** A notable by number, alive or dead. */
  notable(id: number): Notable | null;
  /** A state by number, standing or fallen. */
  obituary(id: number): Obituary | null;
  somewhere(salt: number): number;
  /** A fingerprint of the whole state: two runs of one seed agree on it at every year. */
  hash(): number;
  save(): Uint8Array;
}

/** Local colour allowed into the chronicle, in events a year. */
function colourRate(year: number): number {
  if (year < -4000) return 0.02;
  if (year < 1) return 0.1;
  if (year < 1500) return 0.3;
  if (year < 1800) return 0.7;
  if (year < 1914) return 1.3;
  return 2.2;
}

export function createEngine(earth: Earth, seed: string, saved?: Uint8Array, mode: Mode = 'real'): Engine {
  const w = new World(earth, seed);
  // A save carries its own mode; the argument only matters for a new world.
  if (saved) {
    // Trade routes are kept as numbers of links, so a save from before a change of sea lanes needs new ones.
    if (load(w, saved)) network(w, 0);
  }
  else {
    if (mode === 'wild') beginWild(w);
    begin(w);
  }

  const timings: Record<string, number> = {};
  const step = (): void => {
    const s = w.s;
    let dt = stepLength(s.year);
    // The last step before today is cut short so that history stops exactly there.
    if (s.year < TODAY && s.year + dt > TODAY) dt = TODAY - s.year;
    const slow = dt >= 2 ? 1 : dt >= 1 ? 2 : 8;
    s.tokens = Math.min(4, s.tokens + dt * colourRate(s.year));
    let t = performance.now();
    const lap = (name: string) => {
      const now = performance.now();
      timings[name] = (timings[name] ?? 0) + now - t;
      t = now;
    };
    // Real history looks ahead from today. A wild world reckons with the air and the sea from
    // its first engine, and with the rest from its first thinking machine, whenever those come.
    if (!s.future && (unsteered(w) ? s.techFirst[T.steam] !== null : s.year >= TODAY)) beginFuture(w);
    if (unsteered(w) && s.future && !s.future.start && s.techFirst[T.ai] !== null) beginModern(w);
    keepPace(w);
    // With short steps the slow passes need not do everything every step. The passes over
    // provinces see to a share of them each step, the others take turns, and each covers the
    // years since it last ran. That also keeps the steps even in length.
    const every = dt >= 5 ? 1 : dt >= 1 ? 2 : 4;
    const turn = s.step % every;
    const span = dt * every;
    refresh(w);
    society(w, span, turn, every);
    census(w, dt);
    lap('society');
    grow(w, dt);
    lap('grow');
    if (turn === (every > 1 ? 1 : 0)) migrate(w, span, Math.floor(s.step / every));
    lap('migrate');
    if (s.step % slow === 0) spreadFarming(w, dt * slow);
    lap('front');
    discover(w, dt);
    spread(w, span, turn, every);
    lap('discover');
    if (turn === (every > 2 ? 2 : 0)) network(w, span);
    lap('network');
    trade(w, dt);
    lap('trade');
    settle(w, dt);
    lap('settle');
    politics(w, dt);
    lap('politics');
    const slower = dt >= 5 ? 1 : dt >= 2 ? 2 : dt >= 1 ? 4 : 8;
    if (s.step % slower === 0) {
      peoples(w, dt * slower);
      lap('peoples');
      faiths(w, dt * slower);
      lap('faiths');
    }
    plagues(w, dt);
    lap('plagues');
    harvests(w, dt);
    voyages(w, dt);
    lap('voyages');
    mourn(w);
    if (s.sent) greats(w, dt);
    colour(w);
    lap('other');
    if (s.future) {
      future(w, dt);
      lap('future');
    }
    if (s.wild) {
      if (s.wild.steered) mend(w, dt);
      else fate(w, dt);
      lap('fate');
    }
    s.year += dt;
    s.step++;
  };

  return {
    seed,
    get mode(): Mode {
      return unsteered(w) && !w.s.wild!.freed ? 'wild' : 'real';
    },
    world: w,
    timings,
    get year() {
      return w.s.year;
    },
    get finished() {
      return w.s.year >= TODAY;
    },
    get events() {
      return w.s.events;
    },
    step,
    advanceTo(year: number) {
      while (w.s.year < year) step();
    },
    act: (act: Act) => applyAct(w, act),
    preview: (act: Act) => previewAct(w, act),
    teachable: (cell: number) => teachOptions(w, cell),
    snapshot: () => snapshot(w),
    stats: () => worldStats(w),
    place: (cell: number) => place(w, cell),
    notable: (id: number) => notableOf(w, id),
    obituary: (id: number) => obituary(w, id),
    somewhere: (salt: number) => somewhere(w, salt),
    hash: () => hashWorld(w),
    save: () => save(w),
  };
}

/** 10,000 BCE: foragers on every peopled landmass, a little below what the land can feed. */
function begin(w: World): void {
  const geo = w.geo;
  firstPeoples(w);
  for (let l = 0; l < geo.n; l++) {
    if (!(w.earth.flags[geo.cellOf[l]] & Flag.Peopled)) continue;
    w.pop[l] = geo.forage[l] * (0.6 + 0.35 * w.fixed(SALT_START, l));
  }
  for (let p = 0; p < geo.P; p++) {
    refreshUse(w, p);
    recomputeCapacity(w, p);
    w.urb[p] = 0.1;
  }
  grow(w, 0);
  network(w, 0);
  settle(w, 0);
}

function hashWorld(w: World): number {
  let h = 2166136261;
  const eat = (x: number) => {
    h = Math.imul(h ^ (x & 0xff), 16777619);
    h = Math.imul(h ^ ((x >>> 8) & 0xff), 16777619);
    h = Math.imul(h ^ ((x >>> 16) & 0xff), 16777619);
    h = Math.imul(h ^ (x >>> 24), 16777619);
  };
  for (const [name, array] of w.arrays()) {
    // Nothing is under the sea before today, and leaving that out keeps the fingerprints of the past as they were.
    if (name === 'drowned' && !w.s.future && !w.s.acts) continue;
    if ((name === 'darkUntil' || name === 'ashUntil') && !w.s.wild) continue;
    // Whole words where the array allows it (all of them are allocated on word boundaries), then the tail.
    const words = new Uint32Array(array.buffer, array.byteOffset, array.byteLength >> 2);
    for (let i = 0; i < words.length; i++) h = Math.imul(h ^ words[i], 16777619);
    const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
    for (let i = words.length * 4; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 16777619);
  }
  const s = w.s;
  eat(s.step);
  eat(s.events.length);
  eat(s.polities.length);
  eat(s.cities.length);
  eat(s.notables.length);
  eat(Math.round(s.worldPop));
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    eat(pol.capital);
    eat(Math.round(pol.stability * 1e6));
    if (pol.money) {
      eat(Math.round(pol.money.prices * 1e6));
      eat(Math.round((pol.money.credit ?? 0) * 1e6));
    }
  }
  // Who stands with whom, when anyone does.
  for (const tie of s.ties ?? []) {
    eat(tie.a);
    eat(tie.b);
    eat(tie.why);
  }
  for (const book of [s.marriages, s.grudges]) for (const year of Object.values(book ?? {})) eat(Math.round(year));
  for (const league of s.leagues ?? []) for (const id of league.members) eat(id);
  // The straits, and the mines as they were opened.
  for (const x of s.straits ?? []) {
    eat(x.holder);
    eat(x.state === 'shut' ? 2 : x.state ? 1 : 0);
    eat(x.dug ?? 0);
  }
  for (const mine of Object.values(s.trade?.mines ?? {})) for (const year of mine) eat(Math.round(year));
  // What the user has done, when there is anything: each act with its place in the history.
  for (const record of s.acts ?? []) {
    eat(record.step);
    for (const ch of JSON.stringify(record.act)) eat(ch.charCodeAt(0));
  }
  return h >>> 0;
}

/**
 * Does to a fresh engine what was done to another: runs it to each act's step and applies the
 * act there. The two worlds are then the same world. Stops with the last act, at its step.
 * Throws if an act is refused, which can only happen if the engine is not the one that did them.
 */
export function replayActs(engine: Engine, records: readonly ActRecord[]): void {
  for (const record of records) {
    while (engine.world.s.step < record.step) engine.step();
    if (engine.world.s.step !== record.step) throw new Error(`the world is already past step ${record.step}`);
    const result = engine.act(record.act);
    if (!result.ok) throw new Error(`cannot do the act at step ${record.step} again: ${result.reason}`);
  }
}
