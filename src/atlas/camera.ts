/**
 * The map's view. The projection is the plain grid (longitude across, latitude up) at world zoom,
 * and narrows towards the true shape of the land around the view's own latitude as you zoom in, so
 * that Europe is not twice as wide as it should be once you are close enough to care.
 *
 * Zooming out past the whole world curls the map into a planet (see `globe.ts`). `scale` keeps
 * falling there and says how far through that you are; `px` says how large things are drawn. Out
 * there the view is turned, not slid, and always looks at the planet's own middle.
 */
import { FLAT, project, unproject, type Globe, type Projected } from './globe.ts';

/** Screen pixels per degree of latitude when a region a few cells across fills the view. */
export const MAX_SCALE = 1000;
/** Where the planet is whole, as a share of the scale of the whole flat world. */
const GLOBE_AT = 0.55;
/** The farthest out the planet can be pushed, as a share of where it is whole. */
const OUTERMOST = 0.55;
/** Seconds the wheel has to rest before a half curled map goes to one side or the other. */
const SETTLE_AFTER = 0.22;
const RAD = Math.PI / 180;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Brings a longitude into [-180, 180). */
export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Flight {
  from: [number, number, number];
  to: [number, number, number];
  start: number;
  duration: number;
  /** How far to pull back on the way, in powers of two. */
  lift: number;
}

export class Camera {
  lon = 15;
  lat = 12;
  /** Screen pixels per degree of latitude on the flat map; beyond that, how far out the planet is. */
  scale = 4;
  width = 1280;
  height = 720;
  /** Parts of the view covered by panels; flights centre on what is left. */
  inset: Inset = { top: 0, right: 0, bottom: 0, left: 0 };

  private goal = 4;
  private anchor: { x: number; y: number; lon: number; lat: number } | null = null;
  private velocity = { x: 0, y: 0 };
  private flight: Flight | null = null;
  private clock = 0;
  /**
   * The latitude being looked at, remembered while the view cannot show it: a flat map this far
   * out has to keep its top and bottom on screen, and the planet then turns back to it.
   */
  private want: number | null = null;
  /** Where the planet is turning to while it is zoomed into. */
  private turn: { lon: number; lat: number } | null = null;
  /** The place being zoomed into on the planet, and where the pointer holds it. */
  private aim: { x: number; y: number; lon: number; lat: number } | null = null;
  private zoomed: { at: number; out: boolean } | null = null;
  private dragged = 0;

  /** The scale at which the whole planet is in view. */
  get minScale(): number {
    return Math.min(this.width / 360, this.height / 180);
  }

  /** The scale at which the planet is a whole globe. */
  get globeScale(): number {
    return this.minScale * GLOBE_AT;
  }

  /** The farthest the view goes. */
  get outerScale(): number {
    return this.globeScale * OUTERMOST;
  }

  /** How far through the change from map to planet a scale is: 0 to 1. */
  private progress(scale: number): number {
    return clamp(Math.log(this.minScale / scale) / -Math.log(GLOBE_AT), 0, 1);
  }

  /** 0 for the flat map, 1 for the planet. */
  get curl(): number {
    return smooth(0, 1, this.progress(this.scale));
  }

  /** The view is somewhere beyond the flat map. */
  get planet(): boolean {
    return this.scale < this.minScale * 0.999;
  }

  /** Screen pixels per degree of latitude in the middle of the view. */
  get px(): number {
    if (this.scale >= this.minScale) return this.scale;
    // The whole planet is drawn a little larger than the middle of the map was, to fill the view.
    const whole = Math.max(this.minScale * 1.04, 0.32 * Math.min(this.width, this.height) * RAD);
    if (this.scale <= this.globeScale) return whole * (this.scale / this.globeScale);
    return this.minScale * (whole / this.minScale) ** this.curl;
  }

  /** How wide a degree of longitude is, as a share of a degree of latitude. */
  private get shape(): number {
    const flat = Camera.stretch(Math.max(this.scale, this.minScale), this.lat);
    return flat + (1 - flat) * this.curl;
  }

  /** Horizontal pixels per degree of longitude. */
  get scaleX(): number {
    return this.px * (this.planet ? this.shape : Camera.stretch(this.scale, this.lat));
  }

  /** The projection as it stands, for the renderer. */
  get globe(): Globe {
    return { curl: this.curl, lon: this.lon, lat: this.lat, scale: this.px, stretch: this.scaleX / this.px };
  }

  static stretch(scale: number, lat: number): number {
    return 1 + (Math.max(0.34, Math.cos((lat * Math.PI) / 180)) - 1) * smooth(5, 26, scale);
  }

