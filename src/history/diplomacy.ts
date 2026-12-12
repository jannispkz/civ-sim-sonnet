/**
 * How states stand to one another. Nothing is drawn by lot out of thin air: two states warm or
 * cool to each other by what they have in common and what lies between them (a border, an enemy,
 * a neighbour both fear, marriages between their rulers, faith, speech, ways of government, old
 * wars and broken words), and out of that come alliances, tribute and rivalries. Between states
 * that hold the bomb a rivalry is a cold war.
 *
 * All of it is plain data in the world (`ties`, `marriages`, `grudges`), absent until there is
 * something to keep, and absent from worlds saved before there was any.
 */
import { Cause, type Government, type Tie, type TieKind } from '../shared/world.ts';
import { EdgeKind } from './geo.ts';
import { straitBetween, troubledStraits } from './straits.ts';
import { T } from './techs.ts';
import type { Polity, World } from './world.ts';

const SALT_RAPPORT = 90;
const SALT_TIE = 91;
const SALT_MARRY = 92;
const SALT_BOW = 93;

/** How many of the strongest states are the great powers of their day. */
const GREAT = 8;
/** At or above this two states may swear an alliance, and below the second one lapses. */
const WARM = 0.3;
const COOLED = 0.05;
/** At or below this they become rivals, and above the second the rivalry is over. */
const COLD = -0.45;
const THAWED = -0.1;
/** Years a broken word is remembered. */
const REMEMBERED = 80;

export const pairKey = (a: number, b: number): string => (a < b ? `${a}:${b}` : `${b}:${a}`);

/** The year something kept by pair fades. Years before the common era are below zero, so what was never written is not. */
const until = (book: Record<string, number> | undefined, key: string): number => book?.[key] ?? -Infinity;

const ELECTED: Government[] = ['republic', 'democracy', 'federation'];

/** A state that makes its own friends: it stands, and is not a colony. */
export const sovereign = (pol: Polity): boolean => !pol.ended && pol.government !== 'colony' && pol.government !== 'stewardship';

const between = (tie: Tie, a: number, b: number): boolean => (tie.a === a && tie.b === b) || (tie.a === b && tie.b === a);

export function tieBetween(w: World, a: number, b: number): Tie | undefined {
  return w.s.ties?.find((tie) => between(tie, a, b));
}

export const allied = (w: World, a: number, b: number): boolean => tieBetween(w, a, b)?.kind === 'alliance';

/** The states sworn to one, in the order the alliances were made. */
export function alliesOf(w: World, id: number): Polity[] {
  const out: Polity[] = [];
  for (const tie of w.s.ties ?? []) {
    if (tie.kind !== 'alliance' || (tie.a !== id && tie.b !== id)) continue;
    const other = w.s.polities[(tie.a === id ? tie.b : tie.a) - 1];
    if (!other.ended) out.push(other);
  }
  return out;
}

/** Whom a state pays tribute to, if anyone. */
export function protectorOf(w: World, id: number): Polity | undefined {
  const tie = w.s.ties?.find((t) => t.kind === 'tribute' && t.b === id);
  const lord = tie && w.s.polities[tie.a - 1];
  return lord && !lord.ended ? lord : undefined;
}

export function tributariesOf(w: World, id: number): Polity[] {
  return (w.s.ties ?? [])
    .filter((tie) => tie.kind === 'tribute' && tie.a === id)
    .map((tie) => w.s.polities[tie.b - 1])
    .filter((pol) => !pol.ended);
}

/** Everyone bound to stand by a state: its allies, whom it pays tribute to and who pays it. */
export function friendsOf(w: World, id: number): Polity[] {
  const out = alliesOf(w, id);
  const lord = protectorOf(w, id);
  if (lord) out.push(lord);
  out.push(...tributariesOf(w, id));
  return out.filter(sovereign);
}

