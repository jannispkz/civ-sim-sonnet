import { type Earth, Flag } from '../shared/earth.ts';
import { AROUND, cellIndex, cellX, cellY } from '../shared/grid.ts';
import { familyName, personName } from '../shared/names.ts';
import { hashString, mix, Rng, roll } from '../shared/rng.ts';
import type { CultureInfo, Notable, PlaceContext } from '../shared/world.ts';

export interface Identity {
  origin: number;
  line: number;
  generation: number;
  /** A son, a daughter, or an additional child. */
  member: number;
}

export interface Life extends Identity {
  id: string;
  key: number;
  name: string;
  female: boolean;
  born: number;
  death: number | null;
  birthCell: number;
  adultCell: number;
  marriage: number;
  notable?: Notable;
}

export type Relation = 'Mother' | 'Father' | 'Partner' | 'Daughter' | 'Son' | 'Sister' | 'Brother';
export interface Relative {
  relation: Relation;
  person: Life;
}
export const lifeId = (i: Identity) => [i.origin, i.line, i.generation, i.member].join('.');
export const lifeKey = (seed: number, i: Identity) => mix(seed, i.origin, i.line, mix(i.generation, i.member));
export const isFemale = (member: number, key: number) => member === 1 || (member > 1 && (key & 1) === 0);
export const ageAt = (p: Life, year: number) => Math.max(0, Math.floor(Math.min(p.death ?? Infinity, year) - p.born));
export const deadAt = (p: Life, year: number) => p.death !== null && p.death <= year;
export const livesAt = (p: Life, year: number) => p.notable?.cell ?? (Math.min(year, p.death ?? Infinity) >= p.marriage ? p.adultCell : p.birthCell);

/** A reversible pairing lets a child find both parents without keeping a world-sized family tree. */
export class Families {
  readonly seed: number;
  private districts = new Map<number, number[]>();

  constructor(seed: string, readonly earth: Earth) {
    this.seed = hashString(seed);
  }

  private phase(origin: number, line: number) {
    return mix(this.seed, origin, line >>> 4) % 28;
  }
  private other(i: Identity) {
    return i.line ^ (1 + mix(this.seed, i.origin, i.generation, i.line >>> 4) % 15);
  }
  private household(i: Identity) {
    return i.member === 1 ? this.other(i) : i.line;
  }

  private district(origin: number, generation: number, line: number) {
    const key = mix(this.seed, origin, generation, line);
    if (key % 7 !== 0) return origin;
    let land = this.districts.get(origin);
    if (!land) {
      land = AROUND.map(([dx, dy]) => cellIndex(cellX(origin) + dx, cellY(origin) + dy))
        .filter((c) => c >= 0 && (this.earth.flags[c] & Flag.Land) !== 0);
      this.districts.set(origin, land);
    }
    return land[key % land.length] ?? origin;
  }

  generation(origin: number, line: number, year: number) {
    return Math.floor((year - this.phase(origin, line)) / 28);
  }

  make(i: Identity, culture: CultureInfo): Life {
    const { origin, generation, line, member } = i;
    const key = lifeKey(this.seed, i);
    const female = isFemale(member, key);
    const start = generation * 28 + this.phase(origin, line);
    const born = start + (member > 1 ? 1 + member * 1.25 : 0) + roll(key, start, 1) * 3;
    const marriage = start + 19 + roll(this.seed, generation, this.household(i), origin) * 4;
    // The two connecting branches represent families with surviving offspring. Side branches
    // include infant deaths and people who never start a household.
    const stratum = (line >>> 8) % 4;
    let age = member < 2 ? Math.ceil(start + 41 - born) : 0;
    for (; age < 110; age++) {
      const hazard = age < 5 ? (0.008 + stratum * 0.089) / (age + 1) : 0.001 + stratum * 0.0015 + Math.exp((age - (91 - stratum * 7)) / 9) * 0.16;
      if (roll(key, Math.floor(born) + age, 2) < hazard) break;
    }
    const death = born + age + roll(key, Math.floor(born) + age, 3);
    const name = personName(new Rng(mix(key, 4)), culture, female) + ' ' +
      familyName(new Rng(mix(this.seed, origin, line, culture.id)), culture);
    const birthCell = this.district(origin, generation - 1, line);
    const adultCell = member < 2 ? this.district(origin, generation, this.household(i)) : birthCell;
    return { origin, line, generation, member, key, id: lifeId(i), name, female, born, death, marriage, birthCell, adultCell };
  }

