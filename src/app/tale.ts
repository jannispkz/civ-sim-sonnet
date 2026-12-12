/**
 * The tale of whom the viewer follows, as it is saved with the world: who became whom, how many
 * they were and where that put them, what happened to them, and the wagers made on wars.
 */
import { START_YEAR, watchYearsPerSecond } from '../shared/time.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import type { Who, WhoKind } from './following.ts';
import { secondsAt } from './timeline.ts';

export type TidingKind = 'war' | 'turn' | 'peace' | 'town' | 'ruler' | 'rule' | 'state' | 'fall' | 'kin' | 'people' | 'rank' | 'art' | 'plague' | 'famine' | 'faith' | 'peril' | 'tie' | 'other';
export type Tone = 'good' | 'bad' | 'plain';

/** Something that happened to the followed. */
export interface Tiding {
  year: number;
  kind: TidingKind;
  text: string;
  /** 1 is small talk, 5 changes everything for them. */
  weight: number;
  tone: Tone;
  /** Where, or -1. */
  cell: number;
  /** The chronicle entry that tells of it too, and the war it belongs to. */
  event?: number;
  war?: number;
}

/** One followed thing in the line of who became whom. */
export interface Link {
  kind: WhoKind;
  id: number;
  name: string;
  hue: number;
  from: number;
  /** When it ended for the viewer, and how. Absent while it is followed. */
  until?: number;
  how?: string;
}

/** Year, people, rank, how many were ranked, and the share of all people. Nobody is left where the rank is 0. */
export type Point = [year: number, people: number, rank: number, of: number, share: number];

export interface Tale {
  line: Link[];
  course: Point[];
  moments: Tiding[];
  /** What has been said, and the year it was said last, so that it is not said again too soon. */
  said: Record<string, number>;
}

/** A guess at who wins a war. */
export interface Wager {
  war: number;
  /** When it was made. */
  year: number;
  names: [string, string];
  pick: 0 | 1;
  ended?: number;
  /** Absent until it is over; null if neither side won. */
  right?: boolean | null;
}

/** What a world keeps of all this. */
export interface RootingData {
  tale: Tale | null;
  wagers: Wager[];
  /** Whom to go on with, while that is open. */
  heirs?: Heir[];
}

/** Whom one can go on with when the followed are gone or broken. */
export interface Heir extends Who {
  name: string;
  hue: number;
  /** What they are to the one that was followed. */
  why: string;
}

export const begun = (who: Who, name: string, hue: number, from: number): Tale => ({ line: [{ ...who, name, hue, from }], course: [], moments: [], said: {} });

/** Whom the tale was about in a year: the link of that time, or the first one for the years before. */
export function linkAt(tale: Tale, year: number): Link {
  for (let i = tale.line.length - 1; i > 0; i--) if (tale.line[i].from <= year) return tale.line[i];
  return tale.line[0];
}
export const nowOf = (tale: Tale): Link => tale.line[tale.line.length - 1];

/**
 * Years that go by in a second of watching: what is said too often is a matter of seconds, not of
 * years. A world where anything can happen is watched by what it has, not by its date.
 */
export const paceOf = ({ year, wild }: Pick<WorldSnapshot, 'year' | 'wild'>): number => (wild && !wild.freed && year > -3999 ? Math.max(1, Math.min(watchYearsPerSecond(year), watchYearsPerSecond(wild.like))) : watchYearsPerSecond(year));

/** Seconds of watching between two points of the course. */
const POINT_EVERY = 2.5;
const MOST_MOMENTS = 500;

/** Adds where they stand to the course. Close points are left out unless the link has just changed. */
export function mark(tale: Tale, point: Point, pace: number, must = false): void {
  const last = tale.course[tale.course.length - 1];
  // Whoever carries it on may be chosen in the very year the others were gone.
  if (last && must && point[0] === last[0]) tale.course.pop();
  else if (last && point[0] <= last[0]) return;
  if (last && !must && (point[0] - last[0]) / pace < POINT_EVERY) return;
  tale.course.push(point);
}

export function remember(tale: Tale, tiding: Tiding): void {
  if (tiding.weight < 2) return;
  tale.moments.push(tiding);
  if (tale.moments.length <= MOST_MOMENTS) return;
  // The least of the oldest makes room.
  let least = 0;
  for (let i = 1; i < tale.moments.length; i++) if (tale.moments[i].weight < tale.moments[least].weight) least = i;
  tale.moments.splice(least, 1);
}

/** Goes on with another: the end of one and the beginning of the next. */
export function carryOn(tale: Tale, next: Omit<Link, 'until' | 'how'>, how: string): void {
  const last = nowOf(tale);
  last.until ??= next.from;
  last.how ??= how;
  tale.line.push({ ...next });
}

/** The tale as it was when a year had been lived: what came after is gone. Null if it had not begun. */
export function cutTale(tale: Tale, lived: (year: number) => boolean): Tale | null {
  const line = tale.line.filter((l) => lived(l.from)).map((l) => {
    if (l.until === undefined || lived(l.until)) return { ...l };
    const { until: _, how: __, ...open } = l;
    return open;
  });
  if (line.length === 0) return null;
  return {
    line,
    course: tale.course.filter((p) => lived(p[0])),
    moments: tale.moments.filter((m) => lived(m.year)),
    said: Object.fromEntries(Object.entries(tale.said).filter(([, year]) => lived(year))),
  };
}

