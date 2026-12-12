import { mix, roll } from '../shared/rng.ts';
import { paintFigure, paintProp, room, type Wear } from './art.ts';
import type { Walker } from './day.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import type { Point } from './layout.ts';
import { eraOf } from './family.ts';
import { type Night, TownLights } from './lights.ts';
import { ageAt, type Life } from './lives.ts';
import { Movers, plume } from './movingArt.ts';
import { GRAVEYARD, type Ground, type Prop, type Weather } from './place.ts';
import { canvas, frozenOver, palette, type Patch, paintPatch, snowy } from './terrain.ts';

export interface Slice {
  image: HTMLCanvasElement;
  x: number;
  y: number;
}
interface Group {
  props: Prop[];
  /** Those of them painted into the slice: not what is still going up. */
  shown: Prop[];
  signature: string;
  slice: Slice | null;
}
/** A building going up or coming down in front of the viewer. */
interface Motion {
  id: string;
  prop: Prop;
  up: boolean;
  start: number;
  bucket: number;
  sprite: Slice;
}
const LOW = -95, HIGH = 95, SIZE = HIGH - LOW + 1;
/** The row of a town a thing is drawn in, from the sum of its street coordinates. */
export const bucket = (depth: number) => Math.max(0, Math.min(SIZE - 1, Math.floor(depth) - LOW));
const flatKinds = new Set(['yard', 'field']);
const still = new Set(['tree', 'rock', 'grave', 'yard', 'field', 'lamp', 'cart', 'laundry', 'garden', 'boat', 'ship', 'steamer', 'container']);
const LASTING = 1.1;

/** Room a drawing needs either side of its spot and above it. */
function wearOf(ground: Ground, w: Walker): Wear | undefined {
  if (!w.dress && !w.frail) return undefined;
  const era = eraOf(ground.place), formal = era === 'industrial' || era === 'modern';
  const stoop = w.frail;
  if (w.dress === 'mourning') {
    // White is the colour of mourning in some lands, and undyed cloth or ash before there was black dye.
    const coat = era === 'future' ? '#46586f' : ground.style.way === 'east' && !formal ? '#eceade' : formal ? '#2b2a30' : '#5f564c';
    return { coat, stoop };
  }
  if (w.dress === 'bride') return formal || era === 'future' ? { coat: '#f6f1e4', veil: true, stoop } : { coat: '#b3362e', flowers: true, stoop };
  // A holiday coat, in the brightest cloth the house has.
  if (w.dress === 'festive') return { coat: [ground.style.accent, '#c9483c', ground.style.second, '#e8b840', '#3f8f8a', '#8a4a9a'][w.p.key % 6], flowers: w.p.female, stoop };
  if (w.dress === 'groom') return formal ? { coat: '#2f333c', flowers: true, stoop } : { coat: '#23707a', flowers: true, stoop };
  return w.dress === 'guest' ? { flowers: w.p.female, stoop } : { stoop };
}

function margin(p: Prop): [number, number] {
  if (p.label === 'ground') return [GRAVEYARD * 32 + 4, 8];
  switch (p.kind) {
    case 'arcology':
      return [100, 260];
    case 'pad':
      return [75, p.label === 'elevator' ? 780 : 120];
    case 'landmark':
      return [95, 175];
    case 'temple':
    case 'palace':
      return [75, 165];
    case 'platform':
      return [75, 90];
    case 'scrubber':
    case 'farmtower':
      return [60, 170];
    case 'tower':
      return [55, 150];
    default:
      return [55, 112];
  }
}
/** Tells whether a thing standing in a town is the same one as before. */
export const idOf = (p: Prop) => p.kind + (p.broken ? '!' : '') + (p.drowned ? '~' : '') + Math.round(p.u * 20) + ',' + Math.round(p.v * 20);

function bake(ground: Ground, weather: Weather, group: Prop[], swap?: { prop: Prop; walker: Walker; home: boolean }): Slice | null {
  if (!group.length) return null;
  const spots = group.map((p) => ground.project(p.u, p.v));
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity;
  for (const [i, p] of group.entries()) {
    const [side, up] = margin(p), q = spots[i];
    x = Math.min(x, q.x - side);
    r = Math.max(r, q.x + side);
    y = Math.min(y, q.y - up);
    b = Math.max(b, q.y + (p.kind === 'platform' || p.kind === 'landmark' || p.kind === 'arcology' || p.kind === 'pad' ? 60 : p.label === 'ground' ? GRAVEYARD * 32 + 4 : 36));
  }
  x = Math.floor(x);
  y = Math.floor(y);
  const image = canvas(Math.ceil(r) - x, Math.ceil(b) - y), c = image.getContext('2d')!;
  group.forEach((p, i) => {
    c.save();
    c.translate(Math.round(spots[i].x) - x, Math.round(spots[i].y) - y);
    if (swap && p === swap.prop) room(c, ground, swap.home, swap.walker.work);
    else paintProp(c, ground, p, weather);
    c.restore();
  });
  return { image, x, y };
}

