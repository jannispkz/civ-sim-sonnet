/**
 * Plague and hunger as they come to the streets. The history writes down every province they kill in,
 * and the share of its people (`shared/scourge.ts`); here that record is looked up district by
 * district. Each life has one throw of the dice for each outbreak that reaches it (see `lives.ts`),
 * and some households leave a bad one (see `flight.ts`).
 */
import { cellLat, distanceKm } from '../shared/grid.ts';
import { type Scourge, scourgeAt, type Scourges, STRIDE } from '../shared/scourge.ts';

/** A time someone lay ill of a sickness: the one that killed them, if they died as it ends. */
export interface Bout {
  outbreak: number;
  /** What the sickness is called, kept here since the record forgets. */
  name: string;
  from: number;
  until: number;
}

/**
 * Years after which the streets no longer count on the record: it keeps about 120, and a sickness can
 * smoulder for 25 of them. What a known life has from longer ago stays as it was reckoned.
 */
export const SETTLED = 90;

/** The share dead from which a household thinks of leaving. */
const BAD: Record<Scourge['kind'], number> = { plague: 0.12, famine: 0.04 };
/** The share of households that do leave: more, the worse it is. */
export const leaving = (s: Scourge): number => (s.dead < BAD[s.kind] ? 0 : Math.min(0.5, s.dead * (s.kind === 'plague' ? 1.2 : 4)));

/**
 * How much likelier than most someone of an age is to die of it. Taken over the people of a town it
 * comes to about one, so that the dead are near the share on record.
 */
export const frailty = (age: number): number => (age < 1 ? 2.2 : age < 5 ? 1.7 : age < 15 ? 0.7 : age < 50 ? 0.7 : age < 65 ? 1.3 : 2.2);

/** Of those who live through a sickness, the share who catch it. */
export const caught = (s: Scourge): number => Math.min(0.5, s.dead * 2.5);

/** Degrees of latitude to a band of the index. */
const BAND = 2;
const KM_A_DEGREE = 111;
const bandOf = (lat: number) => Math.floor((lat + 90) / BAND);

/** The record, looked up by district. A world can hold twenty thousand strikes, so what is found is kept. */
export class Sickness {
  /** Where in the record the strikes that reach each band of latitude begin. */
  private bands: Map<number, number[]> | null = null;
  private readonly here = new Map<number, Scourge[]>();
  private readonly hard = new Map<number, Scourge[]>();

  constructor(readonly record?: Scourges) {}

  /** Whether anything is on record at all. */
  get any(): boolean {
    return !!this.record?.strikes.length;
  }

  /** Tells one record from another: it only gains strikes at its end and loses them from its start. */
  static mark(record: Scourges | undefined): string {
    const s = record?.strikes;
    if (!s?.length) return '';
    const end = s.length - STRIDE;
    return '%' + s.length + '.' + s[0] + '.' + s[1] + '.' + s[end] + '.' + s[end + 1] + '.' + s[end + 3] + '.' + s[end + 4];
  }

  /**
   * What has struck the people of a district, oldest first, one strike for each outbreak, so that
   * nobody is struck twice. Provinces are told apart by their middles, and anything within a
   * province's reach is struck with it. A sickness is still spreading while we look, so for it the
   * first province to reach the district counts, not the nearest: what has happened to someone is then
   * never changed by what happens next. A failed harvest comes everywhere at once, and the nearest
   * counts.
   */
  near(cell: number): Scourge[] {
    let found = this.here.get(cell);
    if (!found) {
      const record = this.record;
      const first = new Map<number, { i: number; km: number }>();
      if (record) {
        const s = record.strikes;
        const lat = cellLat(cell);
        for (const i of this.index().get(bandOf(lat)) ?? []) {
          const reach = s[i + 2];
          if (Math.abs(cellLat(s[i + 1]) - lat) * KM_A_DEGREE > reach) continue;
          const outbreak = s[i + 4];
          const had = first.get(outbreak);
          if (had && outbreak >= 0) continue;
          const km = s[i + 1] === cell ? 0 : distanceKm(cell, s[i + 1]);
          if (km <= reach && (!had || km < had.km)) first.set(outbreak, { i, km });
        }
      }
      found = Array.from(first.values(), ({ i }) => i).sort((a, b) => a - b).map((i) => scourgeAt(record!, i));
      this.here.set(cell, found);
    }
    return found;
  }

  /** Those of them bad enough to leave over. */
  bad(cell: number): Scourge[] {
    let found = this.hard.get(cell);
    if (!found) this.hard.set(cell, (found = this.near(cell).filter((s) => leaving(s) > 0)));
    return found;
  }

  /** Up to `most` places within `km` of a district's own reach that households have lately left. */
  fledFrom(cell: number, year: number, km: number, most: number): number[] {
    const found = new Set<number>();
    const s = this.record?.strikes ?? [];
    for (let i = s.length - STRIDE; i >= 0 && found.size < most && s[i] >= year - SETTLED; i -= STRIDE) {
      if (s[i] > year || s[i + 1] === cell || found.has(s[i + 1]) || distanceKm(s[i + 1], cell) > km) continue;
      if (leaving(scourgeAt(this.record!, i)) > 0) found.add(s[i + 1]);
    }
    return [...found];
  }

  private index(): Map<number, number[]> {
    if (this.bands) return this.bands;
    const bands = new Map<number, number[]>();
    const s = this.record!.strikes;
    for (let i = 0; i < s.length; i += STRIDE) {
      const lat = cellLat(s[i + 1]);
      const reach = s[i + 2] / KM_A_DEGREE;
      for (let band = bandOf(lat - reach); band <= bandOf(lat + reach); band++) {
        const list = bands.get(band);
        if (list) list.push(i);
        else bands.set(band, [i]);
      }
    }
    return (this.bands = bands);
  }
}
