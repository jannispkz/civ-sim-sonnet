/**
 * The wars of a snapshot as the Wars sheet tells them: who fought whom, how it went, who is ahead
 * and what was fought where. It reads the history's record and changes nothing.
 */
import { cellLat, cellLon, distanceKm } from '../shared/grid.ts';
import { STRAIT_NAMES } from '../shared/goods.ts';
import { formatYear } from '../shared/time.ts';
import type { Battle, CityInfo, WarCause, WarEnd, WorldSnapshot } from '../shared/world.ts';
import { coordinates, count } from './format.ts';

export interface WarSide {
  /** The state's id, which may no longer be on the map. */
  id: number;
  name: string;
  hue: number;
  /** Provinces it has taken, attacks it has beaten off, its soldiers who fell and its townspeople killed. */
  taken: number;
  held: number;
  soldiers: number;
  dead: number;
  /** While the war is fought: how far it is on the way to giving up, 0 to 1. */
  wear?: number;
}

export interface War {
  /** The record's id, or below zero for a war nobody wrote down. */
  id: number;
  /** The one that began it first. */
  sides: [WarSide, WarSide];
  /** False for a war a world was saved in the middle of before wars were written down. */
  recorded: boolean;
  began?: number;
  ended?: number;
  /** The place it began over, or -1 if that is not known. */
  cell: number;
  great?: number;
  /** Why it began and how it ended, where that was written down. */
  why?: WarCause;
  end?: WarEnd;
}

type Warring = Pick<WorldSnapshot, 'warLog' | 'polities'>;

/** Every war of a snapshot: those on record, and any being fought that has none. */
export function warsOf(snapshot: Warring): War[] {
  const states = new Map(snapshot.polities.map((p) => [p.id, p]));
  const fought = new Set<string>();
  const pair = (a: number, b: number): string => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const wars: War[] = (snapshot.warLog ?? []).map((record) => {
    const ongoing = record.ended === undefined;
    if (ongoing) fought.add(pair(...record.sides));
    const side = (i: 0 | 1): WarSide => {
      // A war still on goes by what the map calls its states now; an old one by what they were called then.
      const state = ongoing ? states.get(record.sides[i]) : undefined;
      return { id: record.sides[i], name: state?.name ?? record.names[i], hue: state?.hue ?? record.hues[i], taken: record.taken?.[i] ?? 0, held: record.held?.[i] ?? 0, soldiers: record.lost?.[i] ?? 0, dead: record.dead?.[i] ?? 0, ...(ongoing && record.wear ? { wear: record.wear[i] } : null) };
    };
    return { id: record.id, sides: [side(0), side(1)], recorded: true, began: record.began, ended: record.ended, cell: record.cell ?? -1, great: record.great, why: record.why, end: record.end };
  });
  for (const state of snapshot.polities) {
    for (const id of state.atWarWith) {
      const foe = states.get(id);
      const key = pair(state.id, id);
      if (!foe || fought.has(key)) continue;
      fought.add(key);
      const side = (of: typeof state): WarSide => ({ id: of.id, name: of.name, hue: of.hue, taken: 0, held: 0, soldiers: 0, dead: 0 });
      const [low, high] = state.id < foe.id ? [state, foe] : [foe, state];
      // Told apart by its two states, so that it keeps its place from one snapshot to the next.
      wars.push({ id: -(low.id * 100_000 + high.id), sides: [side(low), side(high)], recorded: false, cell: -1 });
    }
  }
  return wars;
}

/** The war being fought between two states, if there is one. */
export const warBetween = (snapshot: Warring, a: number, b: number): War | undefined =>
  warsOf(snapshot).find((war) => war.ended === undefined && war.sides.some((s) => s.id === a) && war.sides.some((s) => s.id === b));

/** One war on its own, or all the wars of one great war. */
export interface WarGroup {
  key: string;
  great?: number;
  /** Oldest first, so that the one that began a great war leads. */
  wars: War[];
  began?: number;
  /** Absent while any of them is fought. */
  ended?: number;
}

/** The wars being fought, newest first, and those over: great wars first, then the latest to end. */
export function groupWars(wars: readonly War[]): { fought: WarGroup[]; over: WarGroup[] } {
  const groups = new Map<string, WarGroup>();
  for (const war of [...wars].sort((a, b) => (a.began ?? 0) - (b.began ?? 0) || a.id - b.id)) {
    const key = war.great ? `great-${war.great}` : `war-${war.id}`;
    const group = groups.get(key);
    if (group) group.wars.push(war);
    else groups.set(key, { key, great: war.great, wars: [war] });
  }
  for (const group of groups.values()) {
    group.began = group.wars[0].began;
    group.ended = group.wars.some((war) => war.ended === undefined) ? undefined : Math.max(...group.wars.map((war) => war.ended!));
  }
  const all = [...groups.values()];
  return {
    fought: all.filter((g) => g.ended === undefined).sort((a, b) => (b.began ?? -Infinity) - (a.began ?? -Infinity)),
    over: all.filter((g) => g.ended !== undefined).sort((a, b) => Number(b.great !== undefined) - Number(a.great !== undefined) || b.ended! - a.ended!),
  };
}

