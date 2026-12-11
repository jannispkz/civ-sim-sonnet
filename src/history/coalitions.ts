/**
 * Wars between more than two: whom a war draws in and on which side, how the great ones are
 * settled, and the league of nations that may come of it.
 */
import { Cause, type League, type WarCause } from '../shared/world.ts';
import { Court, allied, blocsOf, faithless, friendsOf, greatPowers, neighbours, pairKey, protectorOf, sovereign, tieBetween, untie } from './diplomacy.ts';
import { fighting, kin, secede, startWar } from './polity.ts';
import { T } from './techs.ts';
import type { Polity, War, World } from './world.ts';

const SALT_CALL = 95;

/** The most friends that come to one side of a war. */
const HELPERS = 4;

/** "A", "A and B", "A, B and C", and past `most` of them "A, B, C and 4 more". */
export function names(list: readonly Polity[], most = 3): string {
  const shown = list.slice(0, most).map((pol) => pol.name);
  const more = list.length - shown.length;
  if (more > 0) return `${shown.join(', ')} and ${more} more`;
  return shown.length < 2 ? (shown[0] ?? '') : `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`;
}

export interface Answer {
  /** Those who came to the side attacked, and to the side attacking. */
  defenders: Polity[];
  attackers: Polity[];
  /** Friends of the side attacked who would not come. */
  failed: Polity[];
}

/**
 * A war has begun, and each side looks to its friends. Those sworn to the one attacked mostly
 * come; those of the attacker come only where there is something next door to win. Each who comes
 * goes to war with the enemy, in a war that ends when this one does. One that holds the bomb
 * does not go up against another, or against another's camp, over a friend's quarrel.
 */
export function callAllies(w: World, war: War, a: Polity, b: Polity): Answer {
  const answer: Answer = { defenders: [], attackers: [], failed: [] };
  // The map is only looked over for a war that has someone to call.
  const ours = friendsOf(w, a.id);
  const theirs = friendsOf(w, b.id);
  if (!ours.length && !theirs.length) return answer;
  const court = new Court(w);
  const camps = blocsOf(w);
  const shielded = (pol: Polity) => pol.nuclear || (w.polity(camps.get(pol.id) ?? 0)?.nuclear ?? false);
  const reaches = (from: Polity, over: Polity) => court.touching(from.id, a.id) || court.touching(from.id, b.id) || court.touching(from.id, over.id) || (court.isGreat(from.id) && w.uses(from.capital, T['ocean-navigation']));
  const free = (friend: Polity, foe: Polity) => friend !== foe && !kin(friend, foe) && !fighting(friend, foe) && !allied(w, friend.id, foe.id) && !(friend.nuclear && shielded(foe));
  const come = (friend: Polity, foe: Polity, beside: Polity, side: Polity[]) => {
    startWar(w, friend, foe, 0, war.big, undefined, { by: 'ally', friend: beside.name, side: 0 }, war.id);
    const tie = tieBetween(w, friend.id, beside.id);
    if (tie) tie.why |= Cause.Comrades;
    side.push(friend);
  };

  for (const friend of theirs) {
    if (answer.defenders.length >= HELPERS) break;
    if (!free(friend, a) || !reaches(friend, b)) continue;
    const tie = tieBetween(w, friend.id, b.id);
    // One who is paid tribute has taken the payer's safety on himself.
    const guard = protectorOf(w, b.id) === friend;
    let will = (guard ? 0.8 : 0.65) + (tie && tie.why & (Cause.Marriage | Cause.SharedThreat | Cause.Comrades) ? 0.2 : 0) - friend.exhaustion;
    if (friend.wars.length >= 2) will = 0;
    if (w.roll(SALT_CALL, friend.id, war.id) < will) come(friend, a, b, answer.defenders);
    else if (tie && tie.kind === 'alliance' && w.roll(SALT_CALL, war.id, friend.id) < 0.5) {
      faithless(w, friend.id, b.id);
      answer.failed.push(friend);
    }
  }
  for (const friend of friendsOf(w, a.id)) {
    if (answer.attackers.length >= HELPERS) break;
    if (!free(friend, b) || !court.touching(friend.id, b.id) || friend.wars.length > 0) continue;
    if (w.roll(SALT_CALL, friend.id, war.id) < 0.3 - friend.exhaustion) come(friend, b, a, answer.attackers);
  }
  return answer;
}

/** What the chronicle adds to the news of a war about who came and who did not. */
export function answered(answer: Answer, a: Polity, b: Polity): string {
  let text = '';
  if (answer.defenders.length) text += ` ${names(answer.defenders)} ${answer.defenders.length === 1 ? 'stands' : 'stand'} by ${b.name}.`;
  if (answer.attackers.length) text += ` ${names(answer.attackers)} ${answer.attackers.length === 1 ? 'marches' : 'march'} with ${a.name}.`;
  if (answer.failed.length) text += ` ${names(answer.failed)} ${answer.failed.length === 1 ? 'leaves' : 'leave'} ${b.name} to face it alone.`;
  return text;
}

