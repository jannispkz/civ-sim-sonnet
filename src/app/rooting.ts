/**
 * Following one people, state or town through history: it hears every snapshot, tells what happened
 * to them, keeps their tale, offers whom to go on with when they are gone, and asks for a guess
 * when a war breaks out. It reads the world and never changes it.
 */
import { START_YEAR } from '../shared/time.ts';
import type { ChronicleEvent, Obituary, PlaceContext, Technique, WorldSnapshot } from '../shared/world.ts';
import { fallLines } from './affairs.ts';
import { called, concernWith, leadOf, names, sameWho, standingOf, type Standing, type Who } from './following.ts';
import { begun, carryOn, cutRooting, mark, nowOf, paceOf, remember, tallyOf, type Heir, type Link, type RootingData, type Tale, type Tiding, type Wager } from './tale.ts';
import { Crier, Teller, artsTold, lull, type Look, type Shown } from './tidings.ts';
import { verdict, warsOf, type War } from './wars.ts';

/** What it needs to know of the world it is in. */
export interface Ground {
  /** Every land cell. */
  readonly land: ArrayLike<number>;
  /** Everything the chronicle holds, oldest first. */
  events(): readonly ChronicleEvent[];
  /** A short name for a place, or nothing. */
  nameOf(cell: number): string;
  place(cell: number): Promise<PlaceContext>;
  obituary?(id: number): Promise<Obituary | null>;
  /** Something to draw again. */
  changed(): void;
  /** Something worth saving. */
  altered(): void;
}

/** A war whose end the viewer is asked to guess. */
export interface Question {
  war: number;
  sides: [AskedSide, AskedSide];
  year: number;
  /** What it is about, in a line. */
  text: string;
  /** Seconds it still stands. They stop while time does. */
  left: number;
}
export interface AskedSide {
  id: number;
  name: string;
  hue: number;
  people: number;
}

/** How a guess turned out. */
export interface Outcome {
  text: string;
  right: boolean | null;
  at: number;
}

/** Seconds a question stands, and the least between two. */
export const ASK_SECONDS = 20;
const ASK_REST = 80;
/** Seconds from the guess to the answer, however soon the war was over. */
const REVEAL_SECONDS = 3.5;
/** Seconds an answer stays up. */
export const OUTCOME_SECONDS = 12;
/** Seconds of watching between two looks at what they know. */
const ARTS_EVERY = 3;
/** Seconds the way on from a state that broke apart, or a people that dwindled, stays open. Once they are gone it stays until it is taken. */
const HEIRS_SECONDS = 45;
/** Seconds without news before something small is said. */
const LULL_SECONDS = 38;
/** Wars between states that both hold so much of mankind are everybody's business. */
const BIG = 0.01;

/** What is known of the followed alone, and means nothing for whoever is followed next. */
const PERSONAL = /^(rank:|best:|counted|creed:|many:|share:|town:|art:|loss|arts|realm|rule:|remnant|towned|dethroned|lead|under|freed|lull:)/;

/** Who won a war that is over: what was left of a side that fell counts as its defeat. */
export function winnerOf(war: War): 0 | 1 | null {
  const { end } = war;
  if (end && 'side' in end && end.side !== undefined && (end.how === 'swallowed' || end.how === 'gone' || end.how === 'broke')) return (1 - end.side) as 0 | 1;
  const { side } = verdict(war);
  if (side !== null) return side;
  return end?.how === 'worn' ? ((1 - end.side) as 0 | 1) : null;
}

export class Rooting {
  tale: Tale | null = null;
  wagers: Wager[] = [];
  /** Whom to go on with, while that is open. */
  heirs: Heir[] = [];
  question: Question | null = null;
  outcome: Outcome | null = null;
  readonly crier = new Crier();
  /** The present, as the followed stand in it; null if they are nowhere. */
  standing: Standing | null = null;
  private look: Look | null = null;
  private lookedAt = NaN;
  private known = new Set<Technique>();
  private artsAt = -Infinity;
  private asking = false;
  private askedAt = -Infinity;
  /** Questions let go in a row: whoever does not care is asked less and less. */
  private ignored = 0;
  private guessedAt = -Infinity;
  private ticked = 0;
  /** Seconds the heirs have been offered. */
  private offered = 0;
  /** The war whose end was last told as an answer. */
  private settled?: number;
  private last: WorldSnapshot;

