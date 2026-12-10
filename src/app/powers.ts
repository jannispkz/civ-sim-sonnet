/**
 * The user's powers as the page offers them: what each one needs to be aimed at, what it is told
 * in words before it is done, and who stands within its reach. The numbers come from the same
 * place the engine takes them from (src/shared/acts.ts).
 */
import { distanceKm } from '../shared/grid.ts';
import { ACT_GROUPS, ACT_NAMES, BREAKUP_PROVINCES, DELUGE, EARTHQUAKE, GREATNESS, METEOR, PLAGUE_KILLS, SEA_TOP, SUPERVOLCANO, TEACH_ARTS, reachKm } from '../shared/acts.ts';
import type { Act, ActGroup, ActKind, ActPreview, Greatness, MeteorSize, PlagueSeverity, Technique, WorldSnapshot } from '../shared/world.ts';
import { count, list } from './format.ts';

/** The powers of the bar: the ones aimed at a place. Fate is done from the street, on one person. */
export type BarKind = Exclude<ActKind, 'fate'>;

/** Where a power may be aimed. A state is whoever owns the land clicked. */
export type Target = 'anywhere' | 'land' | 'town' | 'coast' | 'none' | 'state';

export interface PowerInfo {
  kind: BarKind;
  name: string;
  group: ActGroup;
  /** One short line on the bar. */
  blurb: string;
  target: Target;
  /** What to say while waiting for the click. */
  aim: string;
  /** A power with two targets says what to click second. */
  second?: string;
}

const WHERE = 'Click where it falls.';

export const POWERS: PowerInfo[] = [
  { kind: 'meteor', name: ACT_NAMES.meteor, group: 'wrath', blurb: 'A rock from space, in three sizes. Land or sea.', target: 'anywhere', aim: WHERE },
  { kind: 'supervolcano', name: ACT_NAMES.supervolcano, group: 'wrath', blurb: 'Ash over a country and a dim sky for years.', target: 'land', aim: WHERE },
  { kind: 'plague', name: ACT_NAMES.plague, group: 'wrath', blurb: 'A new sickness, loosed where you choose.', target: 'land', aim: WHERE },
  { kind: 'earthquake', name: ACT_NAMES.earthquake, group: 'wrath', blurb: 'Flattens a city, shakes its neighbours.', target: 'land', aim: WHERE },
  { kind: 'deluge', name: ACT_NAMES.deluge, group: 'wrath', blurb: 'Floods the river valley or coast you choose.', target: 'coast', aim: WHERE },
  { kind: 'sea', name: ACT_NAMES.sea, group: 'wrath', blurb: 'Lift or lower the sea of the whole world.', target: 'none', aim: '' },
  { kind: 'smite', name: ACT_NAMES.smite, group: 'wrath', blurb: 'Fire from the sky on one city.', target: 'town', aim: WHERE },
  { kind: 'teach', name: ACT_NAMES.teach, group: 'gifts', blurb: 'Hand an invention to a people, or give back a lost art.', target: 'land', aim: 'Click a place with people to teach.' },
  { kind: 'send', name: ACT_NAMES.send, group: 'gifts', blurb: 'A genius, a conqueror or a prophet, born grown where you choose.', target: 'land', aim: 'Click where they are born.' },
  { kind: 'war', name: ACT_NAMES.war, group: 'meddling', blurb: 'Set one state against another.', target: 'state', aim: 'Click the first state.', second: 'Now click the second state.' },
  { kind: 'truce', name: ACT_NAMES.truce, group: 'meddling', blurb: 'End every war a state is in.', target: 'state', aim: 'Click the state to make peace.' },
  { kind: 'breakup', name: ACT_NAMES.breakup, group: 'meddling', blurb: 'A state with four provinces or more falls apart.', target: 'state', aim: 'Click the state to break up.' },
  { kind: 'merge', name: ACT_NAMES.merge, group: 'meddling', blurb: 'One state takes in a neighbour.', target: 'state', aim: 'Click the state that takes the other in.', second: 'Now click the neighbour it takes in.' },
];

export const GROUPS: { group: ActGroup; name: string }[] = [
  { group: 'wrath', name: 'Wrath' },
  { group: 'gifts', name: 'Gifts' },
  { group: 'meddling', name: 'Meddling' },
];

/** The colour of each family on the map, as red, green and blue. */
export const GROUP_RGB: Record<ActGroup, [number, number, number]> = { wrath: [255, 122, 89], gifts: [63, 191, 127], meddling: [91, 155, 255], fate: [184, 156, 255] };
export const GROUP_HEX: Record<ActGroup, string> = { wrath: '#ff7a59', gifts: '#3fbf7f', meddling: '#5b9bff', fate: '#b89cff' };

/** The family of an act, as a chronicle event or a record says it. */
export const groupOf = (kind: ActKind): ActGroup => ACT_GROUPS[kind];

