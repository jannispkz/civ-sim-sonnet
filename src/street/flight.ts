/**
 * Flight. When war, destruction, a bad sickness or hunger reaches a district, some households leave
 * it for a safer one nearby and live on there. It follows only from who they are and from what the
 * world's own history records with a place: the chronicle's wars, sackings and disasters, the user's
 * wrath, and the record of sickness and hunger (see `sickness.ts`). Nothing is stored and nothing changes history, so the same record always sends the same
 * people to the same place, in a loaded world, a rewound one or a branch.
 *
 * The record only grows, and each flight is worked out from the entries up to its own, so a later
 * entry can send people on again but never rewrites where they went before.
 */
import { EARTHQUAKE, METEOR, SUPERVOLCANO } from '../shared/acts.ts';
import { Biome, type Earth, Flag } from '../shared/earth.ts';
import { cellIndex, cellX, cellY, distanceKm } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import type { Scourge } from '../shared/scourge.ts';
import type { ActRecord, ChronicleEvent } from '../shared/world.ts';
import { leaving, Sickness } from './sickness.ts';

/** What the chronicle or the user brought on a place. */
type Havoc = 'war' | 'sack' | 'ruin' | 'flood';
export type Why = Havoc | Scourge['kind'];

/** Something the history records as having come to a place. */
export interface Trouble {
  year: number;
  cell: number;
  /** How far round the cell it reaches, 0 for the district alone. */
  km: number;
  why: Havoc;
}

/** One flight of a household: when, where to, and what they fled. */
export interface Move {
  year: number;
  cell: number;
  /** The place the trouble came to. */
  of: number;
  why: Why;
  /** For sickness and hunger: which outbreak it was. */
  outbreak?: number;
  /** What the sickness is called. */
  name?: string;
}

/** The share of households that leave. */
const LEAVE: Record<Havoc, number> = { war: 0.25, sack: 0.5, flood: 0.6, ruin: 0.75 };
/** The furthest anyone goes, in rings of districts. Where nothing safer is that near, they stay. */
export const RINGS = 8;
/** Years for which a place that trouble came to is no refuge. */
const UNSAFE = 10;
/** The heart of a flood: the history does not say which districts further along went under. */
const FLOOD_KM = 30;
/** The heart of a falling mountain of the history's own, which it kills far round. */
const ROCK_KM = 100;

/** What a chronicle entry says came to its place. The engine's words are the record of what happened. */
function told(e: ChronicleEvent): Pick<Trouble, 'why' | 'km'> | null {
  if (e.kind === 'war') {
    if (/ is sacked by the armies of /.test(e.text)) return { why: 'sack', km: 0 };
    if (/atomic weapons|The missiles fly/.test(e.text)) return { why: 'ruin', km: 0 };
    // Not the annexing of what is left, nor a conqueror setting out from their own capital.
    if (/ goes to war with .+ over |, capital of .+, falls to | conquers the last of | send whole nations to the front| marches into the dry uplands |The machines stop taking orders/.test(e.text)) return { why: 'war', km: 0 };
  }
  if (e.kind === 'disaster') {
    if (/ levels half of /.test(e.text)) return { why: 'ruin', km: 0 };
    if (/^The sea wall of .+ gives way/.test(e.text)) return { why: 'flood', km: 0 };
    if (/^A falling mountain strikes near /.test(e.text)) return { why: 'ruin', km: ROCK_KM };
  }
  return null;
}

/** What one of the user's acts brought down on a place. A sea raised everywhere names no district. */
function wrought(act: ActRecord['act']): Pick<Trouble, 'why' | 'km'> | null {
  if (act.kind === 'smite') return { why: 'ruin', km: 0 };
  if (act.kind === 'earthquake') return { why: 'ruin', km: EARTHQUAKE.core };
  if (act.kind === 'meteor') return { why: 'ruin', km: METEOR[act.size].ruin };
  if (act.kind === 'supervolcano') return { why: 'ruin', km: SUPERVOLCANO.ruin };
  if (act.kind === 'deluge') return { why: 'flood', km: FLOOD_KM };
  return null;
}

/** Every trouble the history has recorded with a place, in the order it happened. */
export function troublesOf(events: readonly ChronicleEvent[], acts: readonly ActRecord[] = []): Trouble[] {
  const done = new Map(acts.map((r) => [r.event, r.act]));
  const found: Trouble[] = [];
  for (const e of events) {
    if (e.cell < 0) continue;
    const act = done.get(e.id);
    const what = e.act ? act && wrought(act) : told(e);
    if (what) found.push({ year: e.year, cell: e.cell, ...what });
  }
  return found;
}

