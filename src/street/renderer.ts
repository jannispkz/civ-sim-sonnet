import { mix, roll } from '../shared/rng.ts';
import { paintFigure, paintProp, room } from './art.ts';
import type { Walker } from './day.ts';
import { position } from './day.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import type { Point } from './layout.ts';
import { ageAt, type Life } from './lives.ts';
import type { Ground, Prop, Weather } from './place.ts';
import { canvas, MAP_H, MAP_W, palette, paintGround, paintLand } from './terrain.ts';

interface Slice {
  image: HTMLCanvasElement;
  x: number;
  y: number;
}
interface Group {
  props: Prop[];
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
const bucket = (depth: number) => Math.max(0, Math.min(SIZE - 1, Math.floor(depth) - LOW));
const flatKinds = new Set(['yard', 'field']);
const still = new Set(['tree', 'rock', 'grave', 'yard', 'field', 'lamp', 'cart', 'laundry', 'garden', 'boat', 'ship', 'steamer', 'container']);
const LASTING = 1.1;

/** Room a drawing needs either side of its spot and above it. */
function margin(p: Prop): [number, number] {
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
const idOf = (p: Prop) => p.kind + (p.broken ? '!' : '') + (p.drowned ? '~' : '') + Math.round(p.u * 20) + ',' + Math.round(p.v * 20);

function bake(ground: Ground, weather: Weather, group: Prop[], swap?: { prop: Prop; walker: Walker; home: boolean }): Slice | null {
  if (!group.length) return null;
  const spots = group.map((p) => ground.project(p.u, p.v));
  let x = Infinity, y = Infinity, r = -Infinity, b = -Infinity;
  for (const [i, p] of group.entries()) {
    const [side, up] = margin(p), q = spots[i];
    x = Math.min(x, q.x - side);
    r = Math.max(r, q.x + side);
    y = Math.min(y, q.y - up);
    b = Math.max(b, q.y + (p.kind === 'platform' || p.kind === 'landmark' || p.kind === 'arcology' || p.kind === 'pad' ? 60 : 36));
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

export class View {
  x = 0;
  y = 0;
  zoom = 1.8;
  targetZoom = 1.8;
  targetX = 0;
  targetY = 0;
  panel = 0;
  inView = 0;
  ground!: Ground;
  drawn = 0;
  private weather!: Weather;
  private land!: HTMLCanvasElement;
  private landKey = '';
  private terrain!: HTMLCanvasElement;
  private terrainKey = '';
  private paintKey = '';
  private groups = new Map<number, Group>();
  private motions: Motion[] = [];
  private atlas = canvas(1024, 1800);
  private costumes = new WeakMap<Walker, Uint16Array>();
  private slots = new Map<string, number>();
  private dress = '';
  private heads = new Int32Array(SIZE);
  private next = new Int32Array(5004);
  private lights: { x: number; y: number }[] = [];
  private smoke: { x: number; y: number }[] = [];
  /** Nothing rides a line that was never built. */
  private guideway = false;
  private pads: { x: number; y: number; elevator: boolean }[] = [];
  private streets: { points: Point[]; at: number[] }[] = [];
  private cut: { id: string; bucket: number; layer: Slice | null } | null = null;
  private buildings: Prop[] = [];
  private cropScale = 1;
  private time = 0;

  constructor(ground: Ground, weather: Weather) {
    this.set(ground, weather);
    const layout = ground.layout;
    const sea = layout.coasts[0];
    if (sea) {
      const a = ground.project(sea.nu * 3.5, sea.nv * 3.5);
      this.x = this.targetX = a.x;
      this.y = this.targetY = a.y;
    } else {
      const a = ground.project(layout.landmark.u * 0.3, layout.landmark.v * 0.3);
      this.x = this.targetX = a.x;
      this.y = this.targetY = a.y - 10;
    }
    this.zoom = this.targetZoom = ground.camp ? 2.3 : ground.radius < 11 ? 1.9 : ground.radius < 16 ? 1.6 : 1.3;
  }

  /** Shows the same place as it now is. The camera does not move. */
  set(ground: Ground, weather: Weather, animate = false) {
    const before = this.ground;
    this.ground = ground;
    this.weather = weather;
    const frozen = weather.temperature < 1;
    const style = ground.style;
    const landKey = [ground.layout.key, palette(ground, weather), weather.temperature < -6 && weather.season === 'Winter'].join();
    if (landKey !== this.landKey) {
      this.land = paintLand(ground, weather);
      this.landKey = landKey;
    }
    const look = [style.family, style.wall.front, style.roof.front, style.accent].join();
    let flats = 0;
    for (const p of ground.props) if (flatKinds.has(p.kind)) flats++;
    const terrainKey = [landKey, look, ground.radius, ground.reach, ground.paved, ground.modern, ground.ruined, ground.scorch, ground.dark, ground.camp, ground.place.transport.rail, flats, weather.season, ground.rise, ground.props.filter((p) => p.kind === 'platform').length].join();
    if (terrainKey !== this.terrainKey) {
      this.terrain = paintGround(ground, weather, this.land);
      this.terrainKey = terrainKey;
    }
    const paintKey = [ground.layout.key, look, frozen, weather.season, ground.modern, ground.industrial && !ground.modern, ground.place.faith?.id, ground.place.keeps.join(), ground.radius > 5].join();
    const fresh = paintKey !== this.paintKey;
    this.paintKey = paintKey;

    if (animate && before && before !== ground) {
      const old = new Map<string, Prop>();
      for (const p of before.props) if (!still.has(p.kind)) old.set(idOf(p), p);
      const changes: { prop: Prop; up: boolean }[] = [];
      for (const p of ground.props) {
        if (still.has(p.kind)) continue;
        // What the sea has taken sinks away; it does not rise out of it again.
        if (!old.delete(idOf(p)) && !p.drowned) changes.push({ prop: p, up: true });
      }
      for (const p of old.values()) changes.push({ prop: p, up: false });
      // The newest changes matter most; a great upheaval need not all be acted out.
      this.motions = this.motions.slice(-60);
      const every = Math.max(1, Math.ceil(changes.length / 110));
      for (let i = 0; i < changes.length; i += every) {
        const { prop, up } = changes[i];
        const sprite = bake(up ? ground : before, weather, [prop]);
        if (!sprite) continue;
        this.motions.push({ id: idOf(prop), prop, up, start: this.time + roll(prop.key, 5) * 0.35, bucket: bucket(prop.u + prop.v), sprite });
      }
    } else this.motions = [];
    const rising = new Set(this.motions.filter((m) => m.up).map((m) => m.id));

    const next = new Map<number, Prop[]>();
    for (const p of ground.props) {
      if (flatKinds.has(p.kind)) continue;
      const b = bucket(p.u + p.v);
      const list = next.get(b);
      if (list) list.push(p);
      else next.set(b, [p]);
    }
    const groups = new Map<number, Group>();
    for (const [b, props] of next) {
      props.sort((a, z) => a.u + a.v - z.u - z.v);
      const shown = rising.size ? props.filter((p) => !rising.has(idOf(p))) : props;
      const signature = shown.map(idOf).join(';');
      const kept = this.groups.get(b);
      groups.set(b, !fresh && kept?.signature === signature ? { props, signature, slice: kept.slice } : { props, signature, slice: bake(ground, weather, shown) });
    }
    this.groups = groups;
    this.cut = null;

    const standing = ground.props.filter((p) => !p.drowned);
    this.buildings = standing.filter((p) =>
      ['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace', 'apartment', 'tower', 'office', 'school', 'hospital', 'factory', 'hall', 'palace', 'mine'].includes(p.kind)
    );
    const pos = (p: Prop) => ground.project(p.u, p.v);
    const wired = ground.place.has.electricity;
    this.lights = standing.filter((p) =>
      p.kind === 'fire' || p.kind === 'arcology' || p.kind === 'fusion' ||
      (wired > 0 && ['office', 'apartment', 'tower', 'factory', 'station', 'hospital', 'villa', 'terrace', 'cottage', 'platform', 'lamp'].includes(p.kind) && p.variant < wired)
    ).map(pos);
    this.smoke = standing.filter((p) => p.kind === 'factory' || p.kind === 'kiln' || p.kind === 'fire').map(pos);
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

    const dress = [look, ground.modern, ground.future.has('neural-links')].join();
    if (dress !== this.dress) {
      this.dress = dress;
      this.slots.clear();
      this.costumes = new WeakMap();
      this.atlas.getContext('2d')!.clearRect(0, 0, this.atlas.width, this.atlas.height);
    }
  }
  season(weather: Weather) {
    if (weather.season !== this.weather.season || (weather.temperature < 1) !== (this.weather.temperature < 1)) this.set(this.ground, weather);
    this.weather = weather;
  }
  framePeople(walkers: Walker[], minute: number) {
    for (const w of walkers) position(w, minute, this.ground);
  }
  overview(width: number, height: number) {
    const r = Math.max(9, this.ground.radius + 4);
    this.targetX = 0;
    this.targetY = 0;
    this.targetZoom = Math.max(.35, Math.min(2, (width - this.panel) / (r * 52), height / (r * 29)));
  }
  zoomBy(factor: number, px?: number, py?: number, width = 0, height = 0) {
    const z = Math.min(8, Math.max(.35, this.targetZoom * factor));
    if (px !== undefined && py !== undefined) {
      this.targetX += (px - (width - this.panel) / 2) * (1 / this.targetZoom - 1 / z);
      this.targetY += (py - height / 2) * (1 / this.targetZoom - 1 / z);
    }
    this.targetZoom = z;
  }
  pan(dx: number, dy: number) {
    this.targetX -= dx / this.zoom;
    this.targetY -= dy / this.zoom;
  }
  burial(p: Life) {
    const site = this.ground.site('burial', p.key);
    return this.ground.project(site.u - .28, site.v - .27);
  }
  focusGrave(p: Life) {
    const at = this.burial(p);
    this.targetX = at.x;
    this.targetY = at.y - 6;
    this.targetZoom = 4.2;
  }
  focus(w: Walker, close = true) {
    this.targetX = w.x;
    this.targetY = w.y - 9;
    if (close) this.targetZoom = Math.max(3.9, this.targetZoom);
  }
  pick(walkers: Walker[], sx: number, sy: number, width: number, height: number) {
    const x = (sx - (width - this.panel) / 2) / this.zoom + this.x, y = (sy - height / 2) / this.zoom + this.y;
    let dist = Math.max(7, 15 / this.zoom) ** 2, chosen: Walker | undefined;
    for (const w of walkers) {
      if (w.indoors) continue;
      const d = (x - w.x) ** 2 + (y - w.y + 5) ** 2;
      if (d < dist) {
        dist = d;
        chosen = w;
      }
    }
    return chosen;
  }
  private drawFigure(c: Brush, w: Walker, minute: number, selected: boolean) {
    const kind = w.plan[w.index].kind;
    const mode = kind === 'travel' ? 'walk' : kind === 'work' ? 'work' : kind === 'sleep' ? 'sleep' : 'rest';
    const frame = mode === 'walk' || mode === 'work' ? Math.floor(minute * (mode === 'walk' ? 3 : .65) + w.phase) % 2 : 0;
    const pose = mode === 'walk' ? frame : mode === 'work' ? 2 + frame : mode === 'rest' ? 4 : 5;
    let poses = this.costumes.get(w);
    if (!poses) {
      poses = new Uint16Array(6);
      this.costumes.set(w, poses);
    }
    let slot = poses[pose];
    if (!slot) {
      const variant = w.p.key % 36, child = ageAt(w.p, this.ground.place.year) < 13;
      const tool = kind === 'work' || kind === 'travel' ? w.work.tool : 'none';
      const id = [variant, pose, child, w.p.female, tool].join('.');
      slot = this.slots.get(id) ?? 0;
      if (!slot) {
        slot = this.slots.size + 1;
        this.slots.set(id, slot);
        const brush = this.atlas.getContext('2d')!;
        brush.setTransform(1, 0, 0, 1, (slot % 64) * 16 + 6, (slot >> 6) * 18 + 15);
        paintFigure(brush, variant, tool, mode, frame, child, w.p.female, this.ground.modern, this.ground.style);
        if (this.ground.future.has('neural-links') && variant % 2 === 0 && mode !== 'sleep') rect(brush, '#7ff6ff', 0, child ? -12 : -15, 2, 1);
      }
      poses[pose] = slot;
    }
    const width = selected ? 16 : 12, height = selected ? 18 : 14;
    c.drawImage(
      this.atlas,
      (slot % 64) * 16,
      (slot >> 6) * 18,
      16,
      18,
      Math.round(w.x) - Math.round(width * .375),
      Math.round(w.y) - height + 3,
      width,
      height,
    );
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
    if (g.place.transport.rail) {
      const rail = (t: number) => g.rail(t);
      for (const sign of [-1, 1]) {
        for (let n = 0; n < 3; n++) {
          const t = (((minute * sign / 1.5 + 16 * n) % 48) + 48) % 48 - 16;
          if (t > 20) continue;
          for (let k = 0; k < 2; k++) this.vehicle(c, rail(t - k * 1.05 * sign), rail(t - k * 1.05 * sign + 1), 0.95, g.modern ? g.style.accent : '#69786f', 6);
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
    const rising = new Set(this.motions.filter((m) => m.up).map((m) => m.id));
    for (const b of new Set(finished.filter((m) => m.up).map((m) => m.bucket))) {
      const group = this.groups.get(b);
      if (!group) continue;
      const shown = group.props.filter((p) => !rising.has(idOf(p)));
      group.slice = bake(this.ground, this.weather, shown);
      group.signature = shown.map(idOf).join(';');
    }
  }

  /** `calm` is for the time-lapse, where days go by too fast for night and rain to be drawn. */
  draw(c: Brush, width: number, height: number, walkers: Walker[], minute: number, selected: Walker | undefined, dt: number, grave?: Life, calm = false) {
    this.time += dt;
    this.settle();
    const t = 1 - Math.exp(-dt * 11);
    this.targetX = Math.max(-740, Math.min(740, this.targetX));
    this.targetY = Math.max(-390, Math.min(390, this.targetY));
    this.x += (this.targetX - this.x) * t;
    this.y += (this.targetY - this.y) * t;
    this.zoom += (this.targetZoom - this.zoom) * t;
    const z = this.zoom, ox = Math.round((width - this.panel) / 2 - this.x * z), oy = Math.round(height / 2 - this.y * z);
    const sx = -ox / z, sy = -oy / z, ex = (width - ox) / z, ey = (height - oy) / z;
    this.cropScale = c.canvas.width / width;
    const scale = this.cropScale;
    c.setTransform(scale * z, 0, 0, scale * z, scale * ox, scale * oy);
    c.imageSmoothingEnabled = false;
    c.fillStyle = '#a1a578';
    c.fillRect(sx, sy, width / z, height / z);
    c.drawImage(this.terrain, -MAP_W / 2, -MAP_H / 2);
    this.traffic(c, minute);
    if (selected?.indoors && !calm) {
      const current = selected.plan[selected.index], home = current.at === selected.home;
      const id = selected.p.id + String(home);
      if (this.cut?.id !== id && this.buildings.length) {
        const at = home ? selected.home : selected.job;
        const nearest = this.buildings.reduce((a, b) => Math.hypot(a.u - at.u, a.v - at.v) < Math.hypot(b.u - at.u, b.v - at.v) ? a : b);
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
      if (w.x < sx - 7 || w.x > ex + 7 || w.y < sy - 3 || w.y > ey + 15) continue;
      this.inView++;
      if (w.indoors && w !== selected) continue;
      this.drawn++;
      const b = bucket(w.depth);
      this.next[i] = this.heads[b];
      this.heads[b] = i;
    }
    const robots = this.ground.future.has('robotics');
    for (let i = 0; i < SIZE; i++) {
      const layer = this.cut?.bucket === i ? this.cut.layer : this.groups.get(i)?.slice;
      if (layer && layer.y < ey && layer.y + layer.image.height > sy && layer.x < ex && layer.x + layer.image.width > sx) {
        c.drawImage(layer.image, layer.x, layer.y);
      }
      if (this.motions.length) for (const m of this.motions) if (m.bucket === i) this.move(c, m);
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
    for (const f of this.smoke) {
      if (f.x < sx - 20 || f.x > ex + 20 || f.y < sy || f.y > ey + 50) continue;
      const kiln = !this.ground.industrial, base = kiln ? 19 : 59;
      if (this.ground.future.has('fusion') && !kiln) continue;
      for (let i = 0; i < 4; i++) {
        const a = (this.time * .35 + i * .25) % 1, area = 1 + a * 4;
        c.fillStyle = 'rgba(220,213,187,' + (.35 - a * .25) + ')';
        c.fillRect(f.x + 1 + a * 7, f.y - base - a * 13, area, area * .8);
      }
    }
    this.skies(c);
    const daylight = Math.min(minute - this.weather.dawn, this.weather.dusk - minute);
    const night = calm ? 0 : Math.max(0, Math.min(.67, (45 - daylight) / 160));
    if (night > 0) {
      c.fillStyle = 'rgba(27,39,66,' + night + ')';
      c.fillRect(sx, sy, width / z, height / z);
      c.fillStyle = this.ground.future.size ? '#9ff0f4' : '#f0c779';
      for (const l of this.lights) c.fillRect(l.x - 3, l.y - 9, 2.4, 2.4);
    }
    if (!calm && (this.weather.sky === 'Rain' || this.weather.sky === 'Snow')) {
      c.fillStyle = '#81959b24';
      c.fillRect(sx, sy, width / z, height / z);
      c.fillStyle = this.weather.sky === 'Rain' ? '#d8dfdf80' : '#f2edde';
      for (let i = 0; i < 95; i++) {
        const h = mix(i, this.ground.key),
          x = sx + ((h % 1531 + this.time * 10) % 1531) / 1531 * width / z,
          y = sy + (((h >>> 11) % 991 + this.time * (this.weather.sky === 'Rain' ? 250 : 32)) % 991) / 991 * height / z;
        c.fillRect(x, y, 1 / z, (this.weather.sky === 'Rain' ? 5 : 2) / z);
      }
    }
    if (grave) {
      const at = this.burial(grave);
      c.save();
      c.translate(Math.round(at.x), Math.round(at.y));
      paintProp(c, this.ground, { kind: 'grave', u: 0, v: 0, key: grave.key, variant: 0 }, this.weather);
      c.restore();
      c.strokeStyle = '#f9dda0';
      c.lineWidth = 1.3;
      c.beginPath();
      c.ellipse(at.x, at.y, 6, 3, 0, 0, 7);
      c.stroke();
      poly(c, '#f3d37d', at.x - 2.5, at.y - 13, at.x + 2.5, at.y - 13, at.x, at.y - 9);
    }
    if (selected) {
      const x = Math.round(selected.x), y = Math.round(selected.y);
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
      } else this.drawFigure(c, selected, minute, true);
      poly(c, '#413e34', x - 3.5, y - 19, x + 3.5, y - 19, x, y - 15);
      poly(c, '#f3d37d', x - 2.5, y - 19, x + 2.5, y - 19, x, y - 16);
    }
    c.setTransform(scale, 0, 0, scale, 0, 0);
  }
}
