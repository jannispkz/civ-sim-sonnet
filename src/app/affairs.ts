/**
 * Why a state is as it is, in plain words. Every line here puts into words something the history
 * weighs or wrote down (see `leanings`, `affairs` and `jolt` in history/polity.ts). Nothing is
 * worked out after the fact.
 */
import { PULLS, type Government, type Jolt, type Peril, type Pull, type StateAffairs } from '../shared/world.ts';
import { list, percent } from './format.ts';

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
  };
  return PULLS.map((pull, i) => ({ pull, by: affairs.pulls[i] ?? 0 }))
    .filter(({ by }) => Math.abs(by) >= 0.01)
    .sort((a, b) => Math.abs(b.by) - Math.abs(a.by))
    .map(({ pull, by }) => ({ pull, up: by > 0, text: words[pull](by > 0), weight: Math.abs(by) >= 0.15 ? 'a lot' : Math.abs(by) >= 0.06 ? 'somewhat' : 'a little' }));
}

export const PERILS: Record<Peril, string> = {
  breakup: 'It is shaky enough to break apart.',
  revolution: 'It is shaky enough for a revolution.',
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
};

export const dragWords = (drags: readonly Pull[]): string => list(drags.map((pull) => DRAGS[pull]));
