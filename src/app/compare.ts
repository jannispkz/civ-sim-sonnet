/**
 * Comparing a branch with the world it came from, from what each keeps: the statistics sampled
 * along the way, the keyframes (for the towns), and the engine save (for the year each technique
 * was first worked out). Nothing here runs a history. `compare` and `verdict` are plain functions
 * of the two sides, so that they can be tested without a page.
 */
import { TECHS } from '../history/techs.ts';
import { peek } from '../history/save.ts';
import { formatYear } from '../shared/time.ts';
import { TECHNIQUES, type WorldStats } from '../shared/world.ts';
import { count, money } from './format.ts';
import { Keyframes, type Keyframe } from './keyframes.ts';
import { SERIES_KEYS, type SeriesData, type SeriesKey } from './series.ts';
import type { Session, Shell } from './session.ts';

/** One world, as the comparison sees it. */
export interface Side {
  name: string;
  /** The year it has reached. */
  present: number;
  series: SeriesData;
  /** Year each technique was first worked out, null if never (in index order of `TECHNIQUES`). */
  techFirst: (number | null)[];
  /** Towns of a million or more at the keyframe nearest a year, and the year of that keyframe. */
  millionCities(year: number): Promise<{ count: number; year: number } | null>;
}

/** The value of a statistic in a year: between the two samples around it, and the first or last beyond them. */
export function seriesAt(series: SeriesData, key: SeriesKey, year: number): number {
  const { years, values } = series;
  const n = years.length;
  if (n === 0) return 0;
  if (year <= years[0]) return values[key][0];
  if (year >= years[n - 1]) return values[key][n - 1];
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (years[mid] <= year) lo = mid;
    else hi = mid;
  }
  const along = (year - years[lo]) / (years[hi] - years[lo]);
  return values[key][lo] + (values[key][hi] - values[key][lo]) * along;
}

/** The series with the world's present added, so that the last sample is not a little behind. */
export function withPresent(series: SeriesData, year: number, stats: WorldStats): SeriesData {
  const n = series.years.length;
  if (n > 0 && series.years[n - 1] >= year) return series;
  return { years: [...series.years, year], values: Object.fromEntries(SERIES_KEYS.map((key) => [key, [...series.values[key], stats[key]]])) as SeriesData['values'] };
}

export interface TechRow {
  /** Place in `TECHNIQUES`. */
  index: number;
  name: string;
  original: number | null;
  branch: number | null;
}

export interface Comparison {
  /** The year the two are compared at. */
  year: number;
  people: [number, number];
  states: [number, number];
  income: [number, number];
  life: [number, number];
  warming: [number, number];
  /** Towns of a million or more, with the year of the picture each came from. */
  cities: { original: { count: number; year: number } | null; branch: { count: number; year: number } | null };
  /** Techniques one world has worked out by the year and the other has not, with the years each did (or will). */
  lacks: TechRow[];
  /** Techniques both have, with the years: the ones that differ most come first. */
  both: TechRow[];
}