// ---------------------------------------------------------------- great wars

const SALT_JOIN = 96;
const SALT_PEACE = 97;
const SALT_LEAGUE = 98;

/** The most states on one side of a great war. */
const SIDE = 14;

/**
 * The two camps of a great war between `a` and `b`. Those sworn to either come with it. Then each
 * of the other great powers leans to the one it stands better with, and brings its own friends.
 * A state sworn to both stays out, and no two states with the bomb meet.
 */
export function greatCamps(w: World, a: Polity, b: Polity): [Polity[], Polity[]] {
  const court = new Court(w);
  const camps: [Polity[], Polity[]] = [[a], [b]];
  const placed = new Set<number>([a.id, b.id]);
  const leaders = [a, b];
  const place = (pol: Polity, side: 0 | 1) => {
    if (placed.has(pol.id) || camps[side].length >= SIDE || kin(pol, leaders[1 - side])) return;
    if (pol.nuclear && camps[1 - side].some((other) => other.nuclear)) return;
    placed.add(pol.id);
    camps[side].push(pol);
  };
  const sworn = [friendsOf(w, a.id), friendsOf(w, b.id)];
  const torn = new Set(sworn[0].filter((pol) => sworn[1].includes(pol)));
  for (const side of [0, 1] as const) for (const friend of sworn[side]) if (!torn.has(friend)) place(friend, side);
  for (const power of court.great) {
    if (placed.has(power.id) || torn.has(power)) continue;
    const feud = (other: Polity) => (tieBetween(w, power.id, other.id)?.kind === 'rivalry' ? 0.4 : 0);
    const lean = court.standing(power, a).score - feud(a) - (court.standing(power, b).score - feud(b));
    const r = w.roll(SALT_JOIN, power.id, w.s.nextConflict);
    if (Math.abs(lean) > 0.1) {
      if (r < 0.8) place(power, lean > 0 ? 0 : 1);
    } else if (r < 0.5) {
      // With nothing to choose between them, a power throws its weight against the stronger side.
      const weight = camps.map((camp) => camp.reduce((sum, pol) => sum + pol.power, 0));
      place(power, weight[0] > weight[1] ? 1 : 0);
    }
  }
  for (const side of [0, 1] as const) {
    for (const member of camps[side].slice(1)) if (court.isGreat(member.id)) for (const friend of friendsOf(w, member.id)) if (!torn.has(friend)) place(friend, side);
  }
  return camps;
}

/** Sets the two camps at each other: each member against the other side's leader, and against whoever of it lives next door. */
export function openGreatWar(w: World, camps: [Polity[], Polity[]], conflict: number, cell: number, why?: WarCause): void {
  const [ours, theirs] = camps;
  const next = neighbours(w);
  // The war of the two who began it comes first: the great war lasts as long as it does.
  startWar(w, ours[0], theirs[0], conflict, true, cell, why);
  for (const x of ours) {
    for (const y of theirs) {
      if ((x === ours[0] || y === theirs[0] || next.get(x.id)?.has(y.id)) && !kin(x, y)) {
        // Whoever of the two is not the one that began it, or was not first attacked, has come in for that one.
        const side = x === ours[0] ? 1 : 0;
        startWar(w, x, y, conflict, true, undefined, { by: 'ally', friend: (side ? theirs : ours)[0].name, side });
      }
    }
  }
}

// ---------------------------------------------------------------- peace

const townOf = (w: World, pol: Polity): string => w.cityOf(pol.capital)?.name ?? pol.name;

function swearPeace(w: World, a: readonly Polity[], b: readonly Polity[], years: number): void {
  for (const x of a) for (const y of b) if (x !== y) w.s.truces[pairKey(x.id, y.id)] = Math.max(w.s.truces[pairKey(x.id, y.id)] ?? -Infinity, w.s.year + years);
}

/**
 * The victors of a great war sit down and redraw the map: the colonies of the beaten change
 * masters, peoples they held under them go free, their alliances are dissolved, and a long truce
 * is sworn. Once the wires carry the news round the world, a lasting league of nations comes of it.
 */
