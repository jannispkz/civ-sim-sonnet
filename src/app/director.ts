/**
 * Who decides what to look at next while the app has the camera (see `sitback.ts`). Told what has
 * happened and what could be visited, it picks the next scene. It is nothing but that choice: it
 * knows no camera, no map and no history, and the same telling always gives the same scenes.
 *
 * It tells stories. News of a state or a war that has been shown before counts for more, its end
 * most of all, so that a beginning is followed by a middle and an end. The same kind of scene over
 * and over counts for less, and what has long not been seen, such as an ordinary day, for more.
 */
import type { Body, EventKind } from '../shared/world.ts';

/** What can be seen going on among the houses of a place. */
export type Drama = 'battle' | 'rising' | 'ordeal';

/** Something that has happened, and what the world knows of it that the news leaves out. */
export interface Lead {
  id: string;
  year: number;
  kind: EventKind;
  /** Where it happened, -1 for the whole world. */
  cell: number;
  importance: 1 | 2 | 3;
  text: string;
  /** The same while it is still to be seen how it ends. */
  before?: string;
  body?: Body;
  /** The stories it is part of: 'state:12', 'war:3', 'faith:5'. */
  threads: readonly string[];
  /** It can be watched from among the houses for less than so many years, there or in another town it has come to. */
  drama?: { what: Drama; years: number; cell?: number };
  /** It is how a story comes out. */
  ends?: boolean;
  /** It is the beginning of a war. */
  opens?: boolean;
  /** The first of its kind in this history. */
  first?: boolean;
  /** It turned the course of the whole world, or the user did it. */
  great?: boolean;
}

/** Somewhere worth a visit on any day. */
export interface Stand {
  id: string;
  how: 'day' | 'feast' | 'state' | 'faith' | 'world';
  cell: number;
  threads: readonly string[];
  body?: Body;
}

export interface Scene {
  /** Seen on the map, down among the houses, or on another world. */
  how: 'map' | 'down' | Stand['how'];
  lead: Lead | null;
  stand: Stand | null;
  /** How much it is worth seeing just now. */
  worth: number;
}

export interface Moment {
  /** Seconds on the director's own clock, and the year history has reached. */
  at: number;
  year: number;
  /** Seconds since the last scene was over. */
  idle: number;
  /** Where one could go if there is no news. Only asked for when it matters. */
  stands: () => readonly Stand[];
}

/** Seconds that news keeps. Something that can still be watched keeps as long as it goes on. */
const KEEPS = 12;
/** What a scene has to be worth right after another, after a while with nothing, and how long a while is. */
const CHOOSY = 0.78;
const EASY = 0.3;
const WHILE = 11;
/** A scene worth this much does not wait for the one on show to end. */
export const URGENT = 1.25;
/** Seconds up on the map between two visits among the houses. */
const AIR = 28;
/** How many scenes back a place or a story counts as just seen. */
const RECENT = 6;

/** How much of it there has been: near 1 just after, and falling by this many seconds. */
const worn = (ago: number, by: number): number => Math.exp(-ago / by);

interface Shown {
  how: Scene['how'];
  kind: string;
  drama?: Drama;
  cell: number;
  threads: readonly string[];
  at: number;
}

/** Where a scene is seen. */
export const placeOfScene = ({ how, lead, stand }: Scene): number => (how === 'down' ? lead?.drama?.cell : undefined) ?? (lead ?? stand)!.cell;

export class Director {
  /**
   * The stories that count for more: put 'state:12', 'culture:4' or a town's 'city:9' in here, and
   * whatever happens to it is shown before anything else of the same weight.
   */
  readonly followed = new Set<string>();

  private leads: { lead: Lead; heard: number }[] = [];
  private readonly shown: Shown[] = [];
  /** How many scenes each story has had. */
  private readonly told = new Map<string, number>();
  private began: number | null = null;

  /** Takes in what has just happened. */
  hear(leads: readonly Lead[], at: number): void {
    this.began ??= at;
    for (const lead of leads) this.leads.push({ lead, heard: at });
  }

  /** Whether a story has been shown before. */
  knows(thread: string): boolean {
    return this.told.has(thread);
  }

  /** The stories shown so far, the latest last. */
  get threads(): string[] {
    return [...this.told.keys()];
  }

  /** The next scene, or null if it is better to wait. Choosing it counts as showing it. */
  next(now: Moment, least = CHOOSY + (EASY - CHOOSY) * Math.min(1, now.idle / WHILE)): Scene | null {
    this.began ??= now.at;
    this.leads = this.leads.filter(({ lead, heard }) => (lead.drama && now.year - lead.year < lead.drama.years) || now.at - heard < KEEPS);
    let best: Scene | null = null;
    for (const { lead, heard } of this.leads) {
      const scene = this.weigh(lead, now, now.at - heard);
      if (!best || scene.worth > best.worth) best = scene;
    }
    if (now.idle > 2 && least < URGENT) {
      for (const stand of now.stands()) {
        const worth = this.weighStand(stand, now);
        if (!best || worth > best.worth) best = { how: stand.how, lead: null, stand, worth };
      }
    }
    if (!best || best.worth < least) return null;
    this.note(best, now.at);
    return best;
  }

