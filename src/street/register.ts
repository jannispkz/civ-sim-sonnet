import type { Earth } from '../shared/earth.ts';
import type { CreateRegister, FollowedPerson, Register } from '../shared/street.ts';
import { hashString, mix } from '../shared/rng.ts';
import { formatYear } from '../shared/time.ts';
import type { ActRecord, Battle, ChronicleEvent, CultureInfo, FateMark, HistoryClient, Notable, PlaceContext, WorldSnapshot } from '../shared/world.ts';
import { ageAt, deadAt, dwellings, Families, isFemale, type Life, lifeId, lifeKey, livesAt, serving, whereAt } from './lives.ts';
import { careerChange, occupation } from './work.ts';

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
  /** What killed them before their time. */
  struck?: Life['struck'] | null,
  served?: Life['served'] | null,
  led?: Life['led'],
  bouts?: Life['bouts'] | null,
  /** Kept since the record of sickness and hunger forgets. */
  moves?: Life['moves'],
];
/**
 * Version 1 had no fates. It is still read, as a register of lives nobody has touched; the
 * acts of the world then bring any that were touched into line (see `reconcile`).
 */
const VERSION = 2;
/** Raised when trades are added to the list. */
const TRADES = 2;
interface Save {
  version: 1 | 2;
  seed: string;
  year: number;
  following: string[];
  names: string[];
  people: Row[];
  cultures: CultureInfo[];
  /** For each followed life, what of it the user has already been told or was past when they followed. */
  told?: [id: string, moments: [key: string, year: number][]][];
  /** See `Life.trade`. A save without the list is from before trades were weighed by era. */
  trades?: [id: string, title: string, period: number][];
  /** Which list of trades the save was made with. A save without it is from a shorter one. */
  works?: number;
}
/** What was already reckoned from before a year, and what the record says from that year on. */
const remembered = <T>(kept: readonly T[] = [], fresh: readonly T[] = [], year: (one: T) => number, settled: number): T[] => [
  ...kept.filter((one) => year(one) < settled),
  ...fresh.filter((one) => year(one) >= settled),
];

