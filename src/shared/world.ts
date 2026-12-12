/**
 * The contract between the history engine and everything that looks at it.
 * The engine (src/history) owns these values. Viewers only read: watching never changes history.
 * The one thing that does is an `Act`, asked for on purpose and written into the world: the same
 * seed, mode and acts at the same steps always give the same history.
 */
import type { StraitId, TradeInfo, WorldTrade } from './goods.ts';
import type { Arms } from './war.ts';
import type { Scourge, Scourges } from './scourge.ts';

export const TECHNIQUES = [
  'farming',
  'herding',
  'pottery',
  'weaving',
  'boats',
  'irrigation',
  'plough',
  'wheel',
  'copper',
  'bronze',
  'writing',
  'masonry',
  'sail',
  'riding',
  'iron',
  'coinage',
  'roads',
  'mathematics',
  'aqueducts',
  'paper',
  'watermill',
  'compass',
  'gunpowder',
  'printing',
  'ocean-navigation',
  'science',
  'banking',
  'steam',
  'factories',
  'railways',
  'telegraph',
  'germ-theory',
  'electricity',
  'oil',
  'telephone',
  'automobile',
  'flight',
  'radio',
  'fertiliser',
  'antibiotics',
  'television',
  'nuclear',
  'computing',
  'satellites',
  'containers',
  'internet',
  'mobile-phones',
  'renewables',
  'ai',
  // From here on the future: none of these can be thought of before today.
  'robotics',
  'gene-medicine',
  'maglev',
  'rockets',
  'vertical-farming',
  'fusion',
  'climate-engineering',
  'arcologies',
  'sea-cities',
  'neural-links',
  'space-colonies',
] as const;
export type Technique = (typeof TECHNIQUES)[number];

/** 'real' keeps history near the real calendar; 'wild' lets anything happen. */
export type Mode = 'real' | 'wild';

export type Government =
  | 'tribe'
  | 'chiefdom'
  | 'city-state'
  | 'kingdom'
  | 'empire'
  | 'theocracy'
  | 'republic'
  | 'colony'
  | 'democracy'
  | 'dictatorship'
  | 'one-party state'
  | 'federation'
  /** Only in a world where anything can happen: machines govern. */
  | 'stewardship';

/** Why two states stand to one another as they do: bits of `Tie.why`. */
export const Cause = {
  Neighbours: 1,
  SharedEnemy: 2,
  SharedThreat: 4,
  Marriage: 8,
  Faith: 16,
  OtherFaith: 32,
  Language: 64,
  Government: 128,
  OtherGovernment: 256,
  Betrayal: 512,
  OldWar: 1024,
  Contest: 2048,
  Bomb: 4096,
  /** One is far the stronger. */
  Might: 8192,
  /** Tribute: the one paying was beaten in war. */
  Beaten: 16384,
  /** Allies who have fought side by side. */
  Comrades: 32768,
  /** A rivalry between two great powers with the bomb. */
  ColdWar: 65536,
  /** One taxes or shuts a strait that the other lives by. */
  Strait: 131072,
} as const;

export type TieKind = 'alliance' | 'tribute' | 'rivalry';

/** What binds or divides two states. */
export interface Tie {
  /** For tribute, `a` is paid and `b` pays. */
  a: number;
  b: number;
  kind: TieKind;
  since: number;
  /** `Cause` bits, as things stood when last looked at. */
  why: number;
}

/** A lasting gathering of states, where quarrels are talked over before they are fought. */
export interface League {
  id: number;
  name: string;
  founded: number;
  /** The year it was wound up or fell apart. Absent while it stands. */
  ended?: number;
  /** Where it sits. */
  cell: number;
  /** Ids of the states that belong to it. */
  members: number[];
}