export function cutRooting(data: RootingData, lived: (year: number) => boolean): RootingData {
  const tale = data.tale && cutTale(data.tale, lived);
  return {
    tale,
    // Whoever is still there has no need of heirs.
    ...(data.heirs && tale && nowOf(tale).until !== undefined ? { heirs: data.heirs } : null),
    wagers: data.wagers
      .filter((w) => lived(w.year))
      .map((w) => (w.ended === undefined || lived(w.ended) ? { ...w } : { war: w.war, year: w.year, names: w.names, pick: w.pick })),
  };
}

/** The best it ever was for them: the highest rank, and of the years they held it the last in which about the largest share of mankind was theirs. */
export function highPoint(tale: Tale): Point | null {
  const living = tale.course.filter((p) => p[2] > 0);
  const rank = Math.min(...living.map((p) => p[2]));
  const top = living.filter((p) => p[2] === rank);
  const share = Math.max(...top.map((p) => p[4]));
  return top.findLast((p) => p[4] >= 0.93 * share) ?? null;
}

/** Where they stood in a year, by the points on either side of it. */
export function pointAt(tale: Tale, year: number): Point | null {
  let found: Point | null = null;
  for (const p of tale.course) {
    if (p[0] > year) break;
    found = p;
  }
  return found;
}

/** How long ago they are compared with to tell which way they are going, in seconds of watching. */
const TREND_SECONDS = 25;

/** Which way their rank and number have gone lately: 1 is up in the world. */
export function trendOf(tale: Tale, year: number, rank: number, people: number): { rank: -1 | 0 | 1; people: -1 | 0 | 1; since: number } | null {
  const link = linkAt(tale, year);
  const then = pointAt(tale, Math.max(START_YEAR, Math.min(year - 4, yearBack(year))));
  if (!then || then[0] < link.from || then[2] === 0 || rank === 0) return null;
  const grown = people / Math.max(1, then[1]);
  return { rank: Math.sign(then[2] - rank) as -1 | 0 | 1, people: grown > 1.02 ? 1 : grown < 0.98 ? -1 : 0, since: then[0] };
}

function yearBack(year: number): number {
  let back = 1;
  const now = secondsAt(year);
  while (year - back > START_YEAR && now - secondsAt(year - back) < TREND_SECONDS) back *= 1.4;
  return year - back;
}

/** "3 right of 5": wagers that were decided. */
export function tallyOf(wagers: readonly Wager[]): { right: number; decided: number; open: number } {
  const decided = wagers.filter((w) => w.right === true || w.right === false);
  return { right: decided.filter((w) => w.right).length, decided: decided.length, open: wagers.filter((w) => w.ended === undefined).length };
}

const KINDS = ['war', 'turn', 'peace', 'town', 'ruler', 'rule', 'state', 'fall', 'kin', 'people', 'rank', 'art', 'plague', 'famine', 'faith', 'peril', 'tie', 'other'] satisfies TidingKind[];

/** What a file says of whom its world follows, if it makes sense: without it nobody is followed. */
export function rootingOf(value: unknown): RootingData | undefined {
  const data = value as RootingData | undefined;
  const number = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
  const maybe = (n: unknown): boolean => n === undefined || number(n);
  const words = (w: unknown): w is string => typeof w === 'string';
  const all = <T>(list: unknown, test: (entry: T) => boolean): list is T[] => Array.isArray(list) && list.every((entry) => !!entry && test(entry as T));
  const who = (w: Who & { name: string; hue: number }): boolean => (w.kind === 'culture' || w.kind === 'state' || w.kind === 'town') && number(w.id) && words(w.name) && number(w.hue);
  const wager = (w: Wager): boolean => number(w.war) && number(w.year) && all<string>(w.names, words) && w.names.length === 2 && (w.pick === 0 || w.pick === 1) && maybe(w.ended) && (w.right === undefined || w.right === null || typeof w.right === 'boolean');
  if (!data || !all(data.wagers, wager)) return undefined;
  const { tale } = data;
  if (tale === null) return { tale, wagers: data.wagers };
  const whole =
    !!tale &&
    all<Link>(tale.line, (l) => who(l) && number(l.from) && maybe(l.until) && (l.how === undefined || words(l.how))) &&
    tale.line.length > 0 &&
    all<Point>(tale.course, (p) => Array.isArray(p) && p.length === 5 && p.every(number)) &&
    all<Tiding>(tale.moments, (m) => number(m.year) && KINDS.includes(m.kind) && words(m.text) && number(m.weight) && ['good', 'bad', 'plain'].includes(m.tone) && number(m.cell) && maybe(m.event) && maybe(m.war)) &&
    !!tale.said &&
    Object.values(tale.said).every(number);
  if (!whole || !(data.heirs === undefined || all<Heir>(data.heirs, (h) => who(h) && words(h.why)))) return undefined;
  return { tale, wagers: data.wagers, ...(data.heirs ? { heirs: data.heirs } : null) };
}
