import { Biome } from '../shared/earth.ts';
import { toTown } from '../shared/geography.ts';
import { mix, roll } from '../shared/rng.ts';
import { paintProp } from './art.ts';
import { type Brush, poly } from './draw.ts';
import { EXTENT, type Point, riverWidth, type Street, type Waters } from './layout.ts';
import type { Ground, Weather } from './place.ts';
import { blend } from './style.ts';

export function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
export const rgb = (r: number, g: number, b: number) => 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';

/** The colour of open ground by the street's own lights, for a town drawn without the map round it. */
export function groundColour(biome: number, season: string, snow: boolean) {
  if (snow) return [208, 214, 204];
  if (biome === Biome.Desert) return [214, 186, 128];
  if (biome === Biome.Steppe) return [181, 167, 106];
  if (biome === Biome.Savanna) return [186, 164, 92];
  if (biome === Biome.Mediterranean) return [167, 168, 106];
  if (biome === Biome.Tundra) return [146, 150, 124];
  if (biome === Biome.Alpine) return [140, 148, 124];
  if (biome === Biome.Taiga) return season === 'Autumn' ? [134, 130, 90] : [114, 140, 106];
  if (biome === Biome.Jungle) return [98, 140, 84];
  return season === 'Autumn' ? [163, 154, 94] : season === 'Winter' ? [143, 150, 108] : [136, 164, 98];
}
/** Snow lies, and water freezes, by the climate of the place and not by the weather of one day. */
export const snowy = (coldest: number, season: string) => season === 'Winter' && coldest < -4;
export const frozenOver = (coldest: number, season: string) => season === 'Winter' && coldest < -10;
export const WATER = ['#7fb9b4', '#5b9aa6', '#47859b'];
export const ICE = ['#c3d4da', '#cfdfe4', '#bccfd8'];

export function palette(g: Ground, w: Weather) {
  return groundColour(g.biome, w.season, snowy(g.earth.tempCold[g.place.cell], w.season));
}

export interface Patch {
  image: HTMLCanvasElement;
  /** Where its top left corner lies from the town's middle, in art pixels. */
  x: number;
  y: number;
}

function flat(c: Brush, points: Point[], color: string) {
  poly(c, color, ...points.flatMap((p) => [(p.u - p.v) * 16, (p.u + p.v) * 8]));
}

/** The map's own seas, lakes and rivers round a town, in the steps of its grid. */
function realWater(g: Ground, real: Waters) {
  const { spot } = real;
  const shores = new Path2D(), sea = new Path2D(), land = new Path2D(), courses: [number, Path2D][] = [];
  const reach = 0.2;
  for (const ring of [...g.earth.coasts, ...g.earth.lakes]) {
    let west = 180, east = -180, south = 90, north = -90;
    for (let i = 0; i < ring.length; i += 2) {
      west = Math.min(west, ring[i]);
      east = Math.max(east, ring[i]);
      south = Math.min(south, ring[i + 1]);
      north = Math.max(north, ring[i + 1]);
    }
    if (west > spot.lon + reach * 3 || east < spot.lon - reach * 3 || south > spot.lat + reach || north < spot.lat - reach) continue;
    for (let i = 0; i < ring.length; i += 2) {
      const p = toTown(spot, ring[i], ring[i + 1]);
      if (i) shores.lineTo(p.u, p.v);
      else shores.moveTo(p.u, p.v);
    }
    shores.closePath();
  }
  land.addPath(shores);
  // The sea is whatever no coast holds, and the lakes lie within the coasts.
  sea.rect(-150, -150, 300, 300);
  sea.addPath(shores);
  for (const size of new Set(real.rivers.map((r) => r[2]))) {
    const path = new Path2D();
    for (const [a, b, s] of real.rivers) {
      if (s !== size) continue;
      path.moveTo(a.u, a.v);
      path.lineTo(b.u, b.v);
    }
    courses.push([riverWidth(size), path]);
  }
  return { shores, sea, land, courses };
}

