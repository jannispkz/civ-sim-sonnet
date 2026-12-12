/**
 * What has happened to the followed between two snapshots, told as theirs. Small things come from
 * comparing the two; the larger ones have a chronicle entry, which is then not told a second time.
 * Nothing here asks the history for anything or changes it.
 */
import { TECHS } from '../history/techs.ts';
import { distanceKm } from '../shared/grid.ts';
import { formatYear } from '../shared/time.ts';
import { scourgeAt, STRIDE } from '../shared/scourge.ts';
import { bearing } from '../shared/war.ts';
import { Cause, type ChronicleEvent, type CityInfo, type Technique, type Tie, type WarCause, type WorldSnapshot } from '../shared/world.ts';
import { reasons } from './diplomacy.ts';
import { called, concernWith, fares, foeOf, leadOf, names, warsNow, type Fight, type Realm, type Standing } from './following.ts';
import { capital, count } from './format.ts';
import { linkAt, nowOf, paceOf, type Point, type Tale, type Tiding, type TidingKind, type Tone } from './tale.ts';

/** A snapshot and how the followed stood in it. */
export interface Look {
  snapshot: WorldSnapshot;
  standing: Standing;
}

export interface Told {
  tidings: Tiding[];
  /** Chronicle entries told as theirs. */
  claimed: Set<number>;
}

const ORDINALS = ['', 'largest', 'second largest', 'third largest', 'fourth largest', 'fifth largest', 'sixth largest', 'seventh largest', 'eighth largest', 'ninth largest', 'tenth largest'];
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const word = (n: number): string => WORDS[n] ?? n.toLocaleString('en-US');
const years = (n: number): string => {
  const whole = Math.max(1, Math.round(n));
  // Round over long spans: nobody counted.
  const told = whole >= 1000 ? Math.round(whole / 100) * 100 : whole >= 200 ? Math.round(whole / 10) * 10 : whole;
  return `${told.toLocaleString('en-US')} ${told === 1 ? 'year' : 'years'}`;
};
const provinces = (n: number): string => `${word(n)} ${n === 1 ? 'province' : 'provinces'}`;