  resize(width: number, height: number): void {
    const before = this.minScale;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    // The planet stays as far along as it was; the flat map never turns into one by itself.
    const keep = (scale: number): number => (scale < before * 0.999 ? (scale / before) * this.minScale : Math.max(scale, this.minScale));
    this.goal = clamp(keep(this.goal), this.outerScale, MAX_SCALE);
    this.scale = clamp(keep(this.scale), this.outerScale, MAX_SCALE);
    this.settle();
  }

  /** Where a place is on screen, and whether it faces the viewer. */
  locate(lon: number, lat: number): Projected {
    const p = project(this.globe, lon, lat);
    return { x: this.width / 2 + p.x, y: this.height / 2 - p.y, facing: p.facing };
  }

  /** Where a place is on screen, using the copy of the world nearest the view's centre. */
  toScreen(lon: number, lat: number): [number, number] {
    const p = this.locate(lon, lat);
    return [p.x, p.y];
  }

  /** The place under a screen point, or null where there is only space. */
  see(x: number, y: number): [number, number] | null {
    if (this.curl < FLAT && !this.planet) return this.toWorld(x, y);
    return unproject(this.globe, x - this.width / 2, this.height / 2 - y);
  }

  toWorld(x: number, y: number): [number, number] {
    if (this.curl >= FLAT) return unproject(this.globe, x - this.width / 2, this.height / 2 - y) ?? [this.lon, this.lat];
    return [wrapLon(this.lon + (x - this.width / 2) / this.scaleX), this.lat - (y - this.height / 2) / this.scale];
  }

  /** Moves the flat view so that a place sits under a screen point. Latitude first: the stretch depends on it. */
  private pin(lon: number, lat: number, x: number, y: number): void {
    this.want = null;
    this.lat = lat + (y - this.height / 2) / this.scale;
    this.settle();
    this.lon = wrapLon(lon - (x - this.width / 2) / this.scaleX);
  }

  /** The nearest latitude a flat map at a scale can have in its middle. */
  private flatLat(lat: number, scale: number): number {
    const half = this.height / 2;
    const top = 90 - (half - this.inset.top) / scale;
    const bottom = -90 + (half - this.inset.bottom) / scale;
    return top >= bottom ? clamp(lat, bottom, top) : (top + bottom) / 2;
  }

  /** Keeps the world on screen and the longitude in range. */
  private settle(): void {
    const want = this.want ?? this.lat;
    if (this.scale >= this.minScale) {
      this.lat = this.flatLat(want, this.scale);
    } else {
      this.want = clamp(want, -85, 85);
      const flat = this.flatLat(this.want, this.minScale);
      this.lat = flat + (this.want - flat) * this.curl;
    }
    this.lon = wrapLon(this.lon);
  }

  /** Turns the planet as far as a pointer moved over it. */
  private spin(dx: number, dy: number): void {
    const lat = this.want ?? this.lat;
    this.lon -= dx / this.px / Math.max(0.5, Math.cos(lat * RAD));
    this.want = clamp(lat + dy / this.px, -85, 85);
    this.settle();
  }

  grab(x: number, y: number): void {
    const [lon, lat] = this.toWorld(x, y);
    this.anchor = { x, y, lon, lat };
    this.velocity = { x: 0, y: 0 };
    this.flight = null;
    this.aim = this.turn = null;
    this.zoomAnchor = null;
    this.goal = this.scale;
    if (!this.planet) this.want = null;
  }

  drag(x: number, y: number, dt: number): void {
    if (!this.anchor) return;
    const dx = x - this.anchor.x;
    const dy = y - this.anchor.y;
    if (dt > 0) {
      // Blend, so that one jittery pointer event does not decide the throw.
      const k = Math.min(1, dt / 0.05);
      this.velocity.x += (dx / dt - this.velocity.x) * k;
      this.velocity.y += (dy / dt - this.velocity.y) * k;
    }
    this.anchor.x = x;
    this.anchor.y = y;
    this.dragged = this.clock;
    if (this.planet) this.spin(dx, dy);
    else this.pin(this.anchor.lon, this.anchor.lat, x, y);
  }

  release(): void {
    this.anchor = null;
    // A planet held still before it is let go stays still.
    if (this.planet && this.clock - this.dragged > 0.1) this.velocity = { x: 0, y: 0 };
  }

