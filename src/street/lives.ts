import { type Earth, Flag } from '../shared/earth.ts';
import { AROUND, cellIndex, cellX, cellY, distanceKm } from '../shared/grid.ts';
import { familyName, personName } from '../shared/names.ts';
import { hashString, mix, Rng, roll } from '../shared/rng.ts';
import { CHILDBEARING_LAST, EARLY_DEATH_SOONEST, EARLY_DEATH_WITHIN, EXTRA_CHILDREN, FATES, LONG_LIFE_CAP, LONG_LIFE_JITTER, LONG_LIFE_YEARS } from '../shared/acts.ts';
import { ASSAULT_KM, calledTo, fallsAt } from '../shared/war.ts';
import type { Scourge } from '../shared/scourge.ts';
import type { Act, ActRecord, Battle, ChronicleEvent, CultureInfo, FateMark, Notable, PlaceContext, WorldSnapshot } from '../shared/world.ts';
import { Exodus, type Move, RINGS, troublesOf } from './flight.ts';
import { CAUGHT, Muster, type Service } from './muster.ts';
import { type Bout, caught, frailty, SETTLED, Sickness } from './sickness.ts';
import { type Cause, type Strike, strikesOf } from './strikes.ts';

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
  /** The times they fled war, destruction, sickness or hunger (see `flight.ts`), oldest first. Absent if never. */
  moves?: Move[];
  /** What killed them before their time: the user, war, sickness or hunger. Absent if none did. */
  struck?: Cause;
  /** The times they lay ill of a plague on record, oldest first. Absent if never. */
  bouts?: Bout[];
  /** Their time under arms, if they were ever called up. */
  served?: Service;
  /** A ruler's times in the field. */
  led?: Service[];
  /** The work of someone followed in a world saved before trades were weighed by era, and since when (see `occupation`). */
  trade?: { title: string; period: number };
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
  struck?: Cause;
  served?: Service;
  bouts?: Bout[];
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
export function livesAt(p: Pick<Life, 'notable' | 'death' | 'member' | 'marriage' | 'adultCell' | 'birthCell' | 'moves'>, year: number): number {
  if (p.notable) return p.notable.cell;
  const until = Math.min(year, p.death ?? Infinity);
  // A marriage moves a person to the couple's home, whatever they had fled before it.
  const wed = p.member < 2 && until >= p.marriage;
  let cell = wed ? p.adultCell : p.birthCell;
  for (const m of p.moves ?? []) if (m.year <= until && (!wed || m.year >= p.marriage)) cell = m.cell;
  return cell;
}
/** The army someone is with at a date, if they are under arms or, a ruler, in the field. */
export function serving(p: Pick<Life, 'served' | 'led' | 'death'>, year: number): Service | null {
  if (p.death !== null && p.death <= year) return null;
  const on = (s: Service) => year >= s.from && year < s.until;
  return p.served && on(p.served) ? p.served : (p.led?.findLast(on) ?? null);
}
/** Where an army is to be found: before the place it fights for, or in the field where it was beaten back. */
export const postOf = (s: Service): number => (s.repelled && s.met !== undefined ? s.met : s.cell);
/** Where someone is: with their army while they serve, and at home otherwise. */
export function whereAt(p: Parameters<typeof livesAt>[0] & Pick<Life, 'served' | 'led'>, year: number): number {
  const army = serving(p, year);
  return army ? postOf(army) : livesAt(p, year);
}
/** Nearer than this there is no march to speak of. */
const MARCH_KM = 15;
/** The cells someone passes through to their war, or from it home again; null if it was fought at their door. */
export function roadOf(p: Parameters<typeof livesAt>[0], s: Service, home: boolean): number[] | null {
  const post = postOf(s);
  const house = livesAt(p, home ? s.until : s.from - 1e-3);
  const km = distanceKm(house, post);
  if (km < MARCH_KM) return null;
  // The attackers gather where their army sets out from, if that is not far out of their way.
  const gather = s.attacking && s.march !== undefined && s.march !== house && s.march !== post &&
    distanceKm(house, s.march) + distanceKm(s.march, post) < 1.5 * km;
  const way = gather ? [house, s.march!, post] : [house, post];
  return home ? way.reverse() : way;
}
/** Where a life has been spent: born, married and fled to. */
export const dwellings = (p: Pick<Life, 'birthCell' | 'adultCell' | 'moves'>) => [p.birthCell, p.adultCell, ...(p.moves ?? []).map((m) => m.cell)];

