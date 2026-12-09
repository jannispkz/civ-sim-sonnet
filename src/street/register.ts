import type { Earth } from '../shared/earth.ts';
import type { CreateRegister, FollowedPerson, Register } from '../shared/street.ts';
import { hashString, mix } from '../shared/rng.ts';
import { formatYear } from '../shared/time.ts';
import type { ActRecord, CultureInfo, FateMark, HistoryClient, Notable, PlaceContext } from '../shared/world.ts';
import { ageAt, deadAt, Families, isFemale, type Life, lifeId, lifeKey, livesAt } from './lives.ts';
import { occupation } from './work.ts';

interface Entry {
  p: Life;
  culture: number;
  work: string;
  place: string;
  namedCell: number;
}
type Row = [
  origin: number,
  line: number,
  generation: number,
  member: number,
  name: string,
  born: number,
  death: number | null,
  birthCell: number,
  adultCell: number,
  marriage: number,
  culture: number,
  work: number,
  place: number,
  namedCell: number,
  notable?: Notable | null,
  /** From version 2: what the user has laid on this life. */
  fates?: FateMark[],
];
/**
 * Version 1 had no fates. It is still read, as a register of lives nobody has touched; the
 * acts of the world then bring any that were touched into line (see `reconcile`).
 */
const VERSION = 2;
interface Save {
  version: 1 | 2;
  seed: string;
  year: number;
  following: string[];
  names: string[];
  people: Row[];
  cultures: CultureInfo[];
}
export class StreetRegister implements Register {
  private people = new Map<string, Entry>();
  private aliases = new Map<string, string>();
  private districts = new Map<number, Set<Entry>>();
  private cultures = new Map<number, CultureInfo>();
  private marks = new Set<string>();
  private listeners = new Set<() => void>();
  private year = -Infinity;
  /** The acts the lives here were last brought into line with, or null before the first time. */
  private sealed: string | null = null;