/** Draws in steps of the town's grid, `(16, 8)` art pixels each. */
function onGrid(c: CanvasRenderingContext2D, draw: () => void) {
  c.save();
  c.transform(16, 8, -16, 8, 0, 0);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  draw();
  c.restore();
}

function paintReal(c: CanvasRenderingContext2D, g: Ground, real: Waters, sand: string, shades: readonly string[]) {
  const { shores, sea, courses } = realWater(g, real);
  const stroke = (path: Path2D, width: number, color: string) => {
    c.lineWidth = width;
    c.strokeStyle = color;
    c.stroke(path);
  };
  onGrid(c, () => {
    stroke(shores, 2.6, sand);
    for (const [wide, path] of courses) stroke(path, wide + 1.4, sand);
    for (const [wide, path] of courses) stroke(path, wide, shades[0]);
    for (const [wide, path] of courses) stroke(path, wide * .68, shades[1]);
    c.clip(sea, 'evenodd');
    c.fillStyle = shades[2];
    c.fillRect(-150, -150, 300, 300);
    stroke(shores, 10, shades[1]);
    stroke(shores, 3.2, shades[0]);
  });
}

function paintWater(c: CanvasRenderingContext2D, g: Ground, weather: Weather, reach: number) {
  const layout = g.layout;
  if (!layout.water) return;
  const frozen = frozenOver(g.earth.tempCold[g.place.cell], weather.season);
  const sand = frozen ? '#dfe3dc' : layout.stream && !layout.coasts.length ? '#b3a77a' : '#d9c795';
  const shades = frozen ? ICE : WATER;
  const sea = (grow: number, color: string) => {
    for (const coast of layout.coasts) {
      const points: Point[] = [];
      for (let s = -90; s <= 90; s += .5) points.push(layout.shoreline(coast, s, grow));
      for (let s = 90; s >= -90; s -= 6) points.push(layout.shoreline(coast, s, 120));
      flat(c, points, color);
    }
    if (layout.island) {
      const points: Point[] = [];
      for (let a = 0; a <= 6.2833; a += .05) {
        const radius = layout.island + Math.sin(a * 5) * 1.4 + grow;
        points.push({ u: Math.cos(a) * radius, v: Math.sin(a) * radius });
      }
      points.push({ u: 140, v: 0 });
      for (let a = 6.2833; a >= 0; a -= .2) points.push({ u: Math.cos(a) * 140, v: Math.sin(a) * 140 });
      flat(c, points, color);
    }
  };
  const river = (half: number, color: string) => {
    if (!layout.stream) return;
    const points: Point[] = [];
    for (let s = -90; s <= 90; s += .5) points.push(layout.bank(s, half));
    for (let s = 90; s >= -90; s -= .5) points.push(layout.bank(s, -half));
    flat(c, points, color);
  };
  const half = (layout.stream?.width ?? 0) / 2;
  if (layout.real) paintReal(c, g, layout.real, sand, shades);
  else {
    sea(-1.3, sand);
    river(half + .7, sand);
    sea(-.1, shades[0]);
    river(half, shades[0]);
    sea(1.6, shades[1]);
    river(half * .68, shades[1]);
    sea(5, shades[2]);
  }
  for (let i = 0; i < reach * reach; i++) {
    const u = (roll(g.key, i, 13) * 2 - 1) * reach, v = (roll(g.key, i, 14) * 2 - 1) * reach;
    const deep = layout.depth(u, v);
    if (deep < .1) continue;
    c.fillStyle = deep < .5 ? '#e8f2ecaa' : i % 5 === 0 ? '#d9ead27a' : '#b4d8cf66';
    c.fillRect((u - v) * 16, (u + v) * 8, 2 + i % 7, 1);
  }
}

function stroke(c: Brush, g: Ground, runs: Point[][], width: number, color: string) {
  c.strokeStyle = color;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  for (const run of runs) {
    for (const [i, p] of run.entries()) {
      const q = g.project(p.u, p.v);
      if (i) c.lineTo(q.x, q.y);
      else c.moveTo(q.x, q.y);
    }
  }
  c.stroke();
}