/** "1st", "2nd", "23rd" */
export function nth(n: number): string {
  const tens = n % 100;
  return `${n.toLocaleString('en-US')}${tens > 10 && tens < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;
}

/** "the largest", "the third largest", "23rd" */
export const placeInWorld = (rank: number): string => (ORDINALS[rank] ? `the ${ORDINALS[rank]}` : `the ${nth(rank)} largest`);

/** How a foe measures up: "three times the size", "a third of the size"; empty between equals. */
function measured(odds: number): string {
  if (!(odds > 0)) return '';
  const foe = 1 / odds;
  if (foe >= 1.75) return foe < 2.5 ? 'twice the size' : foe < 10 ? `${word(Math.round(foe))} times the size` : 'more than ten times the size';
  return foe > 0.6 ? '' : foe > 0.42 ? 'half the size' : foe > 0.28 ? 'a third of the size' : foe > 0.08 ? 'far smaller' : 'tiny beside it';
}

/** "a third", of a share */
const partly = (share: number): string => (share > 0.6 ? 'most' : share > 0.42 ? 'half' : share > 0.29 ? 'a third' : share > 0.22 ? 'a quarter' : 'a fifth');

/** How a following speaks of itself: "The Witaith are", "Kojol is". */
export class Voice {
  readonly many: boolean;
  readonly name: string;
  readonly the: string;
  readonly The: string;
  constructor(standing: Pick<Standing, 'who' | 'name'>) {
    this.many = standing.who.kind === 'culture';
    this.name = standing.name;
    this.the = called(standing.who, standing.name);
    this.The = capital(this.the);
  }
  /** Picks the word that agrees. */
  v(many: string, one: string): string {
    return this.many ? many : one;
  }
  get their(): string {
    return this.many ? 'their' : 'its';
  }
}

const PEOPLE_MARKS = [1e5, 2.5e5, 5e5, 1e6, 2.5e6, 5e6, 1e7, 2.5e7, 5e7, 1e8, 2.5e8, 5e8, 1e9, 2e9];
const TOWN_MARKS = [1e3, 5e3, 1e4, 2.5e4, 5e4, 1e5, 2.5e5, 5e5, 1e6, 2.5e6, 5e6, 1e7, 2e7];
const SHARES: [number, string][] = [
  [0.05, 'One person in twenty alive'],
  [0.1, 'One person in ten alive'],
  [0.2, 'One person in five alive'],
  [0.333, 'One person in three alive'],
  [0.5, 'Half of everyone alive'],
];

const MANY: [number, string][] = [
  [1e5, 'a hundred thousand'],
  [2.5e5, 'a quarter of a million'],
  [5e5, 'half a million'],
  [1e6, 'a million'],
  [1e7, 'ten million'],
  [1e8, 'a hundred million'],
  [2.5e8, 'a quarter of a billion'],
  [5e8, 'half a billion'],
  [1e9, 'a billion'],
  [2e9, 'two billion'],
];
const roundly = (n: number): string => MANY.find(([m]) => m === n)?.[1] ?? count(n);

/** "the Path of Thumom" */
const creed = (name: string): string => (/ of | (Way|Creed|Life|Cause|Society)$/.test(name) && !name.startsWith('the ') ? `the ${name}` : name);

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** "Ur" for a town of any size, with its size where that says something. */
const townly = (town: CityInfo): string => (town.population >= 5000 ? `${town.name}, a town of ${count(town.population)},` : town.name);

export class Teller {
  constructor(
    private readonly before: Look,
    private readonly now: Look,
    private readonly tale: Tale,
    /** The chronicle entries since the look before. */
    private readonly events: readonly ChronicleEvent[],
    /** Where a place is, in a word or two, if it has a name. */
    private readonly nameOf: (cell: number) => string,
  ) {
    this.voice = new Voice(now.standing);
    this.year = now.standing.year;
    this.pace = paceOf(now.snapshot);
  }

  private readonly voice: Voice;
  private readonly year: number;
  private readonly pace: number;
  private readonly out: Tiding[] = [];
  private readonly claimed = new Set<number>();

  private say(kind: TidingKind, weight: number, tone: Tone, text: string, extra: Partial<Pick<Tiding, 'cell' | 'event' | 'war' | 'year'>> = {}): void {
    if (weight <= 0) return;
    this.out.push({ year: this.year, kind, text, weight: Math.min(5, weight), tone, cell: this.now.standing.heart, ...extra });
  }

  /** Says a thing only once in the whole tale. */
  private once(key: string): boolean {
    if (key in this.tale.said) return false;
    this.tale.said[key] = this.year;
    return true;
  }

  /** Says a thing again only after so many seconds of watching. */
  private rested(key: string, seconds: number): boolean {
    const last = this.tale.said[key];
    if (last !== undefined && (this.year - last) / this.pace < seconds) return false;
    this.tale.said[key] = this.year;
    return true;
  }

  /** The chronicle entry about a thing, taken so that nobody tells it twice. */
  private claim(test: (event: ChronicleEvent) => boolean): ChronicleEvent | undefined {
    const found = this.events.find((e) => !this.claimed.has(e.id) && test(e));
    if (found) this.claimed.add(found.id);
    return found;
  }

  tell(): Told {
    const { standing } = this.now;
    if (this.before.standing.people > 0 && standing.people > 0) {
      this.wars();
      this.bonds();
      this.rule();
      this.kin();
      this.afar();
      this.towns();
      this.troubles();
      this.faith();
      this.numbers();
      this.ranks();
    } else if (standing.people > 0 && standing.who.kind === 'town') {
      const lord = leadOf(standing);
      this.say('state', 5, 'good', `People are living in ${this.voice.name} again, among the ruins${lord ? `, under ${lord.name}` : ''}.`);
      delete this.tale.said.ruined;
    }
    this.chronicle();
    return { tidings: this.out, claimed: this.claimed };
  }

  // ---------------------------------------------------------------- wars

  /** A state of theirs by name, with what it is to them, which is said only where it is needed (see `speak`). */
  private ours(realm: Pick<Realm, 'id' | 'name'>): string {
    const { who } = this.now.standing;
    const { realms } = this.now.standing.realms.length ? this.now.standing : this.before.standing;
    if (who.kind === 'state') return realm.name;
    const what = who.kind === 'town' ? `which rules ${this.voice.name}` : realms[0]?.id === realm.id && realms.length > 1 ? `the largest state of ${this.voice.the}` : `${realms.length > 1 ? 'a' : 'the only'} state of ${this.voice.the}`;
    return `[${realm.name}|${what}]`;
  }

  /** A sentence of the chronicle, with what their state is to them. */
  private glossed(text: string, realm: Pick<Realm, 'id' | 'name'>): string {
    const at = text.indexOf(realm.name);
    return at < 0 || this.now.standing.who.kind === 'state' || /^( Empire|'|\p{L})/u.test(text.slice(at + realm.name.length)) ? text : text.slice(0, at) + this.ours(realm) + text.slice(at + realm.name.length);
  }

  /** How much of them a state of theirs is: what happens to a small one is small news. */
  private heft(id: number): number {
    const { standing } = this.now;
    const realm = standing.realms.find((r) => r.id === id) ?? this.before.standing.realms.find((r) => r.id === id);
    if (standing.who.kind === 'state') return 0;
    if (standing.who.kind === 'town') return -1;
    const part = (realm?.people ?? 0) / Math.max(1, standing.people);
    return part >= 0.4 ? 0 : part >= 0.15 ? -1 : -2;
  }

  private wars(): void {
    // Told apart by whether the look before knew of them: what a step brings is dated to its beginning.
    const known = new Map(this.before.snapshot.warLog?.map((war) => [war.id, war]));
    const { said } = this.tale;
    for (const fight of this.now.standing.wars) {
      const { war, side } = fight;
      const own = war.sides[side];
      const foe = foeOf(fight);
      const heft = this.heft(own.id);
      const event = (test: RegExp) => this.claim((e) => (e.kind === 'war' || e.kind === 'peace') && names(e.text, own.name) && names(e.text, foe.name) && test.test(e.text))?.id;
      const extra = { war: war.id, cell: war.cell >= 0 ? war.cell : this.now.standing.heart };
      const was = known.get(war.id);
      const over = war.ended !== undefined && (!was || was.ended === undefined);
      const fresh = war.recorded && !was;
      if (fresh && !over) {
        const id = event(/goes to war|begins/);
        this.begins(fight, heft, { ...extra, ...(id === undefined ? null : { event: id }) });
      } else if (over) {
        event(/goes to war|begins/);
        const id = event(/peace|swallows|conquers|great war ends/);
        this.ends(fight, heft, { ...extra, ...(id === undefined ? null : { event: id }) });
      } else if (war.ended === undefined && !fight.among) this.turns(fight, heft, extra);
    }
    // What is said of a war is of no use once it is out of the record.
    for (const key of Object.keys(said)) if (/^turn:/.test(key) && this.year - said[key] > 200) delete said[key];
  }

  private begins(fight: Fight, heft: number, extra: Partial<Tiding>): void {
    const { war, side } = fight;
    const own = war.sides[side];
    const foe = foeOf(fight);
    const pair = `foe:${Math.min(own.id, foe.id)}:${Math.max(own.id, foe.id)}`;
    const last = this.tale.said[pair];
    this.tale.said[pair] = this.year;
    if (fight.among) {
      if (this.rested('among', 45)) this.say('war', 3 + heft, 'bad', `${this.voice.The} are fighting each other: ${war.sides[0].name} has marched on ${war.sides[1].name}, and both are ${this.voice.name}.`, extra);
      return;
    }
    const over = this.nameOf(war.cell);
    const size = measured(fight.odds);
    const us = this.ours(own);
    const prize = over && !names(over, own.name) && !names(over, foe.name) ? ` over ${over}` : '';
    const danger = fight.odds > 0 && fight.odds < 0.6 ? 1 : fight.odds > 2.5 ? -1 : 0;
    if (last !== undefined && this.year - last < 400) {
      this.say('war', 3 + heft + (fight.odds > 8 ? -1 : Math.max(0, danger)), 'bad', `${us} and ${foe.name} are at war again, ${years(this.year - last)} after the last time.${size ? ` ${foe.name} is ${size}.` : ''}`, extra);
      return;
    }
    const { why } = war;
    if (why?.by === 'ally') {
      this.joins(why, side === why.side, us, foe.name, heft, fight.odds, extra);
      return;
    }
    const attacked = side === 1;
    if (why?.by === 'quarrel' && why.betrayal) {
      this.say('war', 4 + heft, 'bad', `${attacked ? foe.name : us} breaks its word and attacks its ally ${attacked ? us : foe.name}${prize}.${size ? ` ${foe.name} is ${size}.` : ''}`, extra);
      return;
    }
    this.say('war', 3 + heft + danger, 'bad', attacked ? `${foe.name} has attacked ${us}${prize}.${size ? ` It is ${size}.` : ''}` : `${us} goes to war with ${foe.name}${prize}.${size ? ` ${foe.name} is ${size}.` : ''}`, extra);
  }

  /** A war begun to stand by a friend. */
  private joins(why: Extract<WarCause, { by: 'ally' }>, ours: boolean, us: string, foe: string, heft: number, odds: number, extra: Partial<Tiding>): void {
    const size = measured(odds);
    const how = size ? ` ${foe} is ${size}.` : '';
    if (ours) this.say('war', 2 + heft, 'plain', `${us} goes to war with ${foe} to stand by ${why.friend}.${how}`, extra);
    else this.say('war', 3 + heft - (odds > 8 ? 2 : odds > 3 ? 1 : 0), 'bad', `${foe} joins the war against ${us}, to stand by ${why.friend}.${how}`, extra);
  }

  // ---------------------------------------------------------------- friends and rivals

  /** Friends who come to their help, and what is sworn and broken. */
  private bonds(): void {
    const lead = leadOf(this.now.standing);
    const was = lead && this.before.standing.realms.find((r) => r.id === lead.id);
    if (!lead || !was) return;
    const { snapshot } = this.now;
    const heft = this.heft(lead.id);
    const us = this.ours(lead);
    const states = new Map(snapshot.polities.map((p) => [p.id, p]));
    const known = new Set(this.before.snapshot.warLog?.map((war) => war.id));
    for (const war of snapshot.warLog ?? []) {
      if (known.has(war.id) || war.ended !== undefined || war.why?.by !== 'ally' || war.why.friend !== lead.name) continue;
      const { side } = war.why;
      const [friend, foe] = [war.names[side], war.names[1 - side]];
      if (war.sides.includes(lead.id)) continue;
      this.claim((e) => e.kind === 'war' && names(e.text, friend) && names(e.text, foe));
      this.say('tie', 4 + heft, 'good', `${friend} keeps its word: it goes to war with ${foe} to stand by ${us}.`, { cell: lead.capital, war: war.id });
    }
    const all = (look: Look): Map<string, Tie> => new Map(look.snapshot.ties?.filter((t) => t.a === lead.id || t.b === lead.id).map((t) => [`${t.kind}:${t.a}:${t.b}`, t]));
    const [old, now] = [all(this.before), all(this.now)];
    const event = (name: string): Partial<Tiding> => {
      const id = this.claim((e) => e.kind === 'treaty' && names(e.text, lead.name) && names(e.text, name))?.id;
      return { cell: lead.capital, ...(id === undefined ? null : { event: id }) };
    };
    for (const [key, tie] of now) {
      const other = states.get(tie.a === lead.id ? tie.b : tie.a);
      if (!other) continue;
      const cold = (t: Tie | undefined): boolean => !!t && (t.why & Cause.ColdWar) !== 0;
      if (tie.kind === 'rivalry' && cold(tie) && !cold(old.get(key))) {
        const second = [...old.values(), ...now.values()].some((t) => t !== tie && t !== old.get(key) && cold(t) && this.tale.said.cold !== undefined);
        this.tale.said.cold = this.year;
        this.say('tie', (second ? 3 : 4) + heft, 'bad', second ? `${us} is in a cold war with ${other.name} as well now.` : `A cold war sets in between ${us} and ${other.name}: both hold the bomb, and neither dares to strike.`, event(other.name));
        continue;
      }
      if (old.has(key)) continue;
      const size = measured(other.population > 0 ? lead.people / other.population : 1);
      const how = size ? ` ${other.name} is ${size}.` : '';
      const great = other.population >= 0.5 * lead.people;
      const [why] = reasons(tie).split(', ');
      if (tie.kind === 'alliance') {
        const extra = event(other.name);
        if (this.rested(`ally:${other.id}`, 60) && (great || this.rested('sworn', 60))) this.say('tie', (great ? 3 : other.population >= 0.1 * lead.people ? 2 : 1) + heft, 'good', `${us} and ${other.name} swear to stand together${why ? `: ${why}` : ''}.${how}`, extra);
      } else if (tie.kind === 'tribute' && tie.b === lead.id) this.say('tie', 4 + heft, 'bad', tie.why & Cause.Beaten ? `Beaten, ${us} keeps its own house and sends tribute to ${other.name}.` : `${us} sends tribute to ${other.name} rather than meet its armies.${how}`, event(other.name));
      else if (tie.kind === 'tribute') this.say('tie', (great ? 4 : 2) + heft, 'good', `${other.name} sends tribute to ${us}.${how}`, event(other.name));
      else if (great && this.rested('rival', 40)) this.say('tie', 2 + heft, 'bad', `${us} and ${other.name} are sworn rivals now${why ? `: ${why}` : ''}.${how}`, event(other.name));
    }
    const fighting = new Set(this.now.standing.wars.filter((f) => f.war.ended === undefined).flatMap((f) => f.war.sides.map((s) => s.id)));
    for (const [key, tie] of old) {
      const other = states.get(tie.a === lead.id ? tie.b : tie.a);
      // A friend that is gone, or turned on them, is told of as that.
      if (now.has(key) || !other) continue;
      const extra = event(other.name);
      if (tie.kind === 'alliance') {
        if (!fighting.has(other.id) && other.population >= 0.3 * lead.people && this.rested('lapse', 40)) this.say('tie', 2 + heft, 'bad', `The alliance of ${us} and ${other.name} is at an end.${[...now.values()].some((t) => t.kind === 'alliance') ? '' : ' They are on their own again.'}`, extra);
      } else if (tie.kind === 'tribute') this.say('tie', (tie.b === lead.id ? 4 : 2) + heft, tie.b === lead.id ? 'good' : 'bad', tie.b === lead.id ? `${us} sends ${other.name} no more tribute.` : `${other.name} sends ${us} no more tribute.`, extra);
      else if (tie.why & Cause.ColdWar) this.say('tie', 4 + heft, 'good', `The cold war between ${us} and ${other.name} is over, ${years(this.year - tie.since)} after it began.`, extra);
    }
    for (const league of snapshot.leagues ?? []) {
      if (league.ended !== undefined || !league.members.includes(lead.id) || this.before.snapshot.leagues?.some((l) => l.id === league.id && l.members.includes(lead.id)) || !this.once(`league:${lead.id}:${league.id}`)) continue;
      const id = this.claim((e) => e.kind === 'treaty' && names(e.text, league.name))?.id;
      this.say('tie', 3 + heft, 'good', `${us} joins the ${league.name}: ${league.members.length} states promise to bring their quarrels there before they take up arms.`, { cell: league.cell, ...(id === undefined ? null : { event: id }) });
    }
  }

  private turns(fight: Fight, heft: number, extra: Partial<Tiding>): void {
    const before = this.before.standing.wars.find((f) => f.war.id === fight.war.id);
    if (!before) return;
    const [was, is] = [fares(before), fares(fight)];
    if (was === is || is === 'even') return;
    const own = fight.war.sides[fight.side];
    const foe = foeOf(fight);
    if (!this.rested(`turn:${fight.war.id}`, 12)) return;
    const [more, less] = [Math.max(own.taken, foe.taken), Math.min(own.taken, foe.taken)];
    const tally = less === 0 ? `${provinces(more)} taken and none given up` : `${provinces(more)} taken to ${word(less)}`;
    if (is === 'behind') this.say('turn', 2 + heft + (was === 'ahead' ? 1 : 0), 'bad', was === 'ahead' ? `The war turns against ${this.ours(own)}: ${foe.name} is ahead now, with ${tally}.` : `${this.ours(own)} is losing ground to ${foe.name}, which has ${provinces(foe.taken)} of its land.`, extra);
    else this.say('turn', 2 + heft + (was === 'behind' ? 1 : 0), 'good', was === 'behind' ? `${this.ours(own)} has turned the war with ${foe.name} round: ${tally}.` : `${this.ours(own)} is gaining on ${foe.name}: ${tally}.`, extra);
  }

  private foeOdds(own: number, foe: number): number {
    const people = (id: number): number => [this.before, this.now].map((l) => l.snapshot.polities.find((p) => p.id === id)?.population ?? 0).find((n) => n > 0) ?? 0;
    return people(foe) > 0 ? people(own) / people(foe) : 1;
  }

  private ends(fight: Fight, heft: number, extra: Partial<Tiding>): void {
    const { war, side } = fight;
    const own = war.sides[side];
    const foe = foeOf(fight);
    const long = years((war.ended ?? this.year) - (war.began ?? this.year));
    const { end } = war;
    const beaten = end && 'side' in end ? end.side : undefined;
    const how = fares(fight);
    if (fight.among) {
      if (end?.how === 'swallowed') this.say('peace', 3 + heft, 'plain', `${war.sides[1 - end.side].name} swallows ${war.sides[end.side].name}: one ${this.voice.name} state where there were two.`, extra);
      return;
    }
    const gained = own.taken - foe.taken;
    const great = Math.abs(gained) >= 8 ? 1 : 0;
    // A great state makes an end of small ones all the time.
    const odds = this.before.standing.wars.find((f) => f.war.id === war.id)?.odds || this.foeOdds(own.id, foe.id);
    const petty = odds > 8 ? 2 : odds > 3 ? 1 : 0;
    if (end?.how === 'swallowed' && beaten !== side) this.say('peace', 4 + heft - petty, 'good', `${this.ours(own)} swallows all that was left of ${foe.name}, after ${long} of war.`, extra);
    else if (beaten === side && end?.how === 'swallowed') return; // Its fall is told on its own.
    else if (end?.how === 'broke') this.say('peace', 3 + heft, beaten === side ? 'bad' : 'good', beaten === side ? `The war with ${foe.name} is over, because ${this.ours(own)} has fallen apart.` : `${foe.name} falls apart, and its war with ${this.ours(own)} is over after ${long}.`, extra);
    else if (end?.how === 'gone' && beaten !== side) this.say('peace', 3 + heft - petty, 'good', `${foe.name} is no more, and ${this.ours(own)} is at peace after ${long}.`, extra);
    else if (end?.how === 'ally' && own.taken === foe.taken) this.say('peace', 1 + heft, 'plain', `${this.ours(own)} and ${foe.name} lay down their arms: the friend's war it was fought for is over.`, extra);
    else if (how === 'ahead') this.say('peace', 3 + heft + great - petty, 'good', `${this.ours(own)} wins the war with ${foe.name} after ${long}, and keeps ${gained > 0 ? provinces(gained) : 'what it had'}.`, extra);
    else if (how === 'behind') this.say('peace', 3 + heft + great, 'bad', `${this.ours(own)} loses the war with ${foe.name} after ${long}${gained < 0 ? `, and gives up ${provinces(-gained)}` : ''}.`, extra);
    else this.say('peace', 2 + heft, 'plain', `${this.ours(own)} and ${foe.name} make peace after ${long}. Nothing has changed but the graves.`, extra);
  }

  // ---------------------------------------------------------------- who rules

  private rule(): void {
    const { standing } = this.now;
    const { standing: past } = this.before;
    const lead = leadOf(standing);
    const { who } = standing;
    if (who.kind === 'culture') this.realms(past, standing);
    if (who.kind === 'town') this.masters(past, standing);
    if (!lead) return;
    const was = past.realms.find((r) => r.id === lead.id);
    if (!was) return;
    const heft = who.kind === 'state' ? 0 : -1;
    const cell = lead.capital;
    if (was.government !== lead.government) {
      const event = this.claim((e) => (e.kind === 'revolution' || e.kind === 'empire' || e.kind === 'state') && names(e.text, lead.name));
      const upheaval = event?.kind === 'revolution';
      const grand = lead.government === 'empire' || upheaval;
      const shaken = lead.government === 'empire' && this.year - (lead.state.affairs?.broke?.year ?? -Infinity) < 80;
      // An empire that has just lost half its land is not called one again as if it had risen.
      if (shaken) this.once(`rule:${lead.id}:empire`);
      else if (event && grand) this.say('rule', 4 + heft, 'plain', this.glossed(event.text, lead), { cell, event: event.id });
      else if (this.once(`rule:${lead.id}:${lead.government}`)) this.say('rule', (grand ? 4 : 2) + heft, lead.government === 'empire' ? 'good' : 'plain', `${this.ours(lead)} is ${/^[aeiou]/.test(lead.government) ? 'an' : 'a'} ${lead.government} now, under ${lead.ruler}.`, { cell, ...(event ? { event: event.id } : null) });
    } else if (was.ruler !== lead.ruler && this.rested('ruler', 22)) {
      const temper = this.temper(lead);
      this.say('ruler', (temper ? 2 : 1) + heft, 'plain', temper ? `${lead.ruler} now rules ${this.ours(lead)}: ${temper}.` : `${lead.ruler} follows ${was.ruler} at the head of ${this.ours(lead)}.`, { cell });
    }
    if (was.overlord !== lead.overlord) {
      const lord = this.now.snapshot.polities.find((p) => p.id === lead.overlord)?.name;
      const old = this.before.snapshot.polities.find((p) => p.id === was.overlord)?.name;
      if (lord) this.say('rule', 4 + heft, 'bad', `${this.ours(lead)} has bowed to ${lord}, and answers to it now.`, { cell });
      else if (old) this.say('rule', 4 + heft, 'good', `${this.ours(lead)} answers to nobody now: it is free of ${old}.`, { cell });
    }
    const broke = lead.state.affairs?.broke;
    if (broke && broke.year !== was.state.affairs?.broke?.year) {
      // The people it has lost are told of here.
      this.tale.said.loss = this.year;
      const event = this.claim((e) => (e.kind === 'collapse' || e.kind === 'revolution') && names(e.text, lead.name));
      const kept = lead.people / Math.max(1, was.people);
      this.say('fall', 5 + heft, 'bad', event ? this.glossed(event.text, lead) : `${this.ours(lead)} breaks apart, and keeps only the country round its capital${kept < 0.9 ? `, with ${partly(kept)} of its people` : ''}.`, { cell, ...(event ? { event: event.id } : null) });
    }
    this.perils(lead, was, heft);
  }

  /** What a new ruler is known for, if for anything. */
  private temper(realm: Realm): string {
    const traits = realm.state.affairs?.traits;
    if (!traits) return '';
    const [martial, admin, zeal, curiosity] = traits;
    const fighting = warsNow(this.now.standing).some((f) => f.war.sides[f.side].id === realm.id);
    const known: [number, string][] = [
      [martial - 0.7, fighting ? 'a born warrior, with a war to fight' : 'a born warrior, in search of a war'],
      [0.25 - martial, fighting ? 'no soldier, though there is a war on' : 'a lover of peace'],
      [admin - 0.75, 'a careful ruler, who holds things together'],
      [0.22 - admin, 'careless, and the country feels it'],
      [zeal - 0.8, 'fierce in matters of faith'],
      [curiosity - 0.8, 'curious about everything new'],
    ];
    const [by, words] = known.sort((a, b) => b[0] - a[0])[0];
    return by > 0 ? words : '';
  }

  private perils(lead: Realm, was: Realm, heft: number): void {
    const [now, then] = [lead.state.affairs, was.state.affairs];
    if (!now?.perils) return;
    const fresh = now.perils.filter((p) => !then?.perils?.includes(p));
    if (fresh.includes('breakup') && this.rested('peril', 60)) this.say('peril', 3 + heft, 'bad', `${this.ours(lead)} is close to breaking apart. Its people have had enough.`, { cell: lead.capital });
    else if (fresh.includes('revolution') && this.rested('peril', 60)) {
      const key = `revolt:${lead.id}`;
      const last = this.tale.said[key];
      this.tale.said[key] = this.year;
      // It has come to nothing before, so it is smaller news.
      this.say('peril', (last === undefined ? 3 : 2) + heft, 'bad', last === undefined ? `There is talk of revolution in ${this.ours(lead)}.` : `${this.ours(lead)} is restless again, ${years(this.year - last)} after the last talk of revolution.`, { cell: lead.capital });
    }
    else if (fresh.includes('vast') && this.rested('vast', 200)) this.say('peril', 2 + heft, 'plain', `${this.ours(lead)} has grown so vast that no one is sure it can be held.`, { cell: lead.capital });
  }

  /** The states of a people: the first, the largest and the last. */
  private realms(past: Standing, now: Standing): void {
    const [first, lead] = [past.realms[0], now.realms[0]];
    if (lead && !first) {
      const event = this.claim((e) => e.kind === 'state' && names(e.text, lead.name));
      const again = !this.once('realm');
      const seat = this.nameOf(lead.capital);
      this.say('state', again ? 4 : 5, 'good', `${this.voice.The} have a state of their own${again ? ' once more' : ' for the first time'}: ${lead.name}, under ${lead.ruler}${seat ? `, ruled from ${seat}` : ''}.`, { cell: lead.capital, ...(event ? { event: event.id } : null) });
      return;
    }
    if (first && !lead) {
      const lord = now.under ?? null;
      this.claim((e) => names(e.text, first.name));
      this.say('fall', 5, 'bad', `${first.name}, the last state of ${this.voice.the}, is gone.${lord ? ` Most of them live under ${lord.name} now.` : ''}`, { cell: first.capital });
      return;
    }
    if (!lead || !first) return;
    const gone = past.realms.filter((r) => r.people > 0.15 * past.people && !this.now.snapshot.polities.some((p) => p.id === r.id));
    for (const realm of gone) {
      const event = this.claim((e) => names(e.text, realm.name) && /conquers|swallows|joins|annexes|gates|merge/.test(e.text));
      const seat = this.now.snapshot.polities.find((p) => p.id === this.now.snapshot.cells.polity[realm.capital])?.name;
      this.say('fall', 4, 'bad', event ? this.glossed(event.text, realm) : `${realm.name}, ${realm.id === first.id ? 'the largest' : 'a great'} state of ${this.voice.the}, is gone.${seat ? ` ${seat} rules where it ruled.` : ''}`, { cell: realm.capital, ...(event ? { event: event.id } : null) });
    }
    if (lead.id !== first.id && gone.length === 0 && lead.people > 1.1 * (now.realms[1]?.people ?? 0) && this.rested('lead', 25)) this.say('state', 2, 'plain', `${lead.name} is the largest state of ${this.voice.the} now, ahead of ${now.realms[1]?.name ?? first.name}.`, { cell: lead.capital });
    if (now.under && !past.under && this.rested('under', 120)) this.say('state', 4, 'bad', `Most of ${this.voice.the} now live under ${now.under.name}, a state of strangers.`, { cell: now.heart });
    if (past.under && !now.under && this.rested('freed', 120)) this.say('state', 3, 'good', `${this.voice.The} are their own masters again: most no longer live under ${past.under.name}.`, { cell: now.heart });
  }

  /** The state a town belongs to. */
  private masters(past: Standing, now: Standing): void {
    const [old, lord] = [past.realms[0], now.realms[0]];
    const [was, town] = [past.towns[0], now.towns[0]];
    if (was && town && old && lord && old.id === lord.id && was.capital !== town.capital) {
      this.say('rule', 4, town.capital ? 'good' : 'bad', town.capital ? `${town.name} is the capital of ${lord.name} now.` : `${lord.name} is ruled from ${this.nameOf(lord.capital) || 'elsewhere'} now. ${town.name} is no longer the capital.`);
    }
    if (old?.id === lord?.id) return;
    const event = this.claim((e) => names(e.text, this.voice.name) && /falls to|sacked|founds|seat of/.test(e.text));
    const extra = event ? { event: event.id } : {};
    if (!lord) this.say('state', 3, 'plain', `${old.name} has let go of ${this.voice.name}. No state rules it.`, extra);
    else if (!old) this.say('state', 4, 'good', lord.founded >= past.year && town?.capital ? `${lord.ruler} founds ${lord.name}, with ${this.voice.name} for its capital.` : `${this.voice.name} belongs to a state now: ${lord.name}.`, extra);
    else if (town?.capital && lord.founded >= past.year) this.say('state', 4, 'good', `${this.voice.name} has broken with ${old.name}. It is the capital of ${lord.name} now, under ${lord.ruler}.`, extra);
    else {
      const taken = past.wars.some((f) => f.war.sides.some((s) => s.id === lord.id));
      this.say('town', taken ? 4 : 3, 'plain', taken ? `${this.voice.name} falls to ${lord.name}. It had belonged to ${old.name}.` : `${this.voice.name} passes from ${old.name} to ${lord.name}.`, extra);
    }
  }

  /** Part of a people that has become another. It is no loss of life, and is not told as one. */
  private kin(): void {
    const { standing, snapshot } = this.now;
    if (standing.who.kind !== 'culture') return;
    const before = new Set(this.before.snapshot.cultures.map((c) => c.id));
    const born = snapshot.cultures.filter((c) => c.parent === standing.who.id && !before.has(c.id));
    if (!born.length) return;
    const child = standing.table.filter((r) => born.some((c) => c.id === r.id))[0];
    if (!child) return;
    const event = this.claim((e) => e.text.includes('a people of their own') && names(e.text, child.name));
    const share = child.people / (child.people + standing.people);
    this.tale.said.loss = this.year;
    const where = event ? this.nameOf(event.cell) : '';
    const near = where ? ` near ${where}` : '';
    const held = Object.keys(this.tale.said).find((k) => k.startsWith('rank:'));
    const told = held ? Number(held.slice(5)) : standing.rank;
    if (held) delete this.tale.said[held];
    this.tale.said[`rank:${standing.rank}`] = this.year;
    const left = standing.rank - told >= 3 ? ` That leaves ${this.voice.the} ${nth(standing.rank)} in the world.` : '';
    const extra = event ? { cell: event.cell, event: event.id } : {};
    if (share >= 0.15) this.say('kin', share >= 0.3 ? 4 : 3, 'bad', `${capital(partly(share))} of ${this.voice.the}, living${near || ' far off'}, have become a people of their own: the ${child.name}.${left}`, extra);
    else this.say('kin', this.rested('kin', 60) ? 2 : 1, 'plain', `Some of ${this.voice.the}${near} have lived apart so long that they are a people of their own: the ${child.name}.`, extra);
  }

  /** What has begun elsewhere and not yet among them: the first fields, and the first state. */
  private afar(): void {
    const { standing, snapshot } = this.now;
    if (standing.who.kind !== 'culture') return;
    for (const event of this.events) {
      if (event.cell < 0) continue;
      const folk = snapshot.cultures.find((c) => c.id === snapshot.cells.culture[event.cell]);
      if (!folk || folk.id === standing.who.id) continue;
      const km = distanceKm(event.cell, standing.heart);
      const way = `${count(Math.round(km / 100) * 100)} km to the ${COMPASS[Math.round((bearing(standing.heart, event.cell) / (2 * Math.PI)) * 8 + 8) % 8]}`;
      if (event.kind === 'farming' && event.importance >= 2 && !('art:farming' in this.tale.said) && 'arts' in this.tale.said && km > 100 && km < 6000 && this.rested('afar:farming', 60)) this.say('art', 3, 'plain', `The ${folk.name}, ${way}, have begun to sow fields. ${this.voice.The} still hunt and gather.`, { cell: event.cell });
      else if (event.kind === 'state' && event.importance === 3 && !standing.realms.length && this.once('afar:state')) this.say('state', 3, 'plain', `The first state in the world has risen among the ${folk.name}, ${way}. ${this.voice.The} have no ruler yet.`, { cell: event.cell });
    }
  }

  // ---------------------------------------------------------------- towns

  private towns(): void {
    const { standing, snapshot } = this.now;
    const { who } = standing;
    if (who.kind === 'town') {
      const [was, town] = [this.before.standing.towns[0], standing.towns[0]];
      if (was && town && was.name !== town.name) this.say('town', 3, 'plain', `${was.name} has a new name: ${town.name}.`);
      return;
    }
    const own = new Set(standing.realms.map((r) => r.id));
    const before = new Map(this.before.snapshot.cities.map((c) => [c.id, c]));
    const states = new Map(snapshot.polities.map((p) => [p.id, p]));
    const past = new Set(this.before.standing.realms.map((r) => r.id));
    const largest = this.before.standing.towns[0]?.population ?? 0;
    let lost: [CityInfo, CityInfo, number] | null = null;
    let won: [CityInfo, CityInfo, number] | null = null;
    for (const town of snapshot.cities) {
      const was = before.get(town.id);
      if (!was || was.polity === town.polity) continue;
      const weight = (was.capital ? 3 : 1) * was.population;
      // A town that goes to another of their own states, or to one risen among them, is not lost to them.
      if (past.has(was.polity) && !own.has(town.polity) && states.has(town.polity) && own.has(was.polity) && (!lost || weight > lost[2])) lost = [was, town, weight];
      if (own.has(town.polity) && past.has(town.polity) && !past.has(was.polity) && was.polity !== 0 && (!won || weight > won[2])) won = [was, town, weight];
    }
    const at = (id: number): boolean => standing.wars.some((f) => f.war.sides.some((s) => s.id === id));
    const name = (id: number): string => states.get(id)?.name ?? this.before.snapshot.polities.find((p) => p.id === id)?.name ?? 'another state';
    if (lost) {
      const [was, town] = lost;
      const event = this.claim((e) => e.kind === 'war' && names(e.text, town.name));
      const foe = name(town.polity);
      const extra = { cell: town.cell, ...(event ? { event: event.id } : null) };
      const heft = this.heft(was.polity);
      if (was.capital) this.say('town', 4 + heft, 'bad', `The capital has fallen: ${foe} takes ${townly(was)} from ${this.ours({ id: was.polity, name: name(was.polity) })}.`, extra);
      else if (was.population > 0.2 * largest && was.population >= 2000 && this.rested('lost', 10)) this.say('town', (was.population > 0.5 * largest ? 3 : 2) + heft, 'bad', at(town.polity) ? `${this.ours({ id: was.polity, name: name(was.polity) })} loses ${townly(was)} to ${foe}.` : `${town.name} is lost to ${foe}.`, extra);
    }
    if (won) {
      const [was, town] = won;
      const event = this.claim((e) => e.kind === 'war' && names(e.text, town.name));
      const foe = name(was.polity);
      const extra = { cell: town.cell, ...(event ? { event: event.id } : null) };
      const heft = this.heft(town.polity);
      const us = this.ours({ id: town.polity, name: name(town.polity) });
      const odds = this.foeOdds(town.polity, was.polity);
      if (was.capital) this.say('town', (odds > 3 ? 2 : odds > 1.2 ? 3 : 4) + heft, 'good', `${us} has taken ${was.name}, the capital of ${foe}.`, extra);
      else if (was.population > 0.2 * largest && was.population >= 2000 && this.rested('won', 10)) this.say('town', 2 + heft, 'good', `${us} takes ${townly(was)} from ${foe}.`, extra);
    }
    if (who.kind === 'state') {
      const [was, lead] = [this.before.standing.realms[0], standing.realms[0]];
      if (was && lead && was.capital !== lead.capital && !lost?.[0].capital && this.rested('seat', 30)) {
        const seat = this.nameOf(lead.capital);
        if (seat) this.say('rule', 2, 'plain', `${lead.name} is ruled from ${seat} now.`, { cell: lead.capital });
      }
    }
    const [was, top] = [this.before.standing.towns[0], standing.towns[0]];
    if (top) {
      const mark = [1e4, 1e5, 1e6, 1e7].filter((m) => top.population >= m).at(-1);
      const opening = this.once('towned');
      if (mark && this.once(`town:${mark}`) && was && !opening) {
        const people = roundly(mark) === count(mark) ? count(mark) : roundly(mark);
        const event = this.claim((e) => e.kind === 'city' && names(e.text, top.name) && /first city of|passes/.test(e.text));
        // The chronicle's weightiest news of a city is that there was none so large before.
        if (event && event.importance >= 3) this.say('town', 5, 'good', `First in the world: ${top.name}, a city of ${this.voice.the}, holds ${people} people.`, { cell: top.cell, event: event.id });
        else this.say('town', mark >= 1e5 ? 3 : 2, 'good', `${top.name} is the first town of ${this.voice.the} to hold ${people} people.`, { cell: top.cell, ...(event ? { event: event.id } : null) });
      }
    }
  }

  // ---------------------------------------------------------------- sickness and hunger

  private troubles(): void {
    const { standing, snapshot } = this.now;
    const { standing: past } = this.before;
    const record = snapshot.scourges;
    const own = standing.who.kind === 'culture' ? snapshot.cells.culture : snapshot.cells.polity;
    const here = (cell: number): boolean => (standing.who.kind === 'town' ? distanceKm(cell, standing.heart) < 60 : own[cell] === standing.who.id);
    const toll = new Map<number, { strikes: number; dead: number; worst: number; top: number; name?: string; plague: boolean }>();
    if (record)
      for (let i = record.strikes.length - STRIDE; i >= 0; i -= STRIDE) {
        if (record.strikes[i] < past.year) break;
        const s = scourgeAt(record, i);
        if (!here(s.cell)) continue;
        const t = toll.get(s.outbreak) ?? { strikes: 0, dead: 0, worst: s.cell, top: 0, name: s.name, plague: s.kind === 'plague' };
        t.strikes++;
        t.dead += s.dead;
        if (s.dead > t.top) [t.worst, t.top] = [s.cell, s.dead];
        toll.set(s.outbreak, t);
      }
    const worst = (plague: boolean) => [...toll].filter(([, t]) => t.plague === plague).sort((a, b) => b[1].dead - a[1].dead)[0];
    const plague = worst(true);
    if (plague && standing.sick >= 0.2) {
      const [outbreak, t] = plague;
      const kills = t.dead / t.strikes;
      const key = `sick:${outbreak}`;
      const seen = this.tale.said[key];
      if (kills >= 0.02 && this.rested(key, 45) && this.rested('sick', kills >= 0.15 ? 20 : kills >= 0.06 ? 40 : 70)) {
        const name = capital(t.name ?? 'a sickness nobody can name');
        const event = this.claim((e) => e.kind === 'plague' && (!t.name || e.text.toLowerCase().includes(t.name.toLowerCase())));
        const one = kills >= 0.09 ? `one in ${word(Math.max(2, Math.round(1 / kills)))}` : `${Math.round(kills * 100)} in a hundred`;
        this.say('plague', kills >= 0.15 ? 4 : kills >= 0.06 ? 3 : 2, 'bad', seen === undefined ? `${name} has reached ${this.voice.the}. It kills ${one} wherever it comes.` : `${name} is back among ${this.voice.the}, ${years(this.year - seen)} on, and kills ${one}.`, event ? { event: event.id } : {});
      }
    }
    const famine = worst(false);
    const fed = this.tale.said.hunger;
    if (famine && standing.hungry >= 0.2 && standing.hungry > past.hungry && this.rested('hunger', 35)) {
      const { dead, strikes, worst: cell } = famine[1];
      const kills = dead / strikes;
      this.claim((e) => e.kind === 'famine' && here(e.cell));
      const { who } = standing;
      const whom = who.kind === 'town' ? `round ${this.voice.the}` : `for ${standing.hungry > 0.6 ? 'most' : 'many'} ${who.kind === 'state' ? 'in' : 'of'} ${this.voice.the}`;
      const near = who.kind === 'town' ? '' : this.nameOf(cell);
      const among = `${who.kind === 'culture' ? 'among' : 'in'} ${this.voice.the}`;
      // Hunger comes often in a long history, so it is not told in the same words each time.
      const text =
        fed === undefined || (!near && this.year - fed > 400)
          ? `The harvests have failed ${whom}, and people are starving.`
          : this.year - fed <= 150 || !near
            ? `Famine is back ${among}, ${years(this.year - fed)} after the last.`
            : kills >= 0.08
              ? `The fields near ${near} are bare. One in ${word(Math.max(2, Math.round(1 / kills)))} starves there, and hunger spreads ${among}.`
              : [`A run of bad harvests near ${near} brings hunger to ${this.voice.the}.`, `The weather turns against the fields round ${near}, and bread runs short ${among}.`, `Seed corn is eaten near ${near}: there is hunger ${among}.`][Math.abs(Math.round(this.year)) % 3];
      this.say('famine', kills >= 0.08 || standing.hungry > 0.6 ? 3 : 2, 'bad', text);
    }
  }

  // ---------------------------------------------------------------- faith

  private faith(): void {
    const { faith } = this.now.standing;
    if (!faith || faith.share < 0.5) return;
    const key = 'faith';
    const held = Object.keys(this.tale.said).find((k) => k.startsWith('creed:'));
    if (held === `creed:${faith.id}`) return;
    if (held) delete this.tale.said[held];
    this.tale.said[`creed:${faith.id}`] = this.year;
    if (!held || !this.rested(key, 20)) return;
    const event = this.claim((e) => e.kind === 'faith' && e.text.includes(faith.name) && concernWith(this.now.standing, this.now.snapshot, e) > 0);
    this.say('faith', 3, 'plain', `Most ${this.voice.many ? `${this.voice.name} now follow` : `people in ${this.voice.name} now follow`} ${creed(faith.name)}.`, event ? { event: event.id } : {});
  }

  // ---------------------------------------------------------------- how many they are

  private numbers(): void {
    const { standing } = this.now;
    const { people, who } = standing;
    const marks = who.kind === 'town' ? TOWN_MARKS : PEOPLE_MARKS;
    const passed = marks.filter((m) => people >= m).at(-1);
    // What they already are when they are first followed is no news.
    if (this.once('counted')) {
      for (const m of marks) if (people >= m) this.tale.said[`many:${m}`] ??= this.year;
      SHARES.forEach(([share], i) => standing.share >= share && (this.tale.said[`share:${i}`] ??= this.year));
      return;
    }
    if (passed && !(`many:${passed}` in this.tale.said)) {
      for (const m of marks) if (m <= passed) this.tale.said[`many:${m}`] ??= this.year;
      const half = this.whenHalf(people);
      const round = /^1(0*)$/.test(String(passed));
      const since = half && this.year - half > 5 ? `, twice as many as ${years(this.year - half)} ago` : '';
      this.say('people', round ? 3 : 2, 'good', who.kind === 'town' ? `${this.voice.name} is a ${passed >= 1e5 ? 'city' : 'town'} of ${roundly(passed)} people now${since}.` : this.voice.many ? `There are ${roundly(passed)} ${this.voice.name} now${since}.` : `${roundly(passed) === count(passed) ? count(passed) : capital(roundly(passed))} people live in ${this.voice.name} now${since}.`);
    }
    if (who.kind !== 'town')
      for (let i = SHARES.length - 1; i >= 0; i--) {
        const [share, words] = SHARES[i];
        if (standing.share < share || `share:${i}` in this.tale.said) continue;
        for (let j = 0; j <= i; j++) this.tale.said[`share:${j}`] ??= this.year;
        this.say('people', i >= 1 ? 4 : 3, 'good', this.voice.many ? `${words} is one of ${this.voice.the}.`.replace(/Half of everyone alive is one of/, 'Half of everyone alive belongs to') : `${words} lives in ${this.voice.name}.`);
        break;
      }
    // The most they have been since a loss was last told.
    const from = this.tale.said.loss ?? -Infinity;
    let top: Point | null = null;
    for (const p of this.tale.course) if (p[0] >= from && (!top || p[1] >= top[1])) top = p;
    if (top && people < 0.72 * top[1] && (this.year - top[0]) / this.pace < 150) {
      const left = people / top[1];
      const gone = left < 0.36 ? 'two of every three' : left < 0.55 ? 'half' : left < 0.68 ? 'a third' : 'a quarter';
      this.tale.said.loss = this.year;
      this.say('people', left < 0.55 ? 4 : 3, 'bad', `${this.voice.The} ${this.voice.v('have', 'has')} lost ${gone} of ${this.voice.their} people in ${years(this.year - top[0])}.`);
    }
  }

  private whenHalf(people: number): number | null {
    const { course } = this.tale;
    for (let i = course.length - 1; i >= 0; i--) if (course[i][1] > 0 && course[i][1] <= people / 2) return course[i][0];
    return null;
  }

  /** Passing others and being passed. Close calls wait until they are clear. */
  private ranks(): void {
    const { standing } = this.now;
    const { rank, people, table } = standing;
    if (!rank) return;
    const noun = standing.who.kind === 'culture' ? 'people' : standing.who.kind === 'state' ? 'state' : 'town';
    const held = Object.keys(this.tale.said).find((k) => k.startsWith('rank:'));
    const told = held ? Number(held.slice(5)) : rank;
    const settle = (n: number): void => {
      if (held) delete this.tale.said[held];
      this.tale.said[`rank:${n}`] = this.year;
    };
    if (!held) return settle(rank);
    const best = Number(Object.keys(this.tale.said).find((k) => k.startsWith('best:'))?.slice(5) ?? told);
    const steps = [1, 2, 3, 5, 10, 20, 50, 100];
    const v = (many: string, one: string): string => this.voice.v(many, one);
    if (rank < told) {
      const beaten = table[rank];
      if (!beaten || people < 1.03 * beaten.people) return;
      const step = steps.find((s) => rank <= s && told > s);
      // Higher than they ever were is news. Winning back what they had is less, and a climb within the crowd least.
      const record = rank < best;
      const grade = rank === 1 ? (record ? 5 : 3) : step === undefined ? 1 : !record ? 2 : step <= 3 ? 4 : step <= 10 ? 3 : 2;
      if (grade < 4 && !this.rested('passing', step === undefined ? 50 : record ? 18 : 40)) return;
      settle(rank);
      if (record) {
        delete this.tale.said[`best:${best}`];
        this.tale.said[`best:${rank}`] = this.year;
      }
      const passed = `${this.voice.The} ${v('have', 'has')} passed ${this.named(beaten.name)}`;
      this.say('rank', grade, 'good', rank === 1 ? `${passed}${record ? ' to become' : ', and are again'} the largest ${noun} in the world.`.replace(', and are', this.voice.many ? ', and are' : ', and is') : rank <= 10 ? `${passed}, and ${v('are', 'is')} now ${placeInWorld(rank)} ${noun} in the world.` : `${passed}: ${nth(rank)} in the world now, up from ${nth(told)}.`);
    } else if (rank > told) {
      const rival = table[rank - 2];
      if (!rival || rival.people < 1.03 * people) return;
      const step = steps.find((s) => told <= s && rank > s);
      const grade = told === 1 ? (this.once('dethroned') ? 4 : 3) : step === undefined ? 1 : step === 10 ? 3 : 2;
      if (grade < 4 && !this.rested('passed', step === undefined ? 50 : 40)) return;
      settle(rank);
      const passed = `${this.named(rival.name, true)} ${v('have', 'has')} overtaken ${this.voice.the}`;
      this.say('rank', grade, 'bad', told === 1 ? `${passed}, ${v('who are', 'which is')} no longer the largest ${noun} in the world.` : rank <= 10 ? `${passed}, now ${placeInWorld(rank)} ${noun} in the world.` : `${passed}, now ${nth(rank)} and down from ${nth(told)}.`);
    } else this.chase(noun);
  }

  /** Someone close ahead who can be caught, or close behind who is catching up. */
  private chase(noun: string): void {
    const { rank, people, table, who } = this.now.standing;
    if (rank > 12) return;
    const before = new Map(this.before.standing.table.map((r) => [r.id, r.people]));
    const pace = (r: { id: number; people: number }): number => r.people / Math.max(1, before.get(r.id) ?? r.people);
    const own = pace({ id: who.id, people });
    const [ahead, behind] = [table[rank - 2], table[rank]];
    if (behind && behind.people > 0.93 * people && pace(behind) > own && this.rested(`chase:${behind.id}`, 150) && this.rested('chase', 45)) this.say('rank', 2, 'bad', `${this.named(behind.name, true)} ${this.voice.v('are', 'is')} close behind ${this.voice.the} and growing faster.`);
    else if (ahead && people > 0.93 * ahead.people && own > pace(ahead) && this.rested(`chase:${ahead.id}`, 150) && this.rested('chase', 45)) this.say('rank', 2, 'good', `${this.voice.The} ${this.voice.v('are', 'is')} catching up with ${this.named(ahead.name)}, ${placeInWorld(rank - 1)} ${noun} in the world.`);
  }

  private named(name: string, start = false): string {
    const told = this.voice.many ? `the ${name}` : name;
    return start ? capital(told) : told;
  }

  // ---------------------------------------------------------------- what the chronicle tells

  /** What else the chronicle has on them, in its own words. */
  private chronicle(): void {
    const { standing, snapshot } = this.now;
    const past = this.before;
    const lead = leadOf(standing);
    for (const event of this.events) {
      if (this.claimed.has(event.id) || event.kind === 'invention' || event.kind === 'industry') continue;
      const concern = Math.max(concernWith(standing, snapshot, event), concernWith(past.standing, past.snapshot, event));
      if (concern === 0) continue;
      // Wars of theirs, sickness and hunger are told by what they do to them, above.
      if (event.kind === 'war' || event.kind === 'peace' || event.kind === 'treaty' || event.kind === 'plague' || event.kind === 'famine') {
        if (concern === 2 || event.importance < 3) this.claimed.add(event.id);
        continue;
      }
      // A look in on one village: its numbers would be taken for those of them all.
      if (event.kind === 'milestone' && event.importance === 1 && (/\d/.test(event.text) || event.text.includes('a people of their own'))) continue;
      const weight = event.act ? 5 : Math.min(4, event.importance + (concern === 2 ? 1 : 0) + (event.importance === 3 ? 1 : 0));
      if (event.importance === 1 && !this.rested(`local:${event.kind}`, 40)) continue;
      const freed = /declare themselves free/.test(event.text);
      if (freed && !this.rested('colony', 70)) {
        this.claimed.add(event.id);
        continue;
      }
      // The great turns of the world stay with the line that tells of those.
      if (!event.fork && !event.act) this.claimed.add(event.id);
      else continue;
      this.say(event.kind === 'faith' ? 'faith' : event.kind === 'farming' ? 'art' : event.kind === 'state' || event.kind === 'city' ? 'state' : event.kind === 'collapse' ? 'fall' : 'other', weight - (standing.who.kind === 'culture' && concern === 1 && event.importance === 1 ? 1 : 0), event.kind === 'disaster' || event.kind === 'collapse' || freed ? 'bad' : 'plain', lead ? this.glossed(event.text, lead) : event.text, { cell: event.cell >= 0 ? event.cell : standing.heart, event: event.id });
    }
  }
}

