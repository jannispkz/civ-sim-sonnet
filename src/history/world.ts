/**
 * Everything a history is at one moment. All of it is plain data: typed arrays per cell, per
 * province and per link, and one JSON object for the things with names. That is what makes a
 * save exact: write the arrays and the object, read them back, and the future is the same.
 */
import type { Earth } from '../shared/earth.ts';
import { Rng, hashString, mix, roll } from '../shared/rng.ts';
import { START_YEAR, formatYear } from '../shared/time.ts';
import type { ActRecord, Battle, Breakup, Fall, Jolt, WarRecord, ChronicleEvent, CultureInfo, EventKind, FaithKind, Government, Greatness, NotableRole, Service, Tie, League, Uprising } from '../shared/world.ts';
import type { Future } from './future.ts';
import type { Money } from './money.ts';
import type { Strait } from './straits.ts';
import type { Trade } from './trade.ts';
import type { Wild } from './wild.ts';
import { SITES, geoOf, type Geo } from './geo.ts';
import { TECH_COUNT } from './techs.ts';

export interface Polity {
  id: number;
  name: string;
  hue: number;
  government: Government;
  /** Province of the capital. */
  capital: number;
  ruler: string;
  rulerId: number;
  rulerDies: number;
  /** The ruler's traits, 0 to 1. They bend what the state does. */
  martial: number;
  admin: number;
  zeal: number;
  curiosity: number;
  founded: number;
  /** Year it ended, 0 while it stands. */
  ended: number;
  overlord: number;
  culture: number;
  faith: number;
  stability: number;
  exhaustion: number;
  /** Ids of the polities it is at war with. */
  wars: number[];
  reigns: number;
  /** The province most likely to break away, picked afresh every step. */
  rebel: number;
  /** Length of this dynasty's good years, drawn when it was founded. */
  span: number;
  /** Renewed whenever the state is refounded by a revolution. */
  renewed: number;
  /** The year the present ruler came to power, for those who look on. Absent in older saves. */
  crowned?: number;
  peakArea: number;
  /** 0 none, 1 called an empire, 2 called a great empire. */
  hailed: number;
  /** Year the chronicle last called it an empire, so that one which keeps breaking and mending is not announced each time. */
  acclaimed: number;
  forced: boolean;
  /** Forced labour was ended here and does not come back. */
  abolished: boolean;
  nuclear: boolean;
  // Sums over its provinces, refreshed every step.
  pop: number;
  area: number;
  provinces: number;
  power: number;
  townsfolk: number;
  income: number;
  reach: number;
  far: number;
  foreign: number;
  /** A conqueror sent by the user leads it: the factor on its strength, until they die. */
  drive?: number;
  /** What its people pay with (see money.ts). Absent until the first reckoning of its trade. */
  money?: Money;
  // Only records, for those who look on: nothing in the history reads them back.
  jolts?: Jolt[];
  broke?: Breakup;
  fall?: Fall;
}

export interface City {
  id: number;
  name: string;
  /** Province times three plus the site number. */
  site: number;
  founded: number;
  pop: number;
  peak: number;
  ruined: boolean;
  walled: boolean;
  /** Below 1 after a sack or a plague, creeping back up. */
  vigor: number;
  // The rest only happens after today (see future.ts).
  /** Height in metres of the sea its wall holds back, 0 once breached. */
  wall?: number;
  afloat?: boolean;
  arcology?: boolean;
  spaceport?: boolean;
  /** Land index it moved to when it left its first site to the sea. */
  at?: number;
  /** Under water: nobody comes back. */
  lost?: boolean;
  /** Wild worlds only: year an atomic bomb, or fire from the sky, fell on it. */
  scorched?: number;
  /** The fire was the user's, not a bomb. */
  struck?: boolean;
  /** People it held when that fell on it, 0 once it has been built again (see `rebuilt`). */
  burntFrom?: number;
  /** Flattened by something the user did: it stays a ruin, and without walls, until this year. */
  razed?: number;
}

