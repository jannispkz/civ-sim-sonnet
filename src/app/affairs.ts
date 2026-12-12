/**
 * Why a state is as it is, in plain words. Every line here puts into words something the history
 * weighs or wrote down (see `leanings`, `affairs` and `jolt` in history/polity.ts). Nothing is
 * worked out after the fact.
 */
import { formatYear } from '../shared/time.ts';
import { PULLS, type BreakCause, type Breakup, type Fall, type Government, type Jolt, type Peril, type PlaceContext, type Pull, type StateAffairs } from '../shared/world.ts';
import { capital, list, percent } from './format.ts';

export function steadiness(stability: number): string {
  if (stability >= 0.75) return 'Very steady';
  if (stability >= 0.55) return 'Steady';
  if (stability >= 0.4) return 'Uneasy';
  return stability >= 0.22 ? 'Shaky' : 'Very shaky';
}

/** Where it is going, from where it stands and where its circumstances are taking it. */
export function drift({ stability, heading }: Pick<StateAffairs, 'stability' | 'heading'>): string {
  if (heading - stability > 0.06) return 'growing steadier';
  return stability - heading > 0.06 ? 'slipping' : 'holding';
}

const ELECTED: Government[] = ['republic', 'democracy', 'federation'];

export interface PullLine {
  pull: Pull;
  up: boolean;
  text: string;
  /** How hard it presses. */
  weight: 'a lot' | 'somewhat' | 'a little';
}

/** What presses on a state, the heaviest first. */
export function pullLines(affairs: StateAffairs, state: { government: Government; ruler: string }, culture: string | undefined): PullLine[] {
  const words: Record<Pull, (up: boolean) => string> = {
    ruler: (up) => (up ? `${state.ruler} governs well` : `${state.ruler} is a poor administrator`),
    distance: () => `${percent(affairs.far)} of its people live too far from the capital to be governed well`,
    war: () => 'It is worn out by war',
    strangers: () => `${percent(affairs.foreign)} of its people ${culture ? `are not ${culture}` : 'are of another culture'}, and mind being ruled by strangers`,
    age: () => `${ELECTED.includes(state.government) ? 'Its institutions have' : 'Its ruling house has'} grown old, after ${affairs.age.toLocaleString('en-US')} years`,
    hardship: () => 'Sickness or hunger is in the capital',
    faith: () => 'The capital shares the faith of the state',
    wealth: () => 'Its people are well off',
    money: () => 'Its money is losing its worth, or its banks have failed',
  };
  return PULLS.map((pull, i) => ({ pull, by: affairs.pulls[i] ?? 0 }))
    .filter(({ by }) => Math.abs(by) >= 0.01)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    .map(({ pull, by }) => ({ pull, up: by > 0, text: words[pull](by > 0), weight: Math.abs(by) >= 0.15 ? 'a lot' : Math.abs(by) >= 0.06 ? 'somewhat' : 'a little' }));
}

export const PERILS: Record<Peril, string> = {
  breakup: 'It is shaky enough to break apart.',
  revolution: 'It is shaky enough for a revolution.',
  vast: 'It holds so much of mankind that it may come apart however steady it is.',
  prey: 'Its neighbours see the weakness, and pick quarrels with it twice as readily.',
};

export function joltLine(jolt: Jolt): string {
  const other = jolt.other ?? 'another state';
  const words: Record<Jolt['what'], string> = {
    succession: 'The throne was fought over when its ruler died',
    capital: `Lost its capital to ${other}`,
    'war-lost': `Lost a war with ${other}`,
    'war-won': `Won a war against ${other}`,
    secession: `${other} broke away`,
    disaster: 'A disaster you sent killed many of its people',
    sickness: 'A dreadful new sickness shook it',
    winter: 'The long winter struck',
    fire: 'Atomic war shook it',
    hothouse: 'The hothouse struck its hot country',
    machines: 'The war with the machines shook it',
    riots: 'People without work rose against the machines',
  };
  return words[jolt.what];
}

/** The ruler's character: only the traits far enough from the common run to matter. */
export function rulerTraits([martial, admin, zeal, curiosity]: StateAffairs['traits']): string[] {
  const high = 0.67;
  const low = 0.33;
  return [
    martial > high ? 'Warlike: quick to pick a fight, and the army fights harder.' : martial < low ? 'Peaceable: slow to pick a fight, and the army is the weaker for it.' : '',
    admin > high ? 'A capable administrator: can govern farther, and holds the state together.' : admin < low ? 'A poor administrator: cannot govern as far, and the state is shakier.' : '',
    // Past 0.6 the history lets zeal pick quarrels (see `act` in history/polity.ts).
    zeal > 0.6 ? 'Zealous: presses the faith of the state on its people, and is readier to fight those of another.' : zeal < low ? 'Lukewarm in faith: does little to spread it.' : '',
    curiosity > high ? 'Curious: new ideas are found sooner under this rule.' : curiosity < low ? 'Incurious: new ideas are slower to be found under this rule.' : '',
  ].filter(Boolean);
}

