/**
 * Heads-ups about the people followed, as time passes: marriage, a child, sickness, flight and death. The
 * register remembers what has been heard, so nothing is said twice, and what was already past when
 * someone was first followed is never said at all. When years race by, what happened to one person
 * is told in one line, and only a few lines stand at once.
 */
import type { Why } from './flight.ts';
import { ageAt, deadAt, type Families, type Life, type Relative } from './lives.ts';
import type { StreetRegister } from './register.ts';
import { howDied } from './family.ts';

/** A child to carry on with. */
export interface Heir {
  id: string;
  name: string;
  age: number;
}

/** A line of news over the map. */
export interface Notice {
  id: number;
  year: number;
  text: string;
  until: number;
  /** Someone followed: choosing the line goes to them. */
  person?: string;
  /** They have died: their living children, the eldest first. */
  heirs?: Heir[];
  /** How many more of those followed have news than there is room to tell. */
  others?: number;
}

export type Moment = { key: string; year: number } & (
  | { kind: 'married'; who: string }
  | { kind: 'child'; who: string; girl: boolean }
  | { kind: 'fled'; why: Why; of: number; to: number; name?: string }
  | { kind: 'ill'; name: string; outbreak: number }
  | { kind: 'moved' }
  /** `how` says what took them, as in "in battle"; `outbreak` names the sickness that did. */
  | { kind: 'died'; age: number; how?: string; outbreak?: number }
  | { kind: 'called' }
  | { kind: 'home' }
  | { kind: 'led'; of: number }
);

/** How long a line stands, in milliseconds: longer when it asks something of the user. */
const LASTS = 15_000;
const OFFERS = 45_000;
/** The most followed people told of at once. */
const MOST = 3;

const isChild = (r: Relative) => r.relation === 'Son' || r.relation === 'Daughter';

/** What has happened in a life by a year that is worth telling of. */
export function momentsOf(p: Life, family: readonly Relative[], year: number): Moment[] {
  const moments: Moment[] = [];
  const partner = family.find((r) => r.relation === 'Partner')?.person;
  if (partner && p.marriage <= year && !deadAt(partner, p.marriage)) moments.push({ kind: 'married', key: 'm', year: p.marriage, who: partner.name });
  for (const { person } of family.filter(isChild)) {
    if (person.born <= year) moments.push({ kind: 'child', key: 'c:' + person.id, year: person.born, who: person.name, girl: person.female });
  }
  for (const m of p.moves ?? []) {
    if (m.year <= year) moments.push({ kind: 'fled', key: 'f:' + m.year + ':' + m.cell, year: m.year, why: m.why, of: m.of, to: m.cell, ...(m.name ? { name: m.name } : null) });
  }
  for (const b of p.bouts ?? []) {
    if (b.from <= year) moments.push({ kind: 'ill', key: 'i:' + b.outbreak, year: b.from, name: b.name, outbreak: b.outbreak });
  }
  if (p.served && p.served.from <= year) {
    moments.push({ kind: 'called', key: 'w', year: p.served.from });
    if (p.served.until <= year && !deadAt(p, p.served.until)) moments.push({ kind: 'home', key: 'h', year: p.served.until });
  }
  for (const s of p.led ?? []) {
    if (s.attacking && s.from <= year && !deadAt(p, s.from)) moments.push({ kind: 'led', key: 'l:' + s.from + ':' + s.cell, year: s.from, of: s.cell });
  }
  // Where someone history remembers lives is the history's to say.
  if (p.notable) moments.push({ kind: 'moved', key: 'g:' + p.notable.cell, year });
  if (deadAt(p, year)) {
    const fatal = p.struck === 'plague' ? p.bouts?.find((b) => b.until === p.death)?.outbreak : undefined;
    moments.push({ kind: 'died', key: 'd', year: p.death!, age: ageAt(p, year), ...(howDied(p) ? { how: howDied(p) } : null), ...(fatal === undefined ? null : { outbreak: fatal }) });
  }
  return moments.sort((a, b) => a.year - b.year);
}

/** The living children of a family, the eldest first: those a user can carry on with. */
export function heirsOf(family: readonly Relative[], year: number): Life[] {
  return family.filter((r) => isChild(r) && r.person.born <= year && !deadAt(r.person, year)).map((r) => r.person).sort((a, b) => a.born - b.born);
}

const listed = (words: readonly string[]) => (words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1));
const FLED: Record<Exclude<Why, 'plague' | 'famine'>, [string, string]> = {
  war: ['the war at', 'the war'],
  sack: ['the sacking of', 'a sacking'],
  ruin: ['the destruction of', 'the destruction'],
  flood: ['the flood at', 'the flood'],
};

/**
 * "fled the sacking of Ur for Eridu", with names where the places have them, and a sickness's own.
 * Without `to`, only what was fled.
 */