const techName = (i: number): string => {
  const name = TECHNIQUES[i].replace(/-/g, ' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** The latest year both worlds have reached, which is as far as they can be compared. */
export const commonYear = (original: Side, branch: Side): number => Math.min(original.present, branch.present);

export async function compare(original: Side, branch: Side, year: number): Promise<Comparison> {
  const at = (side: Side, key: SeriesKey): number => seriesAt(side.series, key, year);
  const pair = (key: SeriesKey): [number, number] => [at(original, key), at(branch, key)];
  const lacks: TechRow[] = [];
  const both: TechRow[] = [];
  for (let i = 0; i < TECHNIQUES.length; i++) {
    const [a, b] = [original.techFirst[i] ?? null, branch.techFirst[i] ?? null];
    const hasA = a !== null && a <= year;
    const hasB = b !== null && b <= year;
    if (hasA !== hasB) lacks.push({ index: i, name: techName(i), original: a, branch: b });
    else if (hasA && hasB && a !== b) both.push({ index: i, name: techName(i), original: a, branch: b });
  }
  const gap = (row: TechRow): number => Math.abs((row.branch ?? 0) - (row.original ?? 0));
  lacks.sort((x, y) => Math.min(x.original ?? Infinity, x.branch ?? Infinity) - Math.min(y.original ?? Infinity, y.branch ?? Infinity));
  both.sort((x, y) => gap(y) - gap(x));
  const [originalCities, branchCities] = await Promise.all([original.millionCities(year), branch.millionCities(year)]);
  return { year, people: pair('population'), states: pair('states'), income: pair('incomePerHead'), life: pair('lifeExpectancy'), warming: pair('warming'), cities: { original: originalCities, branch: branchCities }, lacks, both };
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** A difference in people in a few words: "two billion", "1.4 billion", "40 million", "300,000". */
export function roughly(people: number): string {
  const v = Math.abs(people);
  if (v >= 1e9) {
    const billions = Math.round(v / 1e8) / 10;
    return `${Number.isInteger(billions) && billions <= 10 ? WORDS[billions] : billions.toLocaleString('en-US')} billion`;
  }
  if (v >= 1e6) {
    const millions = v >= 1e7 ? Math.round(v / 1e6) : Math.round(v / 1e5) / 10;
    return `${Number.isInteger(millions) && millions <= 10 ? WORDS[millions] : millions.toLocaleString('en-US')} million`;
  }
  return count(v);
}

/** Techniques that change what a world is, which are worth a sentence. */
const MAJOR = new Set(TECHS.filter((t) => t.importance === 3).map((t) => t.index));

const years = (n: number): string => {
  const v = Math.round(n / 10) * 10 || Math.round(n);
  return `${v.toLocaleString('en-US')} years`;
};

/** One plain sentence on how the two worlds differ, worked out from the numbers. */
export function verdict(c: Comparison): string {
  const [a, b] = c.people;
  const larger = Math.max(a, b, 1);
  const share = (b - a) / larger;
  const when = formatYear(c.year);
  // The biggest difference in when something that matters was worked out, or whether it was at all.
  let tech: { sentence: string; weight: number } | null = null;
  const consider = (sentence: string, weight: number): void => {
    if (!tech || weight > tech.weight) tech = { sentence, weight };
  };
  for (const row of c.lacks) {
    if (!MAJOR.has(row.index)) continue;
    const [has, lacking, since] = row.original !== null && row.original <= c.year ? ['original', 'branch', row.original] : ['branch', 'original', row.branch!];
    consider(`The ${has} has ${row.name.toLowerCase()} by ${formatYear(since)} and the ${lacking} still lacks it in ${when}.`, 300 + (c.year - since));
  }
  for (const row of c.both) {
    if (!MAJOR.has(row.index)) continue;
    const gap = row.branch! - row.original!;
    if (Math.abs(gap) < 20) continue;
    consider(`The branch has ${row.name.toLowerCase()} ${years(Math.abs(gap))} ${gap < 0 ? 'earlier' : 'later'}.`, Math.abs(gap));
  }
  const found = tech as { sentence: string; weight: number } | null;
  // Two worlds that differ by a tenth in people are different worlds; a tech 100 years off is as much.
  const people = Math.abs(share) >= 0.1;
  if (found && (!people || found.weight / 100 > Math.abs(share) / 0.1)) return found.sentence;
  if (people || Math.abs(share) >= 0.02) return `The branch has ${roughly(b - a)} ${b < a ? 'fewer' : 'more'} people in ${when}.`;
  if (found) return found.sentence;
  // States come and go every few years and the two worlds were sampled at different moments, so only a clear gap counts.
  const [before, after] = [Math.round(c.states[0]), Math.round(c.states[1])];
  const gap = Math.abs(after - before);
  if (gap >= Math.max(6, 0.12 * Math.max(before, after))) return `The branch has ${gap} ${after < before ? 'fewer' : 'more'} states in ${when}.`;
  return Math.abs(share) < 0.001 && c.lacks.length === 0 ? `The two worlds are still the same in ${when}.` : `The two worlds are close in ${when}: no great difference yet.`;
}

export const showStates = (n: number): string => String(Math.round(n));
export const showIncome = (n: number): string => money(n);
export const showLife = (n: number): string => `${Math.round(n)} years`;
export const showWarming = (n: number): string => `${n >= 0 ? '+' : ''}${n.toFixed(1)} °C`;
export const showPeople = (n: number): string => count(n);

/** How the keyframes of one world answer "how many towns of a million". */
function millions(keyframes: Keyframes): Side['millionCities'] {
  const cache = new Map<Keyframe, number>();
  return async (year) => {
    let best: Keyframe | null = null;
    for (const frame of keyframes.frames) if (!best || Math.abs(frame.year - year) < Math.abs(best.year - year)) best = frame;
    if (!best) return null;
    let n = cache.get(best);
    if (n === undefined) {
      const { cities } = await keyframes.summary(best);
      n = cities.filter((city) => !city.ruined && city.population >= 1e6).length;
      cache.set(best, n);
    }
    return { count: n, year: best.year };
  };
}

export interface Pair {
  original: Side | null;
  branch: Side;
}

/** Reads both worlds: the branch from the page, the original from what the vault holds. */
export async function loadPair(shell: Shell, session: Session): Promise<Pair> {
  const bytes = await session.history.save();
  const branch: Side = {
    name: 'The branch',
    present: session.live.year,
    series: withPresent(session.series.data, session.live.year, session.live.stats),
    techFirst: peek(bytes).techFirst,
    millionCities: millions(session.keyframes),
  };
  const parent = session.parent ? await shell.vault.load(session.parent.id) : null;
  if (!parent) return { original: null, branch };
  const keyframes = new Keyframes(shell.earth, shell.codec);
  keyframes.frames = parent.frames.slice().sort((x, y) => x.year - y.year);
  const original: Side = {
    name: 'The original',
    present: parent.meta.year,
    series: parent.data.series,
    techFirst: peek(parent.data.history).techFirst,
    millionCities: millions(keyframes),
  };
  return { original, branch };
}