// ---------------------------------------------------------------- when nothing happens

/** Seconds before the same small thing is mentioned again. */
const LULL_AGAIN = 260;

/** Something worth a glance while nothing happens to them: the war that drags on, the next to pass, how long the peace has held. */
export function lull(look: Look, tale: Tale): Tiding | null {
  const { standing, snapshot } = look;
  const { who, people, rank, table, year } = standing;
  if (people <= 0) return null;
  const voice = new Voice(standing);
  const lead = leadOf(standing);
  const pace = paceOf(snapshot);
  const facts: [key: string, text: string | false | undefined][] = [];
  const [fight] = warsNow(standing).filter((f) => !f.among);
  if (fight?.war.began !== undefined) {
    const { war, side } = fight;
    const long = year - fight.war.began;
    const [ours, theirs] = [war.sides[side], war.sides[1 - side]];
    const toll = `${ours.taken ? `${ours.name} has taken ${provinces(ours.taken)}` : `${ours.name} has taken nothing`}, ${theirs.taken ? `${theirs.name} ${word(theirs.taken)}` : `${theirs.name} nothing`}`;
    facts.push([`war:${war.id}`, long >= 2 && `The war with ${theirs.name} is ${years(long)} old. ${toll}.`]);
  }
  const noun = who.kind === 'culture' ? 'people' : who.kind === 'state' ? 'state' : 'town';
  const named = (name: string): string => (voice.many ? `the ${name}` : name);
  const ahead = table[rank - 2];
  const behind = table[rank];
  if (ahead && ahead.people < 1.6 * people) facts.push(['ahead', `${capital(count(ahead.people - people))} more people and ${voice.the} would pass ${named(ahead.name)}, ${placeInWorld(rank - 1)} ${noun} in the world.`]);
  if (behind && behind.people > 0.7 * people) facts.push(['behind', `${capital(named(behind.name))} ${voice.v('are', 'is')} next behind ${voice.the}, with ${count(people - behind.people)} fewer people.`]);
  if (lead && !fight) {
    const own = snapshot.warLog?.filter((w) => w.ended !== undefined && w.sides.includes(lead.id)) ?? [];
    const since = own.length ? Math.max(...own.map((w) => w.ended!)) : NaN;
    facts.push(['peace', year - since >= 12 && `${lead.name} has been at peace for ${years(year - since)}.`]);
  }
  const [town, second] = standing.towns;
  if (who.kind !== 'town' && town && second && town.population >= 2000) facts.push(['city', `${town.name} is the largest town of ${voice.the}, with ${count(town.population)} people. ${second.name} comes next, with ${count(second.population)}.`]);
  let top: Point | null = null;
  for (const p of tale.course) if (!top || p[1] > top[1]) top = p;
  if (top && people < 0.8 * top[1] && linkAt(tale, top[0]) === nowOf(tale)) facts.push(['top', `${voice.The} ${voice.v('were', 'was')} never so many as in ${formatYear(top[0])}, when ${voice.many ? 'they were' : 'it had'} ${count(top[1])}${voice.many ? '' : ' people'}.`]);
  for (const [key, text] of facts) {
    const said = tale.said[`lull:${key}`];
    if (!text || (said !== undefined && (year - said) / pace < LULL_AGAIN)) continue;
    tale.said[`lull:${key}`] = year;
    return { year, kind: 'other', weight: 1, tone: 'plain', cell: standing.heart, text };
  }
  return null;
}