export interface PolityInfo {
  /** Ids start at 1 and are never reused; 0 in a cell means no state. */
  id: number;
  name: string;
  /** Degrees, for the map colour. */
  hue: number;
  government: Government;
  /** Map cell of the capital, with or without a town in it. */
  capital: number;
  ruler: string;
  founded: number;
  population: number;
  areaKm2: number;
  /** Polity that rules this one, 0 if independent. */
  overlord: number;
  atWarWith: number[];
  /** The state that leads the camp of allies it is in. Absent if it is in none. */
  bloc?: number;
  /** Why it is as steady as it is. Absent from stand-ins that run no engine, and from old saves. */
  affairs?: StateAffairs;
  /** What it sells and buys, what it lives by and the money it uses. Absent where there is no trade yet. */
  trade?: TradeInfo;
}

/** The things that pull a state's stability up or down, in the order the engine adds them up. */
export const PULLS = ['ruler', 'distance', 'war', 'strangers', 'age', 'hardship', 'faith', 'wealth', 'money'] as const;
export type Pull = (typeof PULLS)[number];

/** A sudden thing that moved a state's stability, written down as it happened. */
export interface Jolt {
  year: number;
  what: 'succession' | 'capital' | 'war-lost' | 'war-won' | 'secession' | 'disaster' | 'sickness' | 'winter' | 'fire' | 'hothouse' | 'machines' | 'riots';
  /** The other state, by the name it had then. */
  other?: string;
}

/** Dangers a state's stability has brought it to, by the engine's own thresholds. */
export type Peril = 'breakup' | 'revolution' | 'vast' | 'prey';

export type BreakCause = 'unrest' | 'vast' | 'disaster' | 'winter' | 'edict' | 'fire' | 'machines' | 'vote' | 'you';

/** The last time a state broke apart and kept only what lay round its capital. */
export interface Breakup {
  year: number;
  /** Absent if nobody wrote it down. */
  why?: BreakCause;
  /** Of 'unrest': what weighed on it most when it broke, heaviest first. */
  drags?: Pull[];
  /** The setbacks it had suffered not long before. */
  after?: Jolt[];
}

/** How a state came to an end. */
export interface Fall {
  how: 'conquered' | 'swallowed' | 'joined' | 'annexed' | 'union' | 'submitted' | 'merged' | 'landless';
  /** The state that took it, and its name then. */
  into?: number;
  name?: string;
  /** The war it was lost in: when that began, and whether the fallen state was the one that began it. */
  war?: { began: number; started: boolean };
}

export interface StateAffairs {
  /** 0 to 1, and where it is drifting. */
  stability: number;
  heading: number;
  /** How hard each of `PULLS` presses, up or down. */
  pulls: number[];
  /** Shares of its people too far from the capital to be governed well, and of another culture than the state's. */
  far: number;
  foreign: number;
  /** Years since it was founded or last remade. */
  age: number;
  /** The ruler's, 0 to 1: martial, administrative, zeal, curiosity. */
  traits: [number, number, number, number];
  culture: number;
  faith: number;
  /** An empire without end, or one run by machines: nothing shakes it. */
  unrivalled?: true;
  perils?: Peril[];
  jolts?: Jolt[];
  broke?: Breakup;
}

/** What is kept of any state, standing or fallen. */
export interface Obituary {
  id: number;
  name: string;
  hue: number;
  government: Government;
  ruler: string;
  founded: number;
  /** Absent while it stands. */
  ended?: number;
  /** Absent for a state that fell before such things were written down. */
  fall?: Fall;
  broke?: Breakup;
  jolts?: Jolt[];
}

export type SettlementKind = 'camp' | 'village' | 'town' | 'city' | 'metropolis';

export interface CityInfo {
  id: number;
  name: string;
  cell: number;
  population: number;
  kind: SettlementKind;
  polity: number;
  founded: number;
  capital: boolean;
  port: boolean;
  walled: boolean;
  /** Abandoned or destroyed. */
  ruined: boolean;
  /** Wild worlds only: an atomic bomb, or fire from the sky, has fallen here within living memory or two. */
  scorched?: boolean;
  /** With `scorched`: it was the user's fire, not a bomb. */
  struck?: boolean;
  // The future only. Absent before today.
  /** A wall holds back the risen sea. */
  seawall?: boolean;
  /** The city has put out onto the water. */
  afloat?: boolean;
  /** Much of it lives inside a few vast buildings. */
  arcology?: boolean;
  /** Rockets leave from here. */
  spaceport?: boolean;
}