/** A reversible pairing lets a child find both parents without keeping a world-sized family tree. */
export class Families {
  readonly seed: number;
  private districts = new Map<number, number[]>();
  /** The fates the user has laid on people, by life id ('notable.7' for a notable), in order. */
  private fated = new Map<string, Laid[]>();
  /** Households one of whose parents was given a fate, and what that does to their children, once worked out. */
  private households = new Map<string, Household | null>();
  /** Which acts the tables above were made from. */
  private actsMark = '';
  /** The troubles the history has recorded, and each couple's flights from them once worked out. */
  private exodus: Exodus;
  private couples = new Map<string, Move[]>();
  private troubleMark = '';
  private recalled: { events: readonly ChronicleEvent[]; count: number; acts: number; fought: string; ailed: string } | null = null;
  /** Where sickness and hunger have killed (see `sickness.ts`), and the year the history has reached. */
  private sick = new Sickness();
  private now = -Infinity;
  /** The user's deadly acts, as the record has them. */
  strikes: readonly Strike[] = [];
  /** The history's battles. */
  private muster = new Muster();
  /** Lives already reckoned under this record: a family is asked about again and again. */
  private reckoned = new Map<string, Numbers>();

  constructor(seed: string, readonly earth: Earth) {
    this.seed = hashString(seed);
    this.exodus = new Exodus(earth, []);
  }

  /** What the lives made here follow from: it changes when the acts or the recorded troubles do. */
  get signature(): string {
    return this.actsMark + this.troubleMark;
  }

