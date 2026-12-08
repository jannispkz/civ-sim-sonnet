import type { Activity } from './activities.ts';
import { animalsDaily, populateAnimals, stepAnimals, wolfAttacks } from './animals.ts';
import { stepPerson } from './behavior.ts';
import { Chronicle } from './chronicle.ts';
import { DAYS_PER_YEAR, MINUTES_PER_DAY, MONTHS, START_DOY } from './constants.ts';
import { createWeather, environmentDaily, type Weather } from './environment.ts';
import { foundWorld } from './founding.ts';
import { healthDaily, type Outbreak } from './health.ts';
import { knowledgeDaily } from './knowledge.ts';
import { lifeDaily } from './life.ts';
import { enterMacro, enterMicro, macroStep } from './macro.ts';
import type { Culture } from './names.ts';
import { Pathfinder } from './path.ts';
import { Rng } from './rng.ts';
import { settlementDaily } from './settlement.ts';
import { societyDaily, type Raid } from './society.ts';
import { Stats } from './stats.ts';
import { eraOf, N_TECH } from './tech.ts';
import type { Animal, Building, DeadRecord, Household, Person, Religion, Settlement } from './types.ts';
import { foodTotal } from './goods.ts';
import { World } from './world.ts';

export interface SimOptions {
  seed: string;
  /** Number of people alive at the start. */
  population: number;
  /** Multiplier on how quickly ideas are discovered. */
  pace: number;
}

export interface Discovery {
  day: number;
  personId: number;
  personName: string;
  settlementName: string;
}

export interface Bubble {
  personId: number;
  text: string;
  /** Absolute minute at which it disappears. */
  until: number;
}

export interface Errand {
  act: Activity;
  label: string;
  x: number;
  y: number;
  minutes: number;
  target: number;
}

export type Season = 'Spring' | 'Summer' | 'Autumn' | 'Winter';

export class Sim {
  opts: SimOptions;
  rng: Rng;
  world: World;
  paths: Pathfinder;

  day = 0;
  minute = 5 * 60 + 30;
  mode: 'micro' | 'macro' = 'micro';
  nextId = 1;

  people = new Map<number, Person>();
  dead = new Map<number, DeadRecord>();
  households = new Map<number, Household>();
  settlements = new Map<number, Settlement>();
  buildings = new Map<number, Building>();
  animals: Animal[] = [];
  cultures: Culture[] = [];
  religions: Religion[] = [];
  chronicle = new Chronicle();
  stats = new Stats();
  weather: Weather;
  discoveries: (Discovery | null)[] = new Array(N_TECH).fill(null);
  /** Techniques known by at least one person or archive. */
  alive = new Uint8Array(N_TECH);
  outbreaks = new Map<number, Outbreak>();
  raids: Raid[] = [];

  /** Transient, not saved. */
  bubbles: Bubble[] = [];
  /** Journeys decided overnight, which people set out on after waking. Not saved. */
  errands = new Map<number, Errand>();
  /** Tiles whose appearance changed since the renderer last looked. */
  dirty = new Set<number>();

  constructor(opts: SimOptions, world?: World) {
    this.opts = opts;
    this.rng = new Rng(`${opts.seed}:sim`);
    this.world = world ?? World.generate(opts.seed);
    this.paths = new Pathfinder(this.world);
    this.weather = createWeather();
  }

  static create(opts: SimOptions): Sim {
    const sim = new Sim(opts);
    populateAnimals(sim);
    foundWorld(sim);
    knowledgeDaily(sim, 0);
    // Choose leaders and decide what work is needed before the first morning.
    for (const s of sim.settlements.values()) settlementDaily(sim, s, 0);
    return sim;
  }

  get population(): number {
    return this.people.size;
  }

  get doy(): number {
    return (START_DOY + this.day) % DAYS_PER_YEAR;
  }

  get year(): number {
    return Math.floor((START_DOY + this.day) / DAYS_PER_YEAR) + 1;
  }

  /** Absolute minutes since the start, for timers. */
  get now(): number {
    return this.day * MINUTES_PER_DAY + this.minute;
  }

  season(doy = this.doy): Season {
    if (doy >= 78 && doy < 171) return 'Spring';
    if (doy >= 171 && doy < 265) return 'Summer';
    if (doy >= 265 && doy < 354) return 'Autumn';
    return 'Winter';
  }