// ---------------------------------------------------------------- arts

const ARTS = new Map(TECHS.map((t) => [t.name, t]));

/**
 * What they have learned since they were last asked, from the techniques in use where most of them
 * live. `known` is what had been seen in use among them before, and is brought up to date.
 */
export function artsTold(standing: Standing, techniques: readonly Technique[], known: Set<Technique>, events: readonly ChronicleEvent[], snapshot: Pick<WorldSnapshot, 'cells'>): Tiding[] {
  const voice = new Voice(standing);
  const fresh = techniques.filter((t) => !known.has(t));
  for (const t of fresh) known.add(t);
  const tidings: Tiding[] = [];
  // The greatest of what came together speaks for the rest.
  for (const name of fresh.sort((a, b) => (ARTS.get(b)?.importance ?? 1) - (ARTS.get(a)?.importance ?? 1)).slice(0, 2)) {
    const art = ARTS.get(name);
    if (!art) continue;
    const told = events.filter((e) => (e.kind === 'invention' || e.kind === 'industry' || e.kind === 'farming') && (e.text.includes(art.did) || (name === 'farming' && e.kind === 'farming')));
    const first = told.find((e) => e.text.includes('first')) ?? told[0];
    const theirs = first && concernWith(standing, snapshot, first) > 0 && standing.year - first.year < 40;
    const base = { year: standing.year, kind: 'art' as const, tone: 'good' as const, cell: standing.heart };
    if (theirs) {
      tidings.push({ ...base, year: first.year, weight: art.importance === 3 ? 5 : 4, event: first.id, text: voice.many ? `First in the world: the ${voice.name} ${art.did}.` : `First in the world: the people of ${voice.name} ${art.did}.` });
      continue;
    }
    const did = art.did.replace(/^learn to /, '').replace('sow the first fields', 'sow fields').replace('lay the first railway', 'lay railways');
    const lag = first ? standing.year - first.year : 0;
    const after = lag >= 30 ? `, ${years(lag)} after the first people to do so` : '';
    tidings.push({ ...base, weight: art.importance === 3 ? 4 : 2, text: `${voice.many ? `The ${voice.name}` : `The people of ${voice.name}`} have learned to ${did}${after}.` });
  }
  return tidings;
}