export interface CultureInfo {
  id: number;
  parent: number;
  name: string;
  hue: number;
  born: number;
  /** The sounds names are built from (see names.ts). */
  consonants: string[];
  vowels: string[];
  codas: string[];
  femaleEndings: string[];
  maleEndings: string[];
  /** A new couple lives with the husband's people. */
  patrilocal: boolean;
}

export type FaithKind = 'ancestral' | 'temple' | 'prophetic' | 'philosophical' | 'secular';

export interface FaithInfo {
  id: number;
  name: string;
  hue: number;
  kind: FaithKind;
  founded: number;
  founder: string;
  deity: string;
  followers: number;
}

export type RouteKind = 'track' | 'road' | 'rail' | 'sea' | 'air' | 'maglev' | 'space';

export interface Route {
  kind: RouteKind;
  /** Longitude, latitude pairs. */
  points: number[];
  /** Traffic, 0 to 1. */
  weight: number;
}

export type EventKind =
  | 'farming'
  | 'invention'
  | 'city'
  | 'state'
  | 'empire'
  | 'collapse'
  | 'war'
  | 'peace'
  | 'plague'
  | 'famine'
  | 'faith'
  | 'voyage'
  | 'industry'
  | 'revolution'
  | 'disaster'
  | 'person'
  | 'milestone'
  | 'space'
  | 'climate'
  /** Alliances, tribute, rivalries and the gatherings of states. */
  | 'treaty'
  | 'trade'
  /** Something the user did to the world. */
  | 'act';

export interface ChronicleEvent {
  id: number;
  year: number;
  kind: EventKind;
  text: string;
  /** Where it happened, -1 for the whole world. */
  cell: number;
  /** 3 is a turning point, 1 is local colour. */
  importance: 1 | 2 | 3;
  /** Wild worlds only: this turned the course of the whole world. */
  fork?: boolean;
  /** The user did this. */
  act?: boolean;
  /** Which kind of act it was, for acts. */
  group?: ActGroup;
  /** It happened beyond the Earth. Absent from the chronicles of old saves. */
  body?: Body;
}

/** The worlds beyond this one that people can reach. */
export type Body = 'moon' | 'mars';

/** The families of what the user can do: harm, gifts, meddling in states, and the fate of one person. */
export type ActGroup = 'wrath' | 'gifts' | 'meddling' | 'fate';

export type MeteorSize = 'city' | 'country' | 'extinction';
export type PlagueSeverity = 'mild' | 'bad' | 'terrible';

/**
 * Something the user does to the world: a kind, where, and how hard. Targets are grid cells,
 * never ids, so that an act means the same thing in a world that has run again.
 */
export type Act =
  | { kind: 'meteor'; cell: number; size: MeteorSize }
  | { kind: 'supervolcano'; cell: number }
  | { kind: 'plague'; cell: number; severity: PlagueSeverity }
  | { kind: 'earthquake'; cell: number }
  /** The river valley or coast around a place goes under for a while. */
  | { kind: 'deluge'; cell: number }
  /** The sea of the whole world goes up (or back down) by so many metres. */
  | { kind: 'sea'; metres: number }
  /** Fire from the sky on the largest town in or beside the cell. */
  | { kind: 'smite'; cell: number }
  /** The people of the place learn a technique now, and the arts it rests on that they lack. */
  | { kind: 'teach'; cell: number; tech: Technique }
  /** Someone great is born, grown, at the place. */
  | { kind: 'send'; cell: number; role: Greatness }
  /** The state at `cell` goes to war with the state at `other`. */
  | { kind: 'war'; cell: number; other: number }
  /** Every war the state at `cell` is in ends. */
  | { kind: 'truce'; cell: number }
  /** The state at `cell` falls apart the way an empire does. */
  | { kind: 'breakup'; cell: number }
  /** The state at `cell` takes in the state at `other`. */
  | { kind: 'merge'; cell: number; other: number }
  /**
   * A blessing or a curse on one person. `person` is the street's stable identity of them, so the
   * same act means the same person in a world that has run again. `cell` is where they live.
   * `name` and `place` are only for the words of the chronicle. `notable` is the engine's number
   * of a person history remembers (kings, inventors, prophets), whose fate goes through the engine.
   */
  | { kind: 'fate'; cell: number; person: PersonRef; fate: FateKind; name: string; place: string; notable?: number };

