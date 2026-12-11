/**
 * Wars between more than two: whom a war draws in, and on which side.
 */
import { Cause } from '../shared/world.ts';
import { Court, allied, faithless, friendsOf, protectorOf, tieBetween } from './diplomacy.ts';
import { fighting, kin, startWar } from './polity.ts';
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
 * goes to war with the enemy, in a war that ends when this one does. Two states that hold the
 * bomb do not meet over a friend's quarrel.
 */
export function callAllies(w: World, war: War, a: Polity, b: Polity): Answer {
  const answer: Answer = { defenders: [], attackers: [], failed: [] };
  if (!w.s.ties?.length) return answer;
  const court = new Court(w);
  const reaches = (from: Polity, over: Polity) => court.touching(from.id, a.id) || court.touching(from.id, b.id) || court.touching(from.id, over.id) || (court.isGreat(from.id) && w.uses(from.capital, T['ocean-navigation']));
  const free = (friend: Polity, foe: Polity) => friend !== foe && !kin(friend, foe) && !fighting(friend, foe) && !allied(w, friend.id, foe.id) && !(friend.nuclear && foe.nuclear);
  const come = (friend: Polity, foe: Polity, beside: Polity, side: Polity[]) => {
    startWar(w, friend, foe, 0, war.big, undefined, war.id);
    const tie = tieBetween(w, friend.id, beside.id);
    if (tie) tie.why |= Cause.Comrades;
    side.push(friend);
  };

  for (const friend of friendsOf(w, b.id)) {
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