export function untie(w: World, tie: Tie): void {
  const ties = w.s.ties;
  if (ties) w.s.ties = ties.filter((t) => t !== tie);
}

export function bind(w: World, kind: TieKind, a: number, b: number, why: number): Tie {
  const old = tieBetween(w, a, b);
  if (old) untie(w, old);
  const tie: Tie = { a, b, kind, since: w.s.year, why };
  (w.s.ties ??= []).push(tie);
  return tie;
}

/** A word broken: whatever bound the two is gone, and it is not forgotten for a lifetime. */
export function faithless(w: World, a: number, b: number): void {
  const tie = tieBetween(w, a, b);
  if (tie && tie.kind !== 'rivalry') untie(w, tie);
  (w.s.grudges ??= {})[pairKey(a, b)] = w.s.year + REMEMBERED;
}

/** Takes a state that is gone out of every treaty and league. */
export function forgetState(w: World, id: number): void {
  const s = w.s;
  if (s.ties?.some((tie) => tie.a === id || tie.b === id)) s.ties = s.ties.filter((tie) => tie.a !== id && tie.b !== id);
  for (const league of s.leagues ?? []) if (league.ended === undefined && league.members.includes(id)) league.members = league.members.filter((member) => member !== id);
}

/** The strongest sovereign states, strongest first. Reckoned from what the world holds, so it is the same after a load. */
export function greatPowers(w: World): Polity[] {
  const s = w.s;
  return s.alive
    .map((id) => s.polities[id - 1])
    .filter((pol) => sovereign(pol) && pol.provinces > 0)
    .sort((a, b) => b.power - a.power || a.id - b.id)
    .slice(0, GREAT);
}

/** Which states' lands meet which, by land, river or a hop along the coast. */
export function neighbours(w: World): Map<number, Set<number>> {
  const geo = w.geo;
  const out = new Map<number, Set<number>>();
  for (let p = 0; p < geo.P; p++) {
    const id = w.owner[p];
    if (!id) continue;
    for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
      const other = w.owner[geo.edgeTo[e]];
      if (!other || other === id || geo.edgeKind[e] > EdgeKind.Coast) continue;
      let set = out.get(id);
      if (!set) out.set(id, (set = new Set()));
      set.add(other);
      let back = out.get(other);
      if (!back) out.set(other, (back = new Set()));
      back.add(id);
    }
  }
  return out;
}

/** What a government is like, for who gets on with whom. */
function family(g: Government): 'free' | 'party' | 'strong' | 'crown' {
  return ELECTED.includes(g) ? 'free' : g === 'one-party state' ? 'party' : g === 'dictatorship' ? 'strong' : 'crown';
}

/** Whether enough people read, or work side by side, for ways of government to matter between states. */
const political = (w: World, pol: Polity): boolean => w.uses(pol.capital, T.factories) || w.literacy[pol.capital] > 0.3;

/** Whether a throne passes in a family, so that marriages bind. */
export const dynastic = (pol: Polity): boolean => family(pol.government) === 'crown' && pol.government !== 'city-state';

export interface Standing {
  /** Above zero they are drawn together, below it apart. */
  score: number;
  /** `Cause` bits. */
  why: number;
}

/** The map and the quarrels of one moment, from which the standing of any two states is read. */
export class Court {
  readonly next: Map<number, Set<number>>;
  readonly great: Polity[];
  private readonly greatIds: Set<number>;
  /** The strongest neighbour of each state that clearly outmatches it. */
  private readonly menace = new Map<number, number>();

  constructor(
    private readonly w: World,
    next = neighbours(w),
  ) {
    this.next = next;
    this.great = greatPowers(w);
    this.greatIds = new Set(this.great.map((pol) => pol.id));
  }

  isGreat(id: number): boolean {
    return this.greatIds.has(id);
  }

  touching(a: number, b: number): boolean {
    return this.next.get(a)?.has(b) ?? false;
  }

