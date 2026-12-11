/**
 * The trade map: what is carried along each lane as line segments, one set for each good, and the
 * straits as they stand. Told apart from the drawing so that it can be tested without a browser.
 */
import { GOODS, GOOD_COLOURS, STRAIT_AT, STRAIT_NAMES, type Flow, type StraitId, type StraitInfo, type WorldTrade } from '../shared/goods.ts';
import { wrapLon } from './camera.ts';
import { hex, type Rgb } from './layers.ts';

/** Lines as the map takes them: eight floats a segment (both ends, distance along, weight, two heights). */
export interface GoodLines {
  good: number;
  segments: Float32Array;
}

export const goodColour = (good: number): Rgb => hex(GOOD_COLOURS[GOODS[good]]);

/** What a lane carries of one good, or of them all. */
export function carried(goods: readonly Flow[], pick: number | null): number {
  let sum = 0;
  for (const [good, value] of goods) if (pick === null || good === pick) sum += Math.abs(value);
  return sum;
}

/**
 * The lanes as lines, each drawn the way its goods go. With no good picked, a lane takes the colour
 * of what is worth most on it and the width of all of it.
 */
export function tradeLines(trade: WorldTrade | undefined, pick: number | null): GoodLines[] {
  const sets = new Map<number, number[]>();
  if (!trade) return [];
  let most = 0;
  for (const lane of trade.lanes) most = Math.max(most, carried(lane.goods, pick));
  if (most <= 0) return [];
  // The thin ones first, so that the great ways lie on top.
  for (const lane of [...trade.lanes].reverse()) {
    const lead = lane.goods.find(([good]) => pick === null || good === pick);
    if (!lead) continue;
    const weight = Math.max(0.02, Math.sqrt(carried(lane.goods, pick) / most));
    let out = sets.get(lead[0]);
    if (!out) sets.set(lead[0], (out = []));
    const p = lane.points;
    const n = p.length / 2;
    let along = 0;
    for (let k = 0; k + 1 < n; k++) {
      const a = lead[1] < 0 ? n - 1 - k : k;
      const b = lead[1] < 0 ? a - 1 : a + 1;
      out.push(p[a * 2], p[a * 2 + 1], p[b * 2], p[b * 2 + 1], along, weight, 0, 0);
      along += Math.hypot(p[b * 2] - p[a * 2], p[b * 2 + 1] - p[a * 2 + 1]);
    }
  }
  return [...sets].map(([good, segments]) => ({ good, segments: Float32Array.from(segments) }));
}

/** The strait colours: open, taxed and shut. */
export const STRAIT_COLOURS: Record<'open' | 'toll' | 'shut', Rgb> = { open: [236, 246, 250], toll: [240, 176, 60], shut: [226, 74, 58] };

export interface StraitMark {
  id: StraitId;
  lon: number;
  lat: number;
  color: Rgb;
  /** Its name, and how it stands if it is not open. */
  text: string;
}

const named = (id: StraitId): string => STRAIT_NAMES[id].replace(/^the /, '');

export function straitMarks(straits: readonly StraitInfo[]): StraitMark[] {
  return straits.map(({ id, state }) => ({
    id,
    lon: STRAIT_AT[id][0],
    lat: STRAIT_AT[id][1],
    color: STRAIT_COLOURS[state ?? 'open'],
    text: named(id) + (state === 'shut' ? ' (shut)' : state === 'toll' ? ' (taxed)' : ''),
  }));
}

/** The busiest lane that passes within so many degrees of a place, or none. */
export function laneAt(trade: WorldTrade, lon: number, lat: number, within: number, pick: number | null): WorldTrade['lanes'][number] | null {
  const squeeze = Math.cos((lat * Math.PI) / 180);
  let best: WorldTrade['lanes'][number] | null = null;
  let most = 0;
  for (const lane of trade.lanes) {
    const worth = carried(lane.goods, pick);
    if (worth <= most) continue;
    const p = lane.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const x = wrapLon(p[i] - lon) * squeeze;
      const y = p[i + 1] - lat;
      const dx = (p[i + 2] - p[i]) * squeeze;
      const dy = p[i + 3] - p[i + 1];
      const length = dx * dx + dy * dy;
      const t = length > 0 ? Math.min(1, Math.max(0, -(x * dx + y * dy) / length)) : 0;
      if (Math.hypot(x + dx * t, y + dy * t) > within) continue;
      best = lane;
      most = worth;
      break;
    }
  }
  return best;
}
