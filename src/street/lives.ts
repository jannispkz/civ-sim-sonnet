import { type Earth, Flag } from '../shared/earth.ts';
import { AROUND, cellIndex, cellX, cellY } from '../shared/grid.ts';
import { familyName, personName } from '../shared/names.ts';
import { hashString, mix, Rng, roll } from '../shared/rng.ts';
import { CHILDBEARING_LAST, EARLY_DEATH_SOONEST, EARLY_DEATH_WITHIN, EXTRA_CHILDREN, FATES, LONG_LIFE_CAP, LONG_LIFE_JITTER, LONG_LIFE_YEARS } from '../shared/acts.ts';
import type { Act, ActRecord, CultureInfo, FateMark, Notable, PlaceContext } from '../shared/world.ts';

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
  /** What the user has laid on this life, in the order they did it. Only the fates that took hold. */
  fates?: FateMark[];
}

/** What the user's fates do to the children of one household, worked out from both parents' lives. */
interface Household {
  /** Each group of `EXTRA_CHILDREN` extra children: born from `from`, and only while the blessing lasts. */
  extras: { from: number; until: number }[];
  /** Spans in which no child is born (a curse of no children, until it is lifted). */
  gaps: { from: number; until: number }[];
  /** A parent whose death the user moved: no child is born after it. */
  end: number;
}
/** A fate as the street works with it: the mark, and its place among all the acts of the world. */
interface Laid extends FateMark {
  order: number;
}
/** The numbers of a life, without its name: all that fates change. */
interface Numbers {
  key: number;
  born: number;
  /** As it would have been without the user. */
  natural: number;
  death: number;
  marriage: number;
  /** The fates that took hold, each with the year it stops (a later one of its side replaces it). */
  held: (Laid & { until: number })[];
}

export type Relation = 'Mother' | 'Father' | 'Partner' | 'Daughter' | 'Son' | 'Sister' | 'Brother';
export interface Relative {
  relation: Relation;
  person: Life;
}
export const lifeId = (i: Identity) => [i.origin, i.line, i.generation, i.member].join('.');
/** Whom a fate is laid on, as the street knows them: a notable by the engine's number, anyone else by identity. */
export const fatedId = (act: Extract<Act, { kind: 'fate' }>) => (act.notable !== undefined ? 'notable.' + act.notable : lifeId(act.person));
export const lifeKey = (seed: number, i: Identity) => mix(seed, i.origin, i.line, mix(i.generation, i.member));
export const isFemale = (member: number, key: number) => member === 1 || (member > 1 && (key & 1) === 0);
export const ageAt = (p: Life, year: number) => Math.max(0, Math.floor(Math.min(p.death ?? Infinity, year) - p.born));
export const deadAt = (p: Life, year: number) => p.death !== null && p.death <= year;
export const livesAt = (p: Life, year: number) => p.notable?.cell ?? (Math.min(year, p.death ?? Infinity) >= p.marriage ? p.adultCell : p.birthCell);

/** A reversible pairing lets a child find both parents without keeping a world-sized family tree. */
export class Families {
  readonly seed: number;
  private districts = new Map<number, number[]>();
  /** The fates the user has laid on people, by life id ('notable.7' for a notable), in order. */
  private fated = new Map<string, Laid[]>();
  /** Households one of whose parents was given a fate, and what that does to their children, once worked out. */
  private households = new Map<string, Household | null>();
  /** Which acts the tables above were made from. */
  signature = '';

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

  /**
   * Takes the acts of the world (`snapshot.acts`). Everything made after this is the life of the
   * identity under those acts, so the same identity and the same acts are always the same life,
   * and the same identity without the act is the original life. Gives back whether anything changed.
   */
  use(acts: readonly ActRecord[] | undefined): boolean {
    const list = (acts ?? []).flatMap((r, order) => (r.act.kind === 'fate' ? [{ act: r.act, year: r.year, order }] : []));
    const signature = list.map(({ act, year, order }) => order + ':' + year + ':' + act.fate + ':' + fatedId(act)).join(',');
    if (signature === this.signature) return false;
    this.signature = signature;
    this.fated.clear();
    this.households.clear();
    for (const { act, year, order } of list) {
      const id = fatedId(act);
      const laid = { fate: act.fate, year, order };
      const marks = this.fated.get(id);
      if (marks) marks.push(laid);
      else this.fated.set(id, [laid]);
      // Whatever moves a parent's death or their children is worked out for the household when it is asked about.
      if (act.notable === undefined && act.person.member < 2) {
        this.households.set(this.householdKey(act.person.origin, this.household(act.person), act.person.generation + 1), null);
      }
    }
    return true;
  }

