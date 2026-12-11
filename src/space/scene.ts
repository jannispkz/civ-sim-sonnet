/**
 * Another world on screen: the globe seen from orbit with its features and settlements named, and
 * the ground of a settlement once one has come down to it. It reads the world it is given and says
 * what was chosen; it changes nothing.
 */
import { count } from '../app/format.ts';
import { webgl2 } from '../atlas/map.ts';
import { hashString, roll } from '../shared/rng.ts';
import type { CultureInfo, FutureInfo } from '../shared/world.ts';
import { BODIES, FEATURE_WORDS, type Body, type Feature } from './bodies.ts';
import { CLOSEST, OrbitCamera } from './camera.ts';
import { GlobePainter, type Lamp } from './globe.ts';
import { surfaceOf } from './load.ts';
import { TASK_WORDS, along, isPolar, outpost, workerAt, type Outpost } from './outpost.ts';
import { SQUASH, drawOutpost, heightOf, pickAt, sunFor, toGround, toScreen, type GroundView } from './outpostArt.ts';
import { launchWindow, powerOf, settlements, supplied, type Settlement } from './settlements.ts';

export interface SpaceWorld {
  seed: string;
  year: number;
  future?: FutureInfo;
  cultures: readonly CultureInfo[];
  /** The settlement the view is to be on the ground of. */
  landed: string | null;
}

/** What was pointed out, in words. */
export interface Focus {
  title: string;
  lines: string[];
}

export interface SceneHooks {
  read(): SpaceWorld;
  land(id: string | null): void;
  focus(focus: Focus | null): void;
}

type Chosen = NonNullable<ReturnType<typeof pickAt>>;

/** Pixels the pointer may wander and still count as a click. */
const CLICK_SLOP = 5;
const MOST_SCALE = 24;
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'P052', 'Noto Serif', Georgia, serif";
const SUN: [number, number, number] = [-0.68, 0.3, 0.67];

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

interface Mark {
  x: number;
  y: number;
  /** The box of what was written, to be pressed. */
  box: [number, number, number, number];
  settlement?: Settlement;
  feature?: Feature;
}

export function featureFocus(body: Body, feature: Feature): Focus {
  const km = `${feature.size.toLocaleString('en-US')} km ${feature.kind === 'mountains' || feature.kind === 'canyon' ? 'long' : 'across'}`;
  const tall = feature.height ? `${feature.height} km ${feature.kind === 'canyon' ? 'deep' : 'high'}` : '';
  return { title: feature.name, lines: [`${FEATURE_WORDS[feature.kind]} ${body === 'moon' ? 'on the Moon' : 'on Mars'}`, [km, tall].filter(Boolean).join(', ')] };
}

export class SpaceScene {
  readonly camera = new OrbitCamera();
  readonly view: GroundView = { x: 0, y: 0, scale: 3, width: 1, height: 1 };
  private readonly painter: GlobePainter | null;
  private readonly pen: CanvasRenderingContext2D | null;
  private ratio = 1;
  private last = 0;
  /** From orbit, on the way down, or on the ground. */
  private phase: 'orbit' | 'down' | 'ground' = 'orbit';
  private landed: string | null = null;
  private landedAt = 0;
  private plan: Outpost | null = null;
  private planKey = '';
  private where: Settlement | null = null;
  private baseScale = 3;
  private goal: { x: number; y: number; scale: number } | null = null;
  private chosen: Chosen | null = null;
  private list: Settlement[] = [];
  private listed: { future?: FutureInfo; seed: string } | null = null;
  private marks: Mark[] = [];
  private hover: Mark | null = null;
  private press: { x: number; y: number; at: number; moved: boolean } | null = null;
  private drawn = '';
  private seconds = 0;
  private surfaced = 0;
  private started = false;
  private gone = false;

  constructor(
    readonly body: Body,
    private readonly element: HTMLElement,
    private readonly globe: HTMLCanvasElement,
    private readonly over: HTMLCanvasElement,
    private readonly hooks: SceneHooks,
  ) {
    const gl = webgl2(globe);
    this.painter = gl ? new GlobePainter(gl, body, BODIES[body].radius) : null;
    this.pen = over.getContext('2d');
    if (this.painter) {
      void surfaceOf(body).then((surface) => {
        if (this.gone) return;
        this.painter!.setSurface(surface);
        this.surfaced++;
      });
    }
  }

