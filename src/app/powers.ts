/**
 * The user's powers as the page offers them: what each one needs to be aimed at, what it is told
 * in words before it is done, and who stands within its reach. The numbers come from the same
 * place the engine takes them from (src/shared/acts.ts).
 */
import { distanceKm } from '../shared/grid.ts';
import { ACT_NAMES, DELUGE, EARTHQUAKE, METEOR, PLAGUE_KILLS, SEA_TOP, SUPERVOLCANO, reachKm } from '../shared/acts.ts';
import type { Act, ActKind, MeteorSize, PlagueSeverity, WorldSnapshot } from '../shared/world.ts';
import { count, list } from './format.ts';

/** The powers of the bar: the ones aimed at a place. Fate is done from the street, on one person. */
export type Wrath = Exclude<ActKind, 'fate'>;

/** Where a power may be aimed. */
export type Target = 'anywhere' | 'land' | 'town' | 'coast' | 'none';

export interface PowerInfo {
  kind: Wrath;
  name: string;
  /** One short line on the bar. */
  blurb: string;
  target: Target;
}

export const POWERS: PowerInfo[] = [
  { kind: 'meteor', name: ACT_NAMES.meteor, blurb: 'A rock from space, in three sizes. Land or sea.', target: 'anywhere' },
  { kind: 'supervolcano', name: ACT_NAMES.supervolcano, blurb: 'Ash over a country and a dim sky for years.', target: 'land' },
  { kind: 'plague', name: ACT_NAMES.plague, blurb: 'A new sickness, loosed where you choose.', target: 'land' },
  { kind: 'earthquake', name: ACT_NAMES.earthquake, blurb: 'Flattens a city, shakes its neighbours.', target: 'land' },
  { kind: 'deluge', name: ACT_NAMES.deluge, blurb: 'Floods the river valley or coast you choose.', target: 'coast' },
  { kind: 'sea', name: ACT_NAMES.sea, blurb: 'Lift or lower the sea of the whole world.', target: 'none' },
  { kind: 'smite', name: ACT_NAMES.smite, blurb: 'Fire from the sky on one city.', target: 'town' },
];

/** An act being prepared: the place it is aimed at and the choices that go with it. */
export interface Plan {
  kind: Wrath;
  cell: number;
  lon: number;
  lat: number;
  size: MeteorSize;
  severity: PlagueSeverity;
  metres: number;
  /** The engine's refusal, or any other reason the act did not happen. */
  error: string | null;
}

export function toAct(plan: Plan): Exclude<Act, { kind: 'fate' }> {
  switch (plan.kind) {
    case 'meteor':
      return { kind: 'meteor', cell: plan.cell, size: plan.size };
    case 'plague':
      return { kind: 'plague', cell: plan.cell, severity: plan.severity };
    case 'sea':
      return { kind: 'sea', metres: plan.metres };
    case 'supervolcano':
    case 'earthquake':
    case 'deluge':
    case 'smite':
      return { kind: plan.kind, cell: plan.cell };
  }
}

/** Who lives within `km` of a cell, from a snapshot. */
export interface Range {
  people: number;
  cities: number;
  /** The largest settlement in reach. */
  biggest: string | null;
  /** The state the target lies in. */
  state: string | null;
}

export function inRange(world: WorldSnapshot, cell: number, km: number, land: Uint32Array): Range {
  let people = 0;
  const pop = world.cells.population;
  if (km > 0) for (const c of land) if (pop[c] > 0 && distanceKm(c, cell) <= km) people += pop[c];
  const near = world.cities.filter((c) => !c.ruined && distanceKm(c.cell, cell) <= km);
  near.sort((a, b) => b.population - a.population);
  const id = world.cells.polity[cell];
  const state = id ? (world.polities.find((p) => p.id === id)?.name ?? null) : null;
  return { people, cities: near.length, biggest: near[0]?.name ?? null, state };
}