// ---------------------------------------------------------------- pacing

export interface Shown extends Tiding {
  serial: number;
  /** Real milliseconds at which it came up. */
  at: number;
}

/** Kinds that read as one: more of the same war. */
const FAMILY: Partial<Record<TidingKind, TidingKind>> = { turn: 'war', peace: 'war', town: 'war' };
const familyOf = (kind: TidingKind): TidingKind => FAMILY[kind] ?? kind;

/**
 * A tiding as it is read. What a state is to the followed stands in it as "[Ur|the largest state
 * of the Kapem]", and is spelled out unless the reader knows it.
 */
export const speak = (text: string, known: (name: string) => boolean = () => false): string =>
  text.replace(/\[([^|\]]+)\|([^\]]+)\](?=(.?))/g, (_, name: string, what: string, next: string) => (known(name) ? name : `${name}, ${what}${/[.,:;]/.test(next) ? '' : ','}`));

/** Seconds of quiet after which news of a weight may be told: the less it matters, the longer it waits. */
const QUIET: Record<number, number> = { 5: 5, 4: 8, 3: 11, 2: 16, 1: 26 };
/** Seconds news may wait for its turn before it is too old to tell. */
const KEEPS: Record<number, number> = { 5: 25, 4: 14, 3: 8, 2: 5, 1: 3 };

