/**
 * The map's view. The projection is the plain grid (longitude across, latitude up) at world zoom,
 * and narrows towards the true shape of the land around the view's own latitude as you zoom in, so
 * that Europe is not twice as wide as it should be once you are close enough to care.
 */

/** Screen pixels per degree of latitude when a region a few cells across fills the view. */
export const MAX_SCALE = 1000;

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
  /** Screen pixels per degree of latitude. */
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

  /** The scale at which the whole planet is in view. */
  get minScale(): number {
    return Math.min(this.width / 360, this.height / 180);
  }

  /** Horizontal pixels per degree of longitude. */
  get scaleX(): number {
    return this.scale * Camera.stretch(this.scale, this.lat);
  }

  static stretch(scale: number, lat: number): number {
    return 1 + (Math.max(0.34, Math.cos((lat * Math.PI) / 180)) - 1) * smooth(5, 26, scale);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.goal = clamp(this.goal, this.minScale, MAX_SCALE);
    this.scale = clamp(this.scale, this.minScale, MAX_SCALE);
    this.settle();
  }

  /** Where a place is on screen, using the copy of the world nearest the view's centre. */
  toScreen(lon: number, lat: number): [number, number] {
    return [this.width / 2 + wrapLon(lon - this.lon) * this.scaleX, this.height / 2 + (this.lat - lat) * this.scale];
  }

  toWorld(x: number, y: number): [number, number] {
    return [wrapLon(this.lon + (x - this.width / 2) / this.scaleX), this.lat - (y - this.height / 2) / this.scale];
  }

  /** Moves the view so that a place sits under a screen point. Latitude first: the stretch depends on it. */
  private pin(lon: number, lat: number, x: number, y: number): void {
    this.lat = lat + (y - this.height / 2) / this.scale;
    this.settle();
    this.lon = wrapLon(lon - (x - this.width / 2) / this.scaleX);
  }

  /** Keeps the world on screen and the longitude in range. */
  private settle(): void {
    const half = this.height / 2;
    const top = 90 - (half - this.inset.top) / this.scale;
    const bottom = -90 + (half - this.inset.bottom) / this.scale;
    this.lat = top >= bottom ? clamp(this.lat, bottom, top) : (top + bottom) / 2;
    this.lon = wrapLon(this.lon);
  }

  grab(x: number, y: number): void {
    const [lon, lat] = this.toWorld(x, y);
    this.anchor = { x, y, lon, lat };
    this.velocity = { x: 0, y: 0 };
    this.flight = null;
    this.goal = this.scale;
  }

  drag(x: number, y: number, dt: number): void {
    if (!this.anchor) return;
    if (dt > 0) {
      // Blend, so that one jittery pointer event does not decide the throw.
      const k = Math.min(1, dt / 0.05);
      this.velocity.x += ((x - this.anchor.x) / dt - this.velocity.x) * k;
      this.velocity.y += ((y - this.anchor.y) / dt - this.velocity.y) * k;
    }
    this.anchor.x = x;
    this.anchor.y = y;
    this.pin(this.anchor.lon, this.anchor.lat, x, y);
  }

  release(): void {
    this.anchor = null;
  }

  /** Zooms about a screen point; the change is eased in `update`. */
  zoomAt(x: number, y: number, factor: number): void {
    this.flight = null;
    this.velocity = { x: 0, y: 0 };
    const [lon, lat] = this.toWorld(x, y);
    this.zoomAnchor = { x, y, lon, lat };
    this.goal = clamp(this.goal * factor, this.minScale, MAX_SCALE);
  }
  private zoomAnchor: { x: number; y: number; lon: number; lat: number } | null = null;

  /** The last zoom request reached the closest view; more wheel from here dives into a street. */
  get atClosest(): boolean {
    return this.goal >= MAX_SCALE * 0.999;
  }

  panBy(dx: number, dy: number): void {
    this.flight = null;
    const [lon, lat] = this.toWorld(this.width / 2 + dx, this.height / 2 + dy);
    this.pin(lon, lat, this.width / 2, this.height / 2);
  }

  /** The screen point flights bring a place to: the middle of what the panels leave free. */
  get focus(): [number, number] {
    return [(this.inset.left + this.width - this.inset.right) / 2, (this.inset.top + this.height - this.inset.bottom) / 2];
  }

  flyTo(lon: number, lat: number, scale = this.scale, seconds = 1.6): void {
    const target = clamp(scale, this.minScale, MAX_SCALE);
    this.velocity = { x: 0, y: 0 };
    this.zoomAnchor = null;
    // Aim so that the place lands on the focus point, not under a panel.
    const [fx, fy] = this.focus;
    const toLat = lat + (fy - this.height / 2) / target;
    const toLon = lon - (fx - this.width / 2) / (target * Camera.stretch(target, toLat));
    const dLon = wrapLon(toLon - this.lon);
    const pixels = Math.hypot(dLon * this.scaleX, (toLat - this.lat) * this.scale);
    const lift = clamp(Math.log2(pixels / Math.max(this.width, this.height) + 1), 0, 4);
    this.goal = target;
    if (seconds <= 0) {
      this.scale = target;
      this.lat = toLat;
      this.lon = this.lon + dLon;
      this.flight = null;
      this.settle();
      return;
    }
    this.flight = { from: [this.lon, this.lat, Math.log2(this.scale)], to: [this.lon + dLon, toLat, Math.log2(target)], start: this.clock, duration: seconds * (1 + lift * 0.25), lift };
  }

  get moving(): boolean {
    return this.flight !== null || Math.abs(this.goal - this.scale) > this.scale * 1e-4 || Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 1;
  }

  /** Advances easing, flights and the throw after a drag. Returns whether the view changed. */
  update(dt: number): boolean {
    this.clock += dt;
    const before = this.seen;
    if (this.flight) {
      const f = this.flight;
      const t = clamp((this.clock - f.start) / f.duration, 0, 1);
      const e = t * t * t * (t * (6 * t - 15) + 10);
      const minLog = Math.log2(this.minScale);
      this.scale = 2 ** Math.max(minLog, f.from[2] + (f.to[2] - f.from[2]) * e - f.lift * Math.sin(Math.PI * e));
      this.lat = f.from[1] + (f.to[1] - f.from[1]) * e;
      this.lon = f.from[0] + (f.to[0] - f.from[0]) * e;
      this.settle();
      if (t >= 1) this.flight = null;
    } else {
      if (Math.abs(this.goal - this.scale) > this.scale * 1e-4) {
        const a = this.zoomAnchor ?? { x: this.width / 2, y: this.height / 2, lon: this.lon, lat: this.lat };
        this.scale = 2 ** (Math.log2(this.goal) + (Math.log2(this.scale) - Math.log2(this.goal)) * Math.exp(-dt / 0.085));
        if (Math.abs(this.goal - this.scale) <= this.scale * 1e-4) this.scale = this.goal;
        this.pin(a.lon, a.lat, a.x, a.y);
        if (this.anchor) {
          this.anchor.lon = this.toWorld(this.anchor.x, this.anchor.y)[0];
          this.anchor.lat = this.toWorld(this.anchor.x, this.anchor.y)[1];
        }
      }
      if (!this.anchor && Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 1) {
        const [lon, lat] = this.toWorld(this.width / 2 - this.velocity.x * dt, this.height / 2 - this.velocity.y * dt);
        this.pin(lon, lat, this.width / 2, this.height / 2);
        const friction = Math.exp(-dt * 4.5);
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
    return { lon: this.lon, lat: this.lat, scale: this.scale };
  }

  set view(v: { lon: number; lat: number; scale: number }) {
    this.flight = null;
    this.zoomAnchor = null;
    this.velocity = { x: 0, y: 0 };
    this.scale = this.goal = clamp(v.scale, this.minScale, MAX_SCALE);
    this.lat = v.lat;
    this.lon = v.lon;
    this.settle();
  }
}
