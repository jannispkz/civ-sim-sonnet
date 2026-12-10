/**
 * A disaster coming down on a battle. Whatever the story had in hand stops at that moment: those near
 * are thrown or go down where they stand, and the rest run. It follows from where each one was and
 * how long ago the blow landed, so it is the same every time it is asked about.
 */
import { WAVE } from '../shared/beats.ts';
import { roll } from '../shared/rng.ts';
import type { Doom } from './disaster.ts';

export interface Blow {
  kind: Doom;
  /** The second of the battle's story at which it lands. */
  at: number;
  /** Where it struck, in art pixels from the battle's own middle. */
  x: number;
  y: number;
}

export interface Caught {
  /** How far from where they were, in art pixels, and how high off the ground. */
  dx: number;
  dy: number;
  lift: number;
  state: 'up' | 'flying' | 'down';
  alpha: number;
}

/** How far out from where it struck the harm throws people down, in art pixels. */
export function harmReach(kind: Doom): number {
  if (kind === 'meteor') return 620;
  if (kind === 'smite') return 380;
  if (kind === 'supervolcano' || kind === 'earthquake') return 2400;
  return 1600;
}

/** Distance along the ground, counting the slant of the view. */
export const groundFrom = (blow: Blow, x: number, y: number) => Math.hypot(x - blow.x, (y - blow.y) * 2);

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const STILL: Caught = { dx: 0, dy: 0, lift: 0, state: 'up', alpha: 1 };

/** What has become of one who stood at (x, y) when it landed, `since` seconds ago. */
export function caught(blow: Blow, x: number, y: number, key: number, since: number): Caught {
  if (since <= 0) return STILL;
  const far = groundFrom(blow, x, y);
  const kind = blow.kind;
  const reach = harmReach(kind);
  const sx = x - blow.x, sy = (y - blow.y) * 2;
  const len = Math.hypot(sx, sy) || 1;
  const away: [number, number] = [sx / len, sy / len / 2];
  const sudden = kind === 'meteor' || kind === 'smite';
  // When it gets to them.
  const arrives = sudden ? far / (kind === 'meteor' ? 620 : 340) : kind === 'earthquake' ? roll(key, 90) * 3.5 : kind === 'supervolcano' ? 0.6 + roll(key, 90) * 6 : kind === 'plague' ? 2 + roll(key, 90) * 10 : roll(key, 90) * (WAVE.high - WAVE.starts);
  const near = 1 - clamp01(far / reach);
  const harmed = roll(key, 91) < (sudden ? near * 1.7 : kind === 'plague' ? 0.3 : kind === 'earthquake' ? 0.45 : kind === 'supervolcano' ? 0.55 : 0.4);
  if (harmed && since >= arrives) {
    const t = since - arrives;
    if (sudden) {
      // Flung outward and up, and left lying where they come down.
      const flight = 0.55 + near * 0.55;
      const u = clamp01(t / flight);
      const throws = 18 + near * 90 * (0.5 + roll(key, 92));
      return { dx: away[0] * throws * u, dy: away[1] * throws * u, lift: Math.sin(u * Math.PI) * (14 + near * 44), state: u < 1 ? 'flying' : 'down', alpha: 1 };
    }
    if (kind === 'deluge' || kind === 'sea') {
      // Carried off by the water.
      const u = clamp01(t / 4);
      return { dx: away[0] * 40 * u + Math.sin(t * 5 + key) * 3, dy: away[1] * 40 * u, lift: 0, state: 'down', alpha: 1 - clamp01((t - 2) / 3) };
    }
    return { dx: 0, dy: 0, lift: 0, state: 'down', alpha: 1 };
  }
  // The rest break off and make off, those who are caught later running until then.
  const start = 0.4 + roll(key, 93) * 1.4 + (sudden ? 0 : 0.6);
  const run = Math.max(0, since - start);
  const speed = (kind === 'plague' ? 12 : 30) + roll(key, 94) * 22;
  const turn = (roll(key, 95) - 0.5) * 1.2;
  const du = away[0] * Math.cos(turn) - away[1] * 2 * Math.sin(turn), dv = (away[0] * Math.sin(turn) + away[1] * 2 * Math.cos(turn)) / 2;
  return { dx: du * speed * run, dy: dv * speed * run, lift: 0, state: 'up', alpha: 1 - clamp01((run - 4 - roll(key, 96) * 4) / 2) };
}
