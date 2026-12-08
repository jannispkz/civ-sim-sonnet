/** Where the viewer is looking. Positions are in tiles, zoom in screen pixels per tile. */
export class Camera {
  x = 0;
  y = 0;
  zoom = 4;
  /** Size of the view in CSS pixels. */
  width = 800;
  height = 600;
  readonly maxZoom = 96;
  private worldW: number;
  private worldH: number;
  private flight: { x: number; y: number; zoom: number } | null = null;

  constructor(worldW: number, worldH: number) {
    this.worldW = worldW;
    this.worldH = worldH;
    this.x = worldW / 2;
    this.y = worldH / 2;
  }

  get minZoom(): number {
    return Math.min(this.width / this.worldW, this.height / this.worldH) * 0.92;
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.clamp();
  }

  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.zoom + this.width / 2, (wy - this.y) * this.zoom + this.height / 2];
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [(sx - this.width / 2) / this.zoom + this.x, (sy - this.height / 2) / this.zoom + this.y];
  }

  pan(dx: number, dy: number): void {
    this.flight = null;
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
    this.clamp();
  }

  /** Zoom while keeping the point under the cursor still. */
  zoomAt(factor: number, sx: number, sy: number): void {
    this.flight = null;
    const [wx, wy] = this.toWorld(sx, sy);
    this.zoom *= factor;
    this.clamp();
    this.x = wx - (sx - this.width / 2) / this.zoom;
    this.y = wy - (sy - this.height / 2) / this.zoom;
    this.clamp();
  }

  /** Change zoom without moving the centre, used while following someone. */
  zoomBy(factor: number): void {
    this.flight = null;
    this.zoom *= factor;
    this.clamp();
  }

  flyTo(x: number, y: number, zoom = this.zoom): void {
    this.flight = { x, y, zoom: Math.max(this.minZoom, Math.min(this.maxZoom, zoom)) };
  }

  jumpTo(x: number, y: number, zoom = this.zoom): void {
    this.flight = null;
    this.x = x;
    this.y = y;
    this.zoom = zoom;
    this.clamp();
  }

  stop(): void {
    this.flight = null;
  }

  /** Ease towards a moving target, such as a person being followed. */
  track(x: number, y: number, seconds: number): void {
    if (this.flight) {
      this.flight.x = x;
      this.flight.y = y;
      return;
    }
    const k = 1 - Math.exp(-seconds * 7);
    // Keep up with fast walkers instead of letting them leave the view.
    const far = Math.hypot(x - this.x, y - this.y) * this.zoom > Math.min(this.width, this.height) * 0.3;
    this.x += (x - this.x) * (far ? Math.min(1, k * 3) : k);
    this.y += (y - this.y) * (far ? Math.min(1, k * 3) : k);
    this.clamp();
  }

  update(seconds: number): void {
    const goal = this.flight;
    if (!goal) return;
    const k = 1 - Math.exp(-seconds * 5.5);
    this.x += (goal.x - this.x) * k;
    this.y += (goal.y - this.y) * k;
    this.zoom *= Math.exp(Math.log(goal.zoom / this.zoom) * k);
    if (Math.abs(goal.x - this.x) < 0.05 && Math.abs(goal.y - this.y) < 0.05 && Math.abs(goal.zoom / this.zoom - 1) < 0.01) this.flight = null;
  }

  private clamp(): void {
    this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom));
    this.x = Math.max(0, Math.min(this.worldW, this.x));
    this.y = Math.max(0, Math.min(this.worldH, this.y));
  }
}