export interface War {
  id: number;
  a: number;
  b: number;
  start: number;
  /** Wars that are part of one great war share this number, 0 otherwise. */
  conflict: number;
  wearA: number;
  wearB: number;
  gainA: number;
  gainB: number;
  big: boolean;
  deaths: number;
  /** An ally's war, begun to help in the war of this number: it ends with that one. */
  aid?: number;
}

export interface CultureMeta {
  heart: number;
  lastSplit: number;
  provinces: number;
  pop: number;
}

export interface FaithMeta {
  kind: FaithKind;
  zeal: number;
  origin: number;
  parent: number;
  provinces: number;
  /** Largest share of the world it has been reported at: 0, 1 (5%) or 2 (15%). */
  hailed: number;
  lastSplit: number;
}

export interface Disease {
  id: number;
  name: string;
  born: number;
  /** Share killed where nobody has met it before, and where people have lived with it. */
  virgin: number;
  seasoned: number;
  lastWave: number;
  /** A sickness of the age after today, which the old drugs do not touch. */
  modern?: boolean;
  /** Wild worlds only: one of the great dyings. */
  great?: boolean;
  /** The user sent it. */
  act?: boolean;
}

export interface Wave {
  id: number;
  disease: number;
  started: number;
  origin: number;
  frontier: number[];
  deaths: number;
  reached: number;
  crossed: boolean;
  /** How hard this outbreak hits, against the disease's usual toll. */
  power: number;
  /** Deaths among people who had never met the disease. */
  fresh: number;
}

export interface NotableRecord {
  id: number;
  name: string;
  female: boolean;
  role: NotableRole;
  born: number;
  died: number;
  /** Year they will die, known to the engine from the day they appear. */
  dies: number;
  /** Grid cell. */
  cell: number;
  polity: number;
  deed: string;
  /** The user brought their death forward (see `hasten`), and the chronicle says so when it comes. */
  doomed?: boolean;
  /** When they were going to die before the user brought it forward. */
  reprieve?: number;
  /** Years the user added to their life (see `lengthen`). */
  granted?: number;
  /** The war they were called to, and the moment they fell in it, if they did (see `callNotables`). */
  served?: Service;
  fell?: number;
}

/** A great person the user sent: who, where, and what has come of it. */
export interface Sent {
  /** Their notable. */
  id: number;
  role: Greatness;
  /** What the place was called when they came. */
  home: string;
  /** The province they were born into, and the provinces their gift reaches (the first is home). */
  province: number;
  reach: number[];
  /** The state a conqueror leads, 0 for the others. */
  polity: number;
  /** The faith a prophet preaches, 0 for the others. */
  faith: number;
  /** A conqueror's: provinces their state held when they came, and wars they have started since. */
  start: number;
  wars: number;
  /** A genius's: what they have thought of. */
  gave: string[];
  /** Their death has been told in the chronicle. */
  told: boolean;
}

