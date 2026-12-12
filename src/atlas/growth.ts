/**
 * Growth the map lets you see: land just cleared for farming glows until it has settled in, a new
 * town arrives with a flourish, and one that has become a greater kind of place says so once.
 * Only years that were watched going by count. A jump to another year starts afresh, with nothing new.
 */
import { CELLS } from '../shared/grid.ts';
import type { CityInfo } from '../shared/world.ts';

/**
 * Early fields cover a few hundredths of a square, which no eye would see. From afar the map shows
 * the share farmed raised to this power, times this, so that the first fields already tell.
 */
export const FIELD_POWER = 0.38;
export const FIELD_GAIN = 1.18;

const TONE = Float32Array.from({ length: 256 }, (_, byte) => Math.min(1, FIELD_GAIN * (byte / 255) ** FIELD_POWER));

/** How strongly a square farmed this much (a byte) shows as fields from afar, 0 to 1. */
export const fieldTone = (byte: number): number => TONE[byte];

/** Seconds of watching in which new fields lose most of their glow. */
const SETTLE_SECONDS = 4.5;
/** How bright the glow is for how much the fields stand out from what was there. */
const GLOW = 5;
/** The slow change of old farmland does not glow. */
const SLOW = 0.03;

/** Remembers how the land looked a little while ago, so that what is new can glow. */
export class Fields {
  private readonly settled = new Float32Array(CELLS);
  private begun = false;

  /**
   * Writes each square's glow into the last of every four bytes of `out`. `seconds` is how long has
   * been watched since the last time, or null after a jump.
   */
  update(farmed: Uint8Array, land: ArrayLike<number>, out: Uint8Array, seconds: number | null): void {
    const settled = this.settled;
    const jump = seconds === null || !this.begun;
    this.begun = true;
    const keep = Math.exp(-Math.min(1, seconds ?? 0) / SETTLE_SECONDS);
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const now = TONE[farmed[c]];
      const ahead = now - settled[c];
      if (jump || ahead <= 0) {
        settled[c] = now;
        out[c * 4 + 3] = 0;
      } else {
        out[c * 4 + 3] = Math.max(0, Math.min(255, (ahead * GLOW - SLOW) * 255));
        settled[c] = now - ahead * keep;
      }
    }
  }
}

const RANK: Record<CityInfo['kind'], number> = { camp: 0, village: 1, town: 2, city: 3, metropolis: 4 };
/** At most so many new places and grown ones are marked at once, the largest first. */
const NEW_AT_ONCE = 24;
const GROWN_AT_ONCE = 5;
/** Seconds after which neither has anything left to show. */
export const FLOURISH_SECONDS = 3;

/** Remembers which towns there were, and the greatest kind of place each has been. */
export class Towns {
  private known = new Map<number, number>();
  /** When a town arrived or grew, by the seconds of the map's clock. */
  readonly born = new Map<number, number>();
  readonly grown = new Map<number, number>();
  /** Until when there is something to show. */
  until = -Infinity;

  update(cities: readonly CityInfo[], now: number, lived: boolean): void {
    for (const moments of [this.born, this.grown]) for (const [id, at] of moments) if (!lived || now - at > FLOURISH_SECONDS) moments.delete(id);
    if (!lived) {
      this.until = -Infinity;
      this.known = new Map(cities.map((c) => [c.id, RANK[c.kind]]));
      return;
    }
    const arrived: CityInfo[] = [];
    const risen: CityInfo[] = [];
    for (const city of cities) {
      const rank = RANK[city.kind];
      const before = this.known.get(city.id);
      if (before === undefined) arrived.push(city);
      // From a camp to a village is no news; a village that has become a town is.
      else if (rank > before && rank >= 2 && !city.ruined) risen.push(city);
      if (before === undefined || rank > before) this.known.set(city.id, rank);
    }
    const largest = (list: CityInfo[], most: number) => list.sort((a, b) => b.population - a.population).slice(0, Math.max(0, most));
    for (const city of largest(arrived, NEW_AT_ONCE - this.born.size)) this.born.set(city.id, now);
    for (const city of largest(risen, GROWN_AT_ONCE - this.grown.size)) this.grown.set(city.id, now);
    if (arrived.length || risen.length) this.until = now + FLOURISH_SECONDS;
  }
}

/**
 * How much smaller the dots are drawn over the whole world where there are a great many: thousands
 * of places add up to a tint of the land then, and not to a swarm that hides it.
 */
export const dotCrowding = (places: number): number => Math.min(1, (900 / Math.max(1, places)) ** 0.34);

/** The radius in screen pixels of the dot a settlement is from afar, where its symbol has no room. */
export function dotRadius(city: Pick<CityInfo, 'population' | 'ruined'>): number {
  if (city.ruined) return 0;
  return Math.min(1.9, Math.max(0.6, 0.6 + 0.3 * (Math.log10(Math.max(1, city.population)) - 2)));
}