  constructor(readonly seed: string, saved?: string) {
    if (!saved) return;
    const data: Save = JSON.parse(saved);
    if ((data.version !== 1 && data.version !== 2) || data.seed !== seed) throw new Error('This register belongs to another world or save version.');
    this.year = data.year;
    const worldKey = hashString(seed);
    for (
      const [origin, line, generation, member, name, born, death, birthCell, adultCell, marriage, culture, work, place, namedCell, notable, fates] of data.people
    ) {
      const identity = { origin, line, generation, member };
      const key = notable ? mix(worldKey, notable.id) : lifeKey(worldKey, identity);
      const id = notable ? 'notable.' + notable.id : lifeId(identity);
      const p: Life = { ...identity, key, id, female: notable?.female ?? isFemale(member, key), name, born, death, birthCell, adultCell, marriage };
      if (notable) {
        p.notable = notable;
        this.aliases.set(lifeId(p), id);
      }
      if (fates?.length) p.fates = fates;
      const entry = { p, culture, work: data.names[work], place: data.names[place], namedCell };
      this.people.set(id, entry);
      this.index(entry);
    }
    for (const c of data.cultures) this.cultures.set(c.id, c);
    this.marks = new Set(data.following);
  }
  get(id: string) {
    return this.people.get(this.aliases.get(id) ?? id)?.p;
  }
  lastWork(p: Life) {
    return this.people.get(p.id)?.work;
  }
  culture(p: Life, fallback: CultureInfo) {
    return this.cultures.get(this.people.get(p.id)?.culture ?? -1) ?? fallback;
  }
  followed(): FollowedPerson[] {
    return [...this.marks].map((id) => {
      const { p, work, place, namedCell } = this.people.get(id)!;
      const cell = livesAt(p, this.year);
      const note = deadAt(p, this.year)
        ? 'Died in ' + formatYear(p.death!)
        : [work, ageAt(p, this.year), cell === namedCell ? place : 'moved away'].filter((v) => v !== '').join(', ');
      return { id, name: p.name, born: p.born, died: deadAt(p, this.year) ? p.death! : -1, cell, note };
    });
  }
  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }
  forget(id: string) {
    if (this.marks.delete(id)) this.emit();
  }
  serialize() {
    const names: string[] = [], indices = new Map<string, number>();
    const intern = (text: string) => {
      let id = indices.get(text);
      if (id === undefined) {
        id = names.length;
        names.push(text);
        indices.set(text, id);
      }
      return id;
    };
    const people: Row[] = [];
    for (const { p, culture, work, place, namedCell } of this.people.values()) {
      const row: Row = [
        p.origin,
        p.line,
        p.generation,
        p.member,
        p.name,
        p.born,
        p.death,
        p.birthCell,
        p.adultCell,
        p.marriage,
        culture,
        intern(work),
        intern(place),
        namedCell,
      ];
      if (p.notable || p.fates) row.push(p.notable ?? null);
      if (p.fates) row.push(p.fates);
      people.push(row);
    }
    return JSON.stringify(
      {
        version: VERSION,
        seed: this.seed,
        year: Number.isFinite(this.year) ? this.year : -9999,
        following: [...this.marks],
        names,
        people,
        cultures: [...this.cultures.values()],
      } satisfies Save,
    );
  }
  /**
   * Brings the lives of the people kept here into line with the acts of the world (see `Families.use`),
   * so that a followed person's death, children and story are what the acts say whatever the register
   * remembered: after the user has done something, after a world is loaded, or in a world that
   * branched from before an act. Does nothing again until the acts change.
   */
  reconcile(families: Families) {
    if (this.sealed === families.signature) return;
    this.sealed = families.signature;
    let changed = false;
    for (const [id, entry] of [...this.people]) {
      const p = entry.p;
      if (p.notable) {
        const marks = families.notableMarks(p.notable.id, p.born, p.death ?? Infinity);
        if (JSON.stringify(marks) !== JSON.stringify(p.fates ?? [])) {
          if (marks.length) p.fates = marks;
          else delete p.fates;
          changed = true;
        }
        continue;
      }
      const culture = this.cultures.get(entry.culture);
      if (!culture) continue;
      // A child the acts of this world never gave the household, or kept from being born, has no place in it.
      if (!families.exists(p)) {
        this.people.delete(id);
        this.marks.delete(id);
        for (const cell of [p.birthCell, p.adultCell]) this.districts.get(cell)?.delete(entry);
        changed = true;
        continue;
      }
      if (!p.fates && !families.touches(p)) continue;
      const fresh = families.make(p, culture);
      if (fresh.death !== p.death || fresh.born !== p.born || JSON.stringify(fresh.fates ?? []) !== JSON.stringify(p.fates ?? [])) {
        p.death = fresh.death;
        p.born = fresh.born;
        if (fresh.fates) p.fates = fresh.fates;
        else delete p.fates;
        changed = true;
      }
    }
    if (changed) this.emit();
  }
  private index(entry: Entry) {
    for (const cell of [entry.p.birthCell, entry.p.adultCell]) {
      let set = this.districts.get(cell);
      if (!set) {
        set = new Set();
        this.districts.set(cell, set);
      }
      set.add(entry);
    }
  }
  /** The map can also pass its current year here before displaying its list of followed people. */
  asOf(year: number) {
    if (this.year !== year) {
      this.year = year;
      this.emit();
    }
  }
  private keep(p: Life, c: CultureInfo, place: PlaceContext) {
    if (p.notable) this.aliases.set(lifeId(p), p.id);
    let entry = this.people.get(this.aliases.get(p.id) ?? p.id);
    if (!entry) {
      this.cultures.set(c.id, c);
      entry = { p, culture: c.id, work: '', place: '', namedCell: -1 };
      this.people.set(p.id, entry);
      this.index(entry);
    }
    if (livesAt(p, place.year) === place.cell && !deadAt(p, place.year)) {
      entry.work = occupation(entry.p, place).title;
      entry.place = place.settlement?.name ?? '';
      entry.namedCell = place.cell;
    }
    return entry.p;
  }
  remember(p: Life, families: Families, place: PlaceContext) {
    const c = this.culture(p, place.culture);
    this.keep(p, c, place);
    for (const k of families.kin(p, c, place.year)) {
      this.keep(k.person, c, place);
      if (k.relation === 'Mother' || k.relation === 'Father') {
        for (const g of families.kin(k.person, c, place.year)) if (g.relation === 'Mother' || g.relation === 'Father') this.keep(g.person, c, place);
      }
    }
    this.year = place.year;
    this.marks.add(this.get(p.id)?.id ?? p.id);
    this.emit();
  }
  locals(cell: number, year: number) {
    return Array.from(this.districts.get(cell) ?? [], (e) => e.p).filter((p) => p.born <= year && !deadAt(p, year) && livesAt(p, year) === cell);
  }
  updateNotable(n: Notable) {
    const entry = this.people.get('notable.' + n.id);
    if (entry) {
      entry.p.notable = n;
      entry.p.death = n.died === -1 ? null : n.died;
      entry.p.adultCell = n.cell;
      this.index(entry);
    }
  }
  /** The numbers by which the history knows the notables followed here. */
  followedNotables(): number[] {
    return [...this.marks].flatMap((id) => this.people.get(id)?.p.notable?.id ?? []);
  }
  /** Takes what the history says of notables now, and tells the listeners if anything of it is news. */
  hear(records: readonly Notable[]) {
    let news = false;
    for (const n of records) {
      const p = this.people.get('notable.' + n.id)?.p;
      if (!p || (p.death === (n.died === -1 ? null : n.died) && p.notable?.cell === n.cell)) continue;
      this.updateNotable(n);
      news = true;
    }
    if (news) this.emit();
  }
  observe(place: PlaceContext) {
    for (const n of place.notables) this.updateNotable(n);
    this.asOf(place.year);
  }
}
export const createRegister: CreateRegister = (seed, saved) => new StreetRegister(seed, saved);

/**
 * Brings the lives a register keeps into line with the acts of the world it belongs to, so that the
 * list of followed people shows what that world holds: a branch from before a fate has the life as
 * it was, and one from after has it changed. Cheap when nothing has changed since the last time.
 */
export function alignRegister(register: Register, earth: Earth, acts: readonly ActRecord[] | undefined) {
  if (!(register instanceof StreetRegister)) return;
  const families = new Families(register.seed, earth);
  families.use(acts);
  register.reconcile(families);
}

/** Updates the age and whereabouts shown in the map's followed list while history runs outside the street. */
export function dateRegister(register: Register, year: number) {
  if (register instanceof StreetRegister) register.asOf(year);
}

/**
 * A notable's death and moves are the engine's, and no street is open to hear of them, so the
 * followed list asks after each one it holds.
 */
export async function askAfterNotables(register: Register, history: HistoryClient) {
  if (!(register instanceof StreetRegister) || !history.notable) return;
  const records = await Promise.all(register.followedNotables().map((id) => history.notable!(id)));
  register.hear(records.filter((n) => n !== null));
}