export interface Named {
  seed: string;
  year: number;
  step: number;
  polities: Polity[];
  /** Ids of the polities that still stand, in order of founding. */
  alive: number[];
  cities: City[];
  cultures: CultureInfo[];
  cultureMeta: CultureMeta[];
  faiths: { id: number; name: string; hue: number; kind: FaithKind; founded: number; founder: string; deity: string; followers: number }[];
  faithMeta: FaithMeta[];
  wars: War[];
  /** What the armies did, for those who look on (see shared/war.ts). Nothing in the simulation reads it. */
  battles?: Battle[];
  /** How each war has gone. Like `battles`, only a record: nothing in the history reads it. */
  warLog?: WarRecord[];
  /** Revolts of the last few years (see uprisings.ts). Only a record too. */
  uprisings?: Uprising[];
  /** Where sickness and hunger have killed, packed as in shared/scourge.ts. Only a record too. */
  scourges?: { strikes: number[]; names: Record<number, string>; sent: number[] };
  nextWar: number;
  nextConflict: number;
  greatWars: number;
  /** The year the last great war began. Absent before the first, and in worlds saved by older versions. */
  greatWarAt?: number;
  truces: Record<string, number>;
  // How states stand to one another (see diplomacy.ts). All absent until there is something to keep.
  ties?: Tie[];
  /** Ruling houses joined by marriage, and broken words not yet forgotten: both by `pairKey`, with the year it fades. */
  marriages?: Record<string, number>;
  grudges?: Record<string, number>;
  /** The leagues of nations there have been, oldest first; at most the last one still stands. */
  leagues?: League[];
  // What is traded (see trade.ts and straits.ts). Both absent from older saves until their first step.
  trade?: Trade;
  straits?: Strait[];
  diseases: Disease[];
  waves: Wave[];
  nextWave: number;
  notables: NotableRecord[];
  /** Ids of notables still alive. */
  living: number[];
  events: ChronicleEvent[];
  /** Tokens for local colour: importance 1 events are dropped when the chronicle is busy. */
  tokens: number;
  lastEvent: number;
  /** Year each technique was first worked out anywhere, null until then. */
  techFirst: (number | null)[];
  /** Per technique and landmass: year its needs were first all known there, null until then. */
  techReady: (number | null)[];
  /** How far each idea has ripened on each group of landmasses, in years at the usual pace. */
  techRipe: number[];
  /** Provinces where farming was invented without having heard of it. */
  origins: number[];
  /**
   * The last two are absent until the user harms a world like real history (see knowledge.ts):
   * the share of the real numbers it is now steered towards, and the harm still going on.
   */
  keeper: { invention: number; births: number; share?: number; harm?: { until: number; pace: number; share: number } };
  worldPop: number;
  worldK: number;
  /** Gigatonnes of carbon burnt so far, and the warming it has caused. */
  carbon: number;
  warming: number;
  firsts: Record<string, number>;
  /** People carried off in bondage across the sea, in all. */
  shipped: number;
  harvestWorld: number;
  coolUntil: number;
  stats: { urban: number; lifeExpectancy: number; literacy: number; income: number; internet: number; births: number; childDeaths: number };
  /** Set by the first step past today, or in a wild world by the first steam engine. */
  future?: Future;
  /** Present only in a world where anything can happen. Saves from before it are real history. */
  wild?: Wild;
  // What the user has done (see gods.ts). All absent until the first act.
  acts?: ActRecord[];
  /** Set only if the world's first printing was the user's doing: when, and over how many years its age of print comes (see polity.ts). */
  printGift?: { year: number; over: number };
  /** Set if the user gave a world without printing an art that hurries it: how ripe printing would be unhurried, for each group of landmasses (see knowledge.ts). */
  printUnhurried?: number[];
  /** The great people the user has sent, and what each has done so far. */
  sent?: Sent[];
  /** No dying brings the world below `floor` people until `until`: a god can ruin it, not empty it. */
  mercy?: { floor: number; until: number };
  /** Metres the user has raised the sea, on top of what the climate has done. */
  tide?: number;
  /** Floods that have not drained yet: pairs of land index and 0 to 255 under water. */
  deluges?: { start: number; until: number; water: number[] }[];
}

type TypedArray = Float32Array | Uint8Array | Uint16Array | Uint32Array | Int32Array | Int16Array;

export const MAX_DISEASES = 24;

export class World {
  readonly geo: Geo;
  readonly seedHash: number;
  s: Named;

  // Per cell
  pop: Float32Array;
  /** 0 to 255: how far the cell's people have turned from foraging to farming or herding. */
  farm: Uint8Array;
  /** People the cell feeds now, and would feed if everyone farmed. */
  K: Float32Array;
  farmK: Float32Array;
  crowd: Float32Array;
  /** 0 to 255: share of the cell the sea has taken since today. */
  drowned: Uint8Array;

