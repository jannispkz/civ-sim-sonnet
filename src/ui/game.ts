/** Runs the world on screen: the clock, the camera, what is selected, and input. */
import { Renderer, type Pick } from '../render/renderer.ts';
import { clearSprites } from '../render/sprites.ts';
import { A } from '../sim/activities.ts';
import type { ChronicleEvent } from '../sim/chronicle.ts';
import { Sim, type SimOptions } from '../sim/sim.ts';
import type { Person } from '../sim/types.ts';
import { saveWorld } from './save.ts';

export interface Speed {
  label: string;
  hint: string;
  /** Simulated minutes per real second, in full detail. */
  minutes?: number;
  /** Simulated days per real second, fast forwarding. */
  days?: number;
}

export const SPEEDS: Speed[] = [
  { label: 'Pause', hint: 'Time stands still' },
  { label: '1 min', hint: 'One minute passes each second', minutes: 1 },
  { label: '5 min', hint: 'Five minutes each second', minutes: 5 },
  { label: '20 min', hint: 'Twenty minutes each second', minutes: 20 },
  { label: '2 hours', hint: 'Two hours each second', minutes: 120 },
  { label: '1 day', hint: 'A day each second', days: 1 },
  { label: '1 month', hint: 'A month each second', days: 30 },
  { label: '1 year', hint: 'A year each second', days: 365 },
  { label: 'Max', hint: 'As fast as this computer can go', days: Infinity },
];

export const FOLLOW_SPEED = 2;
const FOLLOW_ZOOM = 46;
/** Saving a crowded world stalls the page for a moment, so it happens seldom. */
const AUTOSAVE_MS = 3 * 60 * 1000;

const makeCanvas = (w: number, h: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
};

export class Game {
  sim!: Sim;
  renderer!: Renderer;
  speed = 2;
  private lastSpeed = 2;
  /** Selected person (living or dead), or -1. */
  selected = -1;
  settlement = -1;
  following = false;
  /** Hurry through the hours the followed person sleeps. */
  skipSleep = true;
  hover: Pick | null = null;
  /** True while fast forwarding cannot keep up with the chosen speed. */
  behind = false;

  private canvas: HTMLCanvasElement | null = null;
  private minimap: HTMLCanvasElement | null = null;
  private accumulator = 0;
  private alpha = 1;
  private raf = 0;
  private last = 0;
  private lastPublish = 0;
  private lastMinimap = 0;
  private lastSave = 0;
  private saving = false;
  private listeners = new Set<() => void>();
  private pointers = new Map<number, { x: number; y: number }>();
  private dragged = 0;
  private pinch = 0;
  private mouse: { x: number; y: number } | null = null;
  private keys = new Set<string>();
  private cleanup: (() => void)[] = [];

  constructor(sim: Sim) {
    this.load(sim);
  }

  load(sim: Sim): void {
    clearSprites();
    this.sim = sim;
    this.renderer = new Renderer(sim, makeCanvas);
    this.selected = -1;
    this.settlement = -1;
    this.following = false;
    this.hover = null;
    this.accumulator = 0;
    if (this.canvas) this.resize();
    this.overview();
    this.publish();
  }

  newWorld(opts: SimOptions): void {
    this.load(Sim.create(opts));
    this.speed = this.lastSpeed = 2;
    this.save();
    this.publish();
  }