/** The two sides of a great war: those who stood with the one that began it, and those against. Each war of it is written with the first side first. */
export function campsOf(wars: readonly War[]): [string[], string[]] {
  const side = (i: 0 | 1) => [...new Map(wars.map((war) => [war.sides[i].id, war.sides[i].name])).values()];
  return [side(0), side(1)];
}

/** The names the chronicle gives them. */
export const greatTitle = (great: number): string => (great === 1 ? 'The Great War' : great === 2 ? 'The Second Great War' : `Great War number ${great}`);

const lossOf = (side: WarSide): number => side.soldiers + side.dead;
export const deadOf = (wars: readonly War[]): number => wars.reduce((sum, war) => sum + lossOf(war.sides[0]) + lossOf(war.sides[1]), 0);

function lasted(years: number): string {
  if (years < 1) return 'less than a year';
  const whole = Math.round(years);
  return `${whole.toLocaleString('en-US')} ${whole === 1 ? 'year' : 'years'}`;
}

/** When something began and how long it has run, or ran. */
export function span(began: number | undefined, ended: number | undefined, now: number): string {
  if (began === undefined) return 'Nobody wrote down when it began';
  if (ended === undefined) return `Since ${formatYear(began)}, ${lasted(now - began)} so far`;
  const [from, to] = [formatYear(began), formatYear(ended)];
  return `${from === to ? from : `${from} to ${to}`}, ${lasted(ended - began)}`;
}

export interface Beginning {
  /** Who started it, in a sentence. */
  text: string;
  /** Of a quarrel picked: what stood in favour of picking it. */
  favoured: string[];
}

/** Why a war began, as the history weighed it at the time; null if nobody wrote it down. */
export function beginning(war: War): Beginning | null {
  const { why } = war;
  if (!why) return null;
  const [a, b] = [war.sides[0].name, war.sides[1].name];
  const plain = (text: string): Beginning => ({ text, favoured: [] });
  if (why.by === 'great') return plain(`${a} was drawn in against ${b} as one of the great powers.`);
  if (why.by === 'ally') return plain(`${war.sides[why.side].name} went to war with ${war.sides[1 - why.side].name} to stand by ${why.friend}.`);
  if (why.by === 'conqueror') return plain(`${why.leader}, the conqueror you sent, led ${a} to war.`);
  if (why.by === 'sea') return plain(`The coasts of ${a} were going under the sea, and it marched on ${b}.`);
  if (why.by === 'you') return plain(`You set ${a} against ${b}.`);
  const ruler = why.ruler ?? 'Its ruler';
  return {
    text: why.betrayal ? `${a} broke its word and turned on its ally.` : `${a} picked the quarrel.`,
    favoured: [
      why.stronger ? `${a} was the stronger where the two met` : `${a} was nearly a match where the two met`,
      why.kin ? `The people it wanted shared its culture` : '',
      why.shaky ? `${b} was unsteady at home` : '',
      why.rivals ? `${a} and ${b} were great powers, arming against each other` : '',
      why.feud ? `${a} and ${b} were already rivals` : '',
      why.strait ? `${b} held ${STRAIT_NAMES[why.strait]}, which ${a} lived by` : '',
      why.oversea ? `${a} came with guns from over the ocean, against a people who had never met the like` : '',
      why.colony ? `${a} was a colony, and wanted the whole country` : '',
      why.martial ? `${ruler} of ${a} was warlike` : '',
      why.zeal ? `${ruler} of ${a} was zealous, and ${b} followed another faith` : '',
      why.endless ? `${a} had declared its empire without end or equal` : '',
    ].filter(Boolean),
  };
}

/** How a war ended; empty if it still goes on or nobody wrote it down. */
export function ending(war: War): string {
  const { end } = war;
  if (!end) return '';
  if (end.how === 'you') return 'It ended because you forced a peace.';
  if (end.how === 'great') return `It ended with the great war, in which ${end.beaten} was beaten.`;
  if (end.how === 'ally') return "It ended with the friend's war it was joined for.";
  const side = war.sides[end.side].name;
  const other = war.sides[1 - end.side].name;
  if (end.how === 'broke') return `It ended when ${side} broke apart.`;
  if (end.how === 'gone') return `It ended because ${side} was no more.`;
  const gave = `It ended when ${side}, worn out, gave up`;
  return end.how === 'swallowed' ? `${gave}, and ${other} took all that was left of it.` : `${gave}.`;
}