export function flightWords(why: Why, of = '', to?: string, name?: string): string {
  const from = why === 'plague'
    ? 'fled ' + (name ?? 'the sickness') + (of ? ' at ' + of : '')
    : why === 'famine'
    ? 'left the hunger' + (of ? ' at ' + of : '')
    : 'fled ' + (of ? FLED[why][0] + ' ' + of : FLED[why][1]);
  if (to === undefined) return from;
  if (to && to !== of) return from + ' for ' + to;
  return from + (why === 'famine' ? ' for' : ' into') + ' the country nearby';
}

/** One line for everything that has happened to someone. `town` names the town of a cell, or gives ''. */
export function tell(name: string, moments: readonly Moment[], town: (cell: number) => string): string {
  const children = moments.filter((m) => m.kind === 'child');
  const flight = moments.findLast((m) => m.kind === 'fled');
  const parts: string[] = [];
  let counted = false;
  for (const m of moments) {
    if (m.kind === 'married') parts.push('married ' + m.who);
    else if (m.kind === 'child') {
      if (counted) continue;
      counted = true;
      const names = children.map((c) => c.who.split(' ')[0]);
      parts.push(children.length > 1 ? `had ${children.length} children, ${listed(names)}` : `had a ${m.girl ? 'daughter' : 'son'} called ${names[0]}`);
    } else if (m.kind === 'fled') {
      if (m === flight) parts.push(flightWords(m.why, town(m.of), town(m.to), m.name));
    } else if (m.kind === 'ill') {
      // What they died of says that they had it.
      if (!moments.some((d) => d.kind === 'died' && d.outbreak === m.outbreak)) parts.push('fell ill with ' + m.name);
    } else if (m.kind === 'moved') parts.push('moved away');
    else if (m.kind === 'called') parts.push('was called up to fight');
    else if (m.kind === 'home') parts.push('came home from the war');
    else if (m.kind === 'led') parts.push(town(m.of) ? 'led an army against ' + town(m.of) : 'led an army to war');
    else {
      const how = m.how ? ' ' + m.how : '';
      const alone = moments.every((other) => other.kind === 'died' || (other.kind === 'ill' && other.outbreak === m.outbreak));
      parts.push(alone ? `has died${how}, aged ${m.age}` : `died${how} aged ${m.age}`);
    }
  }
  return `${name} ${listed(parts)}.`;
}

export class Tidings {
  /** What each line still standing tells of, so that more can be added to it. */
  private readonly standing = new Map<string, Moment[]>();
  private asked = -Infinity;
  private seen = '';
  private serial = 0;

  constructor(private readonly town: (cell: number) => string) {}

  /**
   * Looks for news of the followed, and of whoever is on screen, as of a year. Gives back the lines
   * to show: the same list if there is nothing new.
   */
  hear(notices: Notice[], register: StreetRegister, families: Families, year: number, ms: number, shown?: Life): Notice[] {
    const lives = register.watched();
    if (shown && !lives.some((p) => p.id === shown.id)) lives.push(shown);
    const who = lives.map((p) => p.id).join(',');
    // Twice a second is often enough, but a newly followed life is noted at once.
    if (ms - this.asked < 500 && who === this.seen) return notices;
    this.asked = ms;
    this.seen = who;
    register.reconcile(families);
    const fresh: Notice[] = [];
    for (const p of lives) {
      const culture = register.cultureOf(p);
      if (!culture) continue;
      const family = families.kin(p, culture, year);
      const news = register.unheard(p.id, momentsOf(p, family, year));
      if (!news.length) continue;
      const earlier = notices.some((n) => n.person === p.id) ? (this.standing.get(p.id) ?? []) : [];
      const moments = [...earlier, ...news].sort((a, b) => a.year - b.year);
      this.standing.set(p.id, moments);
      const died = moments.some((m) => m.kind === 'died');
      const heirs = died ? heirsOf(family, year).map((child) => register.know(child, culture)) : [];
      let text = tell(p.name, moments, this.town);
      if (died && !heirs.length) text += ' No child of theirs is living.';
      fresh.push({
        id: --this.serial,
        year: moments.at(-1)!.year,
        text,
        until: ms + (heirs.length ? OFFERS : LASTS),
        person: p.id,
        ...(heirs.length ? { heirs: heirs.map((c) => ({ id: c.id, name: c.name, age: ageAt(c, year) })) } : null),
      });
    }
    if (!fresh.length) return notices;
    const again = new Set(fresh.map((n) => n.person));
    const people = [...notices.filter((n) => n.person && !again.has(n.person)), ...fresh];
    // A death that offers a child to carry on with is the last to be crowded out.
    const kept = new Set([...people].sort((a, b) => Number(Boolean(b.heirs)) - Number(Boolean(a.heirs)) || a.id - b.id).slice(0, MOST));
    const before = notices.find((n) => n.others);
    const others = (before?.others ?? 0) + people.length - kept.size;
    const overflow: Notice[] = others
      ? [{ id: --this.serial, year, text: `${others} more of those you follow ${others === 1 ? 'has' : 'have'} news.`, until: ms + LASTS, others }]
      : [];
    return [...people.filter((n) => kept.has(n)), ...overflow, ...notices.filter((n) => !n.person && !n.others)];
  }
}