  notable(n: Notable, c: CultureInfo): Life {
    let line = 0x40000000 + (n.id % 65536) * 8192;
    const target = ((Math.floor(n.born) % 28) + 28) % 28;
    for (let i = 0; i < 256 && this.phase(n.cell, line) !== target; i++) line += 16;
    const p = this.make({ origin: n.cell, generation: this.generation(n.cell, line, n.born), line, member: Number(n.female) }, c);
    return {
      ...p,
      id: 'notable.' + n.id,
      key: mix(this.seed, n.id),
      name: n.name,
      female: n.female,
      born: n.born,
      death: n.died === -1 ? null : n.died,
      birthCell: n.cell,
      adultCell: n.cell,
      notable: n,
    };
  }

  members(i: Identity) {
    return 2 + mix(this.seed, i.origin, i.line, i.generation) % (2 + ((i.line >>> 8) % 4));
  }

  kin(p: Life, culture: CultureInfo, year: number): Relative[] {
    const result: Relative[] = [];
    const add = (i: Identity, relation: Relation | 'Child' | 'Sibling') => {
      const person = this.make(i, culture);
      if (person.born <= year && (relation !== 'Child' || p.death === null || person.born < p.death)) {
        result.push({
          person,
          relation: relation === 'Child'
            ? (person.female ? 'Daughter' : 'Son')
            : relation === 'Sibling'
            ? (person.female ? 'Sister' : 'Brother')
            : relation,
        });
      }
    };
    const dad = { origin: p.origin, line: p.line, generation: p.generation - 1, member: 0 };
    add(dad, 'Father');
    add({ ...dad, line: this.other(dad), member: 1 }, 'Mother');
    for (let m = 0; m < this.members(p); m++) if (m !== p.member) add({ ...p, member: m }, 'Sibling');
    if (p.member < 2 && Math.min(year, p.death ?? Infinity) >= p.marriage) {
      add({ ...p, line: this.other(p), member: 1 - p.member }, 'Partner');
      const child = { origin: p.origin, generation: p.generation + 1, line: this.household(p), member: 0 };
      for (let member = 0; member < this.members(child); member++) add({ ...child, member }, 'Child');
    }
    return result;
  }

  homeKey(p: Life, year: number) {
    const married = p.member < 2 && Math.min(year, p.death ?? Infinity) >= p.marriage;
    return mix(this.seed, p.origin, married ? this.household(p) : p.line, p.generation - Number(!married));
  }

  residents(place: PlaceContext, count: number): Life[] {
    const people: Life[] = [];
    const origins = [
      place.cell,
      ...AROUND.map(([x, y]) => cellIndex(cellX(place.cell) + x, cellY(place.cell) + y))
        .filter((c) => c >= 0 && (this.earth.flags[c] & Flag.Land) !== 0),
    ];
    for (const n of place.notables) if (n.born <= place.year && (n.died === -1 || n.died > place.year)) people.push(this.notable(n, place.culture));
    const mortality = (80 - place.health.lifeExpectancy) / 17;
    const pressure = Math.max(0, Math.min(3, mortality * .6 + place.health.childMortality * 5 + (place.health.birthsPerWoman - 2) * .2));
    for (let lane = 0; people.length < count; lane++) {
      const origin = origins[lane % 5 === 4 ? 1 + (lane % Math.max(1, origins.length - 1)) : 0] ?? place.cell;
      const stratum = Math.min(3, Math.floor(pressure + roll(this.seed, origin, lane, 7)));
      const line = ((lane >>> 8) * 4 + stratum) * 256 + lane % 256;
      const newest = this.generation(origin, line, place.year);
      for (let generation = newest; generation >= newest - 4 && people.length < count; generation--) {
        const id = { origin, line, generation, member: 0 };
        // A growing population has more recent households than old ones.
        const generationsBack = newest - generation;
        const growth = Math.min(.33, Math.max(0, (place.health.birthsPerWoman - 2) * .08));
        if (roll(this.seed, origin, line, generation) < 1 - 1 / (1 + growth * generationsBack)) continue;
        for (let member = 0; member < this.members(id) && people.length < count; member++) {
          const p = this.make({ ...id, member }, place.culture);
          if (p.born <= place.year && !deadAt(p, place.year) && livesAt(p, place.year) === place.cell) people.push(p);
        }
      }
    }
    return people.slice(0, count);
  }
}