  dispose(): void {
    this.gone = true;
    this.painter?.dispose();
  }

  get onGround(): boolean {
    return this.phase === 'ground';
  }

  private settlementsOf(world: SpaceWorld): Settlement[] {
    if (!this.listed || this.listed.future !== world.future || this.listed.seed !== world.seed) {
      this.listed = { future: world.future, seed: world.seed };
      this.list = settlements(this.body, world.seed, world.future);
    }
    return this.list;
  }

  /** The first sight of a world: where its people are, if it has any. */
  private face(list: readonly Settlement[]): void {
    const first = list[0];
    if (this.body === 'moon') this.camera.flyTo(first && isPolar(first) ? -30 : 6, 0, this.camera.whole, 0);
    else if (first) this.camera.flyTo(clamp(first.site.lat, -40, 40), first.site.lon, this.camera.whole, 0);
    else this.camera.flyTo(6, -75, this.camera.whole, 0);
  }

  private resize(): void {
    const box = this.element.getBoundingClientRect();
    const width = box.width || 1280;
    const height = box.height || 720;
    this.ratio = Math.min(1.5, globalThis.devicePixelRatio || 1);
    if (width !== this.view.width || height !== this.view.height) {
      this.view.width = width;
      this.view.height = height;
      this.camera.resize(width, height);
    }
    for (const canvas of [this.globe, this.over]) {
      const w = Math.round(width * this.ratio);
      const h = Math.round(height * this.ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        this.drawn = '';
      }
    }
  }

  frame(now: number): void {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016;
    this.last = now;
    const world = this.hooks.read();
    this.resize();
    const list = this.settlementsOf(world);
    if (!this.started) {
      this.started = true;
      this.face(list);
    }
    const target = world.landed ? list.find((s) => s.id === world.landed) : undefined;
    // The years were turned back to before anyone was there.
    if (world.landed && !target) return this.hooks.land(null);
    if (world.landed !== this.landed) this.turnTo(target ?? null, now);
    this.where = target ?? null;
    if (this.phase === 'down' && !this.camera.flying) {
      this.phase = 'ground';
      this.landedAt = now;
    }
    if (this.phase === 'ground' && target) this.drawGround(world, target, now, dt);
    else {
      this.camera.update(dt);
      this.drawOrbit(world, list);
    }
  }

  private turnTo(target: Settlement | null, now: number): void {
    const was = this.where;
    this.landed = target?.id ?? null;
    this.chosen = null;
    this.goal = null;
    this.plan = null;
    this.planKey = '';
    this.hover = null;
    this.drawn = '';
    if (target) {
      this.phase = 'down';
      this.view.x = 0;
      const span = target.stage === 'landing' ? 130 : target.stage === 'city' ? 600 : 280;
      this.baseScale = clamp(Math.min(this.view.width, this.view.height) / span, 0.9, 9);
      this.view.scale = this.baseScale;
      this.view.y = this.under(this.baseScale);
      this.camera.flyTo(target.site.lat, target.site.lon, this.camera.whole * Math.min(9, CLOSEST), 1.1);
    } else {
      this.phase = 'orbit';
      this.over.style.opacity = '1';
      this.landedAt = now;
      this.camera.flyTo(was ? clamp(was.site.lat, -60, 60) : this.camera.lat, was && !isPolar(was) ? was.site.lon : this.camera.lon, this.camera.whole, 1);
    }
  }

  // ---------------------------------------------------------------- from orbit

