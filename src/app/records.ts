/**
 * The largest city there has ever been. The history keeps no such record, so it is read from the
 * worlds the page has been shown, and said as news when another city takes the title.
 */
import type { ChronicleEvent, CityInfo } from '../shared/world.ts';
import { count } from './format.ts';

/** Below this a place is no city, and its size no record. */
const LEAST = 20_000;
/** A city must pass the record by this much to take it, so that two alike do not trade it back and forth. */
const CLEARLY = 1.1;
/** The same city is news again when it has grown this many times over. */
const AGAIN = 4;

type Sized = Pick<CityInfo, 'id' | 'name' | 'cell' | 'population'>;

/** Local news is numbered below nought: it is not in the chronicle. */
let number = 0;

export class CityRecord {
  /** The most people any one city has held, and which it was. */
  private most = 0;
  private holder = 0;
  /** What was last said, or what was already so when the watching began. */
  private told = 0;
  private begun = false;

  /** Takes in cities of earlier years without making news of them. */
  recall(cities: readonly Sized[]): void {
    const top = largest(cities);
    if (!top || top.population <= this.most) return;
    this.most = top.population;
    this.holder = top.id;
    this.told = Math.max(this.told, top.population);
  }

  /** The news of a new record, if the world has one. */
  update(world: { year: number; cities: readonly Sized[] }): ChronicleEvent | null {
    if (!this.begun) {
      this.begun = true;
      this.recall(world.cities);
      return null;
    }
    const top = largest(world.cities);
    if (!top || top.population <= this.most) return null;
    const taken = top.id !== this.holder && top.population >= this.most * CLEARLY;
    const grown = top.id === this.holder && top.population >= this.told * AGAIN;
    // One that has only just passed the old record must grow on before it is said.
    if (top.id !== this.holder && !taken) return null;
    this.most = top.population;
    this.holder = top.id;
    if (top.population < LEAST || (!taken && !grown)) return null;
    this.told = top.population;
    return { id: --number, year: world.year, kind: 'city', importance: 2, cell: top.cell, text: `${top.name} is the largest city there has ever been: ${count(top.population)} people.` };
  }
}

const largest = (cities: readonly Sized[]): Sized | null => cities.reduce<Sized | null>((top, c) => (c.population > (top?.population ?? 0) ? c : top), null);