/** The identity of one person of the street: where their line began, which one, which generation, which child. */
export interface PersonRef {
  origin: number;
  line: number;
  generation: number;
  member: number;
}

/** What the user can do to one person's life. The first three bless, the last three curse. */
export type FateKind = 'long-life' | 'many-children' | 'good-health' | 'early-death' | 'no-children' | 'sickness';

/** A fate laid on a person, as the street keeps it: what, and the year of the act. */
export interface FateMark {
  fate: FateKind;
  year: number;
}

/** The kinds of great person that can be sent. */
export type Greatness = 'genius' | 'conqueror' | 'prophet';

/** One state as the confirm card names it. */
export interface PreviewState {
  name: string;
  provinces: number;
  people: number;
}

/** What the engine says about an act before it is done: nothing changes. */
export interface ActPreview {
  /** Why it cannot be done, or null. */
  reason: string | null;
  /** The place at the first target: a town, a river or a region. */
  where: string;
  /** People living at that place. */
  people: number;
  /** The states the act is about, in the order they were aimed at. */
  states: PreviewState[];
  /** Plain sentences on what this particular act would do, from the world as it stands. */
  notes: string[];
}

/** One technique the people of a place could be taught, with what it takes. */
export interface TeachOption {
  tech: Technique;
  /** A lost art the world once had, one the world has never made, or one known somewhere else. */
  status: 'lost' | 'never' | 'known';
  /** The arts the place lacks that it rests on, in the order they would be taught. The gift itself is not in the list. */
  also: Technique[];
  /** Why this gift cannot be given there, or null. */
  reason: string | null;
}

export type ActKind = Act['kind'];

/** What the world keeps of an act. The acts of a world, in order, are all it takes to run it again. */
export interface ActRecord {
  act: Act;
  year: number;
  /** The engine step it was applied before. */
  step: number;
  /** A few words, for lists: "A meteor on Memphis". */
  title: string;
  /** What it did at once, in plain words. */
  result: string;
  /** Id of its chronicle event. */
  event: number;
}

export type ActResult =
  | {
      ok: true;
      /** The record's title and result in one sentence. */
      summary: string;
      record: ActRecord;
      /** People killed at once. */
      dead: number;
      /** Names of the towns left in ruins. */
      ruined: string[];
    }
  | { ok: false; reason: string };

export type NotableRole = 'ruler' | 'inventor' | 'prophet' | 'founder' | 'general' | 'scholar' | 'explorer';

/** The only individuals whose traits change events. They exist whether or not anyone looks. */
export interface Notable {
  id: number;
  name: string;
  female: boolean;
  role: NotableRole;
  born: number;
  /** -1 while alive. */
  died: number;
  cell: number;
  polity: number;
  deed: string;
  /** The war they were called to, if one was ever fought near them. */
  served?: Service;
  /** The moment they fell in it, if they did. */
  fell?: number;
}

/** One call to arms: when, until when, and the war it was to. */
export interface Service {
  from: number;
  until: number;
  /** The place the fighting was for. */
  cell: number;
  /** Where the attacking army set out from, and where the armies met on the way, if they did. */
  march?: number;
  met?: number;
  /** They went with the attackers, rather than standing against them. */
  attacking?: true;
  /** The attackers were driven off. */
  repelled?: true;
}

export interface WorldStats {
  population: number;
  /** Shares are 0 to 1. */
  urbanShare: number;
  lifeExpectancy: number;
  literacy: number;
  /** International dollars a head. */
  incomePerHead: number;
  states: number;
  largestStateKm2: number;
  farmingOrigins: number;
  internetShare: number;
  /** Degrees Celsius above the pre-industrial world. */
  warming: number;
  /** Towns of a million people or more. Absent from stand-ins that run no engine, and from old saves. */
  millionCities?: number;
}

/** The statistics of the world as it stood in one year. */
export interface StatsSample {
  year: number;
  stats: WorldStats;
}