const provinces = (n: number): string => `${n} ${n === 1 ? 'province' : 'provinces'}`;

export interface Verdict {
  /** The side that is ahead, or came out ahead; null if neither. */
  side: 0 | 1 | null;
  /** In a few words, for a line in a list. */
  short: string;
  text: string;
}

/**
 * Who has the upper hand, or who won: by provinces taken, and where those are level by whose
 * people died less, then by who beat off more attacks.
 */
export function verdict(war: War): Verdict {
  const [a, b] = war.sides;
  const over = war.ended !== undefined;
  if (!war.recorded) return { side: null, short: 'Not written down', text: 'How it has gone was not written down.' };
  if (a.taken !== b.taken) {
    const side = a.taken > b.taken ? 0 : 1;
    const [won, lost] = [war.sides[side], war.sides[1 - side]];
    const tally = lost.taken === 0 ? `${provinces(won.taken)} taken and none given up` : `${provinces(won.taken)} taken to ${lost.taken}`;
    if (!over) return { side, short: `${won.name} ahead`, text: `${won.name} has the upper hand: ${tally}.` };
    const clearly = won.taken - lost.taken >= 2 && won.taken >= 2 * lost.taken;
    const did = clearly ? 'won' : 'came out ahead';
    return { side, short: `${won.name} ${did}`, text: `${won.name} ${did}: ${tally}.` };
  }
  if (a.taken === 0) {
    const text = a.held + b.held > 0 ? (over ? 'It ended with no province changing hands, only attacks beaten off.' : 'Neither side is ahead: attacks have been beaten off, and no province has changed hands.') : over ? 'It ended before a province changed hands.' : 'Neither side is ahead: no province has changed hands yet.';
    return { side: null, short: over ? 'Nothing changed hands' : 'Neither ahead', text };
  }
  const level = `${provinces(a.taken)} each`;
  const [lostA, lostB] = [lossOf(a), lossOf(b)];
  const fewer = lostA === lostB || Math.max(lostA, lostB) < 1.25 * Math.min(lostA, lostB) ? null : lostA < lostB ? 0 : 1;
  const side = fewer ?? (a.held === b.held ? null : a.held > b.held ? 0 : 1);
  if (side === null) return { side, short: over ? 'Ended even' : 'Neither ahead', text: over ? `It ended even: ${level}.` : `Neither side is ahead: ${level}.` };
  const name = war.sides[side].name;
  const why = fewer === null ? 'beaten off more attacks' : 'lost fewer people';
  return {
    side,
    short: `${name} ${over ? 'came out slightly ahead' : 'slightly ahead'}`,
    text: over ? `${name} came out slightly ahead: ${level}, but it ${why}.` : `${name} has a slight upper hand: ${level}, but it has ${why}.`,
  };
}

export interface Fight {
  battle: Battle;
  /** Which side attacked. */
  attacker: 0 | 1;
}

/** The battles of a war that are still remembered, newest first. */
export function fightsOf(battles: readonly Battle[] | undefined, war: War): Fight[] {
  const out: Fight[] = [];
  for (let i = (battles?.length ?? 0) - 1; i >= 0; i--) {
    const battle = battles![i];
    // The land may go to a colony of the attacker, so the attacker is told by who was attacked.
    if (battle.war === war.id) out.push({ battle, attacker: battle.loser === war.sides[0].id ? 1 : 0 });
  }
  return out;
}

/** What else is known of a fight: where the armies first met and how many they were. */
export function fightDetail(battle: Battle, atSea: boolean): string {
  const met = battle.met === undefined ? '' : atSea ? 'The fleets met first at sea. ' : 'The armies met first in the field. ';
  const men = battle.men === undefined || battle.foes === undefined ? '' : `${count(battle.men)} attacked, ${count(battle.foes)} stood against them.`;
  return `${met}${men}`.trim();
}

/** A place in words: its town, the nearest town, or where it is on the globe. */
export function placeAt(cell: number, cityAt: (cell: number) => CityInfo | undefined, cities: readonly CityInfo[]): string {
  const here = cityAt(cell);
  if (here) return here.name;
  let near: CityInfo | undefined;
  let km = 150;
  for (const city of cities) {
    if (Math.abs(cellLat(city.cell) - cellLat(cell)) > 1.4) continue;
    const away = distanceKm(cell, city.cell);
    if (away < km) {
      km = away;
      near = city;
    }
  }
  return near ? `the country near ${near.name}` : `the country at ${coordinates(cellLon(cell), cellLat(cell))}`;
}
