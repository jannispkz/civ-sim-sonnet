import { mix } from '../shared/rng.ts';
import { ageAt, type Life } from './lives.ts';
import { type Brush, paintFigure, paintProp, poly, room } from './art.ts';
import type { Walker } from './day.ts';
import { position } from './day.ts';
import type { Ground, Prop, Weather } from './place.ts';
import { canvas, MAP_H, MAP_W, paintGround } from './terrain.ts';

interface Slice {
  image: HTMLCanvasElement;
  x: number;
  y: number;
}
const LOW = -95, HIGH = 95, SIZE = HIGH - LOW + 1;
const bucket = (depth: number) => Math.max(0, Math.min(SIZE - 1, Math.floor(depth) - LOW));

function scenery(ground: Ground, weather: Weather, cut?: { prop: Prop; walker: Walker; home: boolean }) {
  const groups: Prop[][] = Array.from({ length: SIZE }, () => []);
  for (const p of ground.props) {
    if (p.kind !== 'yard' && p.kind !== 'field' && (!cut || bucket(p.u + p.v) === bucket(cut.prop.u + cut.prop.v))) groups[bucket(p.u + p.v)].push(p);
  }
  return groups.map((group): Slice | null => {
    if (!group.length) return null;
    group.sort((a, b) => a.u + a.v - b.u - b.v);
    const spots = group.map((p) => ground.project(p.u, p.v));
    const x = Math.floor(Math.min(...spots.map((q) => q.x))) - 55, y = Math.floor(Math.min(...spots.map((q) => q.y))) - 128;
    const r = Math.ceil(Math.max(...spots.map((q) => q.x))) + 55, bt = Math.ceil(Math.max(...spots.map((q) => q.y))) + 16;
    const image = canvas(r - x, bt - y), c = image.getContext('2d')!;
    group.forEach((p, i) => {
      c.setTransform(1, 0, 0, 1, Math.round(spots[i].x) - x, Math.round(spots[i].y) - y);
      if (cut && p === cut.prop) room(c, ground, cut.home, cut.walker.work);
      else paintProp(c, ground, p, weather);
    });
    return { image, x, y };
  });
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
  private terrain: HTMLCanvasElement;
  private slices: (Slice | null)[];
  private atlas = canvas(1024, 1800);
  private costumes = new WeakMap<Walker, Uint16Array>();
  private slots = new Map<string, number>();
  private heads = new Int32Array(SIZE);
  private next = new Int32Array(5004);
  private lights: { x: number; y: number }[];
  private factories: { x: number; y: number }[];
  private cut: { id: string; bucket: number; layer: Slice | null } | null = null;
  private buildings: Prop[];
  drawn = 0;
  private cropScale = 1;
  private time = 0;
  constructor(readonly ground: Ground, private weather: Weather) {
    this.buildings = ground.props.filter((p) =>
      ['tent', 'adobe', 'hut', 'cottage', 'terrace', 'apartment', 'tower', 'office', 'school', 'hospital', 'factory', 'hall', 'palace', 'mine'].includes(
        p.kind,
      )
    );
    this.terrain = paintGround(ground, weather);
    this.slices = scenery(ground, weather);
    const pos = (p: Prop) => ground.project(p.u, p.v);
    this.lights = ground.props.filter((p) =>
      p.kind === 'fire' ||
      ((ground.place.has.electricity > 0) && ['office', 'apartment', 'tower', 'factory', 'station', 'hospital'].includes(p.kind) &&
        p.variant < ground.place.has.electricity)
    ).map(pos);
    this.factories = ground.props.filter((p) => p.kind === 'factory' || p.kind === 'kiln' || p.kind === 'fire').map(pos);
    if (ground.place.transport.port) {
      const a = ground.project(6, 0);
      this.x = this.targetX = a.x;
      this.y = this.targetY = a.y;
    }
    if (ground.radius < 7) this.zoom = this.targetZoom = 2.3;
  }
  season(weather: Weather) {
    if (weather.season !== this.weather.season || (weather.temperature < 0) !== (this.weather.temperature < 0)) {
      this.terrain = paintGround(this.ground, weather);
      this.slices = scenery(this.ground, weather);
    }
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
        paintFigure(brush, variant, tool, mode, frame, child, w.p.female, this.ground.modern);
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
  private traffic(c: Brush, minute: number) {
    const g = this.ground;
    const vehicle = (u: number, v: number, body: string, length: number, rail: boolean) => {
      const { x, y } = g.project(u, v);
      c.save();
      c.translate(Math.round(x), Math.round(y));
      poly(c, '#585e5140', -4, 2, length + 3, -length / 2 + 2, length, -length / 2 - 2);
      poly(c, body, -4, 0, length, -length / 2, length, -length / 2 - 4, -4, -4);
      poly(c, '#d3c7a5', -4, -4, length, -length / 2 - 4, length - 4, -length / 2 - 6, -8, -6);
      poly(c, '#6e786c', -8, -6, -4, -4, -4, 0, -8, -2);
      c.fillStyle = '#4b6367';
      for (let i = 0; i < length - 1; i += 3) c.fillRect(i, -i / 2 - 4, 2, 2);
      c.fillStyle = '#444b43';
      c.fillRect(-3, -.4, 2, 2);
      c.fillRect(length - 2, -length / 2 + .5, 2, 2);
      if (rail) {
        c.strokeStyle = '#706b59';
        c.beginPath();
        c.moveTo(2, -7);
        c.lineTo(5, -11);
        c.lineTo(9, -10);
        c.stroke();
      }
      c.restore();
    };
    if (g.place.transport.rail) {
      for (const sign of [-1, 1]) {
        for (let n = 0; n < 3; n++) {
          const v = (((minute * sign / 1.5 + 16 * n) % 48) + 48) % 48 - 16;
          if (v > 17) continue;
          for (let k = 0; k < 2; k++) vehicle(4, v - k * .96 * sign, g.modern ? '#477e77' : '#69786f', 15, true);
        }
      }
      if (g.place.has.electricity > .15 && g.industrial) vehicle(0, (minute * .11) % 32 - 16, '#a05f46', 12, true);
    }
    if (g.place.has.car > 0 && g.place.transport.road) {
      for (let i = 0; i < Math.ceil(g.place.has.car * 19); i++) {
        const v = ((minute * .18 + i * 5.7) % 32) - 16, u = (i % 3 - 1) * 4 + .18;
        if (Math.hypot(u, v) < g.radius) vehicle(u, v, ['#ad7658', '#768b8b', '#c4b38e', '#67806a'][i % 4], i % 7 === 0 ? 13 : 5, false);
      }
    }
  }
  draw(c: Brush, width: number, height: number, walkers: Walker[], minute: number, selected: Walker | undefined, dt: number, grave?: Life) {
    this.time += dt;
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
    if (selected?.indoors) {
      const current = selected.plan[selected.index], home = current.at === selected.home;
      const id = selected.p.id + String(home);
      if (this.cut?.id !== id && this.buildings.length) {
        const at = home ? selected.home : selected.job;
        const nearest = this.buildings.reduce((a, b) =>
          Math.hypot(a.u + .28 - at.u, a.v + .27 - at.v) < Math.hypot(b.u + .28 - at.u, b.v + .27 - at.v) ? a : b
        );
        const b = bucket(nearest.u + nearest.v);
        this.cut = { id, bucket: b, layer: scenery(this.ground, this.weather, { prop: nearest, walker: selected, home })[b] };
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
    for (let i = 0; i < SIZE; i++) {
      const layer = this.cut?.bucket === i ? this.cut.layer : this.slices[i];
      if (layer && layer.y < ey && layer.y + layer.image.height > sy && layer.x < ex && layer.x + layer.image.width > sx) {
        c.drawImage(layer.image, layer.x, layer.y);
      }
      for (let n = this.heads[i]; n >= 0; n = this.next[n]) {
        const w = walkers[n];
        if (w === selected) continue;
        if (z < .94) {
          c.fillStyle = ['#7b5541', '#626f57', '#71655c', '#7b6648'][w.p.key % 4];
          c.fillRect(w.x - .7, w.y - 2, 1.8, 2.4);
        } else {
          this.drawFigure(c, w, minute, false);
        }
      }
    }
    for (const f of this.factories) {
      if (f.x < sx - 20 || f.x > ex + 20 || f.y < sy || f.y > ey + 50) continue;
      const kiln = !this.ground.industrial, base = kiln ? 19 : 63;
      for (let i = 0; i < 4; i++) {
        const a = (minute * .13 + i * .25) % 1, area = 1 + a * 4;
        c.fillStyle = 'rgba(220,213,187,' + (.35 - a * .25) + ')';
        c.fillRect(f.x + 1 + a * 7, f.y - base - a * 13, area, area * .8);
      }
    }
    const daylight = Math.min(minute - this.weather.dawn, this.weather.dusk - minute);
    const night = Math.max(0, Math.min(.67, (45 - daylight) / 160));
    if (night > 0) {
      c.fillStyle = 'rgba(27,39,66,' + night + ')';
      c.fillRect(sx, sy, width / z, height / z);
      c.fillStyle = '#f0c779';
      for (const l of this.lights) c.fillRect(l.x - 3, l.y - 5, 2, 2);
    }
    if (this.weather.sky === 'Rain' || this.weather.sky === 'Snow') {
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
    if (this.ground.place.transport.airport && this.ground.place.techniques.includes('flight')) {
      const x = ((minute * 3) % 1000) - 500, y = x * .22 - 120;
      poly(
        c,
        '#e6e3cc',
        x - 11,
        y + 3,
        x - 1,
        y - 1,
        x - 5,
        y - 7,
        x - 2,
        y - 8,
        x + 4,
        y - 2,
        x + 10,
        y - 4,
        x + 12,
        y - 3,
        x + 4,
        y + 1,
        x + 1,
        y + 7,
        x - 2,
        y + 7,
        x,
        y + 1,
      );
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