  private drawOrbit(world: SpaceWorld, list: readonly Settlement[]): void {
    const camera = this.camera;
    const lamps: Lamp[] = list.filter((s) => s.population > 0).map((s) => ({ lat: s.site.lat, lon: s.site.lon, size: clamp(Math.sqrt(s.population) * 0.1, 2, 110), bright: clamp(0.3 + Math.log10(s.population) / 7, 0.3, 1) }));
    // A still globe is not painted over again.
    const key = [camera.lon.toFixed(4), camera.lat.toFixed(4), camera.radius.toFixed(1), this.surfaced, lamps.length, lamps.map((l) => l.bright.toFixed(2)).join(), list.map((s) => `${s.name}${s.population}`).join(), this.hover?.box.join() ?? ''].join('|');
    if (key === this.drawn) return;
    this.drawn = key;
    this.painter?.draw(camera, SUN, lamps);
    this.pen?.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    this.pen?.clearRect(0, 0, camera.width, camera.height);
    this.place(list);
  }

  /** Finds room for the names, settlements first and then the greatest features, and writes them. */
  private place(list: readonly Settlement[]): void {
    const camera = this.camera;
    const g = this.pen;
    const facts = BODIES[this.body];
    const marks: Mark[] = [];
    const taken: [number, number, number, number][] = [];
    const free = (box: [number, number, number, number]) => taken.every((t) => box[0] > t[2] || box[2] < t[0] || box[1] > t[3] || box[3] < t[1]);
    const write = (text: string, x: number, y: number, font: string, fill: string) => {
      if (!g) return;
      g.font = font;
      g.lineJoin = 'round';
      g.lineWidth = 3.5;
      g.strokeStyle = 'rgba(8, 9, 14, 0.78)';
      g.strokeText(text, x, y);
      g.fillStyle = fill;
      g.fillText(text, x, y);
    };
    const measure = (text: string, font: string): number => {
      if (!g) return text.length * 7;
      g.font = font;
      return g.measureText(text).width;
    };
    if (g) g.textBaseline = 'middle';

    for (const settlement of list) {
      const at = camera.locate(settlement.site.lat, settlement.site.lon);
      if (at.facing < 0.03) continue;
      const text = settlement.population > 0 ? `${settlement.name}  ${count(settlement.population)}` : settlement.name;
      const font = `600 13.5px ${SERIF}`;
      const wide = measure(text, font);
      const tries: [number, number][] = [[10, 0], [-10 - wide, 0], [-wide / 2, 17], [-wide / 2, -17], [10, 18], [-10 - wide, -18], [10, -34], [10, 34]];
      const spot = tries.map(([dx, dy]): [number, number] => [at.x + dx, at.y + dy]).find(([x, y]) => free([x - 2, y - 9, x + wide + 2, y + 9]));
      const box: [number, number, number, number] = spot ? [spot[0] - 2, spot[1] - 9, spot[0] + wide + 2, spot[1] + 9] : [at.x - 6, at.y - 6, at.x + 6, at.y + 6];
      const pointed = this.hover?.settlement?.id === settlement.id;
      if (g) {
        g.beginPath();
        g.arc(at.x, at.y, pointed ? 6.5 : 4.5, 0, Math.PI * 2);
        g.fillStyle = settlement.population > 0 ? '#ffd66b' : '#b5a993';
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = '#1f1b16';
        g.stroke();
      }
      taken.push(box, [at.x - 6, at.y - 6, at.x + 6, at.y + 6]);
      if (spot) write(text, spot[0], spot[1], font, pointed ? '#fff4d0' : '#ffd66b');
      marks.push({ x: at.x, y: at.y, box, settlement });
    }

    for (const feature of [...facts.features].sort((a, b) => b.size - a.size)) {
      if (feature.quiet) continue;
      const pixels = (feature.size / facts.radius) * camera.radius;
      if (pixels < 15) continue;
      const at = camera.locate(feature.lat, feature.lon);
      if (at.facing < 0.18) continue;
      const font = `italic ${clamp(11 + Math.log2(pixels / 40), 11.5, 15)}px ${SERIF}`;
      const wide = measure(feature.name, font);
      const box: [number, number, number, number] = [at.x - wide / 2 - 3, at.y - 8, at.x + wide / 2 + 3, at.y + 8];
      if (!free(box)) continue;
      taken.push(box);
      if (g) g.globalAlpha = clamp((at.facing - 0.18) * 3.5, 0, 1);
      write(feature.name, at.x - wide / 2, at.y, font, this.hover?.feature === feature ? '#ffffff' : '#e8e2d6');
      if (g) g.globalAlpha = 1;
      marks.push({ x: at.x, y: at.y, box, feature });
    }
    this.marks = marks;
  }