  // Per province
  pPop: Float32Array;
  pK: Float32Array;
  owner: Uint16Array;
  culture: Uint16Array;
  /** A second people in the province and their share; they take over when they pass half. */
  culture2: Uint16Array;
  cshare: Float32Array;
  faith: Uint16Array;
  faith2: Uint16Array;
  fshare: Float32Array;
  techLo: Uint32Array;
  techHi: Uint32Array;
  /** What is known and can also be put to use here. */
  useLo: Uint32Array;
  useHi: Uint32Array;
  crops: Uint8Array;
  beasts: Uint8Array;
  /** Ores and fuels in reach through trade. */
  ores: Uint16Array;
  /** Share of people living in the province's settlements. */
  urb: Float32Array;
  income: Float32Array;
  e0: Float32Array;
  tfr: Float32Array;
  literacy: Float32Array;
  /** 0 to 1: how far industry has taken over. */
  ind: Float32Array;
  elec: Float32Array;
  car: Float32Array;
  phone: Float32Array;
  net: Float32Array;
  road: Float32Array;
  rail: Float32Array;
  /** Land improvement by generations of farmers: multiplies what fields yield. */
  intens: Float32Array;
  harvest: Float32Array;
  warUntil: Float32Array;
  plagueUntil: Float32Array;
  famineUntil: Float32Array;
  /** Travel days to the capital of the state that holds the province. */
  days: Float32Array;
  /** Size of the largest market in reach, shrunk by the journey; and the way towards it. */
  access: Float32Array;
  hub: Int32Array;
  parent: Int32Array;
  flow: Float32Array;
  // Goods, one bit each in the order of `GOODS` (see trade.ts).
  /** Crops and crafts that have been carried here and taken root. */
  makes: Uint32Array;
  /** What can be had at the market here, from near or far. */
  sold: Uint32Array;
  /** What trade earns here, as a share of income. */
  trade: Float32Array;
  unrest: Float32Array;
  everHit: Uint32Array;
  lastHit: Int16Array;
  movedAt: Int32Array;
  /** Natural increase a year, market share of food, and the capacity multiplier, set each step. */
  growth: Float32Array;
  integ: Float32Array;
  kmul: Float32Array;
  dirty: Uint8Array;
  frontDone: Uint8Array;
  /** Where a province that knows farming but has no field yet would clear its first one; -1 otherwise. */
  bestCell: Int32Array;
  farmSince: Float32Array;
  /** Years each wild plant has been gathered on each landmass, at `crop * 1024 + landmass`. */
  gathered: Float32Array;
  cityAt: Int32Array;
  /** Share of the province living in its settlements as they stand (less than `urb` after a sack). */
  cityShare: Float32Array;
  waveSeen: Uint16Array;
  /** People taken from here in bondage, and brought here, running totals. */
  taken: Float32Array;
  held: Float32Array;
  /** Wild worlds only: until when a province is in a dark age, and until when its ground is poisoned. */
  darkUntil: Float32Array;
  ashUntil: Float32Array;

  // Per link
  edgeDays: Float32Array;
  contact: Float32Array;

