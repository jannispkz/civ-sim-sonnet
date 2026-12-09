/**
 * How far each of the user's powers reaches and what it leaves behind. The engine does exactly
 * this (src/history/gods.ts) and the page says it before the user agrees to it, so the numbers
 * live in one place.
 */
import type { Act, ActGroup, ActKind, FateKind, Greatness, MeteorSize, PlagueSeverity } from './world.ts';

export interface Blow {
  /** Kilometres within which nearly everyone dies, and at which the dying has faded out. */
  core: number;
  edge: number;
  /** Towns within this are left in ruins, and stay so for `ruinYears`. */
  ruin: number;
  ruinYears: number;
  /** The ground is poisoned out to here, for about so long. */
  ash: number;
  ashYears: number;
  /** Knowledge is lost out to here: 0 to 1, how badly. */
  forget: number;
  forgetting: number;
  /** The whole world's harvest while its sky is dark, as a share of the usual, and for how long. 1 and 0 for none. */
  winter: number;
  winterYears: number;
}

export const METEOR: Record<MeteorSize, Blow & { wave: number; waveKm: number; worldDead: number; worldForgetting: number }> = {
  city: { core: 40, edge: 150, ruin: 70, ruinYears: 60, ash: 90, ashYears: 40, forget: 150, forgetting: 0.3, winter: 1, winterYears: 0, wave: 0.5, waveKm: 500, worldDead: 0, worldForgetting: 0 },
  country: { core: 220, edge: 900, ruin: 350, ruinYears: 120, ash: 450, ashYears: 80, forget: 700, forgetting: 0.7, winter: 0.72, winterYears: 5, wave: 0.75, waveKm: 2500, worldDead: 0, worldForgetting: 0 },
  extinction: { core: 2500, edge: 8000, ruin: 3500, ruinYears: 300, ash: 3000, ashYears: 150, forget: 5000, forgetting: 0.9, winter: 0.22, winterYears: 20, wave: 0.95, waveKm: 9000, worldDead: 0.5, worldForgetting: 0.5 },
};

export const SUPERVOLCANO: Blow = { core: 90, edge: 500, ruin: 220, ruinYears: 100, ash: 900, ashYears: 55, forget: 350, forgetting: 0.4, winter: 0.6, winterYears: 6 };

export const EARTHQUAKE = { core: 35, edge: 180, ruinYears: 8 };

export const DELUGE = { km: 260, years: 6 };

/** Share of its virgin victims a sent sickness kills. */
export const PLAGUE_KILLS: Record<PlagueSeverity, string> = { mild: 'about one in fifteen', bad: 'about one in four', terrible: 'more than half' };

export const METEOR_SIZES: MeteorSize[] = ['city', 'country', 'extinction'];
export const PLAGUE_SEVERITIES: PlagueSeverity[] = ['mild', 'bad', 'terrible'];
/** Metres the page offers to move the sea by. */
export const SEA_STEPS = [-10, -3, 1, 3, 10, 25];
/** The most the sea can stand above where it was. */
export const SEA_TOP = 60;

/** Kilometres from the target within which an act does its harm at once; 0 for the whole world. */
export function reachKm(act: Act): number {
  if (act.kind === 'meteor') return METEOR[act.size].edge;
  if (act.kind === 'supervolcano') return SUPERVOLCANO.edge;
  if (act.kind === 'earthquake') return EARTHQUAKE.edge;
  if (act.kind === 'deluge') return DELUGE.km;
  if (act.kind === 'smite') return 40;
  if (act.kind === 'plague') return 120;
  return 0;
}

export const ACT_NAMES: Record<ActKind, string> = {
  meteor: 'Meteor',
  supervolcano: 'Supervolcano',
  plague: 'Plague',
  earthquake: 'Earthquake',
  deluge: 'Deluge',
  sea: 'Move the sea',
  smite: 'Smite a city',
  teach: 'Teach',
  send: 'Send someone great',
  war: 'Start a war',
  truce: 'Force a truce',
  breakup: 'Break up an empire',
  merge: 'Merge two states',
  fate: 'Fate',
};

export const ACT_GROUPS: Record<ActKind, ActGroup> = {
  meteor: 'wrath',
  supervolcano: 'wrath',
  plague: 'wrath',
  earthquake: 'wrath',
  deluge: 'wrath',
  sea: 'wrath',
  smite: 'wrath',
  teach: 'gifts',
  send: 'gifts',
  war: 'meddling',
  truce: 'meddling',
  breakup: 'meddling',
  merge: 'meddling',
  fate: 'fate',
};