/** The parts of the streets that lie within `reach` of the centre. */
function within(streets: Street[], reach: number) {
  const runs: { street: Street; run: Point[] }[] = [];
  for (const street of streets) {
    let run: Point[] = [];
    for (const p of street.points) {
      const angle = Math.atan2(p.v, p.u);
      if (Math.hypot(p.u, p.v) <= reach + Math.sin(angle * 5) * .8) run.push(p);
      else {
        if (run.length > 1) runs.push({ street, run });
        run = [];
      }
    }
    if (run.length > 1) runs.push({ street, run });
  }
  return runs;
}

/**
 * The ground of one town: its land and water and everything people have laid on it, fading into the
 * country round it so that no edge shows.
 */
export function* paintPatch(g: Ground, weather: Weather, base: number[] = palette(g, weather)): Generator<void, Patch> {
  // A circle of the town's grid is drawn as an ellipse, twice as wide as it is high.
  const reach = Math.max(14, g.apron, g.radius + 6);
  const wide = Math.ceil(reach * 22.7) + 8, high = Math.ceil(reach * 11.4) + 8, above = high + (g.layout.step ? 140 : 40);
  const layer = canvas(wide * 2, above + high + 40), c = layer.getContext('2d')!;
  c.translate(wide, above);
  paintLand(c, g, weather, reach, base);
  yield;
  paintLaid(c, g, weather, base);
  c.globalCompositeOperation = 'destination-in';
  c.scale(1, 0.5);
  const edge = reach * 22.6;
  const fade = c.createRadialGradient(0, 0, edge * 0.7, 0, 0, edge);
  fade.addColorStop(0, '#000');
  fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  c.fillStyle = fade;
  c.fillRect(-wide, -above * 2, wide * 2, (above + high + 40) * 2);
  return { image: layer, x: -wide, y: -above };
}

/** Land and water as they were before anyone built. */
function paintLand(c: CanvasRenderingContext2D, g: Ground, weather: Weather, reach: number, [r, gr, b]: number[]) {
  const layout = g.layout;
  c.fillStyle = rgb(r, gr, b);
  c.fillRect(-reach * 23, -reach * 23, reach * 46, reach * 46);
  const far = Math.ceil(reach * 1.1);
  for (let u = -far; u <= far; u++) {
    for (let v = -far; v <= far; v++) {
      if (u * u + v * v > far * far) continue;
      const a = g.project(u, v);
      const key = mix(g.key, u, v);
      const h = Math.sin(u * .15 + Math.cos(v * .12)) * 2.4 + Math.sin(v * .34 + u * .16) * 1.8;
      const slope = (layout.height(u + 1, v + 1) - layout.height(u, v)) * .9;
      const noise = h + (roll(key, 1) - .5) * 1.6 - Math.max(-16, Math.min(16, slope));
      const right = g.project(u + 1, v), bottom = g.project(u + 1, v + 1), left = g.project(u, v + 1);
      poly(c, rgb(r + noise * 2, gr + noise * 1.7, b + noise * 1.4), a.x, a.y - 0.8, right.x + 1, right.y, bottom.x, bottom.y + 1, left.x - 1, left.y);
      if (key % 4 !== 0 && layout.depth(u + .5, v + .5) < 0) {
        const d = g.project(u + roll(key, 2), v + roll(key, 3));
        c.fillStyle = g.biome === Biome.Desert ? '#b9955c55' : '#3f5a2c3c';
        c.fillRect(d.x, d.y, 1 + key % 3, 1);
        c.fillRect(d.x + 1, d.y - 1, 1, 1);
        c.fillStyle = '#efe4a85c';
        c.fillRect(d.x + 3, d.y, 2, 1);
      }
    }
  }
  paintWater(c, g, weather, reach);
}