  constructor(
    readonly earth: Earth,
    seed: string,
  ) {
    const geo = (this.geo = geoOf(earth));
    this.seedHash = hashString(seed);
    const { n, P, E } = geo;
    this.pop = new Float32Array(n);
    this.farm = new Uint8Array(n);
    this.K = new Float32Array(n);
    this.farmK = new Float32Array(n);
    this.crowd = new Float32Array(n);
    this.drowned = new Uint8Array(n);
    this.pPop = new Float32Array(P);
    this.pK = new Float32Array(P);
    this.owner = new Uint16Array(P);
    this.culture = new Uint16Array(P);
    this.culture2 = new Uint16Array(P);
    this.cshare = new Float32Array(P);
    this.faith = new Uint16Array(P);
    this.faith2 = new Uint16Array(P);
    this.fshare = new Float32Array(P);
    this.techLo = new Uint32Array(P);
    this.techHi = new Uint32Array(P);
    this.useLo = new Uint32Array(P);
    this.useHi = new Uint32Array(P);
    this.crops = new Uint8Array(P);
    this.beasts = new Uint8Array(P);
    this.ores = new Uint16Array(P);
    this.urb = new Float32Array(P);
    this.income = new Float32Array(P).fill(450);
    this.e0 = new Float32Array(P).fill(30);
    this.tfr = new Float32Array(P).fill(5.2);
    this.literacy = new Float32Array(P);
    this.ind = new Float32Array(P);
    this.elec = new Float32Array(P);
    this.car = new Float32Array(P);
    this.phone = new Float32Array(P);
    this.net = new Float32Array(P);
    this.road = new Float32Array(P);
    this.rail = new Float32Array(P);
    this.intens = new Float32Array(P);
    this.harvest = new Float32Array(P).fill(1);
    this.warUntil = new Float32Array(P).fill(START_YEAR - 1);
    this.plagueUntil = new Float32Array(P).fill(START_YEAR - 1);
    this.famineUntil = new Float32Array(P).fill(START_YEAR - 1);
    this.days = new Float32Array(P);
    this.access = new Float32Array(P);
    this.hub = new Int32Array(P).fill(-1);
    this.parent = new Int32Array(P).fill(-1);
    this.flow = new Float32Array(P);
    this.makes = new Uint32Array(P);
    this.sold = new Uint32Array(P);
    this.trade = new Float32Array(P);
    this.unrest = new Float32Array(P);
    this.everHit = new Uint32Array(P);
    this.lastHit = new Int16Array(P * MAX_DISEASES).fill(-32000);
    this.movedAt = new Int32Array(P).fill(-1);
    this.growth = new Float32Array(P);
    this.integ = new Float32Array(P);
    this.kmul = new Float32Array(P).fill(1);
    this.dirty = new Uint8Array(P).fill(1);
    this.frontDone = new Uint8Array(P);
    this.bestCell = new Int32Array(P).fill(-1);
    this.farmSince = new Float32Array(P).fill(1e9);
    this.gathered = new Float32Array(8 * 1024);
    this.cityAt = new Int32Array(P * SITES).fill(-1);
    this.cityShare = new Float32Array(P);
    this.waveSeen = new Uint16Array(P);
    this.taken = new Float32Array(P);
    this.held = new Float32Array(P);
    this.darkUntil = new Float32Array(P).fill(START_YEAR - 1);
    this.ashUntil = new Float32Array(P).fill(START_YEAR - 1);
    this.edgeDays = new Float32Array(E).fill(1e9);
    this.contact = new Float32Array(E);
    this.s = {
      seed,
      year: START_YEAR,
      step: 0,
      polities: [],
      alive: [],
      cities: [],
      cultures: [],
      cultureMeta: [],
      faiths: [],
      faithMeta: [],
      wars: [],
      nextWar: 1,
      nextConflict: 1,
      greatWars: 0,
      truces: {},
      diseases: [],
      waves: [],
      nextWave: 1,
      notables: [],
      living: [],
      events: [],
      tokens: 2,
      lastEvent: START_YEAR,
      techFirst: new Array(TECH_COUNT).fill(null),
      techReady: new Array(TECH_COUNT * geo.groups).fill(null),
      techRipe: new Array(TECH_COUNT * geo.groups).fill(0),
      origins: [],
      keeper: { invention: 1, births: 1 },
      worldPop: 0,
      worldK: 1,
      carbon: 0,
      warming: 0,
      firsts: {},
      shipped: 0,
      harvestWorld: 1,
      coolUntil: START_YEAR - 1,
      stats: { urban: 0, lifeExpectancy: 30, literacy: 0, income: 450, internet: 0, births: 5.2, childDeaths: 0.4 },
    };
  }

  /** Every array that is part of the state, in a fixed order. */
  arrays(): [string, TypedArray][] {
    const out: [string, TypedArray][] = [];
    for (const key of Object.keys(this).sort()) {
      const value = (this as unknown as Record<string, unknown>)[key];
      if (ArrayBuffer.isView(value)) out.push([key, value as TypedArray]);
    }
    return out;
  }

  get year(): number {
    return this.s.year;
  }

  has(p: number, tech: number): boolean {
    return tech < 32 ? ((this.techLo[p] >>> tech) & 1) === 1 : ((this.techHi[p] >>> (tech - 32)) & 1) === 1;
  }

  uses(p: number, tech: number): boolean {
    return tech < 32 ? ((this.useLo[p] >>> tech) & 1) === 1 : ((this.useHi[p] >>> (tech - 32)) & 1) === 1;
  }

  learn(p: number, tech: number): void {
    if (tech < 32) this.techLo[p] |= 1 << tech;
    else this.techHi[p] |= 1 << (tech - 32);
    this.dirty[p] = 1;
  }