  /** Whether any fate touches this identity or the children of its household. */
  touches(i: Identity): boolean {
    return this.fated.has(lifeId(i)) || this.households.has(this.householdKey(i.origin, i.line, i.generation));
  }

  /** The fates that took hold of a notable's life, by the engine's number, for their story. */
  notableMarks(id: number, born: number, death: number): FateMark[] {
    return (this.fated.get('notable.' + id) ?? []).filter((m) => m.year >= born && m.year < death).map(({ fate, year }) => ({ fate, year }));
  }

  private householdKey(origin: number, line: number, generation: number) {
    return origin + '.' + line + '.' + generation;
  }
  /** How many children a household has when nobody has touched it. */
  private natural(i: Identity) {
    return 2 + mix(this.seed, i.origin, i.line, i.generation) % (2 + ((i.line >>> 8) % 4));
  }
  /** The household a child belongs to as the user's fates left it, or undefined if no fate touches it. */
  private fatedHousehold(i: Identity): Household | undefined {
    const key = this.householdKey(i.origin, i.line, i.generation);
    if (!this.households.has(key)) return undefined;
    const known = this.households.get(key);
    if (known) return known;
    const h: Household = { extras: [], gaps: [], end: Infinity };
    const dad = { origin: i.origin, line: i.line, generation: i.generation - 1, member: 0 };
    const mom = { ...dad, line: this.other(dad), member: 1 };
    const blessings: { from: number; until: number; order: number }[] = [];
    for (const parent of [dad, mom]) {
      const life = this.numbers(parent);
      if (!life.held.length) continue;
      if (life.death !== life.natural) h.end = Math.min(h.end, life.death);
      for (const m of life.held) {
        // Children are not born before the household has begun, nor to a parent past bearing them.
        if (m.fate === 'many-children' && m.year - life.born <= CHILDBEARING_LAST) blessings.push({ from: Math.max(m.year, life.marriage), until: m.until, order: m.order });
        else if (m.fate === 'no-children') h.gaps.push({ from: m.year, until: m.until });
      }
    }
    // In the order the user gave them, so that a later act never changes a child already given.
    blessings.sort((a, b) => a.order - b.order);
    h.extras = blessings.map(({ from, until }) => ({ from, until }));
    this.households.set(key, h);
    return h;
  }
  /** Whether a child of a household is born at all, under the user's fates. */
  private born(h: Household, i: Identity, born: number): boolean {
    if (born >= h.end || h.gaps.some((g) => born >= g.from && born < g.until)) return false;
    const extra = i.member - this.natural(i);
    return extra < 0 || born < h.extras[Math.floor(extra / EXTRA_CHILDREN)].until;
  }
  /** Whether this identity is a person of this world (a child the acts kept from being born, or never gave, is not). */
  exists(p: Life): boolean {
    return p.notable !== undefined || (p.member < this.members(p) && this.present(p));
  }
  /** Whether a person is part of this world: a child the user kept from being born is not. */
  present(p: Life): boolean {
    if (p.notable) return true;
    const h = this.fatedHousehold(p);
    return !h || this.born(h, p, p.born);
  }

  generation(origin: number, line: number, year: number) {
    return Math.floor((year - this.phase(origin, line)) / 28);
  }

  /** When someone is born and dies, under the user's fates. Needs no culture, so the households can ask it. */
  private numbers(i: Identity): Numbers {
    const { origin, generation, line, member } = i;
    const key = lifeKey(this.seed, i);
    const start = generation * 28 + this.phase(origin, line);
    let born = start + (member > 1 ? 1 + member * 1.25 : 0) + roll(key, start, 1) * 3;
    const extra = member - this.natural(i);
    const h = extra >= 0 ? this.fatedHousehold(i) : undefined;
    const given = h?.extras[Math.floor(extra / EXTRA_CHILDREN)];
    // Children the user gave the household are born in the years after, never before.
    if (given) born = given.from + 0.75 + (extra % EXTRA_CHILDREN) * 1.5 + roll(key, start, 1) * 0.6;
    const marriage = start + 19 + roll(this.seed, generation, this.household(i), origin) * 4;
    // The two connecting branches represent families with surviving offspring. Side branches
    // include infant deaths and people who never start a household.
    const stratum = (line >>> 8) % 4;
    let age = member < 2 ? Math.ceil(start + 41 - born) : 0;
    for (; age < 110; age++) {
      const hazard = age < 5 ? (0.008 + stratum * 0.089) / (age + 1) : 0.001 + stratum * 0.0015 + Math.exp((age - (91 - stratum * 7)) / 9) * 0.16;
      if (roll(key, Math.floor(born) + age, 2) < hazard) break;
    }
    const natural = born + age + roll(key, Math.floor(born) + age, 3);
    return { key, born, natural, marriage, ...this.fate(key, born, natural, this.fated.get(lifeId(i)) ?? []) };
  }