/** An act being prepared: the place it is aimed at and the choices that go with it. */
export interface Plan {
  kind: BarKind;
  cell: number;
  lon: number;
  lat: number;
  size: MeteorSize;
  severity: PlagueSeverity;
  metres: number;
  /** For the powers with a second target: its cell, and where it was clicked. -1 before. */
  other: number;
  otherLon: number;
  otherLat: number;
  /** What to teach, once the user has chosen. */
  tech: Technique | null;
  /** Who to send. */
  role: Greatness;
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
    case 'truce':
    case 'breakup':
      return { kind: plan.kind, cell: plan.cell };
    // Until the user has chosen, a teach stands for farming, only to ask what can be taught.
    case 'teach':
      return { kind: 'teach', cell: plan.cell, tech: plan.tech ?? 'farming' };
    case 'send':
      return { kind: 'send', cell: plan.cell, role: plan.role };
    case 'war':
    case 'merge':
      return { kind: plan.kind, cell: plan.cell, other: plan.other };
  }
}

/** A plan with nothing chosen yet. */
export function freshPlan(kind: BarKind, from: Partial<Plan> = {}): Plan {
  const given = Object.fromEntries(Object.entries(from).filter(([, value]) => value !== undefined));
  return { kind, cell: -1, lon: 0, lat: 0, size: 'country', severity: 'bad', metres: 3, other: -1, otherLon: 0, otherLat: 0, tech: null, role: 'genius', error: null, ...given };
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
    case 'teach':
      return [`The people there learn it now, and any art under it that they lack, in order. One gift teaches at most ${TEACH_ARTS} arts in all.`, 'From there it spreads along the roads and sea lanes as any art does.'];
    case 'send':
      return act.role === 'genius'
        ? [`A grown inventor is born there: a real person of the world, who can be followed in the street and lives ${GREATNESS.life} to ${GREATNESS.life + GREATNESS.lifeMore} more years.`, `While they live, the place thinks of what it is ready for: one idea in about ${GREATNESS.geniusYears} years at home, and now and then in the provinces next door.`, 'When they die the chronicle says what they left behind.']
        : act.role === 'conqueror'
          ? ['A grown general is born there and takes the state for their own, as its ruler.', `While they live the state is ${Math.round((GREATNESS.conquerorPower - 1) * 100)} percent stronger in war, hardly tires, and goes to war with its weakest neighbour.`, 'When they die the chronicle says what the state holds.']
          : ['A grown prophet is born there. They found a faith, or take up the one there and preach it harder.', `While they live the faith presses outward from there, province by province, up to ${GREATNESS.prophetKm.toLocaleString('en-US')} km.`, 'When they die the chronicle says how far it reached.'];
    case 'war':
      return ['The two states are at war from this moment, as if one had declared it.', 'It ends when one side tires, as any war does, and may cost the loser land or its life.'];
    case 'truce':
      return ['Every war the state is in ends at once, and its exhaustion goes.', 'The states it fought will not pick a new quarrel with it for 15 to 35 years.'];
    case 'breakup':
      return [`The state falls apart into two to eight successors around its biggest towns, as an empire does. It needs at least ${BREAKUP_PROVINCES} provinces.`, 'A great fall can lose skills and darken the land for generations.'];
    case 'merge':
      return ['The first state takes in the second whole: its land, its people, its colonies.', 'The second state is gone for good. They must touch, and neither may be a colony.'];
  }
}

/** The lines the engine's preview adds to the confirm card: who and what the act concerns. */
export function previewLines(plan: Plan, preview: ActPreview | null): string[] {
  if (!preview) return [];
  const lines: string[] = [];
  const size = (people: number) => (people >= 1000 ? count(Math.round(people / 100) * 100) : `${people}`);
  if (plan.kind === 'teach' || plan.kind === 'send') {
    if (preview.where) lines.push(`${preview.where}: about ${size(preview.people)} people.`);
  }
  for (const state of preview.states) lines.push(`${state.name}: ${state.provinces} ${state.provinces === 1 ? 'province' : 'provinces'}, about ${size(state.people)} people.`);
  lines.push(...preview.notes);
  return lines;
}

/** The line about who is in reach, for the confirm card. */
export function reachLine(plan: Plan, range: Range | null): string {
  if (plan.kind === 'sea') return 'It reaches every coast.';
  if (ACT_GROUPS[plan.kind] !== 'wrath') return '';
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

/** Where along the bottom of the map the confirm card stands: at the right, beside the chronicle, or at the left. */
export type CardSide = 'right' | 'beside' | 'left';

/** The margin of the foot of the page, how far the chronicle pushes what stands beside it, and the room a mark needs: as in styles.css and the map's shader. */
const FOOT = 14;
const PAST_CHRONICLE = 350;
const CLEAR = 26;

/**
 * Where the card goes so as not to lie on a chosen spot: where it is while that is clear, else
 * the first side that is, the right before the others. Beside the chronicle comes before over it.
 * `spots` are the places across the window, in pixels; `view` and `card` are widths.
 */
export function cardSide(now: CardSide, spots: readonly number[], view: number, card: number, chronicle: boolean): CardSide {
  if (spots.length === 0) return 'right';
  const start: Record<CardSide, number> = { right: view - FOOT - card, beside: FOOT + (chronicle ? PAST_CHRONICLE : 0), left: FOOT };
  const covered = (side: CardSide): number => spots.filter((x) => x > start[side] - CLEAR && x < start[side] + card + CLEAR).length;
  if (covered(now) === 0) return now;
  return (['right', 'beside', 'left'] as const).reduce((best, side) => (covered(side) < covered(best) ? side : best), now);
}