  private markAt(x: number, y: number): Mark | null {
    return this.marks.find((m) => (x >= m.box[0] && x <= m.box[2] && y >= m.box[1] && y <= m.box[3]) || (m.settlement && Math.hypot(m.x - x, m.y - y) < 11)) ?? null;
  }

  // ---------------------------------------------------------------- on the ground

  /** On a phone the panel lies over the lower half, so what is looked at is held higher up. In metres. */
  private under(scale: number): number {
    return this.view.width < 600 ? (this.view.height * 0.12) / (scale * SQUASH) : 0;
  }

  private build(world: SpaceWorld, target: Settlement): Outpost {
    const key = [world.seed, target.id, target.population, target.stage, Math.floor(world.year * 6), supplied(world.future), powerOf(target, world.future)].join('|');
    if (!this.plan || key !== this.planKey) {
      this.planKey = key;
      this.plan = outpost(target, world.seed, world.future, world.year, world.cultures);
      this.chosen = null;
    }
    return this.plan;
  }

  private drawGround(world: SpaceWorld, target: Settlement, now: number, dt: number): void {
    const plan = this.build(world, target);
    this.seconds = (now - this.landedAt) / 1000;
    if (this.goal) {
      const k = Math.min(1, dt * 6);
      this.view.x += (this.goal.x - this.view.x) * k;
      this.view.y += (this.goal.y - this.view.y) * k;
      this.view.scale += (this.goal.scale - this.view.scale) * k;
      if (Math.hypot(this.goal.x - this.view.x, this.goal.y - this.view.y) < 0.5) this.goal = null;
    }
    this.over.style.opacity = String(Math.min(1, this.seconds / 0.45));
    const g = this.pen;
    if (!g) return;
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    const sky = sunFor(this.body, isPolar(target), this.seconds);
    // On Mars a storm blows in some years and not in others.
    const marsYear = Math.floor(world.year / 1.88);
    const dust = this.body === 'mars' && roll(hashString(world.seed), 0xd057, marsYear) < 0.2 ? 0.55 : 0;
    drawOutpost(g, this.view, plan, this.body, this.seconds, { ...sky, dust }, target.stage === 'ruin');
    this.ring(g, plan);
    // Ships leaving or on the way are worth a line in the sky.
    if (this.body === 'mars' && launchWindow(world.year).state === 'open' && supplied(world.future)) {
      const t = (this.seconds % 14) / 14;
      g.fillStyle = 'rgba(255, 240, 220, 0.9)';
      g.beginPath();
      g.arc(this.view.width * (0.15 + 0.7 * t), 96 - Math.sin(t * Math.PI) * 30, 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }

  /** A gold ring under what was chosen, following it about. */
  private ring(g: CanvasRenderingContext2D, plan: Outpost): void {
    const chosen = this.chosen;
    if (!chosen) return;
    let x = 0;
    let y = 0;
    let r = 2;
    if (chosen.worker && plan.workers.includes(chosen.worker)) ({ x, y } = workerAt(chosen.worker, this.seconds));
    else if (chosen.mover) {
      ({ x, y } = along(chosen.mover.path, chosen.mover.speed, chosen.mover.phase, this.seconds));
      r = 5;
    } else if (chosen.part) {
      ({ x, y } = chosen.part);
      r = Math.max(chosen.part.r * 1.15, heightOf(chosen.part) * 0.3);
    } else return;
    const [sx, sy] = toScreen(this.view, x, y);
    g.strokeStyle = '#ffd66b';
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(sx, sy, r * this.view.scale, r * this.view.scale * 0.72, 0, 0, Math.PI * 2);
    g.stroke();
  }

  private wordsFor(found: Chosen): Focus {
    if (found.worker) return { title: found.worker.name, lines: [TASK_WORDS[found.worker.task], found.worker.born ? (this.body === 'moon' ? 'Born on the Moon' : 'Born on Mars') : 'Came out from Earth'] };
    if (found.mover) return { title: found.mover.title, lines: [] };
    return { title: found.part!.title, lines: [found.part!.about] };
  }

  /** Moves the view on the ground to a part of the settlement. */
  lookAt(x: number, y: number): void {
    const scale = clamp(this.baseScale * 1.7, 2, 8);
    this.goal = { x, y: y + this.under(scale), scale };
  }

  // ---------------------------------------------------------------- the hand

  down(x: number, y: number, now = performance.now()): void {
    this.press = { x, y, at: now, moved: false };
    if (this.phase === 'ground') this.goal = null;
    else this.camera.grab();
  }

  /** Returns the words for what the pointer rests on, if there is anything there to press. */
  move(x: number, y: number, now = performance.now()): string | null {
    const press = this.press;
    if (press) {
      const dx = x - press.x;
      const dy = y - press.y;
      if (!press.moved && Math.hypot(dx, dy) <= CLICK_SLOP) return null;
      press.moved = true;
      if (this.phase === 'ground') this.slide(-dx, -dy);
      else this.camera.drag(dx, dy, (now - press.at) / 1000);
      [press.x, press.y, press.at] = [x, y, now];
      return null;
    }
    if (this.phase === 'ground') {
      const found = this.plan && pickAt(this.plan, this.view, x, y, this.seconds);
      return found ? this.wordsFor(found).title : null;
    }
    this.hover = this.markAt(x, y);
    if (this.hover?.settlement) return `${this.hover.settlement.name}. Click to go down.`;
    return this.hover?.feature?.name ?? null;
  }

  up(x: number, y: number): void {
    const press = this.press;
    this.press = null;
    if (this.phase !== 'ground') this.camera.release();
    if (!press || press.moved) return;
    if (this.phase === 'ground') {
      const found = this.plan && pickAt(this.plan, this.view, x, y, this.seconds);
      this.chosen = found || null;
      this.hooks.focus(found ? this.wordsFor(found) : null);
      return;
    }
    const mark = this.markAt(x, y);
    if (mark?.settlement) return this.hooks.land(mark.settlement.id);
    this.hooks.focus(mark?.feature ? featureFocus(this.body, mark.feature) : null);
  }

  private slide(dx: number, dy: number): void {
    const far = (this.plan?.reach ?? 200) * 1.7;
    const [x, y] = toGround(this.view, this.view.width / 2 + dx, this.view.height / 2 + dy);
    this.view.x = clamp(x, -far, far);
    this.view.y = clamp(y, -far, far);
  }

  /** The wheel: closer or farther. Pressing on past either end goes down to a settlement, or back up. */
  wheel(x: number, y: number, factor: number): void {
    if (this.phase === 'ground') {
      this.goal = null;
      const least = this.baseScale * 0.4;
      if (factor < 1 && this.view.scale <= least * 1.001) return this.hooks.land(null);
      const [gx, gy] = toGround(this.view, x, y);
      const scale = clamp(this.view.scale * factor, least, MOST_SCALE);
      const keep = this.view.scale / scale;
      this.view.x = gx + (this.view.x - gx) * keep;
      this.view.y = gy + (this.view.y - gy) * keep;
      this.view.scale = scale;
      return;
    }
    if (factor > 1 && this.camera.radius > this.camera.whole * 4.5) {
      const under = this.marks.find((m) => m.settlement && Math.hypot(m.x - x, m.y - y) < 90);
      if (under) return this.hooks.land(under.settlement!.id);
    }
    this.camera.zoomAt(x, y, factor);
  }

  /** The arrow keys. */
  pan(dx: number, dy: number): void {
    if (this.phase === 'ground') {
      this.goal = null;
      this.slide(dx, dy);
    } else {
      this.camera.grab();
      this.camera.drag(-dx, -dy, 0);
      this.camera.release();
    }
  }

  zoom(factor: number): void {
    this.wheel(this.view.width / 2, this.view.height / 2, factor);
  }
}