  /** The view of the planet at a scale that keeps a place under a point of the screen. */
  private holding(aim: { x: number; y: number; lon: number; lat: number }, scale: number): { lon: number; lat: number } {
    const kept = { scale: this.scale, lon: this.lon, lat: this.lat, want: this.want };
    this.scale = scale;
    this.settle();
    // No simple formula turns this round, so walk there: move by what is still missing.
    for (let i = 0; i < 12; i++) {
      const seen = this.see(aim.x, aim.y);
      if (!seen) break;
      this.lon += wrapLon(aim.lon - seen[0]) * 0.7;
      this.want = (this.want ?? this.lat) + (aim.lat - seen[1]) * 0.7;
      this.settle();
    }
    const found = { lon: this.lon, lat: this.want ?? this.lat };
    Object.assign(this, kept);
    return found;
  }

  /** Zooms about a screen point; the change is eased in `update`. */
  zoomAt(x: number, y: number, factor: number): void {
    this.flight = null;
    this.velocity = { x: 0, y: 0 };
    const goal = clamp(this.goal * factor, this.outerScale, MAX_SCALE);
    this.zoomed = { at: this.clock, out: factor < 1 };
    // A zoom in from the planet carries on holding its place until it has caught up with it.
    if (this.planet || goal < this.minScale * 0.999 || (factor > 1 && this.turn)) {
      // The planet shrinks about its middle, and grows about the place under the pointer.
      this.want ??= this.lat;
      this.zoomAnchor = null;
      if (factor < 1) {
        this.aim = this.turn = null;
      } else {
        // The place is chosen once, not at every notch, or the planet would chase its own turning.
        if (!this.aim || Math.hypot(x - this.aim.x, y - this.aim.y) > 24) {
          const at = this.see(x, y);
          this.aim = at ? { x, y, lon: at[0], lat: at[1] } : null;
        }
        if (this.aim) this.turn = this.holding(this.aim, goal);
      }
    } else {
      // Zooming out remembers where you were looking; zooming in starts afresh.
      if (factor < 1) this.want ??= this.lat;
      else this.want = null;
      this.aim = this.turn = null;
      const [lon, lat] = this.toWorld(x, y);
      this.zoomAnchor = { x, y, lon, lat };
    }
    this.goal = goal;
  }
  private zoomAnchor: { x: number; y: number; lon: number; lat: number } | null = null;

  /** The last zoom request reached the closest view; more wheel from here dives into a street. */
  get atClosest(): boolean {
    return this.goal >= MAX_SCALE * 0.999;
  }

  panBy(dx: number, dy: number): void {
    this.flight = null;
    this.aim = this.turn = null;
    if (this.planet) return this.spin(-dx, -dy);
    const [lon, lat] = this.toWorld(this.width / 2 + dx, this.height / 2 + dy);
    this.pin(lon, lat, this.width / 2, this.height / 2);
  }

  /** The screen point flights bring a place to: the middle of what the panels leave free. */
  get focus(): [number, number] {
    return [(this.inset.left + this.width - this.inset.right) / 2, (this.inset.top + this.height - this.inset.bottom) / 2];
  }

  flyTo(lon: number, lat: number, scale = this.scale, seconds = 1.6): void {
    const target = clamp(scale, this.outerScale, MAX_SCALE);
    this.velocity = { x: 0, y: 0 };
    this.zoomAnchor = null;
    this.aim = this.turn = null;
    this.zoomed = null;
    // Aim so that the place lands on the focus point, not under a panel. The planet turns it to
    // its own middle, which no panel covers.
    const [fx, fy] = this.focus;
    const far = target < this.minScale * 0.999;
    const toLat = far ? lat : lat + (fy - this.height / 2) / target;
    const toLon = far ? lon : lon - (fx - this.width / 2) / (target * Camera.stretch(target, toLat));
    const fromLat = this.planet ? (this.want ?? this.lat) : this.lat;
    const dLon = wrapLon(toLon - this.lon);
    const pixels = Math.hypot(dLon * this.scaleX, (toLat - fromLat) * this.px);
    const lift = clamp(Math.log2(pixels / Math.max(this.width, this.height) + 1), 0, 4);
    this.goal = target;
    if (seconds <= 0) {
      this.scale = target;
      this.want = toLat;
      this.lon = this.lon + dLon;
      this.flight = null;
      this.settle();
      if (!far) this.want = null;
      return;
    }
    this.flight = { from: [this.lon, fromLat, Math.log2(this.scale)], to: [this.lon + dLon, toLat, Math.log2(target)], start: this.clock, duration: seconds * (1 + lift * 0.25), lift };
  }

  get moving(): boolean {
    return this.flight !== null || this.turn !== null || Math.abs(this.goal - this.scale) > this.scale * 1e-4 || Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 1;
  }