export function congress(w: World, winner: Polity, loser: Polity, winners: Polity[], losers: Polity[]): void {
  const s = w.s;
  if (winner.ended || !w.uses(winner.capital, T.printing)) return;
  const heirs = winners.filter((pol) => !pol.ended && sovereign(pol));
  if (!heirs.length) return;
  const beaten = losers.filter((pol) => !pol.ended && pol.provinces > 0);

  let colonies = 0;
  for (const id of s.alive) {
    const pol = s.polities[id - 1];
    if (pol.ended || pol.government !== 'colony' || !beaten.some((other) => other.id === pol.overlord)) continue;
    pol.overlord = heirs[colonies++ % heirs.length].id;
  }
  let freed = 0;
  for (const pol of beaten) {
    const rebel = pol.rebel;
    if (pol.provinces < 8 || rebel < 0 || w.owner[rebel] !== pol.id || w.culture[rebel] === pol.culture) continue;
    if (w.roll(SALT_PEACE, pol.id) < (pol === loser ? 0.9 : 0.4) && secede(w, pol, rebel)) freed++;
  }
  for (const x of beaten) for (const y of beaten) if (x.id < y.id && allied(w, x.id, y.id)) untie(w, tieBetween(w, x.id, y.id)!);
  for (const x of heirs) {
    for (const y of heirs) {
      const tie = x.id < y.id ? tieBetween(w, x.id, y.id) : undefined;
      if (tie) tie.why |= Cause.Comrades;
    }
  }
  swearPeace(w, heirs, beaten, 30);

  const terms: string[] = [];
  if (colonies) terms.push(`the beaten give up ${colonies === 1 ? 'a colony' : `${colonies} colonies`}`);
  if (freed) terms.push(`${freed === 1 ? 'a people they held goes' : `${freed} peoples they held go`} free`);
  if (!terms.length) terms.push('the beaten are bound to keep the peace');
  const seat = townOf(w, winner);
  w.log('peace', 3, `The Congress of ${seat} sits over the beaten: ${terms.join(', and ')}.`, w.cellOfProvince(winner.capital));
  if (w.uses(winner.capital, T.telegraph)) found(w, winner, beaten);
}

/** A war that drew others in, in an age that talks, is settled at a table where all who fought sit. */
export function settle(w: World, winner: Polity, loser: Polity, parties: Polity[]): void {
  if (winner.ended || !w.uses(winner.capital, T.printing)) return;
  const here = parties.filter((pol) => !pol.ended);
  swearPeace(w, here, here, 30);
  w.log('peace', 2, `A congress at ${townOf(w, winner)} ends the war of ${winner.name} and ${loser.name}: ${names(here, 4)} swear a long peace.`, w.cellOfProvince(winner.capital));
}

// ---------------------------------------------------------------- bodies of nations

/** The league of nations that stands now, if one does. */
export const standingLeague = (w: World): League | undefined => w.s.leagues?.find((league) => league.ended === undefined);

export function sameLeague(w: World, a: number, b: number): boolean {
  const league = standingLeague(w);
  return league !== undefined && league.members.includes(a) && league.members.includes(b);
}

const LEAGUE_NAMES: ((seat: string) => string)[] = [(seat) => `League of ${seat}`, () => 'Assembly of Nations', (seat) => `Council of ${seat}`, () => 'Concert of Nations'];

function found(w: World, host: Polity, aside: Polity[]): void {
  const s = w.s;
  const old = standingLeague(w);
  if (old) old.ended = s.year;
  const members = s.alive.filter((id) => {
    const pol = s.polities[id - 1];
    return sovereign(pol) && pol.provinces > 0 && !aside.includes(pol) && (pol === host || w.roll(SALT_LEAGUE, id) < 0.85);
  });
  if (members.length < 3) return;
  const seat = townOf(w, host);
  const leagues = (s.leagues ??= []);
  const name = LEAGUE_NAMES[leagues.length % LEAGUE_NAMES.length](seat);
  leagues.push({ id: leagues.length + 1, name, founded: s.year, cell: w.cellOfProvince(host.capital), members });
  w.log('treaty', 3, `The nations meet at ${seat} and found the ${name}: ${members.length} states promise to bring their quarrels there before they take up arms.`, w.cellOfProvince(host.capital));
}

/** Members at war on both sides of a great war: the league has failed. */
export function breakLeague(w: World, camps: [Polity[], Polity[]]): void {
  const league = standingLeague(w);
  if (!league || !camps.every((camp) => camp.some((pol) => league.members.includes(pol.id)))) return;
  league.ended = w.s.year;
  w.log('treaty', 2, `The ${league.name} falls apart: its own members are at war with one another.`, league.cell);
}

/** Keeps the league of nations: who joins, whether it still stands, and, where none does, whether the age now brings one forth. */
export function councils(w: World, span: number): void {
  const s = w.s;
  const league = standingLeague(w);
  if (league) {
    league.members = league.members.filter((id) => sovereign(s.polities[id - 1]));
    for (const id of s.alive) {
      const pol = s.polities[id - 1];
      if (!sovereign(pol) || pol.provinces <= 0 || league.members.includes(id) || !w.uses(pol.capital, T.radio)) continue;
      if (!pol.wars.some((foe) => league.members.includes(foe)) && w.roll(SALT_LEAGUE, id) < span / 6) league.members.push(id);
    }
    if (league.members.length < 3) league.ended = s.year;
    return;
  }
  if (s.techFirst[T.radio] === null) return;
  const last = s.leagues?.[s.leagues.length - 1];
  if (last && s.year - last.ended! < 20) return;
  if (s.wars.some((war) => war.conflict > 0) || w.roll(SALT_LEAGUE, 0) >= span / 40) return;
  const host = greatPowers(w).find((pol) => w.uses(pol.capital, T.radio) && pol.wars.length === 0);
  if (host) found(w, host, []);
}