  /**
   * What the user's fates do to a life, taken in the order they were laid. A fate laid on someone
   * not yet born or already dead takes no hold. What was lived before a fate stays; only what
   * follows changes. A later blessing lifts the earlier one, and a later curse the earlier curse.
   */
  private fate(key: number, born: number, natural: number, marks: readonly Laid[]) {
    let base = natural;
    let bonus = 0;
    let early = Infinity;
    const death = () => Math.min(base + bonus, early);
    const held: Numbers['held'] = [];
    const current: { bless?: Numbers['held'][number]; curse?: Numbers['held'][number] } = {};
    for (const m of marks) {
      if (m.year < born || m.year >= death()) continue;
      const dice = roll(key, Math.round(m.year * 16), 41 + m.order);
      const side = FATES[m.fate].side;
      const lifted = current[side];
      if (lifted) {
        lifted.until = m.year;
        if (lifted.fate === 'long-life') {
          bonus = 0;
          // Past the years they were first given, a life whose blessing is taken away soon ends.
          if (base <= m.year) base = m.year + EARLY_DEATH_SOONEST + roll(key, Math.round(m.year * 16), 40) * EARLY_DEATH_WITHIN;
        } else if (lifted.fate === 'early-death') early = Infinity;
      }
      if (m.fate === 'long-life') bonus = Math.max(0, Math.min(LONG_LIFE_YEARS + (dice - 0.5) * 2 * LONG_LIFE_JITTER, born + LONG_LIFE_CAP - base));
      else if (m.fate === 'early-death') early = m.year + EARLY_DEATH_SOONEST + dice * EARLY_DEATH_WITHIN;
      const one = { ...m, until: Infinity };
      current[side] = one;
      held.push(one);
    }
    return { death: death(), held };
  }

  make(i: Identity, culture: CultureInfo): Life {
    const { origin, generation, line, member } = i;
    const { key, born, death, marriage, held } = this.numbers(i);
    const female = isFemale(member, key);
    const name = personName(new Rng(mix(key, 4)), culture, female) + ' ' +
      familyName(new Rng(mix(this.seed, origin, line, culture.id)), culture);
    const birthCell = this.district(origin, generation - 1, line);
    const adultCell = member < 2 ? this.district(origin, generation, this.household(i)) : birthCell;
    const life: Life = { origin, line, generation, member, key, id: lifeId(i), name, female, born, death, marriage, birthCell, adultCell };
    if (held.length) life.fates = held.map(({ fate, year }) => ({ fate, year }));
    return life;
  }

  notable(n: Notable, c: CultureInfo): Life {
    let line = 0x40000000 + (n.id % 65536) * 8192;
    const target = ((Math.floor(n.born) % 28) + 28) % 28;
    for (let i = 0; i < 256 && this.phase(n.cell, line) !== target; i++) line += 16;
    const p = this.make({ origin: n.cell, generation: this.generation(n.cell, line, n.born), line, member: Number(n.female) }, c);
    const life: Life = {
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
    // Their death is the engine's, and what it says goes; the marks are for their story.
    const marks = this.notableMarks(n.id, n.born, n.died === -1 ? Infinity : n.died);
    if (marks.length) life.fates = marks;
    else delete life.fates;
    return life;
  }

  members(i: Identity) {
    return this.natural(i) + EXTRA_CHILDREN * (this.fatedHousehold(i)?.extras.length ?? 0);
  }

  kin(p: Life, culture: CultureInfo, year: number): Relative[] {
    const result: Relative[] = [];
    const add = (i: Identity, relation: Relation | 'Child' | 'Sibling') => {
      const person = this.make(i, culture);
      if (this.present(person) && person.born <= year && (relation !== 'Child' || p.death === null || person.born < p.death)) {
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

  /** Whether a person's father is part of this world: nobody descends from a child the user kept from being born. */
  private fathered(p: Life, culture: CultureInfo): boolean {
    if (!this.households.size) return true;
    return this.present(this.make({ origin: p.origin, line: p.line, generation: p.generation - 1, member: 0 }, culture));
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
          if (p.born <= place.year && !deadAt(p, place.year) && livesAt(p, place.year) === place.cell && this.present(p) && this.fathered(p, place.culture)) people.push(p);
        }
      }
    }
    return people.slice(0, count);
  }
}