  /** Look over the largest community. */
  private overview(): void {
    const at = this.renderer.firstView();
    this.renderer.camera.jumpTo(at.x, at.y, 22);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(): void {
    for (const l of this.listeners) l();
  }

  /* ---------- Choosing what to look at ---------- */

  setSpeed(speed: number): void {
    const next = Math.max(0, Math.min(SPEEDS.length - 1, speed));
    if (next > 0) this.lastSpeed = next;
    const leavingFastForward = !SPEEDS[next].days && this.sim.mode === 'macro';
    this.speed = next;
    this.accumulator = 0;
    if (leavingFastForward) this.sim.resume();
    this.publish();
  }

  togglePause(): void {
    this.setSpeed(this.speed === 0 ? this.lastSpeed : 0);
  }

  /** Select someone and follow them through their day. */
  follow(id: number): void {
    const sim = this.sim;
    this.selected = id;
    this.settlement = -1;
    const p = sim.people.get(id);
    if (!p) {
      this.following = false;
      this.publish();
      return;
    }
    // Watching one person only makes sense at a human pace.
    if (SPEEDS[this.speed].days) this.setSpeed(FOLLOW_SPEED);
    else if (sim.mode === 'macro') sim.resume();
    this.following = true;
    const camera = this.renderer.camera;
    const zoom = Math.max(camera.zoom, FOLLOW_ZOOM);
    camera.flyTo(p.x, p.y - 0.4 + this.lift(zoom), zoom);
    this.publish();
  }

  stopFollowing(): void {
    this.following = false;
    this.publish();
  }

  deselect(): void {
    this.selected = -1;
    this.settlement = -1;
    this.following = false;
    this.publish();
  }

  showSettlement(id: number, fly = true): void {
    const s = this.sim.settlements.get(id);
    if (!s) return;
    this.settlement = id;
    this.selected = -1;
    this.following = false;
    if (fly) {
      const zoom = Math.max(14, Math.min(26, this.renderer.camera.zoom));
      this.renderer.camera.flyTo(s.x + 0.5, s.y + 0.5 + this.lift(zoom), zoom);
    }
    this.publish();
  }

  /** On narrow screens a panel covers the lower half, so what we watch sits above it. */
  private lift(zoom: number): number {
    const camera = this.renderer.camera;
    return camera.width <= 900 ? (camera.height * 0.21) / zoom : 0;
  }

  flyTo(x: number, y: number, zoom = 24): void {
    this.following = false;
    this.renderer.camera.flyTo(x, y, zoom);
    this.publish();
  }

  showEvent(e: ChronicleEvent): void {
    if (this.sim.people.has(e.personId)) {
      this.follow(e.personId);
    } else if (this.sim.settlements.has(e.settlementId)) {
      this.showSettlement(e.settlementId);
    } else if (e.x >= 0) {
      this.flyTo(e.x, e.y);
    }
  }

  /** Meet a stranger, preferably one who is up and about. */
  randomPerson(): void {
    const people = [...this.sim.people.values()].filter((p) => this.sim.age(p) >= 5);
    if (!people.length) return;
    const awake = people.filter((p) => p.task.act !== A.Sleep && p.id !== this.selected);
    const pool = awake.length ? awake : people;
    this.follow(pool[Math.floor(Math.random() * pool.length)].id);
  }

  /* ---------- The loop ---------- */

  attach(canvas: HTMLCanvasElement, minimap: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.minimap = minimap;
    const on = <K extends keyof HTMLElementEventMap>(target: EventTarget, type: K | string, handler: (e: never) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.cleanup.push(() => target.removeEventListener(type, handler as EventListener, options));
    };
    on(canvas, 'pointerdown', (e: PointerEvent) => this.pointerDown(e));
    on(canvas, 'pointermove', (e: PointerEvent) => this.pointerMove(e));
    on(canvas, 'pointerup', (e: PointerEvent) => this.pointerUp(e));
    on(canvas, 'pointercancel', (e: PointerEvent) => this.pointers.delete(e.pointerId));
    on(canvas, 'pointerleave', () => {
      this.mouse = null;
      this.hover = null;
    });
    on(canvas, 'wheel', (e: WheelEvent) => this.wheel(e), { passive: false });
    on(window, 'keydown', (e: KeyboardEvent) => this.keyDown(e));
    on(window, 'keyup', (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase()));
    on(window, 'blur', () => this.keys.clear());
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.save();
    });
    if (minimap) {
      const jump = (e: PointerEvent) => {
        if (!(e.buttons & 1) && e.type !== 'pointerdown') return;
        const box = minimap.getBoundingClientRect();
        const camera = this.renderer.camera;
        this.following = false;
        camera.stop();
        camera.jumpTo(((e.clientX - box.left) / box.width) * this.sim.world.w, ((e.clientY - box.top) / box.height) * this.sim.world.h);
        this.publish();
      };
      on(minimap, 'pointerdown', jump);
      on(minimap, 'pointermove', jump);
    }
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(canvas);
    this.cleanup.push(() => observer.disconnect());
    this.resize();
    this.overview();
    this.last = performance.now();
    this.lastSave = this.last;
    this.raf = requestAnimationFrame(this.frame);
  }

  detach(): void {
    cancelAnimationFrame(this.raf);
    for (const undo of this.cleanup) undo();
    this.cleanup = [];
    this.canvas = null;
  }

  private resize(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(box.width * dpr));
    canvas.height = Math.max(1, Math.round(box.height * dpr));
    this.renderer.camera.resize(box.width, box.height);
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const seconds = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.step(seconds);
    this.move(seconds);
    this.draw(now);
    if (now - this.lastPublish > 220) {
      this.lastPublish = now;
      this.publish();
    }
    if (now - this.lastSave > AUTOSAVE_MS) {
      this.lastSave = now;
      this.save();
    }
  };

  /** Advance the simulation for one frame, never spending too long on it. */
  step(seconds: number): void {
    const speed = SPEEDS[this.speed];
    const sim = this.sim;
    const start = performance.now();
    this.behind = false;
    if (speed.minutes) {
      let rate = speed.minutes;
      const p = this.following ? sim.people.get(this.selected) : undefined;
      if (p && this.skipSleep && this.asleep(p)) rate = Math.max(rate, 90);
      this.accumulator += seconds * rate;
      while (this.accumulator >= 1) {
        sim.tick();
        this.accumulator -= 1;
        // Stop at the moment the sleeper wakes, rather than racing past their morning.
        if (p && rate > speed.minutes && !this.asleep(p)) {
          this.accumulator = 0;
          break;
        }
        if (performance.now() - start > 14) {
          this.behind = this.accumulator > 2;
          this.accumulator = Math.min(this.accumulator, 1);
          break;
        }
      }
      this.alpha = Math.min(1, this.accumulator);
    } else if (speed.days) {
      this.alpha = 1;
      if (speed.days === Infinity) {
        do sim.advance(30);
        while (performance.now() - start < 30);
        return;
      }
      const stride = speed.days <= 1 ? 1 : speed.days <= 30 ? 3 : 15;
      this.accumulator += seconds * speed.days;
      while (this.accumulator >= stride) {
        sim.advance(stride);
        this.accumulator -= stride;
        if (performance.now() - start > 24) {
          this.behind = this.accumulator > stride * 2;
          this.accumulator = Math.min(this.accumulator, stride);
          break;
        }
      }
    }
  }

  asleep(p: Person): boolean {
    return p.task.act === A.Sleep && p.task.phase === 'do';
  }

  /** Where the followed person is, or where they were last. */
  private move(seconds: number): void {
    const camera = this.renderer.camera;
    const pan = 700 * seconds;
    let dx = 0;
    let dy = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) dx += pan;
    if (this.keys.has('d') || this.keys.has('arrowright')) dx -= pan;
    if (this.keys.has('w') || this.keys.has('arrowup')) dy += pan;
    if (this.keys.has('s') || this.keys.has('arrowdown')) dy -= pan;
    if (dx || dy) {
      this.following = false;
      camera.pan(dx, dy);
    }
    camera.update(seconds);
    const p = this.following ? this.sim.people.get(this.selected) : undefined;
    if (p) {
      const [x, y] = this.renderer.personAt(p, this.alpha);
      camera.track(x, y - 0.4 + this.lift(camera.zoom), seconds);
    } else if (this.following) {
      this.following = false;
    }
  }

  private draw(now: number): void {
    const canvas = this.canvas;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = canvas.width / Math.max(1, this.renderer.camera.width);
    if (this.mouse && !this.pointers.size) this.hover = this.renderer.pick(this.mouse.x, this.mouse.y, this.alpha);
    const cursor = this.pointers.size && this.dragged > 5 ? 'grabbing' : this.hover ? 'pointer' : 'grab';
    if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    this.renderer.draw(ctx, dpr, {
      time: now,
      alpha: this.alpha,
      calm: this.sim.mode === 'macro',
      selected: this.selected,
      selectedSettlement: this.settlement,
      hover: this.hover,
    });
    if (this.minimap && now - this.lastMinimap > 150) {
      this.lastMinimap = now;
      const mini = this.minimap.getContext('2d');
      if (mini) this.renderer.drawMinimap(mini, this.minimap.width, this.minimap.height, this.selected);
    }
  }

  save(): void {
    if (this.saving || typeof indexedDB === 'undefined') return;
    this.saving = true;
    saveWorld(this.sim)
      .catch((error) => console.warn('Could not save the world.', error))
      .finally(() => (this.saving = false));
  }

  /* ---------- Input ---------- */

  private point(e: MouseEvent): { x: number; y: number } {
    const box = this.canvas!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  private pointerDown(e: PointerEvent): void {
    this.canvas?.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, this.point(e));
    if (this.pointers.size === 1) this.dragged = 0;
    else {
      this.dragged = 100;
      this.pinch = this.spread();
    }
  }

  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private pointerMove(e: PointerEvent): void {
    const at = this.point(e);
    if (e.pointerType === 'mouse') this.mouse = at;
    const before = this.pointers.get(e.pointerId);
    if (!before) return;
    this.pointers.set(e.pointerId, at);
    const camera = this.renderer.camera;
    if (this.pointers.size >= 2) {
      const spread = this.spread();
      const [a, b] = [...this.pointers.values()];
      if (this.pinch > 0 && spread > 0) this.zoom(spread / this.pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
      this.pinch = spread;
      return;
    }
    this.dragged += Math.abs(at.x - before.x) + Math.abs(at.y - before.y);
    if (this.dragged <= 5) return;
    if (this.following) {
      this.following = false;
      this.publish();
    }
    camera.pan(at.x - before.x, at.y - before.y);
  }

  private pointerUp(e: PointerEvent): void {
    const was = this.pointers.delete(e.pointerId);
    if (!was || this.dragged > 5 || this.pointers.size) return;
    const at = this.point(e);
    const pick = this.renderer.pick(at.x, at.y, this.alpha);
    if (!pick) return;
    if (pick.kind === 'person') this.follow(pick.id);
    else if (pick.kind === 'settlement') this.showSettlement(pick.id);
    else if (pick.kind === 'building') {
      const b = this.sim.buildings.get(pick.id);
      if (!b) return;
      const household = this.sim.households.get(b.householdId);
      // Clicking a home introduces someone who lives there.
      const resident = household?.members.map((id) => this.sim.people.get(id)).find((p) => p && this.sim.age(p) >= 14);
      if (resident) this.follow(resident.id);
      else this.showSettlement(b.settlementId, false);
    }
  }

  private zoom(factor: number, x: number, y: number): void {
    const camera = this.renderer.camera;
    if (this.following) camera.zoomBy(factor);
    else camera.zoomAt(factor, x, y);
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const at = this.point(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    this.zoom(Math.exp(-delta * (e.ctrlKey ? 0.008 : 0.0014)), at.x, at.y);
  }

  private keyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
    if (target?.closest?.('.dialog')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const camera = this.renderer.camera;
    if (key === ' ') {
      // A button holding keyboard focus keeps the space bar for itself.
      if (target?.tagName === 'BUTTON') return;
      e.preventDefault();
      this.togglePause();
    } else if (key >= '1' && key <= '8') this.setSpeed(Number(key));
    else if (key === 'f' && this.selected >= 0) {
      if (this.following) this.stopFollowing();
      else this.follow(this.selected);
    } else if (key === 'r') this.randomPerson();
    else if (key === 'escape') this.deselect();
    else if (key === '+' || key === '=') camera.zoomBy(1.3);
    else if (key === '-') camera.zoomBy(1 / 1.3);
    else if (['w', 'a', 's', 'd', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) {
      e.preventDefault();
      this.keys.add(key);
    }
  }
}
