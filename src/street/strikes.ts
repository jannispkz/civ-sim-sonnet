/**
 * The user's wrath on one life. The history kills by the share of a district; the street gives each
 * life it knows one throw of the dice against that share, so the same acts always take the same
 * people. The shares are those of `src/history/gods.ts`, made simple where the street cannot know
 * what the engine knew. A raised sea takes its time and is not counted here, and a sickness the user
 * sends is on record with all the others (see `sickness.ts`).
 */
import { EARTHQUAKE, METEOR, SUPERVOLCANO } from '../shared/acts.ts';
import { type Earth, Flag } from '../shared/earth.ts';
import { distanceKm } from '../shared/grid.ts';
import type { Act, ActRecord, ChronicleEvent } from '../shared/world.ts';
import type { Life } from './lives.ts';

export type Blast = 'smite' | 'meteor' | 'supervolcano' | 'earthquake' | 'deluge';
/** What cut a life short: one of the user's powers, the fighting where they lived, battle (see `muster.ts`), sickness or hunger. */
export type Cause = Blast | 'war' | 'battle' | 'plague' | 'famine';

export interface Strike {
  year: number;
  kind: Blast;
  /** The place it fell on. */
  cell: number;
  /** Its place among all the acts of the world. */
  order: number;
  /** The share of the people of a district that it kills. */
  share(cell: number): number;
}

/** After "died": "in the earthquake". */
export const DIED: Record<Cause, string> = {
  smite: 'in the fire from the sky',
  meteor: 'when the meteor struck',
  supervolcano: 'when the mountain erupted',
  earthquake: 'in the earthquake',
  deluge: 'in the flood',
  war: 'in the fighting',
  battle: 'in battle',
  plague: 'of the sickness',
  famine: 'of hunger',
};

/** After "died", for one who was cut short: a sickness is called by its name. */
export function diedOf(p: Pick<Life, 'struck' | 'bouts' | 'death'>): string {
  if (!p.struck) return '';
  const name = p.struck === 'plague' ? p.bouts?.find((b) => b.until === p.death)?.name : undefined;
  return name ? 'of ' + name : DIED[p.struck];
}

const fade = (d: number, core: number, edge: number, worst: number) => (d <= core ? worst : d >= edge ? 0 : worst * ((edge - d) / (edge - core)) ** 2);

function shares(earth: Earth, act: Act, at: number): Pick<Strike, 'kind' | 'share'> | null {
  const far = (cell: number) => (cell === at ? 0 : distanceKm(at, cell));
  switch (act.kind) {
    case 'smite':
      return { kind: act.kind, share: (c) => (c === at ? 0.9 : far(c) <= 40 ? 0.03 : 0) };
    case 'meteor': {
      const m = METEOR[act.size];
      const sea = !(earth.flags[at] & Flag.Land);
      const core = sea ? 0.4 * m.core : m.core, edge = sea ? 0.5 * m.edge : m.edge;
      return {
        kind: act.kind,
        share: (c) => {
          const d = far(c);
          const blast = Math.max(fade(d, core, edge, 0.96), m.worldDead);
          if (!sea || d >= m.waveKm || !(earth.flags[c] & Flag.Coast)) return blast;
          const height = earth.elevation[c];
          const water = m.wave * (1 - d / m.waveKm) * (height <= 15 ? 1 : height <= 60 ? 0.55 : 0.2);
          return 1 - (1 - water) * (1 - blast);
        },
      };
    }
    case 'supervolcano': {
      const v = SUPERVOLCANO;
      return {
        kind: act.kind,
        share: (c) => {
          const d = far(c);
          return Math.max(fade(d, v.core, v.edge, 0.95), d < v.ash ? 0.15 * (1 - d / v.ash) : 0);
        },
      };
    }
    case 'earthquake':
      return { kind: act.kind, share: (c) => fade(far(c), EARTHQUAKE.core, EARTHQUAKE.edge, 0.2) };
    case 'deluge':
      // The history does not say which districts further along went under.
      return { kind: act.kind, share: (c) => (far(c) <= 30 ? 0.3 : 0) };
    default:
      return null;
  }
}

/** The user's deadly acts, in the order they were done, each at the place the history says it fell. */
export function strikesOf(earth: Earth, events: readonly ChronicleEvent[], acts: readonly ActRecord[] = []): Strike[] {
  const done = new Map(acts.map((r, order) => [r.event, { act: r.act, order }]));
  const found: Strike[] = [];
  for (const e of events) {
    if (!e.act || e.cell < 0) continue;
    const one = done.get(e.id);
    const what = one && shares(earth, one.act, e.cell);
    if (what) found.push({ year: e.year, cell: e.cell, order: one.order, ...what });
  }
  return found;
}