  private threat(pol: Polity): number {
    let found = this.menace.get(pol.id);
    if (found !== undefined) return found;
    let best: Polity | undefined;
    for (const id of this.next.get(pol.id) ?? []) {
      const other = this.w.s.polities[id - 1];
      if (!sovereign(other) || other.power < 1.5 * pol.power) continue;
      if (!best || other.power > best.power || (other.power === best.power && other.id < best.id)) best = other;
    }
    this.menace.set(pol.id, (found = best?.id ?? 0));
    return found;
  }

  standing(a: Polity, b: Polity): Standing {
    const w = this.w;
    const s = w.s;
    const key = pairKey(a.id, b.id);
    let score = 0;
    let why = 0;
    const add = (by: number, cause: number) => {
      score += by;
      why |= cause;
    };
    if (this.touching(a.id, b.id)) add(-0.1, Cause.Neighbours);
    if (a.culture === b.culture) add(0.2, Cause.Language);
    else {
      const one = s.cultures[a.culture - 1];
      const two = s.cultures[b.culture - 1];
      if (one && two && (one.parent === two.id || two.parent === one.id || (one.parent !== 0 && one.parent === two.parent))) add(0.1, Cause.Language);
    }
    if (a.faith && b.faith) {
      const printed = w.uses(a.capital, T.printing) && w.uses(b.capital, T.printing);
      if (a.faith === b.faith) add(s.faiths[a.faith - 1].kind === 'ancestral' ? 0.05 : 0.2, Cause.Faith);
      else if (Math.max(a.zeal, b.zeal) > 0.6) add(printed ? -0.15 : -0.3, Cause.OtherFaith);
    }
    if (political(w, a) && political(w, b)) {
      const x = family(a.government);
      const y = family(b.government);
      if (x === y) add(x === 'free' ? 0.35 : x === 'party' ? 0.35 : x === 'crown' ? 0.1 : 0.05, Cause.Government);
      else if (x === 'free' || y === 'free' || x === 'party' || y === 'party') add(x === 'party' || y === 'party' ? -0.35 : -0.2, Cause.OtherGovernment);
    }
    if (until(s.marriages, key) > s.year && dynastic(a) && dynastic(b)) add(0.4, Cause.Marriage);
    if (a.wars.length && b.wars.length && a.wars.some((id) => b.wars.includes(id))) add(0.5, Cause.SharedEnemy);
    const feared = this.threat(a);
    if (feared && feared === this.threat(b) && feared !== a.id && feared !== b.id) add(0.35, Cause.SharedThreat);
    if (a.wars.includes(b.id) || until(s.truces, key) > s.year) add(-0.35, Cause.OldWar);
    if (until(s.grudges, key) > s.year) add(-0.7, Cause.Betrayal);
    if (straitBetween(w, a.id, b.id) || straitBetween(w, b.id, a.id)) add(-0.35, Cause.Strait);
    if (this.greatIds.has(a.id) && this.greatIds.has(b.id) && w.uses(a.capital, T.printing)) {
      if (a.power < 2 * b.power && b.power < 2 * a.power) add(-0.2, Cause.Contest);
      if (a.nuclear && b.nuclear) add(-0.1, Cause.Bomb);
    }
    // How the two who rule happen to take to one another: it changes with every new ruler.
    score += 0.5 * w.fixed(SALT_RAPPORT, Math.min(a.id, b.id) * 65536 + Math.max(a.id, b.id), a.reigns + b.reigns) - 0.25;
    return { score, why };
  }
}

/** The reason that weighs most in a pact, as the end of a sentence. */
function because(why: number): string {
  if (why & Cause.SharedEnemy) return 'they have an enemy in common';
  if (why & Cause.Marriage) return 'their ruling houses are joined by marriage';
  if (why & Cause.SharedThreat) return 'both fear the same neighbour';
  if (why & Cause.Government) return 'they are governed alike';
  if (why & Cause.Faith) return 'they hold one faith';
  if (why & Cause.Language) return 'they speak kindred tongues';
  return 'their rulers trust one another';
}