export const Strife = { War: 1, Plague: 2, Famine: 4 } as const;

/** The great turns a wild world can take. */
export type ForkKind = 'dark-age' | 'long-winter' | 'great-dying' | 'world-empire' | 'closed-books' | 'age-of-wonders' | 'early-industry' | 'nuclear-war' | 'climate-ruin' | 'machine-rule' | 'machine-war' | 'sky-closed';

/** What a world where anything can happen says of itself, since the calendar cannot say it. */
export interface WildInfo {
  /**
   * A name for the age, from what people actually have and what is happening to them. A world
   * the user has just stepped into keeps the name it had until one of those changes.
   */
  age: string;
  /** The year of real history this world's towns and lamps most resemble. */
  like: number;
  /** The turns it has taken, oldest first. */
  forks: { kind: ForkKind; year: number; title: string }[];
  /** The most advanced thing in common use, in words. */
  reached: string;
  /** The next great thing nobody has, as a sentence; empty if there is none. */
  missing: string;
  /** Share of people living through a dark age. */
  dark: number;
  /** A world that was like real history: the year the user's first act ended the steering. */
  freed?: number;
}

/** One value per grid cell (see grid.ts). */
export interface CellLayers {
  /** People living in the cell. */
  population: Float32Array;
  polity: Uint16Array;
  culture: Uint16Array;
  faith: Uint16Array;
  /** 0 to 255: share of the cell farmed or grazed. */
  farmed: Uint8Array;
  /** 0 to 255: forest still standing. */
  forest: Uint8Array;
  /** 0 to 255: share built over. */
  urban: Uint8Array;
  /** 0 to 255: brightness at night. */
  light: Uint8Array;
  /** 0 to 255: income per head on a log scale, 255 is 100,000. */
  wealth: Uint8Array;
  /** `Strife` bits. */
  strife: Uint8Array;
  /** The future, or after an act: 0 to 255, share of the cell under water that was land. */
  flood?: Uint8Array;
  /** Present with `flood`: 0 to 255, how far the ways of the future have reached the cell. */
  advanced?: Uint8Array;
  /** Only in a world the user has acted on: 0 to 255, ground that is poisoned or buried in ash. */
  ash?: Uint8Array;
}

/** What only a world past today has. */
export interface FutureInfo {
  /** A name for the age this particular world is in. */
  age: string;
  /** Metres the sea has risen since today. */
  seaRise: number;
  /** People who have had to leave drowned land, in all. */
  displaced: number;
  /** People living in orbit, on the Moon and on Mars. */
  orbit: number;
  moon: number;
  mars: number;
  /** Present once anyone has set foot beyond the Earth. */
  space?: SpaceInfo;
}

/** What the history says of the Moon and Mars, and of what ties them to the Earth. */
export interface SpaceInfo {
  /** Spaceports on Earth that can send ships. */
  ports: number;
  /** Someone has learned to build homes beyond the Earth where children can be born. */
  colonies: boolean;
  /** Share of people who use fusion. */
  fusion: number;
  /** Wreckage in orbit has shut the way up. */
  closed?: boolean;
  moon?: BodyHistory;
  mars?: BodyHistory;
}

export interface BodyHistory {
  /** The first settlement's name; empty if there is none now. */
  name: string;
  /** Years of the first landing, of the founding of the settlement, and of the first birth. Absent from old saves. */
  landed?: number;
  since?: number;
  child?: number;
  /** It rules itself. */
  free?: boolean;
}

/**
 * An attack on a province in war, as the history fought it: taken, or beaten off (`repelled`).
 * The optional fields are absent in a record kept before they were.
 */
export interface Battle {
  year: number;
  /** The cell the army set out from. */
  from: number;
  /** Where it was fought: the town of the province attacked, if it has one. */
  cell: number;
  /** Ids of the attacking state and the state attacked. Of a repelled attack, the attacker went home beaten. */
  winner: number;
  loser: number;
  /** The share of the province's people the history killed in taking it. 0 if it was held. */
  dead: number;
  /** What the fighting there looked like. */
  arms?: Arms;
  /** The attackers were driven off and the land did not change hands. */
  repelled?: true;
  /** The cell where the two armies met in the open on the way: open country, or open water (fleets). */
  met?: number;
  /** Soldiers who came, and soldiers who stood against them. */
  men?: number;
  foes?: number;
  /** The war it belongs to (`WarRecord.id`). */
  war?: number;
  /** A ruler there in person, as a notable id: the attacker's, and the defender's. */
  leader?: number;
  lord?: number;
}