  constructor(
    private readonly ground: Ground,
    snapshot: WorldSnapshot,
    saved?: RootingData,
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.last = snapshot;
    if (saved) {
      // The saved world may stand a little before what was saved beside it.
      const kept = cutRooting(saved, (year) => year <= snapshot.year);
      this.tale = kept.tale;
      this.wagers = kept.wagers;
      this.heirs = kept.heirs ?? [];
      this.settleArts();
      this.observe(snapshot);
    }
  }

  /** Who is followed, standing or fallen. */
  get who(): Link | null {
    return this.tale ? nowOf(this.tale) : null;
  }
  /** They are gone, and nobody has been chosen to go on with. */
  get fallen(): boolean {
    return this.who?.until !== undefined;
  }
  follows(who: Who): boolean {
    return sameWho(this.who, who);
  }

  data(): RootingData {
    return { tale: this.tale, wagers: this.wagers, ...(this.heirs.length ? { heirs: this.heirs } : null) };
  }

  /** Begins to follow. Someone who carries on those followed so far lengthens their tale; anyone else begins a new one. */
  follow(who: Who, snapshot = this.last): boolean {
    if (this.follows(who) && !this.fallen) return true;
    const standing = standingOf(who, snapshot, this.ground.land);
    if (!standing) return false;
    const heir = this.heirs.find((h) => sameWho(h, who));
    const since = birthOf(who, snapshot);
    if (this.tale && heir) {
      const { said } = this.tale;
      for (const key of Object.keys(said)) if (PERSONAL.test(key)) delete said[key];
      carryOn(this.tale, { kind: who.kind, id: who.id, name: standing.name, hue: standing.hue, from: snapshot.year }, `You went on with ${called(who, standing.name)}, ${heir.why}.`);
    } else this.tale = begun(who, standing.name, standing.hue, Math.max(START_YEAR, since));
    this.heirs = [];
    this.known = new Set();
    this.artsAt = -Infinity;
    this.crier.clear();
    this.observe(snapshot);
    mark(this.tale, pointOf(standing), 1, true);
    if (standing.rank) this.tale.said[`rank:${standing.rank}`] = snapshot.year;
    this.ground.altered();
    this.ground.changed();
    void this.learn(snapshot);
    return true;
  }

  leave(): void {
    this.tale = null;
    this.heirs = [];
    this.standing = this.look = null;
    this.crier.clear();
    this.ground.altered();
    this.ground.changed();
  }

  /** Stays with them as they are, fallen or broken. */
  stay(): void {
    this.heirs = [];
    this.ground.altered();
    this.ground.changed();
  }

  private observe(snapshot: WorldSnapshot): Standing | null {
    this.last = snapshot;
    this.standing = this.tale ? standingOf(nowOf(this.tale), snapshot, this.ground.land) : null;
    this.look = this.standing ? { snapshot, standing: this.standing } : null;
    this.lookedAt = snapshot.year;
    return this.standing;
  }

  /**
   * A new snapshot, with what the chronicle has written since the last. Gives the entries told as
   * theirs, which nobody else need tell. `asks` is whether a question may be put to the viewer.
   */
  hear(snapshot: WorldSnapshot, events: readonly ChronicleEvent[], asks = false): Set<number> {
    const { tale } = this;
    const claimed = new Set<number>();
    this.settle(snapshot);
    if (asks) this.ask(snapshot, events);
    if (!tale) {
      this.last = snapshot;
      return claimed;
    }
    const before = this.look;
    const link = nowOf(tale);
    if (link.until !== undefined) {
      this.last = snapshot;
      this.heirs = this.heirs.filter((h) => standingOf(h, snapshot, this.ground.land)?.people);
      return claimed;
    }
    if (snapshot.year <= this.lookedAt) return claimed;
    const now = this.observe(snapshot);
    if (!before || (!now && before.standing.people <= 0)) return claimed;
    if (!now || (now.people <= 0 && before.standing.people > 0)) {
      for (const event of events) if (names(event.text, link.name)) claimed.add(event.id);
      this.fell(before, snapshot, events);
      return claimed;
    }
    link.name = now.name;
    if (now.people > 0) mark(tale, pointOf(now), paceOf(snapshot));
    const told = new Teller(before, { snapshot, standing: now }, tale, events, (cell) => this.ground.nameOf(cell)).tell();
    this.tell(told.tidings);
    if (!told.tidings.length && this.crier.idle(this.clock(), LULL_SECONDS)) {
      const small = lull({ snapshot, standing: now }, tale);
      if (small) this.tell([small]);
    }
    if (told.tidings.some((t) => t.kind === 'fall' && t.weight >= 5) && link.kind === 'state') this.offerBroken(before, snapshot, now);
    if (link.kind === 'culture') this.offerRemnant(now, snapshot);
    if ((snapshot.year - this.artsAt) / paceOf(snapshot) >= ARTS_EVERY) void this.learn(snapshot);
    for (const id of told.claimed) claimed.add(id);
    return claimed;
  }

