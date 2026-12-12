/**
 * How the people, state or town the viewer follows is faring, read from a snapshot: how many they
 * are, where that puts them in the world, who leads them, and whom they fight. It only reads.
 */
import type { ChronicleEvent, CityInfo, PolityInfo, WorldSnapshot } from '../shared/world.ts';
import { verdict, warsOf, type War } from './wars.ts';

export type WhoKind = 'culture' | 'state' | 'town';
export interface Who {
  kind: WhoKind;
  id: number;
}

export const sameWho = (a: Who | null | undefined, b: Who | null | undefined): boolean => !!a && !!b && a.kind === b.kind && a.id === b.id;

/** One of a kind, with how many people it counts. */
export interface Ranked {
  id: number;
  name: string;
  people: number;
}

/** A state of theirs, or the one they live under. */
export interface Realm extends Ranked {
  hue: number;
  government: PolityInfo['government'];
  ruler: string;
  capital: number;
  overlord: number;
  founded: number;
  culture: number;
  state: PolityInfo;
}

/** A war of theirs, and which side they are on. */
export interface Fight {
  war: War;
  side: 0 | 1;
  /** Both sides are states of the followed people. */
  among: boolean;
  /** People who live in the state of theirs that fights, against the other. */
  odds: number;
}

export interface Standing {
  who: Who;
  year: number;
  name: string;
  hue: number;
  /** 0 once they are gone. */
  people: number;
  /** 1 is the largest of its kind; 0 for one that is gone. */
  rank: number;
  of: number;
  /** Everything of the same kind, the largest first. */
  table: Ranked[];
  /** Of all people alive. */
  share: number;
  /** A people's own states, the largest first; a state itself; a town's state. */
  realms: Realm[];
  /** The state most of a people live under, if it is not one of their own. */
  under: (Realm & { share: number }) | null;
  wars: Fight[];
  /** What most of them believe, and how many of them do. */
  faith: { id: number; name: string; share: number } | null;
  /** Where most of them live. */
  heart: number;
  /** Their towns, the largest first. */
  towns: CityInfo[];
  /** A town that lies in ruins. */
  ruined: boolean;
  /** Shares of them living with sickness, and with hunger. */
  sick: number;
  hungry: number;
  /** Land cells they hold. */
  land: number;
}

const realmOf = (state: PolityInfo, snapshot: WorldSnapshot): Realm => ({
  id: state.id,
  name: state.name,
  hue: state.hue,
  people: state.population,
  government: state.government,
  ruler: state.ruler,
  capital: state.capital,
  overlord: state.overlord,
  founded: state.founded,
  // Old saves do not say whose state it is; the country round its capital does.
  culture: state.affairs?.culture ?? snapshot.cells.culture[state.capital] ?? 0,
  state,
});

/** A town counts as one from here on: smaller places are not ranked. */
const TOWN = 1;