/** A war from its first day, for anyone who wants to know how it has gone. */
export interface WarRecord {
  id: number;
  /** The state that began it and the state it was begun against. */
  sides: [number, number];
  /** Their names and map colours when it began: states do not always outlive their wars. */
  names: [string, string];
  hues: [number, number];
  began: number;
  /** The year it was over. Absent while it is fought. */
  ended?: number;
  /** The place it began over. */
  cell: number;
  /** Part of a great war, with this number. */
  great?: number;
  /** An ally's war, begun to help in the war of this id. */
  aid?: number;
  /** For each side: provinces it has taken, attacks it has beaten off, and its own people killed where land was taken from it. */
  taken: [number, number];
  held: [number, number];
  dead: [number, number];
  /** And its soldiers who fell in the battles. Absent before the first. */
  lost?: [number, number];
  /** Why it began and how it ended. Absent if the world was saved before these were written down. */
  why?: WarCause;
  end?: WarEnd;
  /** While it is fought, in snapshots only: how far each side is on the way to giving up, 0 to 1. */
  wear?: [number, number];
}

export type WarCause =
  /** The first side picked the quarrel. Each mark is something that made the engine likelier to. */
  | {
      by: 'quarrel';
      /** It was the stronger where the two met. */
      stronger?: true;
      /** The place it wanted was peopled by its own culture. */
      kin?: true;
      /** The two follow different faiths, and its ruler was zealous. */
      zeal?: true;
      /** The other state was unsteady. */
      shaky?: true;
      /** Its ruler was warlike. */
      martial?: true;
      /** It was an empire that had declared itself without end or equal. */
      endless?: true;
      /** Both were great powers of the age of electricity, arming against each other. */
      rivals?: true;
      /** The two were declared rivals. */
      feud?: true;
      /** The two were allies, and it broke its word. */
      betrayal?: true;
      /** It came with guns from over the ocean against a people who had never met the like. */
      oversea?: true;
      /** It was a colony, which wants the whole country. */
      colony?: true;
      /** The other held a strait it lived by, and taxed it or kept it shut. */
      strait?: StraitId;
      /** Who ruled it. */
      ruler?: string;
    }
  /** A great power drawn into a war between two others. */
  | { by: 'great' }
  /** The side numbered `side` went to war to stand by a friend, named as it was then. */
  | { by: 'ally'; friend: string; side: 0 | 1 }
  | { by: 'conqueror'; leader: string }
  /** Its coasts were going under the sea. */
  | { by: 'sea' }
  | { by: 'you' };

export type WarEnd =
  /** One side could bear no more; `swallowed` if the other then took all that was left of it. */
  | { how: 'worn' | 'swallowed'; side: 0 | 1 }
  /** The great war it was part of ended, with this state beaten. */
  | { how: 'great'; beaten: string }
  /** One side broke apart, or ceased to exist. */
  | { how: 'broke' | 'gone'; side: 0 | 1 }
  /** It was joined for a friend, and the friend's war ended. */
  | { how: 'ally' }
  | { how: 'you' };

/**
 * A government overturned, or a state born in revolt, written down so that the streets can show it.
 * Only a record: nothing in the history reads it.
 */
export interface Uprising {
  year: number;
  /** A government overthrown, colonists and subjects declaring themselves free, or a people breaking away. */
  kind: 'overthrow' | 'independence' | 'secession';
  /** The town it happened in: the capital of what stands after it. */
  cell: number;
  /** The state that stands after it. */
  polity: number;
  /** What was overturned or thrown off, and what was proclaimed. */
  from: { name: string; hue: number; government: Government };
  to: { name: string; hue: number; government: Government; ruler: string };
  /** The chronicle entry that tells of it, if there is one. */
  event?: number;
}

