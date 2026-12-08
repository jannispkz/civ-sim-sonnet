import { N_ACTIVITIES } from './activities.ts';
import { DAYS_PER_YEAR } from './constants.ts';
import { N_GOODS } from './goods.ts';

export interface Sample {
  day: number;
  population: number;
  settlements: number;
  /** Rations stored per person. */
  foodDays: number;
  techs: number;
  /** Yearly rates per thousand people over the sample period. */
  birthRate: number;
  deathRate: number;
  lifeExpectancy: number;
  health: number;
  mood: number;
}

/** Lower edge of each age band of the life table. */
export const AGE_BANDS = [0, 1, 5, 15, 25, 35, 45, 55, 65, 75];
/** Typical forager death rates per year, used until a band has data of its own. */
const PRIOR_RATE = [0.24, 0.045, 0.012, 0.013, 0.015, 0.018, 0.026, 0.042, 0.08, 0.17];
const PRIOR_YEARS = 25;

function band(age: number): number {
  let i = AGE_BANDS.length - 1;
  while (i > 0 && age < AGE_BANDS[i]) i--;
  return i;
}

export class Stats {
  samples: Sample[] = [];
  births = 0;
  deaths = 0;
  totalBorn = 0;
  totalDied = 0;
  causes: Record<string, number> = {};
  /** Person-years lived and deaths per age band, fading with a half life of fifteen years. */
  exposure: number[] = new Array(AGE_BANDS.length).fill(0);
  bandDeaths: number[] = new Array(AGE_BANDS.length).fill(0);
  /** Hours spent on each kind of work, all time. */
  hours: number[] = new Array(N_ACTIVITIES).fill(0);
  /** Goods won from land, water and fields, all time. */
  harvest: number[] = new Array(N_GOODS).fill(0);
  lastSample = 0;
  /** Sample spacing in days; doubles when history grows long. */
  every = 30;

  noteDeath(cause: string, age: number): void {
    this.deaths++;
    this.totalDied++;
    this.causes[cause] = (this.causes[cause] ?? 0) + 1;
    this.bandDeaths[band(age)]++;
  }

  noteBirth(): void {
    this.births++;
    this.totalBorn++;
  }

  expose(age: number, days: number): void {
    this.exposure[band(age)] += days / DAYS_PER_YEAR;
  }

  fade(days: number): void {
    const keep = Math.pow(0.5, days / (15 * DAYS_PER_YEAR));
    for (let i = 0; i < AGE_BANDS.length; i++) {
      this.exposure[i] *= keep;
      this.bandDeaths[i] *= keep;
    }
  }

  /** Period life expectancy at birth, from a life table of recent deaths. */
  lifeExpectancy(): number {
    let alive = 1;
    let years = 0;
    for (let i = 0; i < AGE_BANDS.length; i++) {
      const rate = (this.bandDeaths[i] + PRIOR_RATE[i] * PRIOR_YEARS) / (this.exposure[i] + PRIOR_YEARS);
      if (i === AGE_BANDS.length - 1) return years + alive / rate;
      const width = AGE_BANDS[i + 1] - AGE_BANDS[i];
      const dying = 1 - Math.exp(-rate * width);
      years += width * alive * (1 - dying * (i === 0 ? 0.7 : 0.5));
      alive *= 1 - dying;
    }
    return years;
  }

  push(s: Sample): void {
    this.samples.push(s);
    if (this.samples.length > 600) {
      this.samples = this.samples.filter((_, i) => i % 2 === 1);
      this.every *= 2;
    }
  }
}