/** The reasons that can hold an alliance together; without one of them nobody swears anything. */
const BINDING = Cause.SharedEnemy | Cause.SharedThreat | Cause.Marriage | Cause.Faith | Cause.Language | Cause.Government;
/** What a rivalry can rest on. */
const HOSTILE = Cause.Neighbours | Cause.OtherFaith | Cause.OtherGovernment | Cause.Betrayal | Cause.OldWar | Cause.Contest | Cause.Bomb | Cause.Strait;
/** Marks that stay with a tie however things stand later. */
const KEPT = Cause.Might | Cause.Beaten | Cause.Comrades | Cause.ColdWar;
/** A power with the bomb faces at most this many others in a cold war. */
const FRONTS = 2;

/** How much a pact between two states matters to the chronicle: 2 between the giants of their day, 1 otherwise. */
function weight(w: World, court: Court, a: Polity, b: Polity): 1 | 2 {
  const large = (pol: Polity) => pol.pop >= 0.08 * w.s.worldPop;
  return (large(a) && large(b)) || (court.isGreat(a.id) && court.isGreat(b.id) && w.uses(a.capital, T.electricity)) ? 2 : 1;
}

const seat = (w: World, pol: Polity): number => w.cellOfProvince(pol.capital);

/** Makes a state pay tribute to a stronger one, which then guards it. */
export function submit(w: World, weak: Polity, lord: Polity, why: number): void {
  // One master only, and no master of masters: whoever paid the new tributary now pays nobody.
  for (const tie of (w.s.ties ?? []).slice()) if (tie.kind === 'tribute' && (tie.b === weak.id || tie.a === weak.id || tie.b === lord.id)) untie(w, tie);
  bind(w, 'tribute', lord.id, weak.id, why);
}

/** Whether a beaten or cowed state would be left its own house in return for tribute: the way of crowns and khans before engines. */
export function mayBow(w: World, weak: Polity, lord: Polity): boolean {
  return sovereign(weak) && sovereign(lord) && family(lord.government) === 'crown' && !w.uses(lord.capital, T.factories) && weak.culture !== lord.culture;
}

/**
 * Looks every state over, once in a few years: old pacts are kept, let lapse or thrown off, and new
 * ones sworn. `dt` is the length of one step. Says how many years it saw to, or 0 if its turn has not come.
 */