export const GROUP_NAMES: Record<ActGroup, string> = { wrath: 'Wrath', gifts: 'Gifts', meddling: 'Meddling', fate: 'Fate' };

/** The most arts one gift may teach, the gift itself and the arts under it together. */
export const TEACH_ARTS = 5;

/** What the great people sent do, as the page quotes it and the engine does it. */
export const GREATNESS = {
  /** A genius thinks of one idea the place is ready for in about this many years at home; next door at this share of that pace. */
  geniusYears: 10,
  geniusNeighbourShare: 0.25,
  /** A conqueror makes the state this much stronger in war, for as long as they live. */
  conquerorPower: 1.45,
  /** A prophet's faith presses on each province next to one that holds it, as a share of the province a year. */
  prophetPush: 0.08,
  /** Kilometres from where the prophet was born that their own preaching reaches. */
  prophetKm: 900,
  /** Someone great sent lives at least this many years, and up to `lifeMore` more. */
  life: 25,
  lifeMore: 20,
};

/** A state needs at least this many provinces to be broken up. */
export const BREAKUP_PROVINCES = 4;

export const GREAT_NAMES: Record<Greatness, string> = { genius: 'A genius', conqueror: 'A conqueror', prophet: 'A prophet' };
export const GREATNESS_LIST: Greatness[] = ['genius', 'conqueror', 'prophet'];

// ---------------------------------------------------------------- fate

export interface FateInfo {
  kind: FateKind;
  side: 'bless' | 'curse';
  /** The button: "A long life". */
  name: string;
  /** After "blessed Ada with": "a long life". */
  with: string;
  /** What it does, in plain words with the numbers the street really uses. */
  gist: string;
}

/** Years a long life adds to the death a person was going to have (give or take `LONG_LIFE_JITTER`). */
export const LONG_LIFE_YEARS = 25;
export const LONG_LIFE_JITTER = 3;
/** Nobody lives past this age, whatever is done for them. */
export const LONG_LIFE_CAP = 118;
/** Children more than their household would have had, born in the years after the act. */
export const EXTRA_CHILDREN = 3;
/** The oldest a person may be for the children of their household to be changed: later ones cannot be born any more. */
export const CHILDBEARING_LAST = 36;
/** An early death comes this many years after the act at the soonest, and within this many more. */
export const EARLY_DEATH_SOONEST = 0.5;
export const EARLY_DEATH_WITHIN = 4;
/** A person who would die within this many years anyway cannot be given an early death. */
export const EARLY_DEATH_ROOM = 6;
/** Share of the years after the act in which a cursed person falls ill (an ordinary year is 11 in a hundred). */
export const SICK_SHARE = 0.55;

export const FATES: Record<FateKind, FateInfo> = {
  'long-life': { kind: 'long-life', side: 'bless', name: 'A long life', with: 'a long life', gist: `Death comes about ${LONG_LIFE_YEARS} years later than it was going to.` },
  'many-children': { kind: 'many-children', side: 'bless', name: 'Many children', with: 'many children', gist: `${EXTRA_CHILDREN} more children than the household would have had, born in the years after.` },
  'good-health': { kind: 'good-health', side: 'bless', name: 'Good health', with: 'good health', gist: 'No spells of illness from now on.' },
  'early-death': { kind: 'early-death', side: 'curse', name: 'An early death', with: 'an early death', gist: `Death comes within about ${EARLY_DEATH_SOONEST + EARLY_DEATH_WITHIN} years, at a time the dice choose.` },
  'no-children': { kind: 'no-children', side: 'curse', name: 'No children', with: 'no children', gist: 'No child is born to the household from now on. The children they already have stay.' },
  sickness: { kind: 'sickness', side: 'curse', name: 'A sickly life', with: 'a sickly life', gist: 'Ill in more than half the years from now on, and often unwell in them.' },
};

export const FATE_KINDS: FateKind[] = ['long-life', 'many-children', 'good-health', 'early-death', 'no-children', 'sickness'];
export const BLESSINGS = FATE_KINDS.filter((k) => FATES[k].side === 'bless');
export const CURSES = FATE_KINDS.filter((k) => FATES[k].side === 'curse');
/** The two fates that change the household's children rather than the person. */
export const isChildFate = (fate: FateKind) => fate === 'many-children' || fate === 'no-children';
