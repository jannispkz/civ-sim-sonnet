/**
 * People on the move: who set out from where to settle new land. It is read from two pictures of
 * the world a moment apart and from the news between them, and shows only what they say. Where
 * settlers came from is the nearest of their own people, or the motherland of a colony.
 */
import { HEIGHT, WIDTH, cellLat, cellLon } from '../shared/grid.ts';
import type { ChronicleEvent, WorldSnapshot } from '../shared/world.ts';
import { wrapLon } from './camera.ts';
import type { Way } from './route.ts';

const RAD = Math.PI / 180;

export interface Move {
  from: number;
  to: number;
  /** A voyage or a new colony, rather than families going a few valleys on. */
  great: boolean;
  /** The state whose people they are, if one sent them. */
  polity: number;
}

export interface Stream extends Move {
  born: number;
  until: number;
  way?: Way;
}

type Seen = Pick<WorldSnapshot, 'polities' | 'cities'> & { cells: Pick<WorldSnapshot['cells'], 'population' | 'culture' | 'farmed'> };

/** New places this near each other, in squares, are one move. */
const GROUP = 20;
/** A move of fewer squares than this is only the next field along. */
const LEAST_STEPS = 4;
/** Families on foot come from no further than this many squares away; boats to empty islands, from three times that. */
const ON_FOOT = 48;
/** Of many families setting out in one moment, only the largest few are followed: no more would be shown. */
const FOLLOWED = 12;

const apart = (a: number, b: number): number => Math.hypot(wrapLon(cellLon(a) - cellLon(b)) * Math.cos(((cellLat(a) + cellLat(b)) / 2) * RAD), cellLat(a) - cellLat(b));

/** The square nearest to one for which `is` holds, looked for in rings round it. */
function nearest(cell: number, reach: number, is: (cell: number) => boolean): number {
  const x = cell % WIDTH;
  const y = (cell / WIDTH) | 0;
  // A step east is shorter than a step north.
  const narrow = Math.max(0.15, Math.cos(cellLat(cell) * RAD));
  let best = -1;
  let near = Infinity;
  const look = (dx: number, dy: number): void => {
    const far = Math.hypot(dx * narrow, dy);
    if (far >= near || y + dy < 0 || y + dy >= HEIGHT) return;
    const c = (y + dy) * WIDTH + ((x + dx + WIDTH) % WIDTH);
    if (!is(c)) return;
    near = far;
    best = c;
  };
  for (let ring = 1; ring <= reach && ring * narrow <= near; ring++) {
    for (let k = -ring; k <= ring; k++) {
      look(k, -ring);
      look(k, ring);
      look(-ring, k);
      look(ring, k);
    }
  }
  return best;
}

/** Who went where between two pictures of the world. */
export function movesBetween(was: Seen, now: Seen, events: readonly ChronicleEvent[], land: ArrayLike<number>): Move[] {
  const moves: Move[] = [];
  const add = (from: number, to: number, great: boolean, polity = 0): void => {
    if (from >= 0 && from !== to) moves.push({ from, to, great, polity });
  };

  for (const event of events) {
    if (event.kind !== 'voyage' || event.cell < 0) continue;
    if (event.text.startsWith('Boats from ')) {
      const people = now.cells.culture[event.cell];
      add(nearest(event.cell, ON_FOOT * 3, (c) => was.cells.population[c] > 0 && was.cells.culture[c] === people), event.cell, true);
      continue;
    }
    const sailed = / sails from (.+?)(?: for (.+?))? across /.exec(event.text);
    const port = sailed && now.cities.find((c) => c.name === sailed[1]);
    if (port) add(port.cell, event.cell, true, now.polities.find((p) => p.name === sailed[2])?.id);
  }

  const known = new Set(was.polities.map((p) => p.id));
  for (const colony of now.polities) {
    if (known.has(colony.id) || colony.government !== 'colony' || !colony.overlord) continue;
    const home = now.polities.find((p) => p.id === colony.overlord);
    if (home) add(home.capital, colony.capital, true, home.id);
  }

  // Families: to land where nobody lived, and with their seed to land nobody had farmed.
  const groups = new Map<number, { cell: number; people: number; farms: boolean }>();
  const a = was.cells;
  const b = now.cells;
  for (let i = 0; i < land.length; i++) {
    const c = land[i];
    const people = b.population[c];
    if (people <= 0) continue;
    const peopled = a.population[c] <= 0;
    const farms = !peopled && b.farmed[c] > 0 && a.farmed[c] === 0;
    if (!peopled && !farms) continue;
    const tile = Math.floor((c % WIDTH) / GROUP) + 4096 * Math.floor(c / WIDTH / GROUP);
    const group = groups.get(tile);
    if (!group || people > group.people) groups.set(tile, { cell: c, people, farms });
  }
  const great = moves.length;
  for (const { cell, farms } of [...groups.values()].sort((p, q) => q.people - p.people)) {
    if (moves.length - great >= FOLLOWED) break;
    if (moves.some((m) => apart(m.to, cell) < 3)) continue;
    // Where people thought of farming for themselves, nobody brought it.
    if (farms && events.some((e) => e.kind === 'farming' && e.cell >= 0 && apart(e.cell, cell) < 6)) continue;
    const source = farms ? (c: number) => a.farmed[c] > 0 : (c: number) => a.population[c] > 0 && a.culture[c] === b.culture[cell];
    const from = nearest(cell, ON_FOOT, source);
    if (from >= 0 && apart(from, cell) >= LEAST_STEPS * 0.25) add(from, cell, false);
  }
  return moves;
}

/** Seconds a stream is on the map, and how many there are at once. */
const SECONDS = 7;
const GREAT_SECONDS = 11;
const AT_ONCE = 6;
/** Families set out no more often than this, and not within so many degrees of another stream's end. */
const REST_SECONDS = 1.1;
const ROOM = 9;

/** The streams on show: few at once and well apart, the great voyages first. */
export class Streams {
  shown: Stream[] = [];
  private last = -Infinity;

  clear(): void {
    this.shown = [];
    this.last = -Infinity;
  }

  /** Takes in new moves. Returns whether what is shown has changed. */
  update(moves: readonly Move[], now: number): boolean {
    const before = this.shown.length;
    this.shown = this.shown.filter((s) => s.until > now);
    let changed = this.shown.length !== before;
    for (const move of moves.slice().sort((a, b) => Number(b.great) - Number(a.great) || apart(b.from, b.to) - apart(a.from, a.to))) {
      if (this.shown.length >= AT_ONCE) break;
      if (!move.great && now - this.last < REST_SECONDS) continue;
      if (this.shown.some((s) => apart(s.to, move.to) < (move.great ? 2 : ROOM))) continue;
      this.shown.push({ ...move, born: now, until: now + (move.great ? GREAT_SECONDS : SECONDS) });
      if (!move.great) this.last = now;
      changed = true;
    }
    return changed;
  }
}