/** How the followed stand in one snapshot; null if the world has never heard of them by then. */
export function standingOf(who: Who, snapshot: WorldSnapshot, land: ArrayLike<number>): Standing | null {
  const { cells } = snapshot;
  const culture = who.kind === 'culture' ? snapshot.cultures.find((c) => c.id === who.id) : undefined;
  const state = who.kind === 'state' ? snapshot.polities.find((p) => p.id === who.id) : undefined;
  const town = who.kind === 'town' ? snapshot.cities.find((c) => c.id === who.id) : undefined;
  const self = culture ?? state ?? town;
  if (!self) return null;

  const home = town ? town.cell : -1;
  const theirs = who.kind === 'culture' ? cells.culture : cells.polity;
  const byCulture = who.kind === 'culture' ? new Map<number, number>() : null;
  const faiths = new Map<number, number>();
  const rulers = new Map<number, number>();
  let people = 0;
  let count = 0;
  let sick = 0;
  let hungry = 0;
  let heart = home;
  let most = -1;
  const take = (c: number): void => {
    const here = cells.population[c];
    people += here;
    count++;
    faiths.set(cells.faith[c], (faiths.get(cells.faith[c]) ?? 0) + here);
    rulers.set(cells.polity[c], (rulers.get(cells.polity[c]) ?? 0) + here);
    if (cells.strife[c] & 2) sick += here;
    if (cells.strife[c] & 4) hungry += here;
    if (here > most) {
      most = here;
      heart = c;
    }
  };
  if (town) take(home);
  else
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const id = theirs[c];
      if (byCulture && id !== 0) byCulture.set(id, (byCulture.get(id) ?? 0) + cells.population[c]);
      if (id === who.id) take(c);
    }

  const table: Ranked[] = (
    who.kind === 'culture'
      ? snapshot.cultures.map((c, i) => ({ id: c.id, name: c.name, people: snapshot.folk?.[i] ?? byCulture!.get(c.id) ?? 0 }))
      : who.kind === 'state'
        ? // Those that answer to another are not counted among the states of the world.
          snapshot.polities.filter((p) => p.overlord === 0 || p.id === who.id).map((p) => ({ id: p.id, name: p.name, people: p.population }))
        : snapshot.cities.filter((c) => !c.ruined).map((c) => ({ id: c.id, name: c.name, people: c.population }))
  )
    .filter((r) => r.people >= TOWN)
    .sort((a, b) => b.people - a.people || a.id - b.id);
  const rank = table.findIndex((r) => r.id === who.id) + 1;

  const states = snapshot.polities;
  let realms: Realm[];
  if (who.kind === 'culture') realms = states.map((p) => realmOf(p, snapshot)).filter((r) => r.culture === who.id).sort((a, b) => b.people - a.people || a.id - b.id);
  else {
    const own = states.find((p) => p.id === (who.kind === 'state' ? who.id : town!.polity));
    realms = own ? [realmOf(own, snapshot)] : [];
  }
  const own = new Set(realms.map((r) => r.id));
  let under: Standing['under'] = null;
  if (who.kind === 'culture' && people > 0) {
    const [id, share] = [...rulers].filter(([id]) => id !== 0).sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    const lord = own.has(id) ? undefined : states.find((p) => p.id === id);
    if (lord && share / people >= 0.5) under = { ...realmOf(lord, snapshot), share: share / people };
  }
  const size = new Map(states.map((p) => [p.id, p.population]));
  const wars: Fight[] = [];
  if (own.size)
    for (const war of warsOf(snapshot)) {
      const [a, b] = [own.has(war.sides[0].id), own.has(war.sides[1].id)];
      if (!a && !b) continue;
      // Of two states of one people, the larger is taken for theirs.
      const side = a && b ? ((size.get(war.sides[0].id) ?? 0) >= (size.get(war.sides[1].id) ?? 0) ? 0 : 1) : a ? 0 : 1;
      const [ours, foes] = [size.get(war.sides[side].id) ?? 0, size.get(war.sides[1 - side].id) ?? 0];
      wars.push({ war, side, among: a && b, odds: foes > 0 ? ours / foes : 0 });
    }
  const [believed, followers] = [...faiths].filter(([id]) => id !== 0).sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  const faith = snapshot.faiths.find((f) => f.id === believed);
  const total = people || 1;
  const counted = state ? state.population : town ? (town.ruined ? 0 : town.population) : (table[rank - 1]?.people ?? 0);
  return {
    who,
    year: snapshot.year,
    name: self.name,
    hue: 'hue' in self ? self.hue : (realms[0]?.hue ?? 40),
    people: rank ? counted : 0,
    rank,
    of: table.length,
    table,
    share: snapshot.stats.population > 0 ? counted / snapshot.stats.population : 0,
    realms,
    under,
    wars,
    faith: faith ? { id: faith.id, name: faith.name, share: followers / total } : null,
    heart,
    towns: town ? [town] : snapshot.cities.filter((c) => !c.ruined && theirs[c.cell] === who.id).sort((a, b) => b.population - a.population || a.id - b.id),
    ruined: !!town?.ruined,
    sick: sick / total,
    hungry: hungry / total,
    land: count,
  };
}

/** Who leads them: a people by the ruler of the largest state that is theirs. */
export const leadOf = (standing: Standing): Realm | null => standing.realms[0] ?? null;

/** The wars they are in, the one that weighs most on them first. */
export function warsNow(standing: Standing): Fight[] {
  const lead = leadOf(standing)?.id;
  const weight = (f: Fight): number => (f.among ? 0 : 4) + (f.war.sides[f.side].id === lead ? 2 : 0) + Math.min(1, 1 / (f.odds + 0.01) / 10);
  return standing.wars.filter((f) => f.war.ended === undefined).sort((a, b) => weight(b) - weight(a) || (b.war.began ?? 0) - (a.war.began ?? 0));
}

export const foeOf = (fight: Fight) => fight.war.sides[1 - fight.side];

/** Who is ahead in a war of theirs, from where they stand. */
export function fares(fight: Fight): 'ahead' | 'behind' | 'even' {
  const { side } = verdict(fight.war);
  return side === null ? 'even' : side === fight.side ? 'ahead' : 'behind';
}

/** "the Witaith", or the plain name of a state or a town. */
export const called = (who: Who, name: string): string => (who.kind === 'culture' ? `the ${name}` : name);

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The name stands in the text as a word of its own. */
export const names = (text: string, name: string): boolean => name.length > 1 && new RegExp(`(^|[^\\p{L}])${escape(name)}($|[^\\p{L}])`, 'u').test(text);

/**
 * How much an event concerns the followed: 2 if it is about them by name, 1 if it happened on
 * their land, 0 if it is news of strangers. Given the standing and the snapshot it was read from.
 */
export function concernWith(standing: Standing | null, snapshot: Pick<WorldSnapshot, 'cells'>, event: Pick<ChronicleEvent, 'text' | 'cell'>): 0 | 1 | 2 {
  if (!standing) return 0;
  if (names(event.text, standing.name)) return 2;
  const lead = leadOf(standing);
  if (standing.who.kind !== 'town' && lead && names(event.text, lead.name)) return 2;
  if (event.cell < 0) return 0;
  const { who } = standing;
  if (who.kind === 'town') return event.cell === standing.heart ? 1 : 0;
  return (who.kind === 'culture' ? snapshot.cells.culture : snapshot.cells.polity)[event.cell] === who.id ? 1 : 0;
}
