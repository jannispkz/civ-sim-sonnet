/**
 * The goods that are traded, the straits they pass and the money they are paid in: the words and
 * numbers that the history, the map and the streets share. The order of `GOODS` is part of every
 * save (each good is one bit of a province's lists), so new ones go at the end.
 */

export const GOODS = [
  'salt', 'obsidian', 'copper', 'tin', 'iron', 'silver', 'gold', 'amber', 'furs', 'horses', 'ivory', 'incense',
  'silk', 'spices', 'cotton', 'sugar', 'tea', 'coffee', 'porcelain', 'coal', 'oil', 'rubber', 'machines', 'chips',
] as const;
export type Good = (typeof GOODS)[number];
export const GOOD_COUNT = GOODS.length;
export const G = Object.fromEntries(GOODS.map((good, i) => [good, i])) as Record<Good, number>;
export const goodBit = (good: Good): number => 1 << G[good];

/** The goods whose bits are set, in the order of the list. */
export function goodsIn(mask: number): Good[] {
  return GOODS.filter((_, i) => (mask >>> i) & 1);
}

/** Colours for lines, stalls and bales: each close to the thing itself where that can be told apart. */
export const GOOD_COLOURS: Record<Good, string> = {
  salt: '#dfe3e6', obsidian: '#3d4350', copper: '#c8703a', tin: '#9fb0b8', iron: '#6c6f78', silver: '#b9c4d6', gold: '#d9a520', amber: '#e08a1e',
  furs: '#7a5238', horses: '#9a6b3f', ivory: '#eadfbf', incense: '#b58bb0', silk: '#c23b6b', spices: '#c5521f', cotton: '#f2eee2', sugar: '#f0c9c9',
  tea: '#5d8a4a', coffee: '#5b3a24', porcelain: '#4f83c4', coal: '#26262b', oil: '#51406b', rubber: '#7f8f5b', machines: '#3f7f86', chips: '#2f9e6e',
};

/** The narrow ways that trade by sea has to pass. The two canals are there only once they are dug. */
export const STRAITS = ['sound', 'dover', 'gibraltar', 'bosporus', 'suez', 'bab-el-mandeb', 'hormuz', 'malacca', 'sunda', 'panama'] as const;
export type StraitId = (typeof STRAITS)[number];

export const STRAIT_NAMES: Record<StraitId, string> = {
  sound: 'the Danish straits',
  dover: 'the Strait of Dover',
  gibraltar: 'the Strait of Gibraltar',
  bosporus: 'the Bosporus',
  suez: 'the Suez Canal',
  'bab-el-mandeb': 'the Bab-el-Mandeb',
  hormuz: 'the Strait of Hormuz',
  malacca: 'the Strait of Malacca',
  sunda: 'the Sunda Strait',
  panama: 'the Panama Canal',
};

/** Where each is marked on the map: longitude, latitude. */
export const STRAIT_AT: Record<StraitId, readonly [number, number]> = {
  sound: [12.7, 55.9],
  dover: [1.45, 51],
  gibraltar: [-5.6, 35.95],
  bosporus: [29.05, 41.1],
  suez: [32.35, 30.5],
  'bab-el-mandeb': [43.3, 12.6],
  hormuz: [56.45, 26.55],
  malacca: [101.2, 2.6],
  sunda: [105.8, -5.95],
  panama: [-79.75, 9.15],
};

/** The stages of money. Each makes trade a little easier than the one before. */
export const MONEY = ['barter', 'metal', 'coins', 'bills', 'paper', 'electronic'] as const;
export type MoneyKind = (typeof MONEY)[number];

/** How freely a strait lets trade through. */
export interface StraitInfo {
  id: StraitId;
  /** Absent while it is open to all. */
  state?: 'toll' | 'shut';
  /** The state that holds it: both shores, or the stronger of two. 0 if nobody does. */
  holder: number;
  /** Since when it has been taxed or shut. */
  since?: number;
  /** Dollars a year of goods that pass, or passed before it was shut. */
  trade: number;
}

/** How goods and money stand: a good (its place in `GOODS`) and dollars a year. */
export type Flow = [good: number, value: number];

/** Where most of a good comes from: the town or land, and how far off it is in kilometres. */
export type Origin = [good: number, place: string, km: number];

/** One stretch that goods travel between two markets. */
export interface Lane {
  /** Longitude, latitude pairs. */
  points: number[];
  sea: boolean;
  /** What passes, the most valuable first. A negative value goes against the order of the points. */
  goods: Flow[];
}

export interface Purse {
  kind: MoneyKind;
  /** The year this kind of money came into use there. Absent where nothing is known of it. */
  since?: number;
  /** Prices against what its people are used to: 1 is steady, 2 is twice as dear. */
  prices: number;
  /** Share of the metal, or of the worth, left in its money: below 1 the ruler has watered it down. */
  worth: number;
  /** What moved prices last. */
  why?: 'watered' | 'printed' | 'silver' | 'dearth';
  /** Until when a crash weighs on it. */
  crash?: number;
}

/** What a state or a town trades. Dollars a year, the greatest first. */
export interface TradeInfo {
  sells: Flow[];
  buys: Flow[];
  /** Value of what only passes through. */
  passing: number;
  /** Where what it buys comes from, in the order of `buys`. */
  origins?: Origin[];
  /** Share of income that comes from trade. */
  share: number;
  /** The good, or 'passing' trade, that earns it the most, if it can be said to live by it. */
  livesBy?: Good | 'passing';
  /** The states it trades with most, by id. */
  partners?: number[];
  /** A strait it depends on that is shut or taxed. */
  strait?: StraitId;
  /** A town's only: everything its market has, and the greater market it looks to if it is not one itself. */
  sold?: Good[];
  mart?: string;
  money?: Purse;
}

/** A market that sends out much of a good, and what it earns by it. */
export interface Source {
  good: number;
  place: string;
  lon: number;
  lat: number;
  value: number;
}

/** The trade of the whole world, as a snapshot carries it. */
export interface WorldTrade {
  lanes: Lane[];
  straits: StraitInfo[];
  /** The canals that have been dug. */
  canals: StraitId[];
  /** Dollars a year of each good that is traded between markets. */
  goods: Flow[];
  /** Where each good comes from, the greatest first. */
  sources: Source[];
}
