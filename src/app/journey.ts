/**
 * Someone followed on the road to a war, or home from it, as the map shows it: how far it is, how
 * they would have travelled in their age, where they are along the way and the view that takes it in.
 */
import { wrapLon, type Inset } from '../atlas/camera.ts';
import type { Place, Way } from '../atlas/route.ts';
import type { Arms } from '../shared/war.ts';

export interface Journey {
  /** Tells one showing from the next. */
  serial: number;
  /** Who is travelling, and their first name. */
  id: string;
  name: string;
  home: boolean;
  /** The places passed through, from the house outward, in parts each walked as one. */
  legs: Place[][];
  arms: Arms;
  from: string;
  to: string;
  /** How far and how long, once the way has been found. */
  told?: string;
}

const KM_PER_DEGREE = 111.2;

/** Ways walked one after the other, as one, turned about for the way back. */
export function joined(ways: readonly Way[], back: boolean): Way {
  const out: number[] = [];
  for (const way of ways) {
    // Each way goes round the planet on its own: this one carries on from where the last ended.
    const turn = out.length ? Math.round((out[out.length - 3] - way[0]) / 360) * 360 : 0;
    for (let i = 0; i < way.length; i += 3) out.push(way[i] + turn, way[i + 1], way[i + 2]);
  }
  if (!back) return out;
  const turned: number[] = [];
  for (let i = out.length - 3; i >= 0; i -= 3) turned.push(out[i], out[i + 1], out[i + 2]);
  return turned;
}

/** A way with the distance to each of its points, in all, and over water. */
export interface Road {
  way: Way;
  at: number[];
  km: number;
  wet: number;
}

export function measure(way: Way): Road {
  const at = [0];
  let wet = 0;
  for (let i = 3; i < way.length; i += 3) {
    const east = (way[i] - way[i - 3]) * Math.cos((((way[i + 1] + way[i - 2]) / 2) * Math.PI) / 180);
    const step = Math.hypot(east, way[i + 1] - way[i - 2]) * KM_PER_DEGREE;
    at.push(at[at.length - 1] + step);
    if (way[i + 2]) wet += step;
  }
  return { way, at, km: at[at.length - 1], wet };
}

/** Where someone is after so many kilometres, whether at sea, and the last point of the way they passed. */
export function along({ way, at }: Road, km: number): { lon: number; lat: number; wet: boolean; passed: number } {
  let next = 1;
  while (next < at.length - 1 && at[next] < km) next++;
  const t = Math.max(0, Math.min(1, (km - at[next - 1]) / (at[next] - at[next - 1] || 1)));
  const a = (next - 1) * 3;
  const b = next * 3;
  return { lon: way[a] + (way[b] - way[a]) * t, lat: way[a + 1] + (way[b + 1] - way[a + 1]) * t, wet: way[b + 2] === 1, passed: next - 1 };
}

/** Kilometres a day over land and over water, and the words for it, by what a people knows. */
const PACE: Record<Arms, [land: number, sea: number, by: string, over: string]> = {
  bronze: [22, 100, 'on foot', 'by ship'],
  iron: [24, 110, 'on foot', 'by ship'],
  powder: [24, 150, 'on foot', 'under sail'],
  rifle: [200, 450, 'by train', 'by steamer'],
  motor: [300, 550, 'by lorry', 'by troopship'],
  drone: [600, 700, 'by road', 'by sea'],
};

/** How far it is, how long it takes and how it is done. */
export function travel(km: number, wet: number, arms: Arms): string {
  const [land, sea, by, over] = PACE[arms];
  const days = Math.max(1, Math.round((km - wet) / land + wet / sea));
  const long = days === 1 ? 'a day' : days < 60 ? `some ${days} days` : `some ${Math.round(days / 30)} months`;
  const how = wet < km * 0.15 ? by : wet > km * 0.85 ? over : `${by} and ${over}`;
  const far = km < 100 ? Math.max(10, Math.round(km / 5) * 5) : Math.round(km / 10) * 10;
  return `About ${far.toLocaleString('en-US')} km, ${long} ${how}.`;
}

/** Seconds the walk takes to watch: longer for a longer way, but never long. */
export const walkSeconds = (km: number): number => Math.min(13, 6 + km / 300);

/** The view that takes in a whole way clear of the panels, no nearer than `nearest` nor farther than `farthest`. */
export function framing(way: Way, width: number, height: number, inset: Inset, nearest: number, farthest: number): { lon: number; lat: number; scale: number } {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (let i = 0; i < way.length; i += 3) {
    west = Math.min(west, way[i]);
    east = Math.max(east, way[i]);
    south = Math.min(south, way[i + 1]);
    north = Math.max(north, way[i + 1]);
  }
  const lat = (south + north) / 2;
  const narrow = Math.max(0.34, Math.cos((lat * Math.PI) / 180));
  const tall = (height - inset.top - inset.bottom) * 0.65;
  const wide = (width - inset.left - inset.right) * 0.7;
  const scale = Math.min(tall / Math.max(north - south, 1e-3), wide / Math.max((east - west) * narrow, 1e-3), nearest);
  return { lon: wrapLon((west + east) / 2), lat, scale: Math.max(farthest, scale) };
}