export function diplomacy(w: World, dt: number): number {
  const s = w.s;
  const every = dt >= 5 ? 1 : dt >= 2 ? 2 : dt >= 1 ? 4 : 8;
  if (s.step % every !== 0) return 0;
  const span = dt * every;
  const alive = s.alive.map((id) => s.polities[id - 1]).filter((pol) => sovereign(pol) && pol.provinces > 0);
  if (alive.length < 2 && !s.ties?.length) return 0;
  for (const book of [s.marriages, s.grudges]) {
    if (!book) continue;
    for (const key of Object.keys(book)) if (book[key] <= s.year) delete book[key];
  }
  const court = new Court(w);

  for (const tie of (s.ties ?? []).slice()) {
    const a = s.polities[tie.a - 1];
    const b = s.polities[tie.b - 1];
    if (!sovereign(a) || !sovereign(b)) {
      untie(w, tie);
      continue;
    }
    const now = court.standing(a, b);
    tie.why = now.why | (tie.why & KEPT);
    if (tie.kind === 'alliance') {
      // Comrades who have bled together part less easily.
      if (now.score + (tie.why & Cause.Comrades ? 0.2 : 0) >= COOLED && now.why & BINDING) continue;
      if (w.roll(SALT_TIE, tie.a, tie.b) >= span / 20) continue;
      untie(w, tie);
      if (weight(w, court, a, b) === 2) w.log('treaty', 1, `The alliance of ${a.name} and ${b.name} lapses.`, seat(w, a));
    } else if (tie.kind === 'tribute') {
      const feeble = a.stability < 0.35 || a.power < 2 * b.power;
      if (!feeble && !w.uses(a.capital, T.railways)) continue;
      if (w.roll(SALT_TIE, tie.a, tie.b) >= span / (feeble ? 20 : 60)) continue;
      faithless(w, tie.a, tie.b);
      w.log('treaty', b.pop >= 0.02 * s.worldPop ? 2 : 1, `${b.name} sends ${a.name} no more tribute.`, seat(w, b));
    } else if (!(tie.why & Cause.ColdWar) && !(a.nuclear && b.nuclear)) {
      const apart = court.touching(a.id, b.id) || (court.isGreat(a.id) && court.isGreat(b.id));
      // With nothing left to quarrel over it is simply gone.
      if (!(now.why & HOSTILE) || ((!apart || now.score > THAWED) && w.roll(SALT_TIE, tie.a, tie.b) < span / 15)) untie(w, tie);
    }
  }

  const held: Record<TieKind, Map<number, number>> = { alliance: new Map(), tribute: new Map(), rivalry: new Map() };
  const count = (kind: TieKind, id: number) => held[kind].get(id) ?? 0;
  const tied = new Set<string>();
  for (const tie of s.ties ?? []) {
    tied.add(pairKey(tie.a, tie.b));
    for (const id of [tie.a, tie.b]) held[tie.kind].set(id, count(tie.kind, id) + 1);
  }
  const room = (pol: Polity) => (court.isGreat(pol.id) && w.uses(pol.capital, T.electricity) ? 5 : w.uses(pol.capital, T.printing) ? 3 : 2);

  // Those with something between them: neighbours, the great powers, and those fighting one enemy.
  const pairs: [Polity, Polity][] = [];
  const listed = new Set<string>();
  const consider = (a: Polity, b: Polity) => {
    if (a === b || !sovereign(a) || !sovereign(b) || a.provinces <= 0 || b.provinces <= 0) return;
    const key = pairKey(a.id, b.id);
    if (listed.has(key) || tied.has(key)) return;
    listed.add(key);
    pairs.push(a.id < b.id ? [a, b] : [b, a]);
  };
  for (const pol of alive) for (const id of court.next.get(pol.id) ?? []) consider(pol, s.polities[id - 1]);
  for (const a of court.great) for (const b of court.great) consider(a, b);
  // A toll or a chain across a strait is felt by states far from its shores.
  for (const { holder, user } of troubledStraits(w)) consider(s.polities[holder - 1], s.polities[user - 1]);
  for (const foe of alive) {
    if (foe.wars.length < 2) continue;
    for (const x of foe.wars) for (const y of foe.wars) consider(s.polities[x - 1], s.polities[y - 1]);
  }

  for (const [a, b] of pairs) {
    if (a.wars.includes(b.id)) continue;
    const now = court.standing(a, b);
    const key = pairKey(a.id, b.id);
    // Houses that are on terms marry their children to one another.
    if (now.score > 0 && dynastic(a) && dynastic(b) && until(s.marriages, key) === -Infinity && w.roll(SALT_MARRY, a.id, b.id) < span / 250) {
      (s.marriages ??= {})[key] = s.year + 25 + 30 * w.roll(SALT_MARRY, b.id, a.id);
      if (a.hailed || b.hailed) w.log('treaty', 1, `The ruling houses of ${a.name} and ${b.name} are joined by a marriage.`, seat(w, a));
    }
    const strong = a.power >= b.power ? a : b;
    const weak = strong === a ? b : a;
    // A small people beside a mighty one may buy its peace without a fight.
    if (strong.power > 6 * weak.power && now.score > COLD && court.touching(a.id, b.id) && mayBow(w, weak, strong) && !w.uses(strong.capital, T.printing) && !protectorOf(w, weak.id) && !protectorOf(w, strong.id) && count('alliance', weak.id) === 0 && w.roll(SALT_BOW, a.id, b.id) < span / 400) {
      submit(w, weak, strong, now.why | Cause.Might);
      w.log('treaty', weak.pop >= 0.01 * s.worldPop ? 2 : 1, `${weak.name} sends tribute to ${strong.name} rather than meet its armies.`, seat(w, weak));
      continue;
    }
    const powers = court.isGreat(a.id) && court.isGreat(b.id) && w.uses(a.capital, T.electricity);
    if (now.score >= (powers ? WARM - 0.15 : WARM) && now.why & BINDING) {
      if (count('alliance', a.id) >= room(a) || count('alliance', b.id) >= room(b)) continue;
      // Great powers of the industrial age do not stay by themselves for long.
      if (w.roll(SALT_TIE, a.id, b.id) >= (span / (powers ? 12 : 30)) * (0.5 + 2 * (now.score - WARM + 0.15))) continue;
      bind(w, 'alliance', a.id, b.id, now.why);
      for (const id of [a.id, b.id]) held.alliance.set(id, count('alliance', id) + 1);
      const first = s.firsts.alliance === undefined;
      if (first) s.firsts.alliance = s.year;
      w.log('treaty', first ? 2 : weight(w, court, a, b), `${a.name} and ${b.name} swear to stand together: ${because(now.why)}.`, seat(w, strong));
    } else if (now.score <= COLD && !(a.nuclear && b.nuclear) && count('rivalry', a.id) < 3 && count('rivalry', b.id) < 3) {
      if (w.roll(SALT_TIE, a.id, b.id) >= span / 25) continue;
      bind(w, 'rivalry', a.id, b.id, now.why);
      for (const id of [a.id, b.id]) held.rivalry.set(id, count('rivalry', id) + 1);
      if (powers) w.log('treaty', 1, `${a.name} and ${b.name} arm against one another.`, seat(w, strong));
    }
  }
  coldWars(w, court, span);
  return span;
}

