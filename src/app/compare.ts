/**
 * Comparing a branch with the world it came from, from what each keeps: the statistics sampled
 * along the way, the keyframes (for the towns), and the engine save (for the year each technique
 * was first worked out). Nothing here runs a history. `compare` and `verdict` are plain functions
 * of the two sides, so that they can be tested without a page.
 */
import { TECHS } from '../history/techs.ts';
import { peek } from '../history/save.ts';
import { FATES } from '../shared/acts.ts';
import { formatYear } from '../shared/time.ts';
import { TECHNIQUES, type ActRecord } from '../shared/world.ts';
import { branchYears } from './branches.ts';
import { count, money } from './format.ts';
import { Keyframes, type Keyframe } from './keyframes.ts';
import { Series, sampledAs, withSampleOf, type SeriesData, type SeriesKey } from './series.ts';
import type { Session, Shell } from './session.ts';

/** One world, as the comparison sees it. */
export interface Side {
  name: string;
  /** The year it has reached. */
  present: number;
  series: SeriesData;
  /** Year each technique was first worked out, null if never (in index order of `TECHNIQUES`). */
  techFirst: (number | null)[];
  /** What the user did in this world, in the order it was done. Absent in a world with no acts. */
  acts?: readonly ActRecord[];
  /** Towns of a million or more at the keyframe nearest a year, and the year of that keyframe: for years sampled before the count was kept. */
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
  /** What the user had done in each world by the year. */
  acts: [ActRecord[], ActRecord[]];
  /** Towns of a million or more, with the year each count is of. */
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
  const [first, second] = [sampledAs(original.series, branch.series), sampledAs(branch.series, original.series)];
  const pair = (key: SeriesKey): [number, number] => [seriesAt(first, key, year), seriesAt(second, key, year)];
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
  // From the samples, which both worlds have for the same years; from a picture where a world has none.
  const towns = async (side: Side, series: SeriesData): Promise<{ count: number; year: number } | null> => {
    const n = seriesAt(series, 'millionCities', year);
    return Number.isFinite(n) ? { count: Math.round(n), year } : side.millionCities(year);
  };
  const [originalCities, branchCities] = await Promise.all([towns(original, first), towns(branch, second)]);
  const done = (side: Side): ActRecord[] => (side.acts ?? []).filter((a) => a.year <= year);
  return { year, acts: [done(original), done(branch)], people: pair('population'), states: pair('states'), income: pair('incomePerHead'), life: pair('lifeExpectancy'), warming: pair('warming'), cities: { original: originalCities, branch: branchCities }, lacks, both };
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

const sameAct = (x: ActRecord, y: ActRecord): boolean => x.step === y.step && JSON.stringify(x.act) === JSON.stringify(y.act);

/**
 * An act's title inside a sentence: "a meteor on Fichurshik", "printing given to Divul". The titles
 * of meddling begin with the name of a state ("Riru joined to Reda"), which keeps its capital.
 */
export function inSentence(record: ActRecord): string {
  // A fate is said by what was done, to whom: "a long life given to Diro Thave".
  if (record.act.kind === 'fate') {
    const info = FATES[record.act.fate];
    return `${info.with} ${info.side === 'bless' ? 'given to' : 'laid on'} ${record.act.name}`;
  }
  const named = record.act.kind === 'war' || record.act.kind === 'breakup' || record.act.kind === 'merge';
  return named ? record.title : record.title.charAt(0).toLowerCase() + record.title.slice(1);
}

/** What the user did in a world, in a few words: "none", "one: a meteor on Fichurshik" or "3, the first a meteor on Fichurshik". */
export function actsIn(list: readonly ActRecord[]): string {
  if (list.length === 0) return 'none';
  const first = inSentence(list[0]);
  return list.length === 1 ? `one: ${first}` : `${list.length}, the first ${first}`;
}

/**
 * The acts that only one of the worlds has, the first done first: the two did not do the same, so
 * the worlds were not given the same history. Says nothing of what they caused; the numbers beside
 * it say how far apart the worlds are.
 */
function onlyOne(c: Comparison): { side: 'original' | 'branch'; record: ActRecord }[] {
  const [original, branch] = c.acts;
  const lone: { side: 'original' | 'branch'; record: ActRecord }[] = [
    ...original.filter((x) => !branch.some((y) => sameAct(x, y))).map((record) => ({ side: 'original' as const, record })),
    ...branch.filter((x) => !original.some((y) => sameAct(x, y))).map((record) => ({ side: 'branch' as const, record })),
  ];
  return lone.sort((x, y) => x.record.step - y.record.step);
}

/** A fate on someone history does not remember changes their life, not the world. */
const oneLife = (record: ActRecord): boolean => record.act.kind === 'fate' && record.act.notable === undefined;

/** One or two plain sentences on how the two worlds differ, worked out from the numbers. */
export function verdict(c: Comparison): string {
  const [a, b] = c.people;
  const when = formatYear(c.year);
  const found = difference(c);
  // Worlds that were not done the same things to: say so, with how far apart they are. No cause is claimed.
  const lone = onlyOne(c);
  if (lone.length > 0) {
    const [apart, ...others] = lone;
    const only = `Only the ${apart.side} had ${inSentence(apart.record)} (${formatYear(apart.record.year)})`;
    const gap = (b - a) / Math.max(a, b, 1);
    const people = Math.abs(gap) >= 0.02 ? `the branch has ${roughly(b - a)} ${b < a ? 'fewer' : 'more'} people` : null;
    // With more than one act apart, the first sentence counts them and the second says how far apart the worlds are.
    if (others.length > 0) {
      const more = `${WORDS[others.length] ?? others.length} other ${others.length === 1 ? 'act differs' : 'acts differ'}`;
      const so = people ? `In ${when} ${people}.` : (found ?? `In ${when} the two worlds are ${lone.every((x) => oneLife(x.record)) ? 'otherwise' : 'still'} close.`);
      return `${only}, and ${more} too. ${so}`;
    }
    if (people) return `${only}, and in ${when} ${people}.`;
    // As many people, but not otherwise alike: say how, and do not call them close.
    if (found) return `${only}. ${found}`;
    if (oneLife(apart.record)) return `${only}. That changed one life; in ${when} the two worlds are otherwise close.`;
    return `${only}, but in ${when} the two worlds are still close.`;
  }
  if (found) return found;
  return Math.abs((b - a) / Math.max(a, b, 1)) < 0.001 && c.lacks.length === 0 ? `The two worlds are still the same in ${when}.` : `The two worlds are close in ${when}: no great difference yet.`;
}

/** The clearest difference the numbers show, as a sentence, or null where the worlds are close. */
function difference(c: Comparison): string | null {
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
  // States come and go every few years, so only a clear gap counts.
  const [before, after] = [Math.round(c.states[0]), Math.round(c.states[1])];
  const gap = Math.abs(after - before);
  if (gap >= Math.max(6, 0.12 * Math.max(before, after))) return `The branch has ${gap} ${after < before ? 'fewer' : 'more'} states in ${when}.`;
  return null;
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
  /** The years the original was itself branched at: none where it is no branch. */
  line: number[];
}

/** Reads both worlds: the branch from the page, the original from what the vault holds. */
export async function loadPair(shell: Shell, session: Session): Promise<Pair> {
  const bytes = await session.history.save();
  const branch: Side = {
    name: 'The branch',
    present: session.live.year,
    series: session.series.copy(),
    techFirst: peek(bytes).techFirst,
    acts: session.acts,
    millionCities: millions(session.keyframes),
  };
  const parent = session.parent ? await shell.vault.load(session.parent.id) : null;
  const line = session.parent?.line ?? (parent?.meta.parent ? branchYears(parent.meta.parent, await shell.vault.list()) : []);
  if (!parent) return { original: null, branch, line };
  const keyframes = new Keyframes(shell.earth, shell.codec);
  keyframes.frames = parent.frames.slice().sort((x, y) => x.year - y.year);
  const original: Side = {
    name: 'The original',
    present: parent.meta.year,
    // An original saved with the old samples has them years apart: without this one a short comparison has to guess across the branch.
    series: withSampleOf(new Series(parent.data.series).data, branch.series, session.parent!.year),
    techFirst: peek(parent.data.history).techFirst,
    acts: peek(parent.data.history).acts,
    millionCities: millions(keyframes),
  };
  return { original, branch, line };
}