/** The town the smite would fall on: the largest standing one within 40 km of a cell. */
export function townAt(world: WorldSnapshot, cell: number): number | null {
  let best: { cell: number; population: number } | null = null;
  for (const c of world.cities) {
    if (c.ruined || distanceKm(c.cell, cell) > 40) continue;
    if (!best || c.population > best.population) best = c;
  }
  return best ? best.cell : null;
}

/** What the act will do, in the engine's own numbers. */
export function consequences(plan: Plan): string[] {
  const act = toAct(plan);
  const km = (n: number) => `${n.toLocaleString('en-US')} km`;
  switch (act.kind) {
    case 'meteor': {
      const m = METEOR[act.size];
      const out = [`Nearly everyone within ${km(m.core)} dies, and the dying fades out by ${km(m.edge)}.`, `Towns within ${km(m.ruin)} are left in ruins for about ${m.ruinYears} years.`, `The ground is poisoned out to ${km(m.ash)} for about ${m.ashYears} years, and knowledge is lost out to ${km(m.forget)}.`];
      if (m.winterYears > 0) out.push(`A dust winter dims the sky and fails the harvests of the world for about ${m.winterYears} years.`);
      if (m.worldDead > 0) out.push('Much of the world dies afterwards, of hunger, cold and the breaking of every order.');
      out.push('If it lands in the sea, a great wave runs over the coasts round it.');
      return out;
    }
    case 'supervolcano':
      return [`Nearly everyone within ${km(SUPERVOLCANO.core)} dies, and the dying fades out by ${km(SUPERVOLCANO.edge)}.`, `Ash buries the country out to ${km(SUPERVOLCANO.ash)} for about ${SUPERVOLCANO.ashYears} years.`, `The sky stays dim and harvests fail across the world for ${SUPERVOLCANO.winterYears} years, and famine follows.`];
    case 'plague':
      return [`It kills ${PLAGUE_KILLS[act.severity]} of those who have never met it.`, 'From here it travels the roads and the sea lanes like any other sickness, and burns out on its own.'];
    case 'earthquake':
      return [`The city at the target is flattened. Neighbours within ${km(EARTHQUAKE.edge)} are damaged: houses, roads and walls, with fires.`, `Ruined towns come back slowly, over about ${EARTHQUAKE.ruinYears} years.`];
    case 'deluge':
      return [`The river valley or the coast within about ${km(DELUGE.km)} goes under.`, `The water drains over about ${DELUGE.years} years and leaves the fields ruined.`];
    case 'sea':
      return act.metres > 0
        ? [`The sea of the whole world rises ${act.metres} ${act.metres === 1 ? 'metre' : 'metres'} and stays up. It can go no higher than ${SEA_TOP} metres above where it was.`, 'Coastal towns flood, people flee inland, ports are lost.']
        : [`The sea of the whole world falls ${-act.metres} metres, as far as land has been lost to it.`, 'Drowned ground comes back.'];
    case 'smite':
      return ['Fire from the sky falls on the largest town at the target.', 'Nearly all of its people die, and the ground stays scorched for a long time.'];
  }
}

/** The line about who is in reach, for the confirm card. */
export function reachLine(plan: Plan, range: Range | null): string {
  if (plan.kind === 'sea') return 'It reaches every coast.';
  if (!range) return '';
  const km = reachKm(toAct(plan));
  const where = range.state ? `${range.state}, ` : '';
  if (plan.kind === 'plague') {
    return range.people > 0 ? `It begins in ${where}among about ${count(range.people)} people within ${km} km.` : `It begins in ${where}at a place with few people.`;
  }
  const parts: string[] = [];
  if (range.people > 0) parts.push(`${count(range.people)} people`);
  if (range.cities > 0) parts.push(`${range.cities} ${range.cities === 1 ? 'city' : 'cities'}`);
  const named = range.biggest ? `, the largest ${range.biggest}` : '';
  if (parts.length === 0) return `${where}Within ${km.toLocaleString('en-US')} km there is nobody.`.replace(/^([a-z])/, (m) => m.toUpperCase());
  return `${where}within ${km.toLocaleString('en-US')} km: ${list(parts)}${range.cities > 0 ? named : ''}.`.replace(/^([a-z])/, (m) => m.toUpperCase());
}