/** Between two great powers that hold the bomb there is either a real friendship or a cold war. `span` is the years since the last look. */
function coldWars(w: World, court: Court, span: number): void {
  const s = w.s;
  const armed = court.great.filter((pol) => pol.nuclear);
  for (const tie of (s.ties ?? []).slice()) {
    if (tie.kind !== 'rivalry' || !(tie.why & Cause.ColdWar)) continue;
    const a = s.polities[tie.a - 1];
    const b = s.polities[tie.b - 1];
    const now = court.standing(a, b);
    const fallen = !armed.includes(a) && !armed.includes(b);
    // A thaw takes years: one friendly ruler does not undo a cold war.
    if (!fallen && (now.score <= 0.2 || s.year - tie.since < 10 || w.roll(SALT_TIE, tie.a, tie.b) >= span / 10)) continue;
    untie(w, tie);
    const front = court.great.indexOf(a);
    const other = court.great.indexOf(b);
    if (s.year - tie.since >= 5) w.log('treaty', front >= 0 && front < 3 && other >= 0 && other < 3 ? 3 : 2, `The cold war between ${a.name} and ${b.name} is over, ${Math.round(s.year - tie.since)} years after it began.`, seat(w, a));
  }
  for (let i = 0; i < armed.length; i++) {
    for (let j = i + 1; j < armed.length; j++) {
      const [a, b] = armed[i].id < armed[j].id ? [armed[i], armed[j]] : [armed[j], armed[i]];
      const tie = tieBetween(w, a.id, b.id);
      if (tie && (tie.kind !== 'rivalry' || tie.why & Cause.ColdWar)) continue;
      const now = court.standing(a, b);
      const fronts = (id: number) => (s.ties ?? []).filter((other) => other.why & Cause.ColdWar && (other.a === id || other.b === id)).length;
      if (now.score > -0.15 || fronts(a.id) >= FRONTS || fronts(b.id) >= FRONTS) continue;
      bind(w, 'rivalry', a.id, b.id, now.why | Cause.Bomb | Cause.ColdWar);
      // The news is of the first, and of each between the two strongest of those that have the bomb.
      const first = s.firsts.coldWar === undefined;
      if (first) s.firsts.coldWar = s.year;
      w.log('treaty', first || (i === 0 && j === 1) ? 3 : 2, `A cold war sets in between ${a.name} and ${b.name}: both hold the bomb, and neither dares to strike.`, seat(w, a));
    }
  }
}

