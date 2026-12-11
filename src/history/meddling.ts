/**
 * Meddling: the user sets states against each other, stops their wars, breaks them up or joins
 * them. A state is whoever owns the land at the cell, at that moment. The powers in gods.ts add
 * the name of the place; the rules are here, and each one goes through what the engine does on
 * its own (`startWar`, the ending of a war, `fragment`, `unify`).
 */
import { BREAKUP_PROVINCES } from '../shared/acts.ts';
import type { PreviewState } from '../shared/world.ts';
import { fighting, fragment, fragmentSeeds, kin, makePeace, startWar, touch, unify } from './polity.ts';
import { answered, callAllies, names } from './coalitions.ts';
import { friendsOf, tieBetween } from './diplomacy.ts';
import { joined, provinceAt, provincesOf } from './gifts.ts';
import { round } from './settlements.ts';
import type { Polity, World } from './world.ts';

/** The state that owns a cell right now, if any. */
export function stateAt(w: World, cell: number): Polity | undefined {
  const p = provinceAt(w, cell);
  if (p < 0) return undefined;
  const pol = w.polity(w.owner[p]);
  return pol && !pol.ended ? pol : undefined;
}

/** Name, provinces and people of a state, counted from who owns what now. */
export function sizeOf(w: World, pol: Polity): PreviewState {
  let people = 0;
  for (let p = 0; p < w.geo.P; p++) if (w.owner[p] === pol.id) people += w.pPop[p];
  return { name: pol.name, provinces: provincesOf(w, pol), people: Math.round(people) };
}

const NO_STATE = 'No state holds that place. Choose land that a state owns.';

export function warRefusal(w: World, cell: number, other: number): string | null {
  const a = stateAt(w, cell);
  const b = stateAt(w, other);
  if (!a) return NO_STATE;
  if (!b) return 'No state holds the second place. Choose land that a state owns.';
  if (a === b) return `That is ${a.name} twice. Choose two different states.`;
  if (fighting(a, b)) return `${a.name} and ${b.name} are already at war.`;
  if (kin(a, b)) return `${a.name} and ${b.name} are one realm, one the lord of the other: they cannot be set against each other.`;
  return null;
}

export function war(w: World, act: { cell: number; other: number }): { title: string; deed: string; lasts: string[] } {
  const a = stateAt(w, act.cell)!;
  const b = stateAt(w, act.other)!;
  const big = a.pop >= 0.03 * w.s.worldPop && b.pop >= 0.03 * w.s.worldPop;
  const bond = tieBetween(w, a.id, b.id);
  const begun = startWar(w, a, b, 0, big, undefined, { by: 'you' });
  const lasts = touch(w, a, b) ? [`They share a border, so the fighting starts there. It ends when one side tires, in some years.`] : [`They share no border, so little will come of it unless one of them can reach the other.`];
  if (bond && bond.kind !== 'rivalry') lasts.push(bond.kind === 'alliance' ? `Their alliance is broken, and neither will forget it for a lifetime.` : `The tribute between them stops.`);
  const help = begun ? answered(callAllies(w, begun, a, b), a, b).trim() : '';
  if (help) lasts.push(help);
  return { title: `${a.name} set against ${b.name}`, deed: `You set ${a.name} against ${b.name}.`, lasts };
}

/** What the card says before one state is set against another: who is bound to whom. */
export function warNotes(w: World, cell: number, other: number): string[] {
  const a = stateAt(w, cell);
  const b = stateAt(w, other);
  if (!a || !b || a === b) return [];
  const notes: string[] = [];
  const bond = tieBetween(w, a.id, b.id);
  if (bond?.kind === 'alliance') notes.push(`${a.name} and ${b.name} are allies: this breaks their alliance.`);
  if (bond?.kind === 'tribute') notes.push('One pays the other tribute: this ends it.');
  const friends = friendsOf(w, b.id).filter((pol) => pol !== a);
  if (friends.length) notes.push(`${names(friends)} may come to the aid of ${b.name}.`);
  return notes;
}

export function truceRefusal(w: World, cell: number): string | null {
  const a = stateAt(w, cell);
  if (!a) return NO_STATE;
  return a.wars.length > 0 ? null : `${a.name} is at peace: there is no war to end.`;
}

export function truce(w: World, act: { cell: number }): { title: string; deed: string; lasts: string[] } {
  const a = stateAt(w, act.cell)!;
  const foes = makePeace(w, a, { how: 'you' });
  const names = foes.map((foe) => foe.name);
  return {
    title: `Peace for ${a.name}`,
    deed: `You forced ${a.name} to make peace with ${joined(names)}.`,
    lasts: [`${a.name} is rested: its exhaustion is gone.`, foes.length === 1 ? `Neither will pick a quarrel with the other again for 15 to 35 years.` : `None of them will pick a quarrel with ${a.name} again for 15 to 35 years.`],
  };
}

export function breakupRefusal(w: World, cell: number): string | null {
  const a = stateAt(w, cell);
  if (!a) return NO_STATE;
  const n = provincesOf(w, a);
  if (n < BREAKUP_PROVINCES) return `${a.name} holds only ${n} ${n === 1 ? 'province' : 'provinces'}. It takes at least ${BREAKUP_PROVINCES} to fall apart.`;
  if (fragmentSeeds(w, a).length < 2) return `${a.name} has no second town far enough from its capital to rule a part of it. It would not break.`;
  return null;
}

export function breakup(w: World, act: { cell: number }): { title: string; deed: string; lasts: string[] } {
  const a = stateAt(w, act.cell)!;
  const was = sizeOf(w, a);
  const heirs = fragment(w, a, 'you');
  const after = sizeOf(w, a);
  const names = heirs.map((heir) => heir.name);
  return {
    title: `${a.name} broken up`,
    deed: `You broke ${a.name}, of ${was.provinces} provinces and ${round(was.people)} people, apart.`,
    lasts: [`${heirs.length} ${heirs.length === 1 ? 'state' : 'states'} rise from it: ${joined(names)}. ${a.name} keeps ${after.provinces} ${after.provinces === 1 ? 'province' : 'provinces'}.`],
  };
}

export function mergeRefusal(w: World, cell: number, other: number): string | null {
  const a = stateAt(w, cell);
  const b = stateAt(w, other);
  if (!a) return NO_STATE;
  if (!b) return 'No state holds the second place. Choose land that a state owns.';
  if (a === b) return `That is ${a.name} twice. Choose two different states.`;
  if (a.government === 'colony' || b.government === 'colony') return 'A colony belongs to its mother country. Merge the mother country instead.';
  if (a.overlord === b.id) return `${a.name} is ruled by ${b.name}: it cannot swallow its own overlord.`;
  if (!touch(w, a, b)) return `${a.name} and ${b.name} do not touch, so they cannot be one country.`;
  return null;
}

export function merge(w: World, act: { cell: number; other: number }): { title: string; deed: string; lasts: string[] } {
  const a = stateAt(w, act.cell)!;
  const b = stateAt(w, act.other)!;
  const took = sizeOf(w, b);
  unify(w, b, a, 'merged');
  const now = sizeOf(w, a);
  return {
    title: `${b.name} joined to ${a.name}`,
    deed: `You joined ${b.name}, of ${took.provinces} ${took.provinces === 1 ? 'province' : 'provinces'} and ${round(took.people)} people, to ${a.name}.`,
    lasts: [`${a.name} now holds ${now.provinces} provinces and ${round(now.people)} people. ${b.name} is no more.`],
  };
}