  private tell(tidings: readonly Tiding[]): void {
    if (!tidings.length || !this.tale) return;
    for (const tiding of tidings) remember(this.tale, tiding);
    // How a war ended that was guessed at is told by the answer.
    this.crier.hear(tidings.filter((t) => t.kind !== 'peace' || t.war === undefined || t.war !== this.settled), this.clock());
    this.ground.altered();
  }

  // ---------------------------------------------------------------- arts

  private settleArts(): void {
    for (const key of Object.keys(this.tale?.said ?? {})) if (key.startsWith('art:')) this.known.add(key.slice(4) as Technique);
  }

  /** Asks what is in use where most of them live, and tells what is new. The first answer is only taken down. */
  private async learn(snapshot: WorldSnapshot): Promise<void> {
    const { tale, standing } = this;
    if (!tale || !standing || standing.people <= 0 || this.asking) return;
    this.asking = true;
    this.artsAt = snapshot.year;
    const link = nowOf(tale);
    try {
      const place = await this.ground.place(standing.heart);
      if (this.tale !== tale || nowOf(tale) !== link) return;
      const first = !('arts' in tale.said);
      const { known } = this;
      if (first) for (const t of place.techniques) known.add(t);
      const tidings = first ? [] : artsTold(standing, place.techniques, known, this.ground.events(), snapshot);
      tale.said.arts = snapshot.year;
      for (const t of known) tale.said[`art:${t}`] ??= snapshot.year;
      this.tell(tidings);
    } catch {
      // The history was closed while it was asked.
    } finally {
      this.asking = false;
    }
  }

  // ---------------------------------------------------------------- the end of them, and who comes after

  private fell(before: Look, snapshot: WorldSnapshot, events: readonly ChronicleEvent[]): void {
    const tale = this.tale!;
    const link = nowOf(tale);
    const { standing } = before;
    if (link.kind === 'town') {
      tale.said.ruined = snapshot.year;
      mark(tale, [snapshot.year, 0, 0, 0, 0], 1, true);
      const event = events.find((e) => names(e.text, link.name));
      this.tell([{ year: snapshot.year, kind: 'fall', weight: 5, tone: 'bad', cell: standing.heart, text: event?.text ?? `${link.name} lies in ruins. Nobody lives there any more.`, ...(event ? { event: event.id } : null) }]);
      return;
    }
    link.until = snapshot.year;
    mark(tale, [snapshot.year, 0, 0, 0, 0], 1, true);
    if (link.kind === 'culture') {
      link.how = `The last of ${called(link, link.name)} are gone: nobody calls themselves ${link.name} any more.`;
      this.tell([{ year: snapshot.year, kind: 'fall', weight: 5, tone: 'bad', cell: standing.heart, text: link.how }]);
      this.heirs = this.heirsOf(before, snapshot);
      this.ground.changed();
      return;
    }
    const event = events.find((e) => names(e.text, link.name) && /conquers the last|swallows what|joins|annexes|gates|one country/.test(e.text)) ?? events.find((e) => names(e.text, link.name));
    this.heirs = this.heirsOf(before, snapshot);
    const tiding = (how: string, cell = standing.heart): Tiding => ({ year: snapshot.year, kind: 'fall', weight: 5, tone: 'bad', cell, text: how, ...(event ? { event: event.id } : null) });
    const people = this.underWhom(before, snapshot);
    void (async () => {
      const told = await this.ground.obituary?.(link.id).catch(() => null);
      if (this.tale !== tale || nowOf(tale) !== link) return;
      const [line] = told?.fall ? fallLines(told.fall, told.ended ?? snapshot.year) : [event?.text ?? `${link.name} is no more.`];
      const how = line.replace(/\bits land\b/, `the land of ${link.name}`).replace(/ annexed it /, ` annexed ${link.name} `).replace(/^It /, `${link.name} `).replace(/^Its people /, `The people of ${link.name} `).replace(/^You joined it /, `You joined ${link.name} `);
      link.how = how;
      const into = told?.fall?.into;
      if (into) this.heirs = this.heirsOf(before, snapshot, into);
      this.tell([tiding(`${how}${people ? ` ${people}` : ''}`)]);
      this.ground.changed();
    })();
  }