const dwellings = new Set(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'office']);
const sampled = new WeakMap<Ground, { season: string; houses: Slice[] }>();

/** A handful of a town's own houses, each placed relative to the spot it stands on. */
export function houses(ground: Ground, weather: Weather): Slice[] {
  let kept = sampled.get(ground);
  if (kept?.season !== weather.season) {
    const homes = ground.props.filter((p) => dwellings.has(p.kind) && !p.broken && !p.drowned && !p.charred);
    const step = Math.max(1, homes.length / 24);
    const found: Slice[] = [];
    for (let i = 0; i < homes.length; i += step) {
      const prop = homes[Math.floor(i)];
      const slice = bake(ground, weather, [prop]);
      const spot = ground.project(prop.u, prop.v);
      if (slice) found.push({ image: slice.image, x: slice.x - Math.round(spot.x), y: slice.y - Math.round(spot.y) });
    }
    sampled.set(ground, (kept = { season: weather.season, houses: found }));
  }
  return kept.houses;
}

/** One thing by itself, painted where it stands. */
export const lone = (ground: Ground, weather: Weather, prop: Prop) => bake(ground, weather, [prop]);

/** Something that has come over a town for a while, such as fire or water, drawn along with it. */
export interface Veil {
  /** How much of the ordinary traffic, herds and smoke is to be seen, 0 to 1. */
  stir(): number;
  /** Who is to be seen in place of the people of the town, or the same ones. */
  crowd(walkers: Walker[]): Walker[];
  /** Over the ground, under everything that stands. */
  under(c: Brush): void;
  /** With what stands in one row. */
  row(c: Brush, bucket: number): void;
  /** Over the roofs. */
  over(c: Brush): void;
  /** Whether a beast of the town's is still there to be seen. */
  beast?(key: number): boolean;
  /** Whether no light is to be seen in a building: it is shut up, or on fire. */
  dark?(p: Prop): boolean;
}

/** What of a town can be seen, in its own art pixels from its middle. */
export interface Seen {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Screen pixels for one art pixel. */
  z: number;
}

/**
 * The pictures of one town. It has no camera of its own: it is drawn wherever the map puts it, at
 * whatever size, with the town's middle at the origin.
 */
/** The followed one among soldiers: ringed where they stand or lie, with the same pointer as in the streets. */
export function markSoldier(c: Brush, { x, y, down }: { x: number; y: number; down: boolean }, z: number): void {
  const px = Math.round(x), py = Math.round(y);
  // From where a whole battle fits on screen a soldier is tiny, so the mark does not shrink with them.
  const k = Math.max(1, 2.2 / z);
  for (const [colour, width] of [['#413e34', 2.6], ['#fcdf8b', 1.3]] as const) {
    c.strokeStyle = colour;
    c.lineWidth = width * k;
    c.beginPath();
    c.ellipse(px, py + 1, (down ? 8 : 6.2) * k, (down ? 3.2 : 2.4) * k, 0, 0, Math.PI * 2);
    c.stroke();
  }
  const top = py - (down ? 8 : 15) - 5 * k;
  poly(c, '#413e34', px - 4.5 * k, top - k, px + 4.5 * k, top - k, px, top + 5 * k);
  poly(c, '#f3d37d', px - 3 * k, top, px + 3 * k, top, px, top + 3.4 * k);
}

export class TownArt {
  inView = 0;
  drawn = 0;
  ready = false;
  private patch!: Patch;
  private terrainKey = '';
  private paintKey = '';
  private groups = new Map<number, Group>();
  private motions: Motion[] = [];
  private atlas!: HTMLCanvasElement;
  private costumes = new WeakMap<Walker, { look: string; poses: Uint16Array }>();
  private slots = new Map<string, number>();
  private dress = '';
  /** Figures still to be painted before the next frame: a crowd seen for the first time dresses over a few. */
  private tailor = 0;
  private heads = new Int32Array(SIZE);
  private next = new Int32Array(64);
  private lamps!: TownLights;
  /** The carts, boats, herds and smoke. */
  readonly movers = new Movers();
  /** Nothing rides a line that was never built. */
  private guideway = false;
  private pads: { x: number; y: number; elevator: boolean }[] = [];
  private streets: { points: Point[]; at: number[] }[] = [];
  private cut: { id: string; bucket: number; layer: Slice | null } | null = null;
  private parlour: (Slice & { id: string }) | null = null;
  /** Pieces of wall an army has broken down, shown so until the story of it is told again. */
  private fallen: readonly Prop[] = [];
  private time = 0;

  /** `base` is the colour of the open ground round the town, where there is a map round it. */
  constructor(readonly ground: Ground, private weather: Weather, private readonly base: number[] = palette(ground, weather)) {}

  /** The season on show differs from the one this was painted in. */
  stale(weather: Weather) {
    const cold = this.ground.earth.tempCold[this.ground.place.cell];
    return weather.season !== this.weather.season || snowy(cold, weather.season) !== snowy(cold, this.weather.season) || frozenOver(cold, weather.season) !== frozenOver(cold, this.weather.season);
  }