  /** True if the given day of year fell within the last `dt` days. */
  passed(doy: number, dt: number): boolean {
    const since = (this.doy - doy + DAYS_PER_YEAR) % DAYS_PER_YEAR;
    return since < Math.max(1, dt);
  }

  dateLabel(day = this.day): string {
    const total = START_DOY + day;
    const year = Math.floor(total / DAYS_PER_YEAR) + 1;
    let d = ((total % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR;
    let m = 0;
    while (d >= MONTHS[m].days) d -= MONTHS[m++].days;
    return `${d + 1} ${MONTHS[m].name}, Year ${year}`;
  }

  yearOf(day: number): number {
    return Math.floor((START_DOY + day) / DAYS_PER_YEAR) + 1;
  }

  /** Age in whole and fractional years. */
  age(p: { born: number }): number {
    return (this.day - p.born) / DAYS_PER_YEAR;
  }

  /** The age the world has reached. */
  era(): number {
    return eraOf(this.alive);
  }

  say(p: Person, text: string, minutes = 6): void {
    if (this.mode !== 'micro') return;
    const existing = this.bubbles.find((b) => b.personId === p.id);
    if (existing) {
      existing.text = text;
      existing.until = this.now + minutes;
    } else this.bubbles.push({ personId: p.id, text, until: this.now + minutes });
  }

  /** Advance exactly one simulated minute with full detail. */
  tick(): void {
    if (this.mode !== 'micro') enterMicro(this);
    this.minute++;
    if (this.minute >= MINUTES_PER_DAY) {
      this.minute = 0;
      this.day++;
      for (const p of this.people.values()) {
        p.prevTimeline = p.timeline;
        const last = p.timeline[p.timeline.length - 1];
        p.timeline = last ? [{ m: 0, act: last.act, label: last.label }] : [];
      }
      this.newDay(1);
    }
    for (const p of this.people.values()) {
      p.px = p.x;
      p.py = p.y;
      stepPerson(this, p);
    }
    stepAnimals(this);
    if (this.minute % 60 === 0) wolfAttacks(this);
    if (this.bubbles.length && this.minute % 2 === 0) {
      const now = this.now;
      this.bubbles = this.bubbles.filter((b) => b.until > now && this.people.has(b.personId));
    }
  }

  /** Advance whole days at coarse resolution, for fast forwarding through years. */
  advance(days: number): void {
    if (this.mode !== 'macro') enterMacro(this);
    const dt = Math.max(1, Math.round(days));
    this.day += dt;
    macroStep(this, dt);
    this.newDay(dt);
  }

  /** Leave fast forward and drop everyone back into a morning. */
  resume(): void {
    if (this.mode === 'macro') enterMicro(this);
  }

  private newDay(dt: number): void {
    environmentDaily(this, dt);
    animalsDaily(this, dt);
    for (const s of this.settlements.values()) settlementDaily(this, s, dt);
    lifeDaily(this, dt);
    healthDaily(this, dt);
    knowledgeDaily(this, dt);
    societyDaily(this, dt);
    this.sample();
  }

  private sample(): void {
    const st = this.stats;
    if (this.day - st.lastSample < st.every) return;
    const span = this.day - st.lastSample;
    st.lastSample = this.day;
    const n = this.population;
    let health = 0;
    let mood = 0;
    for (const p of this.people.values()) {
      health += p.health;
      mood += p.mood;
    }
    let food = 0;
    for (const s of this.settlements.values()) food += foodTotal(s.stores);
    let techs = 0;
    for (let i = 0; i < N_TECH; i++) techs += this.alive[i];
    const perThousand = n ? (1000 * DAYS_PER_YEAR) / (n * span) : 0;
    st.push({
      day: this.day,
      population: n,
      settlements: this.settlements.size,
      foodDays: n ? food / n : 0,
      techs,
      birthRate: st.births * perThousand,
      deathRate: st.deaths * perThousand,
      lifeExpectancy: st.lifeExpectancy(),
      health: n ? health / n : 0,
      mood: n ? mood / n : 0,
    });
    st.births = 0;
    st.deaths = 0;
  }

  person(id: number): Person | undefined {
    return this.people.get(id);
  }

  record(id: number): Person | DeadRecord | undefined {
    return this.people.get(id) ?? this.dead.get(id);
  }

  settlementOf(p: Person): Settlement | undefined {
    return this.settlements.get(p.settlementId);
  }
}