export interface WorldSnapshot {
  year: number;
  cells: CellLayers;
  polities: PolityInfo[];
  cities: CityInfo[];
  cultures: CultureInfo[];
  faiths: FaithInfo[];
  routes: Route[];
  stats: WorldStats;
  /** What is traded where, and the straits it passes. Absent in worlds saved before there was trade, until their first step. */
  trade?: WorldTrade;
  /** Present once history has run past today, or in a wild world once engines run. */
  future?: FutureInfo;
  /** Present in a world where anything can happen, and in one the user has acted on. */
  wild?: WildInfo;
  /** Everything the user has done to this world, oldest first. Absent if nothing. */
  acts?: ActRecord[];
  /** The attacks made in war in about the last lifetime, oldest first. Absent if none. */
  battles?: Battle[];
  /** The wars being fought and those over within about the last lifetime, oldest first. Absent if none. */
  warLog?: WarRecord[];
  /** Where sickness and hunger have killed within about the last lifetime. Absent if nowhere. */
  scourges?: Scourges;
  /** The alliances, tribute and rivalries of the states that stand. Absent if there are none. */
  ties?: Tie[];
  /** The body of nations that stands, if one does. */
  leagues?: League[];
  /** Revolts of the last few years. */
  uprisings?: Uprising[];
  /** How many belong to each of `cultures`, in their order. Only in pictures kept of the past, whose cells hold people too coarsely to add them up. */
  folk?: number[];
}

/** Everything needed to build a street in one cell at one moment. */
export interface PlaceContext {
  seed: string;
  year: number;
  cell: number;
  /** People living in the cell, town and countryside together. */
  population: number;
  /** The largest settlement in the cell, or null for open country. */
  settlement: CityInfo | null;
  nearestCity: { name: string; population: number; distanceKm: number; cell: number } | null;
  polity: PolityInfo | null;
  culture: CultureInfo;
  faith: FaithInfo | null;
  /** What people here know and use. */
  techniques: Technique[];
  economy: {
    incomePerHead: number;
    /** Shares of the working population, summing to 1. Foraging counts as farming. */
    farmShare: number;
    industryShare: number;
    serviceShare: number;
  };
  health: {
    lifeExpectancy: number;
    /** Share of children who die before five. */
    childMortality: number;
    birthsPerWoman: number;
    literacy: number;
  };
  /** Shares of the cell, 0 to 1. */
  land: { farmed: number; forest: number; urban: number };
  transport: { road: boolean; rail: boolean; port: boolean; airport: boolean };
  /** Shares of households, 0 to 1. */
  has: { electricity: number; car: number; phone: number; internet: number };
  strife: { war: boolean; plague: boolean; famine: boolean };
  /** The sicknesses and hunger killing here, or only just over, oldest first. Absent if none, or if the world was saved before they were kept. */
  scourges?: Scourge[];
  /** A revolt that has just happened in this town. */
  uprising?: Uprising;
  /** A ruler just crowned, where this town is the seat they are crowned in. */
  crowning?: { year: number; ruler: string };
  /** What is traded here, and the money it is paid in. Absent until there is a first reckoning of trade. */
  trade?: TradeInfo;
  /** Crops grown and animals kept here (names from earth.ts). Empty for foragers. */
  grows: string[];
  keeps: string[];
  /** Notable people living here now. */
  notables: Notable[];
  /** Present once history has run past today. */
  future?: {
    /** Metres the sea has risen since today, and the share of this cell it has taken. */
    seaRise: number;
    flooded: number;
    /** Degrees Celsius above the pre-industrial world. */
    warming: number;
  };
  /** Wild worlds only: what this place has been through. */
  wild?: {
    /** Years since a bomb fell on this town, or -1. */
    burnt: number;
    /** The ground is still poisoned. */
    fallout: boolean;
    /** It is living through a dark age. */
    dark: boolean;
    /** The town was burnt by the user, not bombed. */
    struck?: boolean;
    /** The town that took fire has been built again: it neither looks nor is called burnt. */
    rebuilt?: boolean;
    /** The most people its town has ever held, 0 without a town. */
    peak: number;
  };
}