  /**
   * Takes the history's record (`history.events`, with `snapshot.acts` to read the user's own,
   * `snapshot.battles`, and the snapshot itself for its sickness, hunger and year), from which flight
   * and the deaths by war, plague, famine and the user's wrath follow.
   * Gives back whether any lives may have changed.
   */
  recall(events: readonly ChronicleEvent[], acts: readonly ActRecord[] | undefined, battles: readonly Battle[] = [], world?: Pick<WorldSnapshot, 'year' | 'scourges'>): boolean {
    this.now = world?.year ?? -Infinity;
    const ailed = Sickness.mark(world?.scourges);
    const last = this.recalled;
    const first = battles[0], latest = battles[battles.length - 1];
    const fought = latest ? '#' + battles.length + '.' + first.year + '.' + latest.year + '.' + latest.cell + '.' + latest.winner : '';
    if (last && last.events === events && last.count === events.length && last.acts === (acts?.length ?? 0) && last.fought === fought && last.ailed === ailed) return false;
    this.recalled = { events, count: events.length, acts: acts?.length ?? 0, fought, ailed };
    const troubles = troublesOf(events, acts);
    const strikes = strikesOf(this.earth, events, acts);
    const mark = troubles.map((t) => '|' + t.why + t.cell + '.' + t.km + '@' + t.year).join('') +
      strikes.map((s) => '!' + s.kind + s.order + '.' + s.cell + '@' + s.year).join('') + fought + ailed;
    if (mark === this.troubleMark) return false;
    this.troubleMark = mark;
    this.strikes = strikes;
    this.muster = new Muster(battles);
    this.sick = new Sickness(world?.scourges);
    this.reckoned.clear();
    for (const key of this.households.keys()) this.households.set(key, null);
    // Some flee when the armies come, whether or not the chronicle had room to say so.
    const armies = battles.filter((b) => !b.repelled).map((b) => ({ year: b.year, cell: b.cell, km: 0, why: 'war' as const }));
    this.exodus = new Exodus(this.earth, armies.length ? [...troubles, ...armies].sort((a, b) => a.year - b.year) : troubles, this.sick);
    this.couples.clear();
    return true;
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

  /** The year the couple of a household (named by the husband's line) set up home. */
  private wedding(origin: number, line: number, generation: number) {
    return generation * 28 + this.phase(origin, line) + 19 + roll(this.seed, generation, line, origin) * 4;
  }

  /** The flights of a couple and those at home with them, from their marriage on. */
  private couple(origin: number, line: number, generation: number): Move[] {
    const key = this.householdKey(origin, line, generation);
    let moves = this.couples.get(key);
    if (!moves) {
      const from = this.wedding(origin, line, generation);
      moves = this.exodus.flights(mix(this.seed, origin, line, mix(generation, 77)), this.district(origin, generation, line), from, from + 110);
      this.couples.set(key, moves);
    }
    return moves;
  }

  /**
   * Where a life is spent: born where the parents then live, with them until marrying, and then in
   * the couple's own home. A household flees together.
   */
  whereabouts(i: Identity, born: number, death: number): Pick<Life, 'birthCell' | 'adultCell' | 'moves'> {
    const { origin, generation, line, member } = i;
    const single = member >= 2;
    let birthCell = this.district(origin, generation - 1, line);
    const adult = single ? birthCell : this.district(origin, generation, this.household(i));
    if (!this.exodus.troubles.length && !this.sick.any) return { birthCell, adultCell: adult };
    const wed = single ? Infinity : this.wedding(origin, this.household(i), generation);
    const moves: Move[] = [];
    for (const m of this.couple(origin, line, generation - 1)) {
      if (m.year <= born) birthCell = m.cell;
      else if (m.year < death && m.year < wed) moves.push(m);
    }
    if (!single) for (const m of this.couple(origin, this.household(i), generation)) if (m.year < death) moves.push(m);
    return { birthCell, adultCell: single ? birthCell : adult, ...(moves.length ? { moves } : null) };
  }

  /**
   * Takes the acts of the world (`snapshot.acts`). Everything made after this is the life of the
   * identity under those acts, so the same identity and the same acts are always the same life,
   * and the same identity without the act is the original life. Gives back whether anything changed.
   */
  use(acts: readonly ActRecord[] | undefined): boolean {
    const list = (acts ?? []).flatMap((r, order) => (r.act.kind === 'fate' ? [{ act: r.act, year: r.year, order }] : []));
    const signature = list.map(({ act, year, order }) => order + ':' + year + ':' + act.fate + ':' + fatedId(act)).join(',');
    if (signature === this.actsMark) return false;
    this.actsMark = signature;
    this.fated.clear();
    this.households.clear();
    this.reckoned.clear();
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

  /** The year the record of battles reaches back to, or -Infinity without one. */
  get recorded(): number {
    return this.muster.battles[0]?.year ?? -Infinity;
  }
  /** The times a ruler was there in person (see `muster.ts`). */
  led(notable: number): Service[] {
    return this.muster.led(notable);
  }
  /** Whether anything on record can cut a life short. */
  get violent(): boolean {
    return this.strikes.length > 0 || this.muster.battles.length > 0 || this.sick.any;
  }
  /** What a known life has from before this year stays as it was, since the record may have let it go. */
  get settled(): number {
    return this.now - SETTLED;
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
    return (!h || this.born(h, p, p.born)) && !this.orphaned(p);
  }
  /** Whether something took a parent before their time, and before this child could be born. */
  private orphaned(i: Identity & { born: number }): boolean {
    if (!this.violent) return false;
    const dad = { origin: i.origin, line: i.line, generation: i.generation - 1, member: 0 };
    const mom = { ...dad, line: this.other(dad), member: 1 };
    return [dad, mom].some((parent) => {
      const { death, struck } = this.numbers(parent);
      // A child already on the way is born though the father is gone.
      return struck !== undefined && i.born >= death + (parent.member ? 0 : 0.75);
    });
  }

  generation(origin: number, line: number, year: number) {
    return Math.floor((year - this.phase(origin, line)) / 28);
  }

  /** When someone is born and dies, under the user's fates. Needs no culture, so the households can ask it. */
  private numbers(i: Identity): Numbers {
    const id = lifeId(i);
    let known = this.reckoned.get(id);
    if (!known) {
      if (this.reckoned.size > 40_000) this.reckoned.clear();
      this.reckoned.set(id, known = this.reckon(i));
    }
    return known;
  }

  private reckon(i: Identity): Numbers {
    const { origin, generation, line, member } = i;
    const key = lifeKey(this.seed, i);
    const start = generation * 28 + this.phase(origin, line);
    let born = start + (member > 1 ? 1 + member * 1.25 : 0) + roll(key, start, 1) * 3;
    const extra = member - this.natural(i);
    const h = extra >= 0 ? this.fatedHousehold(i) : undefined;
    const given = h?.extras[Math.floor(extra / EXTRA_CHILDREN)];
    // Children the user gave the household are born in the years after, never before.
    if (given) born = given.from + 0.75 + (extra % EXTRA_CHILDREN) * 1.5 + roll(key, start, 1) * 0.6;
    const marriage = this.wedding(origin, this.household(i), generation);
    // The two connecting branches represent families with surviving offspring. Side branches
    // include infant deaths and people who never start a household.
    const stratum = (line >>> 8) % 4;
    let age = member < 2 ? Math.ceil(start + 41 - born) : 0;
    for (; age < 110; age++) {
      const hazard = age < 5 ? (0.008 + stratum * 0.089) / (age + 1) : 0.001 + stratum * 0.0015 + Math.exp((age - (91 - stratum * 7)) / 9) * 0.16;
      if (roll(key, Math.floor(born) + age, 2) < hazard) break;
    }
    const natural = born + age + roll(key, Math.floor(born) + age, 3);
    const life = { key, born, natural, marriage, ...this.fate(key, born, natural, this.fated.get(lifeId(i)) ?? []) };
    if (!this.violent) return life;
    const spared = this.war(i, this.wrath(i, life));
    return this.sick.any ? this.pestilence(i, spared) : spared;
  }

  /** What the history's battles do to a life: caught in the fighting, or called up to it. */
  private war(i: Identity, life: Numbers): Numbers {
    const near = this.muster.near(i.origin);
    if (!near.length) return life;
    const male = !isFemale(i.member, life.key);
    const where = { member: i.member, marriage: life.marriage, death: life.death, ...this.whereabouts(i, life.born, life.death) };
    let served: Service | undefined;
    for (const b of near) {
      if (b.year <= life.born || b.year >= life.death || (served && b.year < served.until)) continue;
      // Where they were just before the armies came.
      const cell = livesAt(where, b.year - 1e-6);
      const km = cell === b.cell ? 0 : distanceKm(cell, b.cell);
      const stamp = Math.round(b.year * 16);
      // Of those the history killed, some fell as soldiers: see below.
      if (km <= ASSAULT_KM && roll(life.key, stamp, b.cell, 81) < b.dead * CAUGHT) {
        return { ...life, death: b.year, held: life.held.filter((m) => m.year < b.year), struck: 'war', served };
      }
      if (!male || served) continue;
      served = calledTo(life.key, life.born, cell, b);
      if (!served) continue;
      const fell = fallsAt(life.key, b, served);
      if (fell !== undefined && fell < life.death) return { ...life, death: fell, held: life.held.filter((m) => m.year < fell), struck: 'battle', served };
    }
    return served ? { ...life, served } : life;
  }

  /** A life cut short by the first of the user's strikes to take it, wherever they were then. */
  private wrath(i: Identity, life: Numbers): Numbers {
    for (const s of this.strikes) {
      if (s.year <= life.born || s.year >= life.death) continue;
      const where = this.whereabouts(i, life.born, s.year);
      const cell = livesAt({ member: i.member, marriage: life.marriage, death: s.year, ...where }, s.year);
      if (roll(life.key, Math.round(s.year * 16), 71 + s.order) >= s.share(cell)) continue;
      return { ...life, death: s.year, held: life.held.filter((m) => m.year < s.year), struck: s.kind };
    }
    return life;
  }

  /**
   * What plague and hunger do to a life. Each outbreak that reaches them where they live has one throw
   * of the dice, at about the share the history killed there, likelier for the very young and the old.
   * Death comes at some time while it lasts; of those a sickness spares, some catch it and come through.
   */
  private pestilence(i: Identity, life: Numbers): Numbers {
    const where = { member: i.member, marriage: life.marriage, death: life.death, ...this.whereabouts(i, life.born, life.death) };
    const met = new Map<number, Scourge>();
    for (const cell of new Set(dwellings(where))) {
      for (const s of this.sick.near(cell)) {
        if (s.year >= life.death || s.year + s.lasts <= life.born) continue;
        // Where they were just before it came, or where they were born into it.
        if (livesAt(where, Math.max(life.born, s.year - 1e-6)) !== cell) continue;
        const other = met.get(s.outbreak);
        if (!other || s.year < other.year) met.set(s.outbreak, s);
      }
    }
    if (!met.size) return life;
    let death = life.death;
    let killer: Scourge | undefined;
    const bouts: Bout[] = [];
    for (const s of [...met.values()].sort((a, b) => a.year - b.year || a.outbreak - b.outbreak)) {
      const plague = s.kind === 'plague';
      // Good health keeps a sickness off, though it fills no stomach.
      if (plague && life.held.some((m) => m.fate === 'good-health' && m.year <= s.year && s.year < m.until)) continue;
      // Those whose household got away from it have a better chance.
      const fled = where.moves?.some((m) => m.outbreak === s.outbreak);
      const odds = Math.min(0.95, s.dead * frailty(s.year - life.born) * (fled ? 0.5 : 1));
      const dice = roll(life.key, s.outbreak, 92);
      const when = s.year + roll(life.key, s.outbreak, 93) * s.lasts;
      if (when <= life.born || when >= life.death) continue;
      if (dice < odds) {
        if (when < death) {
          death = when;
          killer = s;
        }
      } else if (plague && dice < odds + (1 - odds) * caught(s)) {
        bouts.push({ outbreak: s.outbreak, name: s.name ?? 'the sickness', from: when, until: when + 0.04 + 0.12 * roll(life.key, s.outbreak, 94) });
      }
    }
    // Nothing follows death. One still ill when something else takes them never comes through it.
    const had = bouts.filter((b) => b.from < death).sort((a, b) => a.from - b.from);
    if (!killer) return had.length ? { ...life, bouts: had } : life;
    if (killer.kind === 'plague') {
      const from = Math.max(life.born, killer.year, death - 0.02 - 0.08 * roll(life.key, killer.outbreak, 94));
      had.push({ outbreak: killer.outbreak, name: killer.name ?? 'the sickness', from, until: death });
    }
    return {
      ...life,
      death,
      struck: killer.kind,
      held: life.held.filter((m) => m.year < death),
      served: life.served && life.served.from < death ? life.served : undefined,
      bouts: had.length ? had : undefined,
    };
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
    const { key, born, death, marriage, held, struck, served, bouts } = this.numbers(i);
    const female = isFemale(member, key);
    const name = personName(new Rng(mix(key, 4)), culture, female) + ' ' +
      familyName(new Rng(mix(this.seed, origin, line, culture.id)), culture);
    const life: Life = { origin, line, generation, member, key, id: lifeId(i), name, female, born, death, marriage, ...this.whereabouts(i, born, death) };
    if (held.length) life.fates = held.map(({ fate, year }) => ({ fate, year }));
    if (struck) life.struck = struck;
    if (served) life.served = served;
    if (bouts) life.bouts = bouts;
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
      death: n.fell ?? (n.died === -1 ? null : n.died),
      birthCell: n.cell,
      adultCell: n.cell,
      notable: n,
    };
    // Where a notable lives is the engine's too.
    delete life.moves;
    delete life.struck;
    delete life.served;
    delete life.bouts;
    const led = this.muster.led(n.id);
    if (led.length) life.led = led;
    // Whether they were called to a war, and whether they came home, is the engine's to say too.
    if (n.served) life.served = n.served;
    if (n.fell !== undefined) life.struck = 'battle';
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
      // Nobody marries the dead.
      if (relation === 'Partner' && deadAt(person, p.marriage)) return;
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

  /** Whom someone sets up home with at their marriage, or null if there is no one to marry. */
  partnerOf(p: Life, culture: CultureInfo): Life | null {
    if (p.member >= 2 || deadAt(p, p.marriage)) return null;
    const partner = this.make({ ...p, line: this.other(p), member: 1 - p.member }, culture);
    // Nobody marries the dead.
    return this.present(partner) && !deadAt(partner, p.marriage) ? partner : null;
  }

  homeKey(p: Life, year: number) {
    const married = p.member < 2 && Math.min(year, p.death ?? Infinity) >= p.marriage;
    return mix(this.seed, p.origin, married ? this.household(p) : p.line, p.generation - Number(!married));
  }

  /** Whether a person's father is part of this world: nobody descends from a child the user kept from being born. */
  private fathered(p: Life, culture: CultureInfo): boolean {
    if (!this.households.size && !this.violent) return true;
    return this.present(this.make({ origin: p.origin, line: p.line, generation: p.generation - 1, member: 0 }, culture));
  }

  /** The men of a district who went to one battle, on one side of it: those to be found in its ranks. */
  levy(home: PlaceContext, fought: number, cell: number, attacking: boolean, count = 600): Life[] {
    return this.residents({ ...home, year: fought - 1e-3, notables: [] }, count)
      .filter((p) => p.served?.from === fought && p.served.cell === cell && !!p.served.attacking === attacking);
  }

  residents(place: PlaceContext, count: number): Life[] {
    const people: Life[] = [];
    const origins = [
      place.cell,
      ...AROUND.map(([x, y]) => cellIndex(cellX(place.cell) + x, cellY(place.cell) + y))
        .filter((c) => c >= 0 && (this.earth.flags[c] & Flag.Land) !== 0),
    ];
    for (const n of place.notables) {
      if (n.born > place.year || (n.died !== -1 && n.died <= place.year)) continue;
      const them = this.notable(n, place.culture);
      if (whereAt(them, place.year) === place.cell) people.push(them);
    }
    const mortality = (80 - place.health.lifeExpectancy) / 17;
    const pressure = Math.max(0, Math.min(3, mortality * .6 + place.health.childMortality * 5 + (place.health.birthsPerWoman - 2) * .2));
    const lineAt = (origin: number, lane: number) => ((lane >>> 8) * 4 + Math.min(3, Math.floor(pressure + roll(this.seed, origin, lane, 7)))) * 256 + lane % 256;
    const arrived = this.arrivals(place, count, lineAt);
    const listed = new Set(arrived.map((p) => p.id));
    people.push(...arrived);
    for (let lane = 0; people.length < count; lane++) {
      const origin = origins[lane % 5 === 4 ? 1 + (lane % Math.max(1, origins.length - 1)) : 0] ?? place.cell;
      const line = lineAt(origin, lane);
      const newest = this.generation(origin, line, place.year);
      for (let generation = newest; generation >= newest - 4 && people.length < count; generation--) {
        const id = { origin, line, generation, member: 0 };
        // A growing population has more recent households than old ones.
        const generationsBack = newest - generation;
        const growth = Math.min(.33, Math.max(0, (place.health.birthsPerWoman - 2) * .08));
        if (roll(this.seed, origin, line, generation) < 1 - 1 / (1 + growth * generationsBack)) continue;
        for (let member = 0; member < this.members(id) && people.length < count; member++) {
          const p = this.make({ ...id, member }, place.culture);
          if (!listed.has(p.id) && p.born <= place.year && !deadAt(p, place.year) && livesAt(p, place.year) === place.cell && whereAt(p, place.year) === place.cell && this.present(p) && this.fathered(p, place.culture)) people.push(p);
        }
      }
    }
    return people.slice(0, count);
  }

  /**
   * Those who fled to a district from somewhere near. The usual round of households passes most of
   * them by, so the households of the places trouble came to are looked through for them.
   */
  private arrivals(place: PlaceContext, count: number, lineAt: (origin: number, lane: number) => number): Life[] {
    const { cell, year } = place;
    const struck = new Set<number>();
    for (let i = this.exodus.troubles.length - 1; i >= 0 && struck.size < 6; i--) {
      const t = this.exodus.troubles[i];
      if (t.year > year || t.year < year - 90 || t.cell === cell) continue;
      // A district is at most about 30 km across.
      if (distanceKm(t.cell, cell) <= t.km + RINGS * 30) struck.add(t.cell);
    }
    // And those a sickness or hunger sent away.
    for (const origin of this.sick.fledFrom(cell, year, RINGS * 30, 3)) struck.add(origin);
    const found: Life[] = [];
    const most = Math.ceil(count / 4);
    for (const origin of struck) {
      for (let lane = 0; lane < Math.min(count, 320) && found.length < most; lane++) {
        const line = lineAt(origin, lane);
        const newest = this.generation(origin, line, year);
        for (let generation = newest; generation >= newest - 3; generation--) {
          const id = { origin, line, generation, member: 0 };
          const parents = this.couple(origin, line, generation - 1);
          for (let member = 0; member < this.members(id) && found.length < most; member++) {
            const one = { ...id, member };
            // Nobody of a household that never fled got here that way, and that is quick to tell.
            if (!parents.length && (member > 1 || !this.couple(origin, this.household(one), generation).length)) continue;
            const { born, death } = this.numbers(one);
            if (born > year || death <= year) continue;
            const where = this.whereabouts(one, born, death);
            // Only those who got here by fleeing: the rest are met in the usual round.
            if (!where.moves && where.birthCell === this.district(origin, generation - 1, line)) continue;
            const p = this.make(one, place.culture);
            if (livesAt(p, year) === cell && this.present(p) && this.fathered(p, place.culture)) found.push(p);
          }
        }
      }
    }
    return found;
  }
}