/** Seconds after which a reader is reminded what a state is to the followed. */
const KNOWN_SECONDS = 240;

/** Seconds it takes to read. */
export const readingTime = (text: string): number => Math.max(4, 1.5 + text.length / 18);

/**
 * Lets the news out one at a time, in real seconds whatever the pace of history: what matters most
 * first, small things only when it has been quiet, and never two before the first can be read.
 */
export class Crier {
  shown: Shown | null = null;
  private waiting: { tiding: Tiding; since: number }[] = [];
  private lately: TidingKind[] = [];
  /** When a state of theirs was last named. */
  private readonly named = new Map<string, number>();
  private serial = 0;

  hear(tidings: readonly Tiding[], now: number): void {
    for (const tiding of tidings) this.waiting.push({ tiding, since: now });
  }

  /**
   * The next thing to say, if it is time for one. How a war the viewer has made a guess about ended
   * is kept back, and all news of it while they are still being asked.
   */
  next(now: number, war?: number, asking = false): Shown | null {
    const held = (tiding: Tiding): boolean => war !== undefined && tiding.war === war && (asking || tiding.kind === 'peace');
    this.waiting = this.waiting.filter(({ tiding, since }) => now - since < (held(tiding) ? 60 : KEEPS[Math.ceil(tiding.weight)]) * 1000);
    const quiet = this.shown ? (now - this.shown.at) / 1000 : Infinity;
    if (this.shown && quiet < readingTime(this.shown.text)) return null;
    let best = -1;
    let most = -Infinity;
    this.waiting.forEach(({ tiding, since }, i) => {
      if (held(tiding)) return;
      const again = this.lately.lastIndexOf(familyOf(tiding.kind));
      // The same kind of thing twice running is duller than something else.
      const run = this.lately.filter((kind) => kind === familyOf(tiding.kind)).length;
      const dull = tiding.weight >= 5 || again < 0 ? 0 : (again === this.lately.length - 1 ? 0.6 : 0) + 0.4 * run;
      const worth = tiding.weight - dull;
      if (quiet < (QUIET[Math.max(1, Math.round(worth))] ?? 30)) return;
      const score = worth - (now - since) / 60000;
      if (score > most) {
        most = score;
        best = i;
      }
    });
    if (best < 0) return null;
    const [{ tiding }] = this.waiting.splice(best, 1);
    this.lately = [...this.lately, familyOf(tiding.kind)].slice(-3);
    const text = speak(tiding.text, (name) => {
      const known = now - (this.named.get(name) ?? -Infinity) < KNOWN_SECONDS * 1000;
      this.named.set(name, now);
      return known;
    });
    return (this.shown = { ...tiding, text, serial: ++this.serial, at: now });
  }

  /** Nothing has been said for so many seconds, and nothing waits. */
  idle(now: number, seconds: number): boolean {
    return this.waiting.length === 0 && this.shown !== null && now - this.shown.at > seconds * 1000;
  }

  /** Forgets how a war ended, when that has been told another way. */
  drop(war: number): void {
    this.waiting = this.waiting.filter(({ tiding }) => tiding.war !== war);
  }

  clear(): void {
    this.shown = null;
    this.waiting = [];
    this.lately = [];
  }
}