  private ago(now: Moment, fits: (shown: Shown) => boolean): number {
    const last = this.shown.findLast(fits);
    return last ? now.at - last.at : Infinity;
  }

  /** How much a story is wanted: more once it has begun, less when it has been on without a break. */
  private pull(threads: readonly string[]): number {
    const known = Math.max(0, ...threads.map((t) => this.told.get(t) ?? 0));
    const lately = this.shown.slice(-3);
    const stuck = lately.length === 3 && threads.some((t) => lately.every((s) => s.threads.includes(t)));
    return (known > 0 ? 0.28 : 0) - (stuck ? 0.4 : 0) + (threads.some((t) => this.followed.has(t)) ? 0.6 : 0);
  }

  private weigh(lead: Lead, now: Moment, waited: number): Scene {
    let worth = lead.great ? 1.15 : lead.importance === 3 ? 1 : lead.importance === 2 ? 0.62 : lead.kind === 'war' ? 0.45 : 0.3;
    if (lead.first) worth += 0.5;
    worth += this.pull(lead.threads);
    // How a story that was begun comes out is the best of it.
    if (lead.ends && lead.threads.some((t) => this.told.has(t))) worth += 0.4;
    // Something is better shown where it happened than told of the world as a whole.
    if (lead.cell < 0 && !lead.body && !lead.great) worth -= 0.1;
    worth -= 0.45 * worn(this.ago(now, (s) => s.kind === lead.kind), 45);
    worth -= 0.015 * waited;

    const { drama } = lead;
    // A war is first seen on the map, where it can be seen who is fighting whom, and then from close by.
    const rested = lead.first || this.ago(now, (s) => s.how === 'down' || s.how === 'day' || s.how === 'feast') > AIR;
    if (drama && rested && !lead.opens && now.year - lead.year < drama.years) {
      // Having seen a war begin, the first of its battles is what one waits for, and it is soon over.
      if (drama.what === 'battle' && lead.threads.some((t) => t.startsWith('war:') && this.told.has(t) && !this.shown.some((s) => s.how === 'down' && s.threads.includes(t)))) worth += 0.35;
      worth += 0.35 - 0.55 * worn(this.ago(now, (s) => s.drama === drama.what), 170);
      return { how: 'down', lead, stand: null, worth };
    }
    return { how: 'map', lead, stand: null, worth };
  }

  private weighStand(stand: Stand, now: Moment): number {
    const ordinary = stand.how === 'day' || stand.how === 'feast';
    // The two are a rest from the dramas, so one puts off the other.
    const last = this.shown.findLast((s) => (ordinary ? s.how === 'day' || s.how === 'feast' : s.how === stand.how));
    const since = last ? now.at - last.at : now.at - (this.began ?? now.at) + 30;
    let worth = ordinary ? (last?.how === stand.how ? 0 : 0.06) + Math.min(0.8, since / 220) : stand.how === 'world' ? 0.15 + Math.min(0.8, since / 240) : 0.2 + Math.min(0.4, since / 400);
    if (ordinary && this.ago(now, (s) => s.how === 'down') < AIR) worth -= 0.4;
    worth += this.pull(stand.threads);
    // A place or a faith shown lately waits its turn, and of two such the one shown longer ago comes first.
    const same = this.shown.slice(-RECENT).findLastIndex((s) => (stand.cell >= 0 ? s.cell === stand.cell : stand.how === 'faith' && s.how === 'faith' && s.threads[0] === stand.threads[0]));
    if (same >= 0) worth -= 0.5 + 0.01 * same;
    return worth;
  }

  private note(scene: Scene, at: number): void {
    const { lead, stand, how } = scene;
    const threads = (lead ?? stand)!.threads;
    for (const t of threads) {
      const before = this.told.get(t) ?? 0;
      // Set afresh, so that the latest is the last.
      this.told.delete(t);
      this.told.set(t, before + 1);
    }
    this.shown.push({ how, kind: lead?.kind ?? how, drama: how === 'down' ? lead?.drama?.what : undefined, cell: placeOfScene(scene), threads, at });
    if (this.shown.length > 60) this.shown.shift();
    // What was told of the same thing at the same place goes with it.
    if (lead) this.leads = this.leads.filter((l) => l.lead !== lead && !(l.lead.cell === lead.cell && l.lead.kind === lead.kind && l.lead.cell >= 0));
  }

  /** The scene on show is over: what comes after is counted from here. */
  over(at: number): void {
    const last = this.shown.at(-1);
    if (last) last.at = at;
  }
}
