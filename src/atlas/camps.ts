/**
 * The camps of the day for the map of states: who is in which, and the colour each camp wears
 * there and in the legend.
 */
import type { PolityInfo, WorldSnapshot } from '../shared/world.ts';
import { SWATCHES } from './colours.ts';
import type { Rgb } from './layers.ts';

export interface Bloc {
  lead: PolityInfo;
  /** Its members, the leader first and then by people, colonies among them. */
  members: PolityInfo[];
  people: number;
  color: Rgb;
}

/** The colour of a state that belongs to no camp, on the map of camps. */
export const UNALIGNED: Rgb = [176, 170, 160];

/** The swatches in an order that keeps the first few far apart. */
const ORDER = [0, 6, 2, 4, 7, 1, 5, 8, 3, 9, 10, 11];
/** The swatch each camp has worn, by its leader, so that it keeps it while others rise past it. */
const worn = new Map<string, number>();
const known = new WeakMap<readonly PolityInfo[], Bloc[]>();

/** The camps on the map, the most peopled first, each of the larger ones in a colour of its own. */
export function blocs(world: Pick<WorldSnapshot, 'polities'>): Bloc[] {
  let out = known.get(world.polities);
  if (out) return out;
  const states = new Map(world.polities.map((p) => [p.id, p]));
  const members = new Map<number, PolityInfo[]>();
  for (const polity of world.polities) {
    if (polity.bloc === undefined || !states.has(polity.bloc)) continue;
    const list = members.get(polity.bloc);
    if (list) list.push(polity);
    else members.set(polity.bloc, [polity]);
  }
  const ranked = [...members]
    .map(([id, list]) => ({
      lead: states.get(id)!,
      members: list.sort((a, b) => Number(b.id === id) - Number(a.id === id) || b.population - a.population || a.id - b.id),
      people: list.reduce((sum, p) => sum + p.population, 0),
    }))
    .sort((a, b) => b.people - a.people || a.lead.id - b.lead.id);
  const taken = new Set<number>();
  out = ranked.map((bloc) => {
    const key = `${bloc.lead.id}:${bloc.lead.name}`;
    let slot = worn.get(key);
    if (slot === undefined || taken.has(slot)) slot = ORDER.find((free) => !taken.has(free));
    // More camps than there are colours: the smallest share the grey of those in none.
    if (slot === undefined) return { ...bloc, color: UNALIGNED };
    worn.set(key, slot);
    taken.add(slot);
    return { ...bloc, color: SWATCHES[slot] };
  });
  known.set(world.polities, out);
  return out;
}

/** The colour of every state on the map of camps, by its id. */
export function campColours(world: Pick<WorldSnapshot, 'polities'>): Map<number, Rgb> {
  const out = new Map<number, Rgb>(world.polities.map((p) => [p.id, UNALIGNED]));
  for (const bloc of blocs(world)) for (const member of bloc.members) out.set(member.id, bloc.color);
  return out;
}

/** The colour table of the map of camps, laid out as the one of the states is. */
export function fillCamps(out: Uint8Array, world: Pick<WorldSnapshot, 'polities'>): void {
  out.fill(0);
  for (const [id, [r, g, b]] of campColours(world)) {
    if (id <= 0 || id > 65535) continue;
    out.set([r, g, b, 255], id * 4);
  }
}