/**
 * The camps of the day, as each state that is in one and the state that leads it. The great
 * powers sworn to one another make one camp under the strongest of them; then come their friends;
 * then the alliances no great power belongs to. A colony is in its mother country's camp.
 */
export function blocsOf(w: World): Map<number, number> {
  const out = new Map<number, number>();
  const s = w.s;
  if (!s.ties?.some((tie) => tie.kind !== 'rivalry')) return out;
  const friends = new Map<number, number[]>();
  const foes = new Set<string>();
  for (const tie of s.ties) {
    if (s.polities[tie.a - 1].ended || s.polities[tie.b - 1].ended) continue;
    if (tie.kind === 'rivalry') {
      foes.add(pairKey(tie.a, tie.b));
      continue;
    }
    for (const [from, to] of [
      [tie.a, tie.b],
      [tie.b, tie.a],
    ]) {
      const list = friends.get(from);
      if (list) list.push(to);
      else friends.set(from, [to]);
    }
  }
  const great = greatPowers(w);
  const isGreat = new Set(great.map((pol) => pol.id));
  const gather = (lead: number, through: (id: number) => boolean) => {
    const queue = [lead];
    out.set(lead, lead);
    for (let i = 0; i < queue.length; i++) {
      for (const other of friends.get(queue[i]) ?? []) {
        if (out.has(other) || !through(other) || foes.has(pairKey(other, lead))) continue;
        out.set(other, lead);
        queue.push(other);
      }
    }
    return queue;
  };
  const camps: number[][] = [];
  for (const pol of great) if (!out.has(pol.id) && friends.has(pol.id)) camps.push(gather(pol.id, (id) => isGreat.has(id)));
  for (const members of camps) {
    const lead = members[0];
    for (const member of members.slice()) {
      for (const other of friends.get(member) ?? []) {
        if (out.has(other) || foes.has(pairKey(other, lead))) continue;
        out.set(other, lead);
        members.push(other);
      }
    }
  }
  const rest = [...friends.keys()].map((id) => s.polities[id - 1]).sort((a, b) => b.power - a.power || a.id - b.id);
  for (const pol of rest) if (!out.has(pol.id)) gather(pol.id, () => true);
  // A camp of one is no camp.
  const size = new Map<number, number>();
  for (const lead of out.values()) size.set(lead, (size.get(lead) ?? 0) + 1);
  for (const [id, lead] of out) if (size.get(lead)! < 2) out.delete(id);
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    const lead = pol.government === 'colony' ? out.get(pol.overlord) : undefined;
    if (lead !== undefined) out.set(id, lead);
  }
  return out;
}

/** Whether two states stand in camps whose leaders are in a cold war, without being those leaders: what they fight, they fight by proxy. */
export function patronsOf(w: World, camps: Map<number, number>, a: number, b: number): [Polity, Polity] | undefined {
  const x = camps.get(a);
  const y = camps.get(b);
  if (x === undefined || y === undefined || x === y || x === a || y === b) return undefined;
  const tie = tieBetween(w, x, y);
  if (!tie || !(tie.why & Cause.ColdWar)) return undefined;
  return [w.s.polities[x - 1], w.s.polities[y - 1]];
}