export class StreetRegister implements Register {
  private people = new Map<string, Entry>();
  private aliases = new Map<string, string>();
  private districts = new Map<number, Set<Entry>>();
  private cultures = new Map<number, CultureInfo>();
  private marks = new Set<string>();
  private told = new Map<string, Map<string, number>>();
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
      const [origin, line, generation, member, name, born, death, birthCell, adultCell, marriage, culture, work, place, namedCell, notable, fates, struck, served, led, bouts, moves] of data.people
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
      if (struck) p.struck = struck;
      if (served) p.served = served;
      if (led) p.led = led;
      if (bouts) p.bouts = bouts;
      if (moves) p.moves = moves;
      const entry = { p, culture, work: data.names[work], place: data.names[place], namedCell };
      this.people.set(id, entry);
      this.index(entry);
    }
    for (const c of data.cultures) this.cultures.set(c.id, c);
    this.marks = new Set(data.following);
    this.told = new Map((data.told ?? []).map(([id, moments]) => [id, new Map(moments)]));
    // New trades change who would take up what, so the followed of an older save are held to theirs.
    const older = data.works === TRADES ? [] : this.tradesOf(data.year);
    for (const [id, title, period] of [...(data.trades ?? []), ...older]) {
      const p = this.people.get(id)?.p;
      if (p) p.trade = { title, period };
    }
  }
  /** The work the followed were last seen at, and when each took it up. */
  private tradesOf(year: number): NonNullable<Save['trades']> {
    return [...this.marks].flatMap((id) => {
      const entry = this.people.get(id);
      if (!entry?.work || entry.p.notable || (entry.p.served && entry.work === 'Soldier')) return [];
      const change = careerChange(entry.p);
      return [[id, entry.work, Math.min(year, entry.p.death ?? Infinity) >= change ? change : Math.floor(entry.p.born)]];
    });
  }
  get(id: string) {
    return this.people.get(this.aliases.get(id) ?? id)?.p;
  }
  lastWork(p: Life) {
    return this.people.get(p.id)?.work;
  }
  cultureOf(p: Life) {
    return this.cultures.get(this.people.get(p.id)?.culture ?? -1);
  }
  culture(p: Life, fallback: CultureInfo) {
    return this.cultureOf(p) ?? fallback;
  }
  followed(): FollowedPerson[] {
    return [...this.marks].map((id) => {
      const { p, work, place, namedCell } = this.people.get(id)!;
      const army = serving(p, this.year);
      const cell = whereAt(p, this.year);
      const fled = p.moves?.some((m) => m.cell === cell && m.year <= this.year);
      const where = cell === namedCell ? place : army ? 'with the army' : fled ? 'fled' : namedCell < 0 ? '' : 'moved away';
      // Being called up and coming home change what someone does without the user having seen them.
      const trade = army && army === p.served ? 'Soldier' : p.served && work === 'Soldier' ? '' : work;
      const note = deadAt(p, this.year)
        ? 'Died in ' + formatYear(p.death!)
        : [trade, ageAt(p, this.year), where].filter((v) => v !== '').join(', ');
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
    this.told.delete(id);
    if (this.marks.delete(id)) this.emit();
  }
  /** The lives of the people followed. */
  watched(): Life[] {
    return [...this.marks].map((id) => this.people.get(id)!.p);
  }
  /** Keeps someone met through their family, without following them, with the family's culture. */
  know(p: Life, culture: CultureInfo): Life {
    let entry = this.people.get(this.aliases.get(p.id) ?? p.id);
    if (!entry) {
      this.cultures.set(culture.id, culture);
      entry = { p, culture: culture.id, work: '', place: '', namedCell: -1 };
      this.people.set(p.id, entry);
      this.index(entry);
    }
    return entry.p;
  }
  /** Follows someone already known here. */
  follow(id: string) {
    const known = this.aliases.get(id) ?? id;
    if (!this.people.has(known) || this.marks.has(known)) return;
    this.marks.add(known);
    this.emit();
  }
  /**
   * Of the moments of a followed life, those the user has not heard of, which are then heard of. The
   * first time of asking, everything is what had happened before they were followed: none of it is news.
   */
  unheard<T extends { key: string; year: number }>(id: string, moments: readonly T[]): T[] {
    let heard = this.told.get(id);
    const first = !heard;
    if (!heard) this.told.set(id, (heard = new Map()));
    const fresh = moments.filter((m) => !heard.has(m.key));
    // A person lives in one place at a time: moving back is news again.
    if (fresh.some((m) => m.key.startsWith('g:'))) for (const key of [...heard.keys()]) if (key.startsWith('g:')) heard.delete(key);
    for (const m of fresh) heard.set(m.key, m.year);
    if (first || fresh.length) this.emit();
    return first ? [] : fresh;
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
      // The columns after the name of the place are only as many as the last one in use.
      const more = [p.notable ?? null, p.fates ?? [], p.struck ?? null, p.served ?? null, p.led, p.bouts ?? null, p.moves] as const;
      const used = [p.notable, p.fates, p.struck, p.served, p.led, p.bouts, p.moves].findLastIndex(Boolean);
      (row as unknown[]).push(...more.slice(0, used + 1));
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
        ...(this.told.size ? { told: Array.from(this.told, ([id, moments]) => [id, [...moments]]) as Save['told'] } : null),
        works: TRADES,
        trades: [...this.people].flatMap(([id, { p }]) => (p.trade ? [[id, p.trade.title, p.trade.period] as [string, string, number]] : [])),
      } satisfies Save,
    );
  }
  /**
   * Brings the lives of the people kept here into line with the world (see `Families.use` and `recall`),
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
        // The history forgets old battles; whoever was there stays having been there.
        const led = [...(p.led ?? []).filter((s) => s.from < families.recorded), ...families.led(p.notable.id)];
        if (JSON.stringify(led) !== JSON.stringify(p.led ?? [])) {
          if (led.length) p.led = led;
          else delete p.led;
          changed = true;
        }
        continue;
      }
      const culture = this.cultures.get(entry.culture);
      if (!culture) continue;
      // Longer ago than the record of sickness and hunger can be counted on, what is known of a life stands.
      const settled = families.settled;
      if (p.death !== null && p.death < settled) continue;
      // A child the acts of this world never gave the household, or kept from being born, has no place in it.
      if (!(p.born < settled) && !families.exists(p)) {
        this.people.delete(id);
        this.marks.delete(id);
        this.told.delete(id);
        for (const cell of dwellings(p)) this.districts.get(cell)?.delete(entry);
        changed = true;
        continue;
      }
      // The history forgets its battles after a lifetime and more; what they did stays done.
      const forgotten = (p.struck === 'war' || p.struck === 'battle') && p.death! < families.recorded;
      if (!forgotten && (p.fates || p.struck || p.served || p.bouts || families.violent || families.touches(p))) {
        const fresh = families.make(p, culture);
        const bouts = remembered(p.bouts, fresh.bouts, (b) => b.from, settled).filter((b) => b.from < (fresh.death ?? Infinity));
        if (fresh.death !== p.death || fresh.born !== p.born || fresh.struck !== p.struck || JSON.stringify(fresh.served) !== JSON.stringify(p.served) || JSON.stringify(fresh.fates ?? []) !== JSON.stringify(p.fates ?? []) || JSON.stringify(bouts) !== JSON.stringify(p.bouts ?? [])) {
          p.death = fresh.death;
          p.born = fresh.born;
          if (fresh.fates) p.fates = fresh.fates;
          else delete p.fates;
          if (fresh.struck) p.struck = fresh.struck;
          else delete p.struck;
          if (fresh.served) p.served = fresh.served;
          else delete p.served;
          if (bouts.length) p.bouts = bouts;
          else delete p.bouts;
          changed = true;
        }
      }
      // And where it was spent, which follows from the troubles the world has recorded.
      const where = families.whereabouts(p, p.born, p.death ?? Infinity);
      // A flight from sickness or hunger long ago may be gone from the record; where it took them is not.
      const old = p.born < settled;
      const moves = p.moves?.some((m) => m.outbreak !== undefined && m.year < settled)
        ? remembered(p.moves, where.moves, (m) => m.year, settled)
        : (where.moves ?? []);
      const birthCell = old ? p.birthCell : where.birthCell, adultCell = old ? p.adultCell : where.adultCell;
      if (birthCell !== p.birthCell || adultCell !== p.adultCell || JSON.stringify(moves) !== JSON.stringify(p.moves ?? [])) {
        for (const cell of dwellings(p)) this.districts.get(cell)?.delete(entry);
        p.birthCell = birthCell;
        p.adultCell = adultCell;
        if (moves.length) p.moves = moves;
        else delete p.moves;
        this.index(entry);
        changed = true;
      }
    }
    if (changed) this.emit();
  }
  private index(entry: Entry) {
    for (const cell of dwellings(entry.p)) {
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
    return Array.from(this.districts.get(cell) ?? [], (e) => e.p).filter((p) => p.born <= year && !deadAt(p, year) && livesAt(p, year) === cell && whereAt(p, year) === cell);
  }
  updateNotable(n: Notable) {
    const entry = this.people.get('notable.' + n.id);
    if (entry) {
      entry.p.notable = n;
      entry.p.death = n.fell ?? (n.died === -1 ? null : n.died);
      entry.p.adultCell = n.cell;
      if (n.served) entry.p.served = n.served;
      else delete entry.p.served;
      if (n.fell !== undefined) entry.p.struck = 'battle';
      else if (entry.p.struck === 'battle') delete entry.p.struck;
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
      if (!p || (p.death === (n.fell ?? (n.died === -1 ? null : n.died)) && p.notable?.cell === n.cell && p.served?.from === n.served?.from)) continue;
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
 * Brings the lives a register keeps into line with the world it belongs to, so that the list of
 * followed people shows what that world holds: a branch from before a fate or a war has the life as
 * it was, and one from after has it changed. Cheap when nothing has changed since the last time.
 */
export function alignRegister(register: Register, earth: Earth, acts: readonly ActRecord[] | undefined, events: readonly ChronicleEvent[] = [], battles: readonly Battle[] = [], world?: Pick<WorldSnapshot, 'year' | 'scourges'>) {
  if (!(register instanceof StreetRegister)) return;
  const families = new Families(register.seed, earth);
  families.use(acts);
  families.recall(events, acts, battles, world);
  register.reconcile(families);
}

/**
 * A register for a branch made at a year: what was told of the followed from that year on has not
 * happened there yet, and is news again when it does.
 */
export function branchRegister(saved: string, year: number): string {
  const data: Save = JSON.parse(saved);
  if (!data.told) return saved;
  data.told = data.told.map(([id, moments]) => [id, moments.filter(([, at]) => at < year)]);
  return JSON.stringify(data);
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
