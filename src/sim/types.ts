import { A, N_ACTIVITIES, type Activity } from './activities.ts';
import { N_GOODS } from './goods.ts';
import { N_SKILLS } from './skills.ts';
import { N_TECH } from './tech.ts';

/** Heritable potentials, each in [0, 1]. */
export interface Genes {
  strength: number;
  stamina: number;
  intellect: number;
  curiosity: number;
  sociability: number;
  agreeableness: number;
  temper: number;
  diligence: number;
  immunity: number;
  fertility: number;
  height: number;
  longevity: number;
  skin: number;
  hair: number;
}

export interface Personality {
  openness: number;
  conscientiousness: number;
  extraversion: number;
  agreeableness: number;
  neuroticism: number;
}

export interface Relation {
  /** Liking, from -1 (enemy) to 1 (beloved). */
  aff: number;
  /** How well they know each other, 0 to 1. */
  fam: number;
}

export type MemoryKind =
  | 'birth'
  | 'family'
  | 'love'
  | 'loss'
  | 'skill'
  | 'discovery'
  | 'work'
  | 'health'
  | 'conflict'
  | 'travel'
  | 'society'
  | 'faith';

export interface Memory {
  day: number;
  text: string;
  kind: MemoryKind;
}

export interface TimelineEntry {
  m: number;
  act: Activity;
  label: string;
}

export interface Task {
  act: Activity;
  label: string;
  /** go: walking there, do: working, back: carrying the result home. */
  phase: 'go' | 'do' | 'back';
  tx: number;
  ty: number;
  /** Minutes of work left in the do phase. */
  left: number;
  total: number;
  /** Tile index, building id, person id or animal id depending on the activity. */
  target: number;
  good: number;
  amount: number;
  /** For buildings: the sub-job on a field or site. */
  job: number;
}

export function idleTask(): Task {
  return { act: A.Idle, label: 'Idle', phase: 'do', tx: 0, ty: 0, left: 0, total: 0, target: -1, good: -1, amount: 0, job: 0 };
}

export class Person {
  id = 0;
  name = '';
  female = false;
  /** Simulation day of birth (negative for founders). */
  born = 0;
  motherId = -1;
  fatherId = -1;
  spouseId = -1;
  children: number[] = [];
  householdId = -1;
  settlementId = -1;

  x = 0;
  y = 0;
  /** Position at the previous tick, for smooth drawing. */
  px = 0;
  py = 0;
  facing = 1;

  genes!: Genes;
  traits!: Personality;

  satiety = 0.8;
  hydration = 0.8;
  energy = 0.8;
  warmth = 1;
  company = 0.6;
  /** Long-term body reserves; starvation drains this. */
  nutrition = 0.9;
  health = 1;
  injury = 0;
  injuryCause = '';
  disease = -1;
  diseaseDays = 0;
  /** Bitmask of diseases survived or vaccinated against. */
  immune = 0;
  pregnantDay = -1;
  pregnancyFather = -1;
  lastBirthDay = -100000;
  marriedDay = -1;
  /** Feeling from recent events, decaying towards zero. */
  moodShift = 0;
  mood = 0.3;

  skills = new Float32Array(N_SKILLS);
  known = new Uint8Array(N_TECH);
  relations = new Map<number, Relation>();
  memories: Memory[] = [];
  /** Smoothed hours spent per activity, used to name an occupation. */
  work = new Float32Array(N_ACTIVITIES);

  tool = 0;
  clothes = 0;
  task: Task = idleTask();
  path: number[] = [];
  pathStep = 0;
  thought = '';
  timeline: TimelineEntry[] = [];
  prevTimeline: TimelineEntry[] = [];
  /** Minute at which this person wakes, varied between people. */
  wake = 330;
  religionId = -1;
  /** Rations eaten since the last daily update. */
  ate = 0;
}

export class Household {
  id = 0;
  settlementId = -1;
  members: number[] = [];
  homeId = -1;
}

export interface Grave {
  x: number;
  y: number;
  name: string;
  day: number;
  personId: number;
}

export interface Sites {
  forage: number[];
  wood: number[];
  fish: number[];
  stone: number[];
  flint: number[];
  clay: number[];
  copper: number[];
  tin: number[];
  iron: number[];
  coal: number[];
  salt: number[];
  gold: number[];
  water: number[];
  explore: number[];
  cereal: number;
  /** Wild animals within hunting range. */
  prey: number;
  /** Mean forage fill of the gathering sites, 0 to 1. */
  richness: number;
}

export function emptySites(): Sites {
  return {
    forage: [],
    wood: [],
    fish: [],
    stone: [],
    flint: [],
    clay: [],
    copper: [],
    tin: [],
    iron: [],
    coal: [],
    salt: [],
    gold: [],
    water: [],
    explore: [],
    cereal: 0,
    prey: 0,
    richness: 1,
  };
}

export class Settlement {
  id = 0;
  name = '';
  cultureId = 0;
  x = 0;
  y = 0;
  founded = 0;
  stores = new Float32Array(N_GOODS);
  livestock = 0;
  members: number[] = [];
  households: number[] = [];
  buildings: number[] = [];
  leaderId = -1;
  relations = new Map<number, number>();
  /** How much the community needs each kind of work right now. */
  demand = new Float32Array(N_ACTIVITIES);
  /** Techniques written down, which survive the death of their holders. */
  archive = new Uint8Array(N_TECH);
  /** Union of what living residents (and archives) know. */
  knows = new Uint8Array(N_TECH);
  sites: Sites = emptySites();
  nomadic = true;
  religionId = -1;
  graves: Grave[] = [];
  /** Where the dead are laid now, and how many have been laid there. */
  burial: { x: number; y: number; count: number } | null = null;
  popHistory: number[] = [];
  overlordId = -1;
  lastRaid = -1000;
  lastMove = 0;
  lastFission = 0;
  sitesDay = -1000;
  foodDays = 10;
  peak = 0;
  /** Share of heating needs met by firewood. */
  fuel = 1;
  planDay = -1000;
  /** Materials the community wants for its next buildings. */
  wanted = new Float32Array(N_GOODS);
}

export class Building {
  id = 0;
  type = 0;
  x = 0;
  y = 0;
  settlementId = -1;
  householdId = -1;
  /** Construction progress, 0 to 1. */
  progress = 0;
  built = 0;
  /** Fields only. */
  sown = false;
  growth = 0;
  care = 0;
  ripe = false;
  yieldLeft = 0;
}

export class Animal {
  id = 0;
  species = 0;
  herd = 0;
  x = 0;
  y = 0;
  px = 0;
  py = 0;
  tx = 0;
  ty = 0;
  age = 1;
  scared = 0;
}

export interface Religion {
  id: number;
  name: string;
  deity: string;
  founderName: string;
  founderId: number;
  founded: number;
  festivalDoy: number;
}

/** What is kept of someone after death, for family trees and history. */
export interface DeadRecord {
  id: number;
  name: string;
  female: boolean;
  born: number;
  died: number;
  cause: string;
  motherId: number;
  fatherId: number;
  spouseId: number;
  children: number[];
  settlementName: string;
  job: string;
  genes: Genes;
  story: Memory[];
}
