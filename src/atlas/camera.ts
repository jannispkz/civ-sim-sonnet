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
export const ATLAS_SCALE = 1000;
/** The closest the view goes, where one person stands tall enough to be picked out. */
export const MAX_SCALE = 70000;
/** How much a long flight close to the ground pulls back on the way (van Wijk and Nuij's rho). */
const RHO = 1.42;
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
  /** Close to the ground the flight keeps the speed on screen even: see `sweep`. */
  sweep: Sweep | null;
}

/** At a share of the flight: how far along the way, and the log2 of the scale. */
type Sweep = (t: number) => [number, number];

/**
 * A pan and zoom that looks equally quick all the way (van Wijk and Nuij). `w` is the width of the
 * view in degrees and `far` the way to go, also in degrees. Returns the path and its length.
 */
function sweep(w0: number, w1: number, far: number, width: number): { at: Sweep; length: number } {
  const rho2 = RHO * RHO;
  if (far < w0 * 1e-6) {
    const length = Math.abs(Math.log(w1 / w0)) / RHO;
    return { at: (t) => [t, Math.log2(width / (w0 * (w1 / w0) ** t))], length };
  }
  const b = (w: number, sign: number) => (w1 * w1 - w0 * w0 + sign * rho2 * rho2 * far * far) / (2 * w * rho2 * far);
  const r = (v: number) => -Math.asinh(v);
  const r0 = r(b(w0, 1));
  const r1 = r(b(w1, -1));
  const length = (r1 - r0) / RHO;
  return {
    at: (t) => {
      const s = t * length;
      const along = ((w0 / rho2) * (Math.cosh(r0) * Math.tanh(RHO * s + r0) - Math.sinh(r0))) / far;
      return [along, Math.log2((width * Math.cosh(RHO * s + r0)) / (w0 * Math.cosh(r0)))];
    },
    length,
  };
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
  /** The closest the view may go now. Lowered while the past is on show. */
  ceiling = MAX_SCALE;
  /** The place the view stays on while it moves, or null. A drag, a pan or a flight lets it go. */
  tracked: { lon: number; lat: number } | null = null;
  /** Flights are over at once: for those who asked to be spared the motion, while the app has the camera. */
  cuts = false;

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
    this.goal = clamp(keep(this.goal), this.outerScale, this.ceiling);
    this.scale = clamp(keep(this.scale), this.outerScale, this.ceiling);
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
    // A press that wavers a pixel or two is still a click.
    if (this.tracked && Math.hypot(dx, dy) > 3) this.tracked = null;
    if (this.tracked) return;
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
    const goal = clamp(this.goal * factor, this.outerScale, this.ceiling);
    // Zooming keeps whoever is followed where they are on screen.
    if (this.tracked) [x, y] = this.toScreen(this.tracked.lon, this.tracked.lat);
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

  /** Keeps the view on a place that moves, easing it to the focus. Call it every frame. */
  track(lon: number, lat: number, dt: number): void {
    this.tracked = { lon, lat };
    if (this.flight || this.planet) return;
    const [x, y] = this.toScreen(lon, lat);
    const [fx, fy] = this.focus;
    const left = Math.exp(-dt * 7);
    if (Math.hypot(x - fx, y - fy) < 0.5) return;
    this.zoomAnchor = null;
    this.pin(lon, lat, fx + (x - fx) * left, fy + (y - fy) * left);
  }

  /** Brings the view no closer than a scale until told otherwise. */
  limit(ceiling: number): void {
    this.ceiling = ceiling;
    if (this.goal <= ceiling && this.scale <= ceiling) return;
    const [x, y] = this.focus;
    const [lon, lat] = this.toWorld(x, y);
    this.flyTo(lon, lat, ceiling, 0.7);
  }

  panBy(dx: number, dy: number): void {
    this.flight = null;
    this.tracked = null;
    this.aim = this.turn = null;
    if (this.planet) return this.spin(-dx, -dy);
    const [lon, lat] = this.toWorld(this.width / 2 + dx, this.height / 2 + dy);
    this.pin(lon, lat, this.width / 2, this.height / 2);
  }

  /** The screen point flights bring a place to: the middle of what the panels leave free. */
  get focus(): [number, number] {
    return [(this.inset.left + this.width - this.inset.right) / 2, (this.inset.top + this.height - this.inset.bottom) / 2];
  }

  /** Takes note of what the panels cover now. A flight under way ends in the middle of what is left free. */
  clear(inset: Inset): void {
    const [x, y] = this.focus;
    this.inset = inset;
    const { flight } = this;
    if (!flight) return;
    const target = 2 ** flight.to[2];
    // The planet is brought to its own middle, which no panel covers.
    if (target < this.minScale * 0.999) return;
    const [fx, fy] = this.focus;
    const lat = flight.to[1] + (fy - y) / target;
    flight.to = [flight.to[0] - (fx - x) / (target * Camera.stretch(target, lat)), lat, flight.to[2]];
  }

  /** Brings a place that a panel covers into what the panels leave free, and comes no closer. */
  uncover(lon: number, lat: number): void {
    if (this.flight) return;
    const { x, y } = this.locate(lon, lat);
    const { inset } = this;
    const room = 24;
    if (x >= inset.left + room && x <= this.width - inset.right - room && y >= inset.top + room && y <= this.height - inset.bottom - room) return;
    if (!this.planet) return this.flyTo(lon, lat, this.scale, 0.6);
    this.velocity = { x: 0, y: 0 };
    this.aim = this.zoomAnchor = null;
    this.goal = this.scale;
    const [fx, fy] = this.focus;
    this.turn = this.holding({ x: fx, y: fy, lon, lat }, this.scale);
  }

  flyTo(lon: number, lat: number, scale = this.scale, seconds = 1.6): void {
    const target = clamp(scale, this.outerScale, this.ceiling);
    this.tracked = null;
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
    let lift = clamp(Math.log2(pixels / Math.max(this.width, this.height) + 1), 0, 4);
    this.goal = target;
    if (seconds <= 0 || this.cuts) {
      this.scale = target;
      this.want = toLat;
      this.lon = this.lon + dLon;
      this.flight = null;
      this.settle();
      if (!far) this.want = null;
      return;
    }
    let duration = seconds * (1 + lift * 0.25);
    let close: Sweep | null = null;
    if (!this.planet && !far && Math.max(this.scale, target) > ATLAS_SCALE) {
      const path = sweep(this.width / this.scale, this.width / target, Math.hypot(dLon * Camera.stretch(ATLAS_SCALE, toLat), toLat - fromLat), this.width);
      close = path.at;
      duration = clamp(path.length * 0.4, Math.min(seconds, 0.7), 4.5);
      lift = 0;
    }
    this.flight = { from: [this.lon, fromLat, Math.log2(this.scale)], to: [this.lon + dLon, toLat, Math.log2(target)], start: this.clock, duration, lift, sweep: close };
  }

  /** Stops where it is, whatever it was on its way to. */
  halt(): void {
    this.grab(...this.focus);
    this.release();
    this.tracked = null;
  }

  /** On the way somewhere by itself. */
  get flying(): boolean {
    return this.flight !== null;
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
      const [along, zoom] = f.sweep && t < 1 ? f.sweep(e) : [e, f.from[2] + (f.to[2] - f.from[2]) * e - f.lift * Math.sin(Math.PI * e)];
      this.scale = 2 ** Math.max(floor, zoom);
      this.want = f.from[1] + (f.to[1] - f.from[1]) * along;
      this.lon = f.from[0] + (f.to[0] - f.from[0]) * along;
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
    this.tracked = null;
    this.zoomAnchor = null;
    this.aim = this.turn = null;
    this.zoomed = null;
    this.velocity = { x: 0, y: 0 };
    this.scale = this.goal = clamp(v.scale > 0 ? v.scale : this.minScale, this.outerScale, this.ceiling);
    this.want = null;
    this.lat = v.lat;
    this.lon = v.lon;
    this.settle();
  }
}