  /**
   * Paints the town a little at a time, so that nothing stalls: it yields between pieces. What has
   * not changed since `before` is taken over from it, and buildings that have come or gone since are
   * raised or pulled down in front of the viewer, unless that is to be `quiet`: something else is
   * showing how they went.
   */
  *build(before?: TownArt, quiet = false): Generator<void, void> {
    const ground = this.ground, weather = this.weather;
    const style = ground.style;
    const look = style.look;
    let flats = 0;
    for (const p of ground.props) if (flatKinds.has(p.kind)) flats++;
    this.terrainKey = [ground.layout.key, this.base.map(Math.round), look, ground.radius, ground.reach, ground.apron, ground.paved, ground.modern, ground.ruined, ground.scorch, ground.dark, ground.camp, ground.place.transport.rail, flats, weather.season, ground.rise, ground.props.filter((p) => p.kind === 'platform').length].join();
    if (before?.terrainKey === this.terrainKey) this.patch = before.patch;
    else {
      this.patch = yield* paintPatch(ground, weather, this.base);
      yield;
    }
    const cold = ground.earth.tempCold[ground.place.cell];
    this.paintKey = [ground.layout.key, look, snowy(cold, weather.season), weather.season, ground.modern, ground.industrial && !ground.modern, ground.place.faith?.id, ground.place.keeps.join(), ground.radius > 5].join();
    const fresh = this.paintKey !== before?.paintKey;
    const dress = this.dress = [look, ground.modern, ground.future.has('neural-links')].join();
    if (before?.dress === dress) {
      this.atlas = before.atlas;
      this.slots = before.slots;
    } else this.atlas = canvas(1024, 2304);
    this.time = before?.time ?? 0;

    if (before && before.ground !== ground && !quiet) {
      const old = new Map<string, Prop>();
      for (const p of before.ground.props) if (!still.has(p.kind)) old.set(idOf(p), p);
      const changes: { prop: Prop; up: boolean }[] = [];
      for (const p of ground.props) {
        if (still.has(p.kind)) continue;
        // What the sea has taken sinks away; it does not rise out of it again.
        if (!old.delete(idOf(p)) && !p.drowned) changes.push({ prop: p, up: true });
      }
      for (const p of old.values()) changes.push({ prop: p, up: false });
      // The newest changes matter most; a great upheaval need not all be acted out.
      this.motions = before.motions.slice(-60);
      const every = Math.max(1, Math.ceil(changes.length / 110));
      for (let i = 0; i < changes.length; i += every) {
        const { prop, up } = changes[i];
        const sprite = bake(up ? ground : before.ground, weather, [prop]);
        if (!sprite) continue;
        this.motions.push({ id: idOf(prop), prop, up, start: this.time + roll(prop.key, 5) * 0.35, bucket: bucket(prop.u + prop.v), sprite });
        if (i % 12 === 0) yield;
      }
    }
    const rising = new Set(this.motions.filter((m) => m.up).map((m) => m.id));

    const next = new Map<number, Prop[]>();
    for (const p of ground.props) {
      if (flatKinds.has(p.kind)) continue;
      const b = bucket(p.u + p.v);
      const list = next.get(b);
      if (list) list.push(p);
      else next.set(b, [p]);
    }
    let baked = 0;
    for (const [b, props] of next) {
      props.sort((a, z) => a.u + a.v - z.u - z.v);
      const shown = rising.size ? props.filter((p) => !rising.has(idOf(p))) : props;
      const signature = shown.map(idOf).join(';');
      const kept = before?.groups.get(b);
      if (!fresh && kept?.signature === signature) this.groups.set(b, { props, shown, signature, slice: kept.slice });
      else {
        this.groups.set(b, { props, shown, signature, slice: bake(ground, weather, shown) });
        baked += shown.length;
        if (baked >= 8) {
          baked = 0;
          yield;
        }
      }
    }

    yield;
    const pos = (p: Prop) => ground.project(p.u, p.v);
    this.lamps = new TownLights(ground, bucket);
    this.guideway = ground.props.some((p) => p.kind === 'maglev');
    this.pads = ground.props.filter((p) => p.kind === 'pad').map((p) => ({ ...pos(p), elevator: p.label === 'elevator' }));
    // Cars keep to unbroken stretches of dry street.
    const stretches = ground.layout.streets.filter((s) => s.major && !s.bridge).flatMap((s) => {
      const runs: Point[][] = [[]];
      for (const p of s.points) {
        if (Math.hypot(p.u, p.v) < ground.radius && ground.depth(p.u, p.v) < -0.4) runs[runs.length - 1].push(p);
        else if (runs[runs.length - 1].length) runs.push([]);
      }
      return runs;
    });
    this.streets = stretches.map((points) => {
      const at = [0];
      for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.hypot(points[i].u - points[i - 1].u, points[i].v - points[i - 1].v));
      return { points, at };
    }).filter((s) => s.points.length > 6);
    this.ready = true;
  }

  burial(p: Life) {
    const site = this.ground.site('burial', p.key);
    return this.ground.project(site.u - .28, site.v - .27);
  }
  /** Whoever is nearest a point of the town, given in art pixels. */
  pick(walkers: Walker[], x: number, y: number, z: number) {
    let dist = Math.max(7, 15 / z) ** 2, chosen: Walker | undefined;
    for (const w of walkers) {
      if (w.indoors || w.gone) continue;
      const d = (x - w.x) ** 2 + (y - w.y + 5) ** 2;
      if (d < dist) {
        dist = d;
        chosen = w;
      }
    }
    return chosen;
  }
  private drawFigure(c: Brush, w: Walker, minute: number, selected: boolean, now = selected) {
    const { kind, abed } = w.plan[w.index];
    const mode = abed || kind === 'sleep' ? 'sleep' : kind === 'travel' ? 'walk' : kind === 'work' ? 'work' : 'rest';
    const frame = mode === 'walk' || mode === 'work' ? Math.floor(minute * (mode === 'walk' ? 3 : .65) + w.phase) % 2 : 0;
    const pose = mode === 'walk' ? frame : mode === 'work' ? 2 + frame : mode === 'rest' ? 4 : 5;
    const look = (w.dress ?? '') + (w.frail ? '.frail' : '');
    let costume = this.costumes.get(w);
    if (costume?.look !== look) this.costumes.set(w, costume = { look, poses: new Uint16Array(6) });
    const poses = costume.poses;
    let slot = poses[pose];
    if (!slot) {
      // Those dressed for the day differ only in face and hair, which keeps the wardrobe small.
      const variant = w.p.key % (w.dress ? 6 : 36), child = ageAt(w.p, this.ground.place.year) < 13;
      const tool = kind === 'work' || kind === 'travel' ? w.work.tool : 'none';
      const id = [variant, pose, child, w.p.female, tool, look].join('.');
      slot = this.slots.get(id) ?? 0;
      if (!slot) {
        if (!now && this.tailor-- <= 0) return;
        slot = this.slots.size + 1;
        this.slots.set(id, slot);
        const brush = this.atlas.getContext('2d')!;
        brush.setTransform(1, 0, 0, 1, (slot % 64) * 16 + 6, (slot >> 6) * 18 + 15);
        paintFigure(brush, variant, tool, mode, frame, child, w.p.female, this.ground.modern, this.ground.style, wearOf(this.ground, w));
        if (this.ground.future.has('neural-links') && variant % 2 === 0 && mode !== 'sleep') rect(brush, '#7ff6ff', 0, child ? -12 : -15, 2, 1);
      }
      poses[pose] = slot;
    }
    const width = selected ? 16 : 12, height = selected ? 18 : 14;
    // Everyone is painted facing right, and turned about the middle of their body to face left.
    const flip = w.left && mode !== 'sleep';
    let x = Math.round(w.x) - Math.round(width * .375);
    if (flip) {
      c.scale(-1, 1);
      x -= 2 * Math.round(w.x) + (selected ? 1 : 0);
    }
    c.drawImage(this.atlas, (slot % 64) * 16, (slot >> 6) * 18, 16, 18, x, Math.round(w.y) - height + 3, width, height);
    if (flip) c.scale(-1, 1);
  }
  private robot(c: Brush, w: Walker) {
    const x = Math.round(w.x), y = Math.round(w.y);
    rect(c, '#46525c', x - 2, y - 2, 5, 2);
    rect(c, '#dfe6e8', x - 2, y - 8, 5, 6);
    rect(c, '#9fabb2', x + 1, y - 8, 2, 6);
    rect(c, '#e8eef0', x - 1, y - 12, 4, 3);
    rect(c, '#46e6f0', x, y - 11, 2, 1);
  }

  /** A car or carriage, lying along the way it is going. */
  private vehicle(c: Brush, at: Point, toward: Point, long: number, body: string, high = 4, lift = 0) {
    const du = toward.u - at.u, dv = toward.v - at.v, size = Math.hypot(du, dv) || 1;
    const half = long / 2;
    const a = this.ground.project(at.u - du / size * half, at.v - dv / size * half);
    const b = this.ground.project(at.u + du / size * half, at.v + dv / size * half);
    const wide = 4;
    if (!lift) line(c, '#3a3c3050', wide + 3, a.x + 2, a.y + 2, b.x + 2, b.y + 2);
    line(c, '#3c4246', wide + 1, a.x, a.y - lift, b.x, b.y - lift);
    poly(c, body, a.x, a.y - lift - 1, b.x, b.y - lift - 1, b.x, b.y - lift - high - 1, a.x, a.y - lift - high - 1);
    line(c, '#e8e2cc', wide - 1, a.x, a.y - lift - high - 2, b.x, b.y - lift - high - 2);
    for (let f = 0.2; f < 0.9; f += 0.22) rect(c, '#3d5a66', a.x + (b.x - a.x) * f - 1, a.y + (b.y - a.y) * f - lift - high, 2, 2);
  }

  private traffic(c: Brush, minute: number) {
    const g = this.ground;
    if (g.ruined || g.radius <= 0) return;
    if (g.track) {
      const [first, end] = g.track;
      const rail = (t: number) => g.rail(t);
      for (const sign of [-1, 1]) {
        for (let n = 0; n < 3; n++) {
          const t = (((minute * sign / 1.5 + 16 * n) % 48) + 48) % 48 - 16;
          // A train is only on show where it has rails under it from end to end.
          if (t > 20 || Math.min(t, t - 1.05 * sign) < first || Math.max(t, t - 1.05 * sign) + 1 > end) continue;
          for (let k = 0; k < 2; k++) this.vehicle(c, rail(t - k * 1.05 * sign), rail(t - k * 1.05 * sign + 1), 0.95, g.modern ? g.style.accent : '#69786f', 6);
          if (!g.modern && g.place.has.electricity < 0.5) {
            const head = rail(t), tail = rail(t - sign);
            plume(c, g.project(head.u, head.v), g.project(tail.u, tail.v), this.time);
          }
        }
      }
    }
    if (g.place.has.car > 0 && g.place.transport.road && this.streets.length) {
      const count = Math.ceil(g.place.has.car * 34);
      for (let i = 0; i < count; i++) {
        const street = this.streets[i % this.streets.length];
        const total = street.at[street.at.length - 1];
        let s = (minute * .16 + i * 7.3) % (total * 2);
        const back = s > total;
        if (back) s = total * 2 - s;
        let n = 1;
        while (n < street.at.length - 1 && street.at[n] < s) n++;
        const a = street.points[n - 1], b = street.points[n], f = (s - street.at[n - 1]) / (street.at[n] - street.at[n - 1] || 1);
        const at = { u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f };
        const paint = g.future.has('robotics') ? ['#e9eef0', '#9fc9d2', '#e9eef0', '#c7d0d4'] : ['#b9573f', '#47809a', '#d8b860', '#5d8a5a', '#e6e2d2'];
        this.vehicle(c, at, { u: at.u + (b.u - a.u), v: at.v + (b.v - a.v) }, i % 9 === 0 ? 1.25 : 0.62, paint[i % paint.length], i % 9 === 0 ? 6 : 3);
      }
    }
  }

  /** Whatever moves above the rooftops. */
  private skies(c: Brush) {
    const g = this.ground, t = this.time;
    if (this.guideway) {
      for (const sign of [-1, 1]) {
        const head = ((t * 7 * sign + (sign > 0 ? 0 : 31)) % 90 + 90) % 90 - 45;
        for (let k = 3; k >= 0; k--) {
          const s = head - k * 1.25 * sign;
          if (Math.abs(s) > 30) continue;
          this.vehicle(c, g.maglev(s), g.maglev(s + 0.6), 1.15, k === 0 ? g.style.accent : '#f2f5f4', 5, 48);
        }
      }
    }
    if (!g.ruined && g.radius > 0 && (g.future.has('robotics') || g.place.techniques.includes('ai'))) {
      const count = g.future.has('robotics') ? 26 : 6;
      for (let i = 0; i < count; i++) {
        const h = mix(g.key, i, 5), speed = 0.11 + (h % 7) * 0.025, reach = Math.max(6, g.radius * (0.3 + (h % 11) / 16));
        const x = Math.sin(t * speed + h) * reach * 20, y = Math.cos(t * speed * 1.3 + (h >>> 8)) * reach * 9;
        const high = 52 + (h % 40) + Math.sin(t * 3 + i) * 2;
        oval(c, '#2c343c40', x, y, 3, 1.5);
        rect(c, '#37424c', x - 3, y - high, 7, 2);
        rect(c, i % 2 ? '#dfe8ea' : '#ffb347', x - 1, y - high + 1, 3, 2);
        rect(c, '#8a99a4', x - 5, y - high - 1, 3, 1);
        rect(c, '#8a99a4', x + 3, y - high - 1, 3, 1);
      }
    }
    for (const [i, pad] of this.pads.entries()) {
      const cycle = (t + i * 7) % 16;
      const flying = cycle > 6;
      const up = flying ? (cycle - 6) ** 2.5 * 7 : 0;
      const x = pad.x, y = pad.y - 4 - up;
      if (flying) {
        for (let n = 0; n < 12; n++) {
          const f = ((n / 12 + t * 0.9) % 1);
          oval(c, 'rgba(236,232,220,' + (0.6 - f * 0.5) + ')', x + Math.sin(n * 7) * f * 22, Math.min(pad.y, y + 6 + f * Math.min(up, 90)), 3 + f * 9, 3 + f * 6);
        }
        poly(c, '#ffb23a', x - 4, y, x + 4, y, x, y + 14 + Math.sin(t * 40) * 4);
        poly(c, '#fff0a8', x - 2, y, x + 2, y, x, y + 7);
      }
      if (y < -1500) continue;
      rect(c, '#eef0ec', x - 5, y - 40, 10, 40);
      rect(c, '#b9c0c4', x + 1, y - 40, 4, 40);
      poly(c, '#c9503f', x - 5, y - 40, x, y - 55, x + 5, y - 40);
      poly(c, '#c9503f', x - 5, y - 10, x - 11, y + 2, x - 5, y);
      poly(c, '#c9503f', x + 5, y - 10, x + 11, y + 2, x + 5, y);
      oval(c, '#47809a', x - 1, y - 30, 2.4, 2.4);
      if (pad.elevator) {
        const climb = (t * 34) % 640;
        rect(c, '#f6d36a', pad.x + 18 - 5, pad.y - 14 - climb, 10, 8);
      }
    }
    if (g.future.has('climate-engineering')) {
      for (let i = 0; i < 5; i++) {
        const x = ((t * 9 + i * 310) % 1500) - 750, y = -260 + (i % 3) * 60 + x * 0.12;
        poly(c, '#dff4ff70', x - 16, y, x, y - 7, x + 16, y, x, y + 7);
        line(c, '#ffffffb0', 1, x - 16, y, x + 16, y);
      }
    }
    if (g.place.transport.airport && g.place.techniques.includes('flight')) {
      const x = ((t * 40) % 1000) - 500, y = x * .22 - 150;
      poly(c, '#e6e3cc', x - 11, y + 3, x - 1, y - 1, x - 5, y - 7, x - 2, y - 8, x + 4, y - 2, x + 10, y - 4, x + 12, y - 3, x + 4, y + 1, x + 1, y + 7, x - 2, y + 7, x, y + 1);
    }
  }

  private move(c: Brush, m: Motion): boolean {
    const f = Math.max(0, Math.min(1, (this.time - m.start) / LASTING));
    const shown = m.up ? f : 1 - f;
    const at = this.ground.project(m.prop.u, m.prop.v);
    const { image, x, y } = m.sprite;
    // The building comes up out of its own footprint, or sinks back into it.
    const base = Math.round(at.y) - y;
    const height = Math.round(base * shown);
    const below = image.height - base;
    if (shown > 0.02) c.drawImage(image, 0, 0, image.width, height + below, x, at.y - height, image.width, height + below);
    if (f > 0 && f < 1) {
      for (let i = 0; i < 6; i++) {
        const h = mix(m.prop.key, i);
        oval(c, 'rgba(222,205,165,' + (0.75 - f * 0.7) + ')', at.x - 24 + (h % 48) + (i - 3) * f * 4, at.y + ((h >>> 8) % 14) - 5 - f * 8, 3 + f * 6, 2 + f * 4);
      }
      if (m.up) line(c, '#8a6a44', 1, at.x - 18, at.y, at.x - 18, at.y - height * 0.45, at.x + 18, at.y - height * 0.45, at.x + 18, at.y);
    }
    return f < 1;
  }
  private settle() {
    if (!this.motions.length) return;
    const finished = this.motions.filter((m) => this.time - m.start >= LASTING);
    if (!finished.length) return;
    this.motions = this.motions.filter((m) => this.time - m.start < LASTING);
    for (const b of new Set(finished.filter((m) => m.up).map((m) => m.bucket))) this.repaint(b);
  }

  private repaint(b: number) {
    const group = this.groups.get(b);
    if (!group) return;
    const rising = new Set(this.motions.filter((m) => m.up).map((m) => m.id));
    const down = new Set(this.fallen.map(idOf));
    const shown = group.props.filter((p) => !rising.has(idOf(p))).map((p) => (down.has(idOf(p)) ? { ...p, broken: true } : p));
    group.slice = bake(this.ground, this.weather, shown);
    group.shown = shown;
    group.signature = shown.map(idOf).join(';');
  }

  /** Which pieces of wall stand broken down just now. None of them puts them back. */
  breach(pieces: readonly Prop[]) {
    if (pieces === this.fallen || (!pieces.length && !this.fallen.length)) return;
    const changed = new Set([...pieces, ...this.fallen].map((p) => bucket(p.u + p.v)));
    this.fallen = pieces;
    for (const b of changed) this.repaint(b);
  }

  /** The ground goes down first, under every town on screen. */
  drawGround(c: Brush) {
    c.drawImage(this.patch.image, this.patch.x, this.patch.y);
  }

  /** Everything that stands or moves on the ground. `walkers` is empty from too far to tell people apart. */
  draw(c: Brush, seen: Seen, walkers: Walker[], minute: number, selected: Walker | undefined, dt: number, calm = false, weather = this.weather, veils: readonly Veil[] = [], night?: Omit<Night, 'time'>) {
    this.time += dt;
    let stir = 1;
    for (const veil of veils) {
      stir = Math.min(stir, veil.stir());
      walkers = veil.crowd(walkers);
      veil.under(c);
    }
    const alpha = c.globalAlpha;
    this.tailor = 24;
    this.settle();
    const { x0, y0, x1, y1, z } = seen;
    if (stir > 0) {
      c.globalAlpha = alpha * stir;
      this.traffic(c, minute);
      c.globalAlpha = alpha;
    }
    if (selected?.indoors && !calm) {
      const current = selected.plan[selected.index], home = current.at === selected.home;
      const id = selected.p.id + String(home);
      const nearest = this.cut?.id !== id ? this.ground.houseAt(home ? selected.home : selected.job) : null;
      if (nearest) {
        const b = bucket(nearest.u + nearest.v);
        this.cut = { id, bucket: b, layer: bake(this.ground, this.weather, this.groups.get(b)!.props, { prop: nearest, walker: selected, home }) };
      }
    } else this.cut = null;
    this.heads.fill(-1);
    this.inView = 0;
    this.drawn = 0;
    if (this.next.length < walkers.length) this.next = new Int32Array(walkers.length);
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      if (w.x < x0 - 7 || w.x > x1 + 7 || w.y < y0 - 3 || w.y > y1 + 15) continue;
      this.inView++;
      if ((w.indoors || w.gone) && w !== selected) continue;
      this.drawn++;
      const b = bucket(w.depth);
      this.next[i] = this.heads[b];
      this.heads[b] = i;
    }
    const robots = this.ground.future.has('robotics');
    const lit = night && { ...night, time: this.time };
    if (lit) this.lamps.begin(lit);
    else this.lamps.rest();
    const dark = (p: Prop) => veils.some((veil) => veil.dark?.(p));
    const spared = (key: number) => veils.every((veil) => veil.beast?.(key) ?? true);
    this.movers.gather(this.ground, weather, minute, stir > 0 ? seen : { ...seen, z: 0 }, bucket, this.time, spared);
    for (let i = 0; i < SIZE; i++) {
      const layer = this.cut?.bucket === i ? this.cut.layer : this.groups.get(i)?.slice;
      if (layer && layer.y < y1 && layer.y + layer.image.height > y0 && layer.x < x1 && layer.x + layer.image.width > x0) {
        c.drawImage(layer.image, layer.x, layer.y);
      }
      if (lit) this.lamps.row(i, this.groups.get(i), lit, dark);
      if (this.motions.length) for (const m of this.motions) if (m.bucket === i) this.move(c, m);
      c.globalAlpha = alpha * stir;
      this.movers.draw(c, i, this.time);
      c.globalAlpha = alpha;
      for (const veil of veils) veil.row(c, i);
      for (let n = this.heads[i]; n >= 0; n = this.next[n]) {
        const w = walkers[n];
        if (w === selected) continue;
        if (z < .94) {
          c.fillStyle = ['#7b5541', '#626f57', '#71655c', '#7b6648'][w.p.key % 4];
          c.fillRect(w.x - .7, w.y - 2, 1.8, 2.4);
        } else if (robots && w.p.key % 9 === 0) this.robot(c, w);
        else this.drawFigure(c, w, minute, false);
      }
    }
    c.globalAlpha = alpha * stir;
    if (stir > 0) this.movers.smoke(c, this.ground, weather, minute, this.time, seen, calm);
    this.skies(c);
    c.globalAlpha = alpha;
    for (const veil of veils) veil.over(c);
  }

  drawGrave(c: Brush, grave: Life) {
    const at = this.burial(grave);
    c.save();
    c.translate(Math.round(at.x), Math.round(at.y));
    paintProp(c, this.ground, { kind: 'grave', u: 0, v: 0, key: grave.key, variant: 0 }, this.weather);
    c.restore();
    this.mark(c, at);
  }

  /** The ring and pointer that pick out the followed one where they are not up and about. */
  mark(c: Brush, at: { x: number; y: number }) {
    c.strokeStyle = '#f9dda0';
    c.lineWidth = 1.3;
    c.beginPath();
    c.ellipse(at.x, at.y, 6, 3, 0, 0, 7);
    c.stroke();
    poly(c, '#f3d37d', at.x - 2.5, at.y - 13, at.x + 2.5, at.y - 13, at.x, at.y - 9);
  }

  /** A baby is a bundle in somebody's keeping. */
  private bundle(c: Brush, w: Walker) {
    const x = Math.round(w.x), y = Math.round(w.y);
    rect(c, '#59493c', x - 3, y - 1, 7, 2);
    rect(c, '#e9dcc0', x - 3, y - 4, 6, 3);
    rect(c, '#c9a77c', x + 2, y - 5, 3, 3);
  }

  /** A room with its roof off, painted once for each house looked into. */
  private opened(house: Prop, work: Walker['work']): Slice {
    const id = idOf(house);
    if (this.parlour?.id !== id) {
      const spot = this.ground.project(house.u, house.v);
      const x = Math.round(spot.x) - 36, y = Math.round(spot.y) - 48;
      const image = canvas(72, 56), c = image.getContext('2d')!;
      c.translate(36, 48);
      c.scale(1.5, 1.5);
      room(c, this.ground, true, work);
      this.parlour = { id, image, x, y };
    }
    return this.parlour;
  }

  /**
   * The followed one's home with its roof off, over everything round it, with whoever of the
   * household is in: round the table at a meal, on their bedding at night.
   */
  private drawHome(c: Brush, house: Prop, selected: Walker, mates: readonly Walker[], minute: number, night: number) {
    const { image, x, y } = this.opened(house, selected.work);
    c.drawImage(image, x, y);
    const at = this.ground.project(house.u, house.v);
    const kind = selected.plan[selected.index].kind;
    const inside = [selected, ...mates.filter((w) => w.indoors && w.plan[w.index].at === w.home)].sort((a, b) => a.y - b.y);
    const middle = { x: Math.round(at.x) - 1, y: Math.round(at.y) - 13 };
    // A fire where there are no tables yet, and otherwise a board with something on it.
    const set = () => {
      if (kind !== 'meal' && kind !== 'social') return;
      if (this.ground.camp) {
        oval(c, '#6f6252', middle.x, middle.y, 5, 2.6);
        poly(c, '#d98a3d', middle.x - 3, middle.y, middle.x, middle.y - 6, middle.x + 3, middle.y);
        rect(c, '#f6cf6a', middle.x - 1, middle.y - 3, 2, 3);
        return;
      }
      poly(c, '#7c5c40', middle.x - 10, middle.y, middle.x, middle.y - 5, middle.x + 10, middle.y, middle.x, middle.y + 5);
      poly(c, '#a98258', middle.x - 10, middle.y - 2, middle.x, middle.y - 7, middle.x + 10, middle.y - 2, middle.x, middle.y + 3);
      if (kind !== 'meal') return;
      for (let i = 0; i < 4; i++) {
        const bx = middle.x - 6 + i * 4, by = middle.y - 2 + (i % 2 ? -2 : 0);
        rect(c, '#efe3c2', bx - 1, by - 1, 3, 2);
        rect(c, '#b5703f', bx, by - 1, 1, 1);
      }
    };
    let laid = false;
    for (const w of inside) {
      if (!laid && w.y > middle.y) {
        set();
        laid = true;
      }
      const { kind: doing, abed } = w.plan[w.index];
      if (abed) {
        // The sick lie on the bed under a blanket, with their head on the pillow.
        rect(c, '#e9e1c8', w.x, w.y - 6, 6, 4);
        this.drawFigure(c, w, minute, false, true);
        rect(c, '#a8604a', w.x - 7, w.y - 3, 8, 4);
        continue;
      }
      if (doing === 'sleep') rect(c, '#b99d6e', w.x - 5, w.y - 3, 11, 4);
      if (ageAt(w.p, this.ground.place.year) < 1) this.bundle(c, w);
      else this.drawFigure(c, w, minute, false, true);
    }
    if (!laid) set();
    // Night falls indoors too, though the household keeps a light.
    if (night > 0) poly(c, `rgba(27, 39, 66, ${night * 0.4})`, at.x, at.y + 3, at.x - 35, at.y - 14, at.x - 2, at.y - 31, at.x + 33, at.y - 13);
  }

  /** One of the company of the followed one, over whatever stands in front. */
  drawOver(c: Brush, w: Walker, minute: number) {
    this.drawFigure(c, w, minute, false, true);
  }

  /** The followed person, marked out over everything round them. */
  drawChosen(c: Brush, selected: Walker, minute: number, mates: readonly Walker[] = [], night = 0) {
    const x = Math.round(selected.x), y = Math.round(selected.y);
    const house = selected.indoors && selected.plan[selected.index].at === selected.home ? this.ground.houseAt(selected.home) : null;
    if (house) this.drawHome(c, house, selected, mates, minute, night);
    c.strokeStyle = '#fcdf8b';
    c.lineWidth = 1.3;
    c.beginPath();
    c.ellipse(x, y + 1, 6.2, 2.4, 0, 0, Math.PI * 2);
    c.stroke();
    if (selected.ride === 'car') {
      poly(c, '#9b795a', x - 11, y - 1, x, y + 2, x + 10, y - 4, x + 10, y - 8, x - 1, y - 6, x - 11, y - 4);
      poly(c, '#bbc7b6', x - 7, y - 6, x + 1, y - 10, x + 6, y - 8, x - 1, y - 4);
    } else if (selected.ride === 'rail') {
      poly(c, '#427c76', x - 12, y, x - 5, y + 3, x + 14, y - 6, x + 14, y - 12, x - 5, y - 3, x - 12, y - 6);
      for (let i = 0; i < 5; i++) {
        c.fillStyle = '#d5daaf';
        c.fillRect(x - 4 + i * 3, y - 3 - i * 1.5, 2, 2);
      }
    } else if (!house) this.drawFigure(c, selected, minute, true);
    poly(c, '#413e34', x - 3.5, y - 19, x + 3.5, y - 19, x, y - 15);
    poly(c, '#f3d37d', x - 2.5, y - 19, x + 2.5, y - 19, x, y - 16);
  }
}
