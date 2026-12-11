/**
 * The view of another world from orbit: a globe that is turned by dragging and grows under the
 * wheel. The sums are the Earth's own (`atlas/globe.ts`) with the planet always whole.
 */
import { project, unproject, type Globe, type Projected } from '../atlas/globe.ts';
import { wrapLon } from '../atlas/camera.ts';

const RAD = Math.PI / 180;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** The globe at rest fills this share of the smaller side of the view, as a radius. */
const WHOLE = 0.38;
const FARTHEST = 0.7;
export const CLOSEST = 14;

export class OrbitCamera {
  lon = 0;
  lat = 8;
  width = 1280;
  height = 720;
  /** The planet's radius in screen pixels. */
  radius = 0;
  private goal = 0;
  private flight: { from: [number, number, number]; to: [number, number, number]; at: number; seconds: number } | null = null;
  private velocity = { x: 0, y: 0 };
  private held = false;

  get whole(): number {
    return Math.min(this.width, this.height) * WHOLE;
  }

  resize(width: number, height: number): void {
    const before = this.whole;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const k = this.radius ? this.whole / before : 0;
    this.radius = k ? this.radius * k : this.whole;
    this.goal = k ? this.goal * k : this.radius;
    if (this.flight) this.flight = null;
  }

  private get globe(): Globe {
    return { curl: 1, lon: this.lon, lat: this.lat, scale: this.radius * RAD, stretch: 1 };
  }

  /** Where a place is on screen, and whether it faces the viewer. */
  locate(lat: number, lon: number): Projected {
    const p = project(this.globe, lon, lat);
    return { x: this.width / 2 + p.x, y: this.height / 2 - p.y, facing: p.facing };
  }

  /** The place under a screen point as [lat, lon], or null in the sky. */
  see(x: number, y: number): [number, number] | null {
    const seen = unproject(this.globe, x - this.width / 2, this.height / 2 - y);
    return seen ? [seen[1], seen[0]] : null;
  }

  private turn(dx: number, dy: number): void {
    const per = 1 / this.radius / RAD;
    this.lon = wrapLon(this.lon - (dx * per) / Math.max(0.2, Math.cos(this.lat * RAD)));
    this.lat = clamp(this.lat + dy * per, -90, 90);
  }

  grab(): void {
    this.held = true;
    this.flight = null;
    this.velocity = { x: 0, y: 0 };
  }

  drag(dx: number, dy: number, dt: number): void {
    this.flight = null;
    this.turn(dx, dy);
    if (dt > 0) this.velocity = { x: dx / dt, y: dy / dt };
  }

  release(): void {
    this.held = false;
  }

  /** Grows or shrinks the planet, leaning towards what is under the pointer on the way in. */
  zoomAt(x: number, y: number, factor: number): void {
    this.flight = null;
    const goal = clamp(this.goal * factor, this.whole * FARTHEST, this.whole * CLOSEST);
    if (goal > this.goal) {
      const under = this.see(x, y);
      if (under) {
        const lean = 1 - this.goal / goal;
        this.lat = clamp(this.lat + (under[0] - this.lat) * lean, -90, 90);
        this.lon = wrapLon(this.lon + wrapLon(under[1] - this.lon) * lean);
      }
    }
    this.goal = goal;
  }

  /** How near the closest view the wheel has been asked to go, 0 to 1. */
  get deep(): boolean {
    return this.goal >= this.whole * CLOSEST * 0.999;
  }

  flyTo(lat: number, lon: number, radius: number, seconds = 1.2): void {
    const to: [number, number, number] = [this.lon + wrapLon(lon - this.lon), clamp(lat, -90, 90), Math.log(clamp(radius, this.whole * FARTHEST, this.whole * CLOSEST))];
    this.velocity = { x: 0, y: 0 };
    this.goal = Math.exp(to[2]);
    if (seconds <= 0) {
      [this.lon, this.lat, this.radius, this.flight] = [wrapLon(to[0]), to[1], this.goal, null];
      return;
    }
    this.flight = { from: [this.lon, this.lat, Math.log(this.radius)], to, at: 0, seconds };
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  update(dt: number): void {
    const f = this.flight;
    if (f) {
      f.at = Math.min(1, f.at + dt / f.seconds);
      const e = f.at * f.at * (3 - 2 * f.at);
      this.lon = wrapLon(f.from[0] + (f.to[0] - f.from[0]) * e);
      this.lat = f.from[1] + (f.to[1] - f.from[1]) * e;
      this.radius = Math.exp(f.from[2] + (f.to[2] - f.from[2]) * e);
      if (f.at >= 1) this.flight = null;
      return;
    }
    this.radius += (this.goal - this.radius) * Math.min(1, dt * 11);
    if (!this.held && Math.abs(this.velocity.x) + Math.abs(this.velocity.y) > 2) {
      this.turn(this.velocity.x * dt, this.velocity.y * dt);
      const friction = Math.exp(-dt * 3.4);
      this.velocity.x *= friction;
      this.velocity.y *= friction;
    }
  }
}