  /** Where the people of a state that is gone live now. */
  private underWhom(before: Look, snapshot: WorldSnapshot): string {
    const lords = this.lordsOf(before, snapshot);
    if (!lords.length) return 'No state rules its people now.';
    const total = lords.reduce((sum, [, n]) => sum + n, 0);
    const [top, next] = lords;
    const name = (id: number): string => snapshot.polities.find((p) => p.id === id)?.name ?? 'nobody';
    if (top[1] > 0.85 * total) return '';
    return `Its people are divided, most of them between ${name(top[0])} and ${name(next[0])}.`;
  }

  /** The states that rule what was theirs, by how many live there. */
  private lordsOf(before: Look, snapshot: WorldSnapshot): [id: number, people: number][] {
    const { who } = before.standing;
    const own = who.kind === 'culture' ? before.snapshot.cells.culture : before.snapshot.cells.polity;
    const lords = new Map<number, number>();
    const { land } = this.ground;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const lord = snapshot.cells.polity[c];
      if (own[c] === who.id && lord !== 0 && !(who.kind === 'state' && lord === who.id)) lords.set(lord, (lords.get(lord) ?? 0) + snapshot.cells.population[c]);
    }
    return [...lords].filter(([id, n]) => n >= 1 && snapshot.polities.some((p) => p.id === id)).sort((a, b) => b[1] - a[1]);
  }

  private heirsOf(before: Look, snapshot: WorldSnapshot, into?: number): Heir[] {
    const heirs: Heir[] = [];
    const add = (who: Who, why: string): void => {
      if (heirs.some((h) => sameWho(h, who)) || sameWho(nowOf(this.tale!), who)) return;
      const standing = standingOf(who, snapshot, this.ground.land);
      if (standing && standing.people > 0) heirs.push({ ...who, name: standing.name, hue: standing.hue, why });
    };
    const { standing } = before;
    const { who } = standing;
    const lords = this.lordsOf(before, snapshot);
    if (who.kind === 'state') {
      if (into) add({ kind: 'state', id: into }, 'which took it');
      // States that were not there before came out of it.
      for (const [id] of lords) {
        const risen = !before.snapshot.polities.some((p) => p.id === id);
        if (heirs.length < 3 && risen) add({ kind: 'state', id }, 'which rose from it');
      }
      if (heirs.length === 0 && lords[0]) add({ kind: 'state', id: lords[0][0] }, 'which holds most of its land');
      const folk = leadOf(standing)?.culture;
      if (folk) {
        const lord = snapshot.polities.find((p) => p.id === lords[0]?.[0]);
        add({ kind: 'culture', id: folk }, lord ? `its people, under ${lord.name} now` : 'its people, who have no state now');
      }
    } else {
      // Whoever lives where they lived.
      const heart = snapshot.cells.culture[standing.heart];
      if (heart && heart !== who.id) add({ kind: 'culture', id: heart }, 'who live where they lived');
      const parent = snapshot.cultures.find((c) => c.id === who.id)?.parent;
      const kin = standingOf({ kind: 'culture', id: who.id }, snapshot, this.ground.land)?.table ?? [];
      const child = kin.find((r) => snapshot.cultures.find((c) => c.id === r.id)?.parent === who.id);
      if (child) add({ kind: 'culture', id: child.id }, 'who come from them');
      else if (parent) add({ kind: 'culture', id: parent }, 'whom they came from');
      if (lords[0]) add({ kind: 'state', id: lords[0][0] }, 'which rules their old country');
    }
    return heirs.slice(0, 4);
  }

  /** A state that has broken apart keeps its name, and may be a shadow of itself: the larger parts are offered too. */
  private offerBroken(before: Look, snapshot: WorldSnapshot, now: Standing): void {
    if (now.people > 0.6 * before.standing.people) return;
    this.heirs = this.heirsOf(before, snapshot);
    this.ground.changed();
  }

  /** A people that has dwindled to a handful among others is offered a way on, once. */
  private offerRemnant(now: Standing, snapshot: WorldSnapshot): void {
    const tale = this.tale!;
    if ('remnant' in tale.said) return;
    let peak = 0;
    for (const p of tale.course) peak = Math.max(peak, p[1]);
    if (now.people > 0.04 * peak || peak < 5000) return;
    tale.said.remnant = snapshot.year;
    const look = { snapshot, standing: now };
    this.heirs = this.heirsOf(look, snapshot);
    this.tell([{ year: snapshot.year, kind: 'people', weight: 4, tone: 'bad', cell: now.heart, text: `Few still call themselves ${now.name}. Their children grow up speaking as their neighbours do.` }]);
  }

  // ---------------------------------------------------------------- wagers

  private ask(snapshot: WorldSnapshot, events: readonly ChronicleEvent[]): void {
    const now = this.clock();
    if (this.question || this.outcome || now - this.askedAt < (this.tale ? ASK_REST : 2 * ASK_REST) * 2 ** Math.min(4, this.ignored) * 1000) return;
    const known = new Set(this.last.warLog?.map((war) => war.id));
    const people = new Map(snapshot.polities.map((p) => [p.id, p.population]));
    const past = new Map(this.last.polities.map((p) => [p.id, p.population]));
    const size = (id: number): number => people.get(id) ?? past.get(id) ?? 0;
    const own = new Set(this.standing?.realms.filter((r) => this.tale && (nowOf(this.tale).kind !== 'culture' || r.people >= 0.25 * this.standing!.people)).map((r) => r.id));
    const world = snapshot.stats.population || 1;
    let best: { war: War; worth: number; theirs: boolean } | null = null;
    for (const war of warsOf(snapshot)) {
      if (!war.recorded || war.began === undefined || known.has(war.id) || war.why?.by === 'ally') continue;
      const [a, b] = war.sides.map((s) => size(s.id));
      if (a <= 0 || b <= 0) continue;
      const theirs = own.has(war.sides[0].id) || own.has(war.sides[1].id);
      const among = own.has(war.sides[0].id) && own.has(war.sides[1].id);
      const big = Math.min(a, b) >= BIG * world || events.some((e) => e.kind === 'war' && e.importance >= 2 && names(e.text, war.sides[0].name) && names(e.text, war.sides[1].name));
      const even = Math.min(a, b) / Math.max(a, b);
      // States attack when they expect to win, and nineteen times in twenty they are right. A guess
      // is worth making where the one that attacks is hardly the larger, or the two are close.
      const doubt = a < 1.15 * b && even >= 0.25;
      if ((!theirs && !big) || among || (!doubt && (!theirs || even < 0.5))) continue;
      const worth = (theirs ? 2 : 0) + (doubt ? 1 : 0) + even;
      if (!best || worth > best.worth) best = { war, worth, theirs };
    }
    if (!best) return;
    const { war } = best;
    const side = (i: 0 | 1): AskedSide => ({ id: war.sides[i].id, name: war.sides[i].name, hue: war.sides[i].hue, people: size(war.sides[i].id) });
    const over = this.ground.nameOf(war.cell);
    this.question = { war: war.id, sides: [side(0), side(1)], year: war.began!, text: `${war.sides[0].name} has gone to war with ${war.sides[1].name}${over && over !== war.sides[0].name && over !== war.sides[1].name ? ` over ${over}` : ''}.`, left: ASK_SECONDS };
    this.askedAt = now;
    this.ground.changed();
  }

  /** The viewer's guess, or null to let it go. */
  guess(pick: 0 | 1 | null): void {
    const { question } = this;
    if (!question) return;
    this.question = null;
    this.ignored = pick === null ? this.ignored + 1 : 0;
    if (pick !== null) {
      this.wagers.push({ war: question.war, year: question.year, names: [question.sides[0].name, question.sides[1].name], pick });
      this.guessedAt = this.clock();
      this.ground.altered();
    }
    this.ground.changed();
  }

  /** Looks whether a war that was wagered on is over. */
  private settle(snapshot: WorldSnapshot): void {
    if (this.outcome || this.clock() - this.guessedAt < REVEAL_SECONDS * 1000) return;
    const open = this.wagers.find((w) => w.ended === undefined);
    if (!open) return;
    const war = warsOf(snapshot).find((w) => w.id === open.war);
    if (war && war.ended === undefined) return;
    if (!war) {
      // Too long ago for anyone to remember.
      this.wagers = this.wagers.filter((w) => w !== open);
      return;
    }
    open.ended = war.ended;
    const winner = winnerOf(war);
    open.right = winner === null ? null : winner === open.pick;
    const { right, decided } = tallyOf(this.wagers);
    const [won, lost] = winner === null ? ['', ''] : [open.names[winner], open.names[1 - winner]];
    const long = Math.max(1, Math.round((war.ended ?? war.began!) - war.began!));
    const score = decided > 1 ? ` That makes ${right} right of ${decided}.` : '';
    this.outcome = {
      right: open.right,
      at: this.clock(),
      text: winner === null ? `Nobody won: ${open.names[0]} and ${open.names[1]} made peace after ${long} ${long === 1 ? 'year' : 'years'}, with nothing settled.` : `${open.right ? 'You were right' : 'You were wrong'}: ${won} beat ${lost} in ${long} ${long === 1 ? 'year' : 'years'}.${score}`,
    };
    this.settled = open.war;
    this.crier.drop(open.war);
    this.ground.altered();
    this.ground.changed();
  }

  // ---------------------------------------------------------------- time

  /** Called a few times a second, also while time stands `still`: brings up the next piece of news, and takes down what has had its time. */
  tick(still = false): Shown | null {
    const now = this.clock();
    const passed = Math.min(1, (now - this.ticked) / 1000);
    this.ticked = now;
    if (this.question && !still && (this.question.left -= passed) <= 0) this.guess(null);
    if (this.heirs.length === 0) this.offered = 0;
    else if (!still && !this.fallen && (this.offered += passed) > HEIRS_SECONDS) this.stay();
    if (this.outcome && now - this.outcome.at > OUTCOME_SECONDS * 1000) {
      this.outcome = null;
      this.ground.changed();
    }
    // A war that was over before the guess came is settled as soon as the guess has been looked at.
    this.settle(this.last);
    const open = this.question?.war ?? this.wagers.find((w) => w.ended === undefined)?.war;
    const shown = this.crier.next(now, open, this.question !== null);
    if (shown) this.ground.changed();
    return shown;
  }

  /** How much an event concerns the followed: 2 by name, 1 on their land, 0 not at all. */
  concern(event: Pick<ChronicleEvent, 'text' | 'cell'>): 0 | 1 | 2 {
    return this.look ? concernWith(this.look.standing, this.look.snapshot, event) : 0;
  }

  /** Puts where they stood in years gone by before what is known of them, from pictures of the past. */
  addPast(standings: readonly (Standing | null)[], events: readonly ChronicleEvent[]): void {
    const { tale } = this;
    if (!tale) return;
    const link = tale.line[0];
    const first = tale.course[0]?.[0] ?? Infinity;
    tale.course.unshift(...standings.filter((s): s is Standing => !!s && s.people > 0 && s.year < first).map(pointOf));
    const told: Tiding[] = events
      .filter((e) => e.year < first && e.year >= link.from - 1 && names(e.text, link.name))
      .map((e) => ({ year: e.year, kind: e.kind === 'war' ? 'war' : e.kind === 'peace' ? 'peace' : e.kind === 'plague' ? 'plague' : e.kind === 'faith' ? 'faith' : e.kind === 'collapse' ? 'fall' : 'other', text: e.text, weight: Math.min(4, e.importance + 1), tone: 'plain' as const, cell: e.cell, event: e.id }) satisfies Tiding);
    tale.moments.unshift(...told.slice(-200));
    this.ground.altered();
    this.ground.changed();
  }
}

export const pointOf = (s: Standing): [number, number, number, number, number] => [s.year, Math.round(s.people), s.rank, s.of, Math.round(s.share * 1e5) / 1e5];

function birthOf(who: Who, snapshot: WorldSnapshot): number {
  if (who.kind === 'culture') return snapshot.cultures.find((c) => c.id === who.id)?.born ?? snapshot.year;
  if (who.kind === 'state') return snapshot.polities.find((p) => p.id === who.id)?.founded ?? snapshot.year;
  return snapshot.cities.find((c) => c.id === who.id)?.founded ?? snapshot.year;
}