  /** A number in [0, 1) fixed by what it decides: a purpose, up to two things, and this step. */
  roll(salt: number, a: number, b = 0): number {
    return roll(this.seedHash + salt * 7919, a, b, this.s.step);
  }

  /** The same, for things decided once and for all rather than per step. */
  fixed(salt: number, a: number, b = 0): number {
    return roll(this.seedHash + salt * 7919, a, b, 0x5eed);
  }

  /** A stream for making one named thing. */
  rng(salt: number, id: number): Rng {
    return new Rng(mix(this.seedHash, salt, id, 77));
  }

  polity(id: number): Polity | undefined {
    return id > 0 ? this.s.polities[id - 1] : undefined;
  }

  /** Rough distance between two provinces in kilometres: a flat triangle, squeezed towards the poles. */
  km(a: number, b: number): number {
    const geo = this.geo;
    const dLat = geo.pLat[a] - geo.pLat[b];
    let dLon = Math.abs(geo.pLon[a] - geo.pLon[b]);
    if (dLon > 180) dLon = 360 - dLon;
    const squeeze = 1 - Math.abs(geo.pLat[a] + geo.pLat[b]) / 220;
    return 111 * Math.sqrt(dLat * dLat + dLon * dLon * squeeze * squeeze);
  }

  /** The grid cell of a province's first site. */
  cellOfProvince(p: number): number {
    return this.geo.cellOf[this.geo.sites[p * SITES]];
  }

  /** The largest living settlement of a province, if any. */
  cityOf(p: number): City | undefined {
    let best: City | undefined;
    for (let k = 0; k < SITES; k++) {
      const i = this.cityAt[p * SITES + k];
      if (i < 0) continue;
      const city = this.s.cities[i];
      if (!city.ruined && (!best || city.pop > best.pop)) best = city;
    }
    return best;
  }

  cityCell(city: City): number {
    return this.geo.cellOf[city.at ?? this.geo.sites[city.site]];
  }

  /** "Ubari", or failing a town the real name of the river or region, for chronicle sentences. */
  placeName(p: number): string {
    const city = this.cityOf(p);
    if (city) return city.name;
    const real = this.realName(p);
    return real || `the land of the ${this.s.cultures[this.culture[p] - 1]?.name ?? 'wanderers'}`;
  }

  /** The real river, island or region a province lies in, with its article; empty if unnamed. */
  realName(p: number): string {
    const cell = this.cellOfProvince(p);
    const river = this.earth.features[this.earth.riverName[cell]];
    if (river?.name && !river.name.includes('.')) return `the ${river.name.replace(/ \(.*\)$/, '')}`;
    const region = this.earth.features[this.earth.region[cell]];
    if (!region?.name || region.name.includes('.')) return '';
    const name = region.name.replace(/^horn/, 'Horn');
    const bare = region.kind === 'island' ? !/(Islands|Archipelago|Chain)$/.test(name) : !name.includes(' ') && !name.endsWith('s');
    return bare || name.startsWith('the ') ? name : `the ${name}`;
  }

  /** " on the Nile" or " in Patagonia", to end a sentence with; empty if the place has no name. */
  whereabouts(p: number): string {
    const cell = this.cellOfProvince(p);
    const name = this.realName(p);
    if (!name) return '';
    const river = this.earth.features[this.earth.riverName[cell]];
    const island = !river?.name && this.earth.features[this.earth.region[cell]]?.kind === 'island';
    return `${river?.name || island ? ' on ' : ' in '}${name}`;
  }

  log(kind: EventKind, importance: 1 | 2 | 3, text: string, cell: number, fork = false): boolean {
    const s = this.s;
    if (importance === 1) {
      if (s.tokens < 1) return false;
      s.tokens -= 1;
    }
    s.events.push(fork ? { id: s.events.length + 1, year: s.year, kind, text, cell, importance, fork } : { id: s.events.length + 1, year: s.year, kind, text, cell, importance });
    s.lastEvent = s.year;
    return true;
  }

  when(): string {
    return formatYear(this.s.year);
  }
}