function paintLaid(c: CanvasRenderingContext2D, g: Ground, weather: Weather, [r, gr, b]: number[]) {
  const layout = g.layout, style = g.style;
  const ground = '#' + [r, gr, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
  const town = g.radius > 0 && !g.camp;
  if (town) {
    // Trodden earth under the built-up streets, following the town's own outline.
    c.fillStyle = blend(ground, g.ruined ? '#8a8268' : g.modern ? '#a9a89c' : style.road, g.ruined ? .3 : g.modern ? .6 : .42);
    c.beginPath();
    for (const plot of layout.plots) {
      if (plot.dist > g.radius) break;
      const p = g.project(plot.u, plot.v);
      c.moveTo(p.x + 40, p.y);
      c.ellipse(p.x, p.y, 40, 20, 0, 0, Math.PI * 2);
    }
    c.fill();
  }
  for (const p of g.props) {
    if (p.kind !== 'field') continue;
    const a = g.project(p.u, p.v);
    c.save();
    c.translate(Math.round(a.x), Math.round(a.y));
    paintProp(c, g, p, weather);
    c.restore();
  }
  if (layout.step) paintTerraces(c, g);
  if (town) {
    const paving = g.modern && g.paved && !g.ruined;
    // Streets nobody mends: grass comes up through them.
    const worn = (color: string) => (g.dark ? blend(ground, color, .5) : color);
    const road = g.ruined ? blend(ground, '#b3a888', .55) : worn(paving ? blend('#7c807c', style.road, .18) : style.road);
    const edge = g.ruined ? blend(ground, '#7c7458', .4) : worn(paving ? '#c6c1ac' : style.edge);
    const narrow = g.paved ? 1 : .75;
    // The roads out of town are only worn tracks.
    stroke(c, g, within(layout.streets.filter((s) => s.major && !s.bridge), EXTENT).map((s) => s.run), 5, blend(ground, style.road, .55));
    const runs = within(layout.streets.filter((s) => !s.bridge), g.reach + 1);
    const major = runs.filter((s) => s.street.major).map((s) => s.run);
    const minor = runs.filter((s) => !s.street.major).map((s) => s.run);
    const wide = (paving ? 19 : 15) * narrow, thin = (paving ? 12 : 9) * narrow;
    stroke(c, g, major, wide + 4, edge);
    stroke(c, g, minor, thin + 3, edge);
    stroke(c, g, major, wide, road);
    stroke(c, g, minor, thin, road);
    if (paving) {
      c.setLineDash([6, 9]);
      stroke(c, g, major, 1.4, '#e9dca4');
      c.setLineDash([]);
    }
    // Bridges carry the streets over the river.
    for (const street of layout.streets) {
      if (!street.bridge || Math.hypot(street.points[0].u, street.points[0].v) > g.radius + 4) continue;
      // Only the span over the water, with a little footing on each bank.
      const span: Point[] = [];
      for (let n = 1; n < street.points.length; n++) {
        const a = street.points[n - 1], b = street.points[n];
        for (let t = 0; t < 1; t += .2) {
          const p = { u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t };
          if (layout.depth(p.u, p.v) > -.7) span.push(p);
        }
      }
      if (span.length < 2) continue;
      const side = g.paved ? blend(style.wall.front, '#8a8478', .5) : '#7a5a38';
      stroke(c, g, [span], 15, '#3a566070');
      c.translate(0, -4);
      stroke(c, g, [span], 14, side);
      stroke(c, g, [span], 8, g.paved ? road : '#a8855a');
      c.translate(0, 4);
    }
    // The square.
    const corners = layout.plaza.map((p) => g.project(p.u, p.v));
    poly(c, g.ruined ? blend(ground, style.plaza, .5) : style.plaza, ...corners.flatMap((p) => [p.x, p.y]));
    c.strokeStyle = edge;
    c.lineWidth = 2;
    c.stroke();
    for (const shrink of [.7, .4]) {
      c.beginPath();
      for (const [i, p] of layout.plaza.entries()) {
        const q = g.project(p.u * shrink, p.v * shrink);
        if (i) c.lineTo(q.x, q.y);
        else c.moveTo(q.x, q.y);
      }
      c.closePath();
      c.strokeStyle = shrink > .5 ? style.accent : edge;
      c.lineWidth = 1.4;
      c.stroke();
    }
    if (g.scorch) paintAsh(c, g);
    if (g.rise) paintFlood(c, g, weather);
    if (g.place.transport.rail && !g.ruined) paintRail(c, g);
    paintGangways(c, g);
  } else if (g.camp && g.radius > 0) {
    for (const tent of g.props.filter((q) => q.kind === 'tent')) {
      const hearth = g.project(.4, .5), end = g.project(tent.u, tent.v);
      c.beginPath();
      c.moveTo(hearth.x, hearth.y);
      c.quadraticCurveTo(end.x * .52 + 5, end.y * .45 + 4, end.x, end.y);
      c.strokeStyle = blend(ground, '#c9b684', .7);
      c.lineWidth = 3;
      c.stroke();
    }
  }
  for (const p of g.props) {
    if (p.kind !== 'yard') continue;
    const a = g.project(p.u, p.v);
    c.save();
    c.translate(Math.round(a.x), Math.round(a.y));
    paintProp(c, g, p, weather);
    c.restore();
  }
}

/** The stone faces that hold one terrace above the next. */
function paintTerraces(c: Brush, g: Ground) {
  const layout = g.layout;
  const stone = blend(g.style.wall.front, '#75695a', .55);
  const reach = Math.max(g.reach, 8) + 2;
  for (let k = -8; k <= 9; k++) {
    const at = (s: number, off: number) => {
      const p = layout.at(s, k * 3.8 + 1.9 + layout.wave(s) + off);
      return { p, q: g.project(p.u, p.v) };
    };
    for (let s = -reach; s < reach; s += .8) {
      const a = at(s, -.45), b = at(s + .8, -.45), up = at(s + .8, .05), left = at(s, .05);
      if (Math.hypot(a.p.u, a.p.v) > reach) continue;
      if ([a, b, up, left].some(({ p }) => layout.depth(p.u, p.v) > -1 || !layout.uphill(p.u, p.v))) continue;
      if (Math.abs(left.q.y - a.q.y) < 3) continue;
      poly(c, stone, a.q.x, a.q.y, b.q.x + .6, b.q.y, up.q.x + .6, up.q.y, left.q.x, left.q.y);
      c.strokeStyle = blend(stone, '#fff2cf', .5);
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(left.q.x, left.q.y);
      c.lineTo(up.q.x, up.q.y);
      c.stroke();
    }
  }
}

function paintRail(c: Brush, g: Ground) {
  const runs: { wet: boolean; at: number[] }[] = [];
  for (let t = -EXTENT; t <= EXTENT; t += .5) {
    const p = g.rail(t), wet = g.depth(p.u, p.v) > -.5;
    const last = runs[runs.length - 1];
    if (last?.wet === wet) last.at.push(t);
    else {
      last?.at.push(t);
      runs.push({ wet, at: [t] });
    }
  }
  // Dry stretches first, so that the viaducts over water sit on top of their ends.
  for (const run of runs.sort((a, b) => Number(a.wet) - Number(b.wet))) {
    const points = run.at.map((t) => g.rail(t));
    if (run.wet) {
      stroke(c, g, [points], 20, '#2c46506e');
      c.translate(0, -4);
      stroke(c, g, [points], 19, '#6c6a66');
    }
    stroke(c, g, [points], 15, '#9b9380');
    c.setLineDash([3, 6]);
    stroke(c, g, [points], 14, '#6f6350');
    c.setLineDash([]);
    stroke(c, g, [run.at.map((t) => g.layout.at(t, 4.38))], 1.5, '#51585a');
    stroke(c, g, [run.at.map((t) => g.layout.at(t, 4.82))], 1.5, '#d8d2bc');
    if (run.wet) c.translate(0, 4);
  }
}

/** The black ground of a bombed town: darkest in the middle, with drifts further out. */
function paintAsh(c: Brush, g: Ground) {
  const middle = g.project(0, 0);
  const wide = Math.max(160, g.project(g.radius, -g.radius).x - middle.x);
  c.save();
  c.translate(middle.x, middle.y);
  c.scale(1, 0.5);
  const shade = c.createRadialGradient(0, 0, 0, 0, 0, wide);
  shade.addColorStop(0, `rgba(28, 22, 19, ${0.72 * g.scorch})`);
  shade.addColorStop(0.45, `rgba(40, 33, 28, ${0.5 * g.scorch})`);
  shade.addColorStop(1, 'rgba(40, 33, 28, 0)');
  c.fillStyle = shade;
  c.fillRect(-wide, -wide, wide * 2, wide * 2);
  c.restore();
}

/** The sea where it has no business: clear enough to show the streets it took. */
function paintFlood(c: CanvasRenderingContext2D, g: Ground, weather: Weather) {
  const layout = g.layout;
  const frozen = weather.temperature < -6 && weather.season === 'Winter';
  const water = frozen ? '#c3d4dacc' : '#4f93a5c4';
  const foam = '#e3f1eed0';
  if (layout.real) {
    const { shores, land, courses } = realWater(g, layout.real);
    const sea = layout.coasts.length > 0;
    return onGrid(c, () => {
      c.clip(land, 'evenodd');
      c.strokeStyle = water;
      if (sea) {
        c.lineWidth = g.rise * 2;
        c.stroke(shores);
      } else {
        for (const [wide, path] of courses) {
          c.lineWidth = wide + g.rise * .8;
          c.stroke(path);
        }
      }
    });
  }
  const edge = (points: Point[]) => {
    c.beginPath();
    for (const [i, p] of points.entries()) {
      if (i) c.lineTo((p.u - p.v) * 16, (p.u + p.v) * 8);
      else c.moveTo((p.u - p.v) * 16, (p.u + p.v) * 8);
    }
    c.strokeStyle = foam;
    c.lineWidth = 2.5;
    c.stroke();
  };
  for (const coast of layout.coasts) {
    const shore: Point[] = [], points: Point[] = [];
    for (let s = -90; s <= 90; s += .5) shore.push(layout.shoreline(coast, s, -g.rise));
    for (let s = -90; s <= 90; s += .5) points.push(layout.shoreline(coast, s, .4));
    flat(c, [...shore, ...points.reverse()], water);
    edge(shore);
  }
  if (layout.island) {
    const ring = (grow: number) => {
      const points: Point[] = [];
      for (let a = 0; a <= 6.2833; a += .05) {
        const r = layout.island + Math.sin(a * 5) * 1.4 + grow;
        points.push({ u: Math.cos(a) * r, v: Math.sin(a) * r });
      }
      return points;
    };
    flat(c, [...ring(-g.rise), ...ring(.4).reverse()], water);
    edge(ring(-g.rise));
  }
  if (!layout.coasts.length && !layout.island && layout.stream) {
    for (const side of [-1, 1]) {
      const near: Point[] = [], far: Point[] = [];
      for (let s = -90; s <= 90; s += .5) {
        near.push(layout.bank(s, side * (layout.stream.width / 2 - .1)));
        far.push(layout.bank(s, side * (layout.stream.width / 2 + g.rise * .4)));
      }
      flat(c, [...far, ...near.reverse()], water);
      edge(far);
    }
  }
}

/** Boardwalks out to the districts that float. */
function paintGangways(c: Brush, g: Ground) {
  const coast = g.layout.coasts[0];
  for (const p of g.props) {
    if (p.kind !== 'platform') continue;
    const back = coast ? { u: -coast.nu, v: -coast.nv } : { u: -p.u / Math.hypot(p.u, p.v), v: -p.v / Math.hypot(p.u, p.v) };
    let t = 1;
    while (t < 18 && g.depth(p.u + back.u * t, p.v + back.v * t) > -.4) t += .5;
    const span = [p, { u: p.u + back.u * t, v: p.v + back.v * t }];
    stroke(c, g, [span], 7, '#33505a70');
    stroke(c, g, [span], 4, '#d8d4c4');
  }
}