  /** A zoom that stops half way between map and planet carries on the way it was going. */
  private rest(): void {
    const zoomed = this.zoomed;
    if (!zoomed || this.anchor || this.clock - zoomed.at < SETTLE_AFTER) return;
    this.zoomed = null;
    const t = this.progress(this.goal);
    if (t <= 0 || t >= 1) return;
    this.goal = t > (zoomed.out ? 0.12 : 0.88) ? this.globeScale : this.minScale;
    if (this.goal < this.minScale) this.want ??= this.lat;
  }

  /** `pin` for a zoom, which must not forget where a zoom out started. */
  private pinKeeping(lon: number, lat: number, x: number, y: number): void {
    const want = this.want;
    this.pin(lon, lat, x, y);
    this.want = want;
  }

  /** Advances easing, flights and the throw after a drag. Returns whether the view changed. */
  update(dt: number): boolean {
    this.clock += dt;
    const before = this.seen;
    if (this.flight) {
      const f = this.flight;
      const t = clamp((this.clock - f.start) / f.duration, 0, 1);
      const e = t * t * t * (t * (6 * t - 15) + 10);
      // A flight between two places on the flat map stays on it.
      const floor = Math.min(f.from[2], f.to[2], Math.log2(this.minScale));
      this.scale = 2 ** Math.max(floor, f.from[2] + (f.to[2] - f.from[2]) * e - f.lift * Math.sin(Math.PI * e));
      this.want = f.from[1] + (f.to[1] - f.from[1]) * e;
      this.lon = f.from[0] + (f.to[0] - f.from[0]) * e;
      this.settle();
      if (t >= 1) {
        this.flight = null;
        if (!this.planet) this.want = null;
      }
    } else {
      this.rest();
      if (this.turn) {
        const step = 1 - Math.exp(-dt / 0.1);
        const lat = this.want ?? this.lat;
        const dLon = wrapLon(this.turn.lon - this.lon);
        const dLat = this.turn.lat - lat;
        this.lon += dLon * step;
        this.want = lat + dLat * step;
        this.settle();
        if (Math.abs(dLon) + Math.abs(dLat) < 0.05) this.turn = null;
      }
      if (Math.abs(this.goal - this.scale) > this.scale * 1e-4) {
        const a = this.zoomAnchor ?? { x: this.width / 2, y: this.height / 2, lon: this.lon, lat: this.lat };
        // The change between map and planet is slow enough to be watched.
        const curling = Math.min(this.goal, this.scale) < this.minScale * 0.999 && Math.max(this.goal, this.scale) > this.globeScale * 1.001;
        this.scale = 2 ** (Math.log2(this.goal) + (Math.log2(this.scale) - Math.log2(this.goal)) * Math.exp(-dt / (curling ? 0.2 : 0.085)));
        if (Math.abs(this.goal - this.scale) <= this.scale * 1e-4) this.scale = this.goal;
        if (this.planet) this.zoomAnchor = null;
        if (this.planet || (this.want !== null && !this.zoomAnchor)) this.settle();
        else this.pinKeeping(a.lon, a.lat, a.x, a.y);
        if (this.anchor && !this.planet) {
          this.anchor.lon = this.toWorld(this.anchor.x, this.anchor.y)[0];
          this.anchor.lat = this.toWorld(this.anchor.x, this.anchor.y)[1];
        }
      }
      if (!this.anchor && Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 1) {
        let friction = Math.exp(-dt * 4.5);
        if (this.planet) {
          this.spin(this.velocity.x * dt, this.velocity.y * dt);
          // A planet keeps turning a little longer than a sheet keeps sliding.
          friction = Math.exp(-dt * 3.4);
        } else {
          const [lon, lat] = this.toWorld(this.width / 2 - this.velocity.x * dt, this.height / 2 - this.velocity.y * dt);
          this.pin(lon, lat, this.width / 2, this.height / 2);
        }
        this.velocity.x *= friction;
        this.velocity.y *= friction;
      }
    }
    // Compared with the last call, so that changes made between frames count too.
    this.seen = [this.lon, this.lat, this.scale, this.width, this.height];
    return before.some((v, i) => v !== this.seen[i]);
  }
  private seen = [0, 0, 0, 0, 0];

  /** The view as it can be stored and restored. */
  get view(): { lon: number; lat: number; scale: number } {
    return { lon: this.lon, lat: this.planet ? (this.want ?? this.lat) : this.lat, scale: this.scale };
  }

  set view(v: { lon: number; lat: number; scale: number }) {
    this.flight = null;
    this.zoomAnchor = null;
    this.aim = this.turn = null;
    this.zoomed = null;
    this.velocity = { x: 0, y: 0 };
    this.scale = this.goal = clamp(v.scale > 0 ? v.scale : this.minScale, this.outerScale, MAX_SCALE);
    this.want = null;
    this.lat = v.lat;
    this.lon = v.lon;
    this.settle();
  }
}