const DRAGS: Record<Pull, string> = {
  ruler: 'poor government',
  distance: 'provinces too far away to govern',
  war: 'weariness of war',
  strangers: 'rule over other peoples',
  age: 'an old ruling order',
  hardship: 'sickness or hunger in the capital',
  faith: 'quarrels of faith',
  wealth: 'want',
  money: 'bad money',
};

const BROKE: Record<BreakCause, string> = {
  unrest: 'It had grown too unsteady to hold together.',
  vast: 'It held more of mankind than one government could keep hold of.',
  disaster: 'A disaster you sent brought it down.',
  winter: 'It could not hold through the long winter.',
  edict: 'Its empire without end had come to an end.',
  fire: 'Atomic war tore it apart.',
  machines: 'It came apart as people took the running of it back from the machines.',
  vote: 'Its provinces voted to go their own ways.',
  you: 'You broke it apart.',
};

/** The last time a state broke apart: when, and why if that was written down. */
export function breakLines({ year, why, drags }: Breakup): string[] {
  return [`It broke apart in ${formatYear(year)}, and what was left round its capital kept the name.`, why ? BROKE[why] : '', drags ? `Weighing on it then: ${list(drags.map((pull) => DRAGS[pull]))}.` : ''].filter(Boolean);
}

/** How a state came to an end, and why. */
export function fallLines(fall: Fall | undefined, ended: number): string[] {
  if (!fall) return ['Nobody wrote down how it ended.'];
  const other = fall.name ?? 'another state';
  const year = formatYear(ended);
  const war = !fall.war ? '' : fall.war.started ? `It was a war of its own making, begun in ${formatYear(fall.war.began)}.` : `${other} had begun the war in ${formatYear(fall.war.began)}.`;
  const told: Record<Fall['how'], string[]> = {
    conquered: [`${other} took the last of its land in ${year}.`, war],
    swallowed: [`It lost a war, and in ${year} ${other} took all that was left of it.`, war],
    joined: [`It joined ${other} without a war in ${year}.`, 'In the age of print, states of one people are drawn together.'],
    annexed: [`${other} annexed it without a war in ${year}.`, 'It was small beside its neighbour, and in the age of print small states do not last beside large ones.'],
    union: [`Its people voted in ${year} to become one country with ${other}.`],
    submitted: [`It opened its gates in ${year} to ${other}, the empire that declared itself without end.`],
    merged: [`You joined it to ${other} in ${year}.`],
    landless: [`It lost the last of its land in ${year}.`],
  };
  return told[fall.how].filter(Boolean);
}

export interface TroubleLine {
  text: string;
  /** Still going on. */
  now: boolean;
}

/**
 * What troubles a place: war, and sickness and hunger by name with the share of the people each
 * takes. `strife` is the map's bits; `place` is null for the past, of which only those are kept.
 */
export function troubleLines(strife: number, place: Pick<PlaceContext, 'year' | 'scourges'> | null): TroubleLine[] {
  // Where an outbreak came more than once, its last coming speaks for it.
  const latest = [...new Map((place?.scourges ?? []).map((s) => [s.outbreak, s])).values()];
  const going = (s: (typeof latest)[number]) => s.year + s.lasts > place!.year;
  const told = latest.map((s): TroubleLine => {
    const share = s.dead < 0.01 ? 'under 1%' : `about ${percent(s.dead)}`;
    const yours = s.sent ? ' You sent it.' : '';
    if (s.kind === 'famine') return { now: going(s), text: going(s) ? `Famine: the harvests have failed, and ${share} of the people here die of hunger.${yours}` : `Famine in ${formatYear(s.year)} took ${share} of the people here.${yours}` };
    const name = capital(s.name ?? 'a sickness');
    return { now: going(s), text: going(s) ? `${name} is here, and kills ${share} of the people.${yours}` : `${name} came through in ${formatYear(s.year)} and took ${share} of the people here.${yours}` };
  });
  // The map's word for whatever has no name on record.
  const named = (kind: 'plague' | 'famine') => latest.some((s) => s.kind === kind && going(s));
  const bare = [strife & 1 ? 'War' : '', strife & 2 && !named('plague') ? 'Plague' : '', strife & 4 && !named('famine') ? 'Famine' : ''].filter(Boolean);
  return [...(bare.length ? [{ now: true, text: `${list(bare)} in this country` }] : []), ...told.sort((a, b) => Number(b.now) - Number(a.now))];
}
