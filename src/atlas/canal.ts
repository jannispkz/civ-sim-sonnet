/**
 * The two great ship canals, as the map draws them and fleets pass them. History digs them where
 * trade pays for the work. In a world saved before it did, the map still judges by the works to be seen.
 */
import type { Route, WorldSnapshot } from '../shared/world.ts';
import { wrapLon } from './camera.ts';

export type CanalId = 'suez' | 'panama';

export interface Canal {
  id: CanalId;
  name: string;
  /** Longitude, latitude pairs from open water to open water. */
  line: readonly number[];
  /** The lands a voyage might be carried across instead: west, south, east, north. */
  neck: readonly [number, number, number, number];
}

export const CANALS: readonly Canal[] = [
  {
    id: 'suez',
    name: 'Suez Canal',
    line: [32.36, 31.4, 32.31, 31.26, 32.31, 30.84, 32.28, 30.6, 32.37, 30.36, 32.52, 30.16, 32.56, 29.95, 32.58, 29.74, 32.62, 29.62],
    neck: [20, 12, 62, 38],
  },
  {
    id: 'panama',
    name: 'Panama Canal',
    line: [-79.9, 9.58, -79.92, 9.37, -79.91, 9.26, -79.8, 9.19, -79.67, 9.12, -79.62, 9.04, -79.55, 8.95, -79.4, 8.86],
    neck: [-115, 1, -73, 26],
  },
];

const key = (lon: number, lat: number): string => `${wrapLon(lon).toFixed(2)},${lat.toFixed(2)}`;
const CUT = new Set(CANALS.flatMap((canal) => Array.from({ length: canal.line.length / 2 }, (_, i) => key(canal.line[i * 2], canal.line[i * 2 + 1]))));

/**
 * Whether a point is one a canal is cut through. A way that passes one keeps these exactly: a ship
 * cutting a corner there would be sailing over land.
 */
export const onCanal = (lon: number, lat: number): boolean => CUT.has(key(lon, lat));

/** Where a railway shows that people can dig at Suez: Egypt, Sinai and the Levant. */
const SUEZ_WORKS = [27, 27, 37, 34] as const;

/**
 * The canals dug by now, as the world's ways of travel tell it. Suez wants a railway to its isthmus,
 * as the first was dug in the railway age. Panama's was dug a lifetime later through fever country,
 * so it wants a world that flies. A world that flies has dug Suez too, wherever its rails run.
 */
export function openCanals(routes: readonly Route[]): CanalId[] {
  const flies = routes.some((r) => r.kind === 'air');
  if (flies) return ['suez', 'panama'];
  const [west, south, east, north] = SUEZ_WORKS;
  const rails = routes.some((r) => {
    if (r.kind !== 'rail') return false;
    for (let i = 0; i < r.points.length; i += 2) {
      if (r.points[i] >= west && r.points[i] <= east && r.points[i + 1] >= south && r.points[i + 1] <= north) return true;
    }
    return false;
  });
  return rails ? ['suez'] : [];
}

/** The canals ships can pass: those history has dug, or, where it kept no count, as the ways of travel tell it. */
export function canalsOf(world: Pick<WorldSnapshot, 'routes' | 'trade'>): CanalId[] {
  return world.trade ? CANALS.map((canal) => canal.id).filter((id) => world.trade!.canals.includes(id)) : openCanals(world.routes);
}

/** The open canals as line segments, eight floats each, as the map draws rivers. */
export function canalSegments(open: readonly CanalId[]): Float32Array {
  const out: number[] = [];
  for (const canal of CANALS) {
    if (!open.includes(canal.id)) continue;
    const p = canal.line;
    let along = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      out.push(p[i], p[i + 1], p[i + 2], p[i + 3], along, 1, 0, 0);
      along += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    }
  }
  return Float32Array.from(out);
}