export class Exodus {
  /** For each district asked about, which of the troubles reach it. */
  private readonly reaching = new Map<number, number[]>();
  /** A long war leaves thousands of troubles, so those of one district alone are kept by it. */
  private readonly local = new Map<number, number[]>();
  private readonly wide: number[] = [];

  constructor(private readonly earth: Earth, readonly troubles: readonly Trouble[], private readonly sick = new Sickness()) {
    for (let i = 0; i < troubles.length; i++) {
      const t = troubles[i];
      if (t.km > 0) this.wide.push(i);
      else if (this.local.has(t.cell)) this.local.get(t.cell)!.push(i);
      else this.local.set(t.cell, [i]);
    }
  }

  private at(cell: number): number[] {
    let list = this.reaching.get(cell);
    if (!list) {
      const far = this.wide.filter((i) => this.troubles[i].cell === cell || distanceKm(this.troubles[i].cell, cell) <= this.troubles[i].km);
      const here = this.local.get(cell) ?? [];
      list = far.length ? [...here, ...far].sort((a, b) => a - b) : here;
      this.reaching.set(cell, list);
    }
    return list;
  }

  /** The flights of one household that makes its home at `home` from the year `from` to `until`. */
  flights(key: number, home: number, from: number, until: number): Move[] {
    const moves: Move[] = [];
    let cell = home;
    let last = -1;
    /** The year of the last thing they have faced, and the outbreaks among them. */
    let past = from;
    const faced = new Set<number>();
    for (;;) {
      const next = this.at(cell).find((i) => i > last && this.troubles[i].year >= past && this.troubles[i].year <= until);
      const blight = this.sick.bad(cell).find((s) => !faced.has(s.outbreak) && s.year >= past && s.year <= until);
      if (blight && (next === undefined || blight.year <= this.troubles[next].year)) {
        faced.add(blight.outbreak);
        past = blight.year;
        if (roll(key, blight.outbreak, 64) >= leaving(blight)) continue;
        const refuge = this.shelter(blight, cell, mix(key, blight.outbreak, 65));
        if (refuge < 0) continue;
        moves.push({ year: blight.year, cell: refuge, of: cell, why: blight.kind, outbreak: blight.outbreak, ...(blight.name ? { name: blight.name } : null) });
        cell = refuge;
        continue;
      }
      if (next === undefined) return moves;
      last = next;
      const t = this.troubles[next];
      past = t.year;
      const stamp = Math.round(t.year * 16);
      if (roll(key, t.cell, stamp, 61) >= LEAVE[t.why]) continue;
      const refuge = this.refuge(next, cell, mix(key, t.cell, stamp, 62));
      if (refuge < 0) continue;
      cell = refuge;
      moves.push({ year: t.year, cell, of: t.cell, why: t.why });
    }
  }

  /** The nearest safe land: not reached by this trouble or by one of the last few years. */
  private refuge(trouble: number, cell: number, key: number): number {
    const year = this.troubles[trouble].year;
    return this.nearest(cell, key, (c) => !this.at(c).some((i) => i <= trouble && this.troubles[i].year > year - UNSAFE));
  }

  /**
   * The nearest land out of a sickness's reach, or fed: and with no war or worse in the last few
   * years. Only what was on record before it came is asked, so that the answer stays the same.
   */
  private shelter(from: Scourge, cell: number, key: number): number {
    const lately = (year: number) => year < from.year && year > from.year - UNSAFE;
    return this.nearest(cell, key, (c) =>
      (from.kind === 'famine' || distanceKm(from.cell, c) > from.km) &&
      !this.at(c).some((i) => lately(this.troubles[i].year)) &&
      !this.sick.bad(c).some((s) => (from.kind === 'famine' && s.outbreak === from.outbreak) || lately(s.year)));
  }

  private nearest(cell: number, key: number, fit: (cell: number) => boolean): number {
    for (let ring = 1; ring <= RINGS; ring++) {
      const safe: number[] = [];
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx += Math.abs(dy) === ring ? 1 : 2 * ring) {
          const c = cellIndex(cellX(cell) + dx, cellY(cell) + dy);
          if (c < 0 || !(this.earth.flags[c] & Flag.Land) || this.earth.biome[c] === Biome.Ice) continue;
          if (fit(c)) safe.push(c);
        }
      }
      if (safe.length) return safe[key % safe.length];
    }
    return -1;
  }
}
