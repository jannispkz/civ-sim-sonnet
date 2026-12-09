/**
 * The maths of the planet. The flat map is bent onto a sphere whose radius shrinks as the curl
 * goes from 0 to 1: at 0 it is the plain map, at 1 the true globe seen from far off (orthographic).
 * Angles on the bent sheet are the map's own angles times the curl, so the middle of the view
 * never moves and every step in between is a piece of a larger sphere.
 *
 * Screen offsets here are in pixels from the middle of the view, x to the right and y up. The
 * shaders do the same sums (`PROJECT` and `GROUND_FRAGMENT`); keep them in step.
 */

const RAD = Math.PI / 180;

/** Below this the sheet is treated as flat: the difference is far under a pixel. */
export const FLAT = 0.002;

/** Where the sunlight comes from, fixed to the viewer: upper left, with the night on the right. */
export const SUN: readonly [number, number, number] = unit(-0.82, 0.32, 0.4);

function unit(x: number, y: number, z: number): [number, number, number] {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

export interface Globe {
  /** 0 for the flat map, 1 for the planet. */
  curl: number;
  /** The place in the middle of the view, in degrees. */
  lon: number;
  lat: number;
  /** Pixels per degree of latitude at the middle of the view. */
  scale: number;
  /** Width of a degree of longitude on the flat sheet, as a share of a degree of latitude. */
  stretch: number;
}

export interface Projected {
  x: number;
  y: number;
  /** How squarely the surface faces the viewer: 1 head on, 0 at the rim, below 0 behind. */
  facing: number;
}

const wrap = (lon: number): number => ((((lon + 180) % 360) + 360) % 360) - 180;

/** Where a place lands on screen. */
export function project(g: Globe, lon: number, lat: number): Projected {
  const dx = wrap(lon - g.lon);
  if (g.curl < FLAT) return { x: dx * g.stretch * g.scale, y: (lat - g.lat) * g.scale, facing: 1 };
  const a = g.curl * dx * g.stretch * RAD;
  const b = g.curl * lat * RAD;
  const c = g.curl * g.lat * RAD;
  const px = Math.cos(b) * Math.sin(a);
  const py = Math.sin(b);
  const pz = Math.cos(b) * Math.cos(a);
  const radius = g.scale / RAD / g.curl;
  return {
    x: px * radius,
    y: (py * Math.cos(c) - pz * Math.sin(c)) * radius,
    facing: py * Math.sin(c) + pz * Math.cos(c),
  };
}

/**
 * The place seen at a point of the screen, or null where there is only space. The side of the
 * sphere towards the viewer is the one that answers.
 */
export function unproject(g: Globe, x: number, y: number): [number, number] | null {
  if (g.curl < FLAT) {
    const lat = g.lat + y / g.scale;
    return Math.abs(lat) > 90 ? null : [wrap(g.lon + x / (g.scale * g.stretch)), lat];
  }
  const radius = g.scale / RAD / g.curl;
  const px = x / radius;
  const py = y / radius;
  const off = px * px + py * py;
  if (off > 1) return null;
  const pz = Math.sqrt(1 - off);
  const c = g.curl * g.lat * RAD;
  const uy = py * Math.cos(c) + pz * Math.sin(c);
  const uz = pz * Math.cos(c) - py * Math.sin(c);
  const lat = Math.asin(Math.max(-1, Math.min(1, uy))) / g.curl / RAD;
  const dx = Math.atan2(px, uz) / g.curl / g.stretch / RAD;
  if (Math.abs(lat) > 90 || Math.abs(dx) > 180) return null;
  return [wrap(g.lon + dx), lat];
}