export type Pace = 'paused' | 'watch' | 'fast' | 'max';

export interface HistoryStatus {
  year: number;
  pace: Pace;
  /** History has reached today. */
  finished: boolean;
  /** The event time last slowed down for, at the Watch pace. */
  news?: number;
}

/** What else the Watch pace should know. It only decides how soon the next steps are taken. */
export interface Watching {
  /** Seconds just spent looking at something while time stood still. Some of them are made up for. */
  away?: number;
  /** Seconds for which time is to go by slowly, as there is something to see. */
  linger?: number;
}

export interface HistoryUpdate {
  status: HistoryStatus;
  /** Present when the world changed since the last update. */
  snapshot?: WorldSnapshot;
  /** Events since the last update, oldest first. */
  events?: ChronicleEvent[];
}

/**
 * The page's handle on a history running in a worker. Implemented by
 * `createHistoryClient` in src/history/client.ts.
 */
export interface HistoryClient {
  readonly seed: string;
  readonly status: HistoryStatus;
  /** The latest snapshot. Treat the arrays as read only; they are replaced, not edited. */
  readonly snapshot: WorldSnapshot;
  /** Every chronicle event so far, oldest first. */
  readonly events: ChronicleEvent[];
  subscribe(listener: (update: HistoryUpdate) => void): () => void;
  setPace(pace: Pace, how?: Watching): void;
  /** Runs forward to a year (it may pass today) and resolves when the snapshot shows it. */
  advanceTo(year: number): Promise<void>;
  /**
   * Like `advanceTo`, but `halt` may stop it on the way, and it resolves where it stopped. With
   * `moments` it also stops at the next thing worth seeing and resolves with it. Optional for stand-ins.
   */
  seek?(year: number, moments?: boolean): Promise<ChronicleEvent | null>;
  halt?(): void;
  place(cell: number): Promise<PlaceContext>;
  /** One notable by number, alive or dead (the street asks after the one it follows). Optional for stand-ins. */
  notable?(id: number): Promise<Notable | null>;
  /** One state by number, standing or fallen. Optional for stand-ins. */
  obituary?(id: number): Promise<Obituary | null>;
  /**
   * Changes history on purpose. The engine applies it between steps and sends a snapshot at once;
   * an act it cannot do comes back with a reason and changes nothing.
   */
  act(act: Act): Promise<ActResult>;
  /** What the engine says about an act before it is done. Changes nothing. */
  preview(act: Act): Promise<ActPreview>;
  /** The techniques the people at a cell could be taught, lost arts first. */
  teachable(cell: number): Promise<TeachOption[]>;
  /** A cell with people in it, chosen by population, for "follow anyone on Earth". */
  somewhere(salt: number): Promise<number>;
  /** A compact save of the whole run. */
  save(): Promise<Uint8Array>;
  /** The year and the fingerprint of the whole state now: two runs of one history agree on it at every year. */
  fingerprint(): Promise<{ year: number; hash: number }>;
  /**
   * Hands over the checkpoints the history takes as it runs (see `checkpoints.ts`), the ones already
   * taken first. Only one listener is served; the checkpoints are given away, not copied.
   */
  checkpoints(listener: (checkpoint: Checkpoint) => void): () => void;
  /**
   * The world's statistics after every step of the engine, and again after an act, which changes
   * them without a step. Those that arrived before anyone asked are given to the first who does.
   * Absent from stand-ins that run no engine.
   */
  samples?(listener: (sample: StatsSample) => void): () => void;
  dispose(): void;
}

/** An exact moment of a history: a full engine save, taken between two steps. Resuming from it and running on gives the same history. */
export interface Checkpoint {
  year: number;
  /** The engine step it was taken after. */
  step: number;
  bytes: Uint8Array;
}

export interface HistoryOptions {
  seed: string;
  /** For a new world; a saved one keeps its own. Real history if left out. */
  mode?: Mode;
  /** Continue from `HistoryClient.save()` output. */
  saved?: Uint8Array;
}

export type CreateHistoryClient = (options: HistoryOptions) => Promise<HistoryClient>;
