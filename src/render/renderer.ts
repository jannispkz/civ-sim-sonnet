import { A } from '../sim/activities.ts';
import { BT, BUILDINGS, isDwelling } from '../sim/buildings.ts';
import { daylight } from '../sim/environment.ts';
import { hash2 } from '../sim/rng.ts';
import type { Sim } from '../sim/sim.ts';
import { T } from '../sim/tech.ts';
import type { Animal, Building, Person, Settlement } from '../sim/types.ts';
import { B } from '../sim/world.ts';
import { Camera } from './camera.ts';
import { css, hsl, mix, scale } from './color.ts';
import { GOOD_COLORS, GREY_HAIR, hairColor, HIDE, skinColor, SUMMER, type Look } from './palette.ts';
import {
  buildingSprite,
  drawAnimal,
  drawFigure,
  drawFlame,
  drawGrave,
  drawSmoke,
  LIGHTS,
  SMOKE,
  type Figure,
  type Pose,
} from './sprites.ts';
import { CHUNK, Terrain, type MakeCanvas } from './terrain.ts';

/** Zoom levels (pixels per tile) at which more detail appears. */
const CHUNK_ZOOM = 6;
const FIGURE_ZOOM = 11;
const CLOSE_ZOOM = 16;

export type Pick =
  | { kind: 'person'; id: number }
  | { kind: 'building'; id: number }
  | { kind: 'settlement'; id: number }
  | { kind: 'animal'; id: number };

export interface Frame {
  /** Real time in milliseconds, for animation. */
  time: number;
  /** Progress from the previous simulated minute to the current one. */
  alpha: number;
  /** Fast forwarding: no day and night, no weather, no individual motion. */
  calm: boolean;
  selected: number;
  selectedSettlement: number;
  hover: Pick | null;
}

interface Drawable {
  y: number;
  draw: () => void;
}

interface Label {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Renderer {
  readonly camera: Camera;
  readonly terrain: Terrain;
  private sim: Sim;
  private make: MakeCanvas;
  private glow: HTMLCanvasElement;
  private labels: Label[] = [];
  private look: Look = SUMMER;
  private overviewDay = 0;
  private figureCache = new Map<number, { tunic: string; trousers: string; skin: string; hair: string; culture: number; woven: boolean; elder: boolean }>();

  constructor(sim: Sim, make: MakeCanvas) {
    this.sim = sim;
    this.make = make;
    this.camera = new Camera(sim.world.w, sim.world.h);
    this.terrain = new Terrain(sim, make);
    this.glow = this.makeGlow();
    this.overviewDay = sim.day;
  }

  private makeGlow(): HTMLCanvasElement {
    const canvas = this.make(128, 128);
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,184,90,0.85)');
    g.addColorStop(0.35, 'rgba(255,140,50,0.34)');
    g.addColorStop(1, 'rgba(255,110,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return canvas;
  }

  private currentLook(calm: boolean): Look {
    if (calm) return SUMMER;
    const season = this.sim.season();
    const bite = this.sim.weather.winterBite;
    let snow = 0;
    if (season === 'Winter') snow = Math.max(1, Math.min(6, Math.round(2.5 + bite)));
    return { season, snow };
  }

  /** Position of a person between the last two ticks. */
  personAt(p: Person, alpha: number): [number, number] {
    return [p.px + (p.x - p.px) * alpha, p.py + (p.y - p.py) * alpha];
  }

  draw(ctx: CanvasRenderingContext2D, dpr: number, frame: Frame): void {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;
    this.look = this.currentLook(frame.calm);
    if (sim.dirty.size) {
      this.terrain.invalidate(sim.dirty);
      sim.dirty.clear();
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#17324a';
    ctx.fillRect(0, 0, cam.width, cam.height);
    this.drawGround(ctx, frame);

    const [x0, y0] = cam.toWorld(0, 0);
    const [x1, y1] = cam.toWorld(cam.width, cam.height);
    const view = { x0: x0 - 3, y0: y0 - 3, x1: x1 + 3, y1: y1 + 4 };

    if (z < FIGURE_ZOOM) this.drawDistant(ctx, frame, view);
    else this.drawClose(ctx, frame, view);

    if (!frame.calm) this.drawAtmosphere(ctx, frame, view);
    this.drawSelection(ctx, frame);
    if (!frame.calm && z >= 18) this.drawBubbles(ctx, frame);
    this.drawLabels(ctx, frame);
    this.drawHover(ctx, frame);
  }

  private drawGround(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const cam = this.camera;
    const sim = this.sim;
    const world = sim.world;
    if (sim.day - this.overviewDay > 3650) {
      // Forests are cleared and regrow over decades.
      this.overviewDay = sim.day;
      this.terrain.clearOverview();
    }
    const [ox, oy] = cam.toScreen(0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrain.overview(this.look), ox, oy, world.w * cam.zoom, world.h * cam.zoom);
    if (cam.zoom < CHUNK_ZOOM) return;

    const level = cam.zoom >= CLOSE_ZOOM ? 1 : 0;
    const [x0, y0] = cam.toWorld(0, 0);
    const [x1, y1] = cam.toWorld(cam.width, cam.height);
    const cx0 = Math.max(0, Math.floor(x0 / CHUNK));
    const cy0 = Math.max(0, Math.floor(y0 / CHUNK));
    const cx1 = Math.min(Math.ceil(world.w / CHUNK) - 1, Math.floor(x1 / CHUNK));
    const cy1 = Math.min(Math.ceil(world.h / CHUNK) - 1, Math.floor(y1 / CHUNK));
    const started = performance.now();
    const budget = frame.calm ? 5 : 12;
    let built = 0;
    const size = CHUNK * cam.zoom;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        let chunk = this.terrain.peek(cx, cy, level);
        if ((!chunk || this.terrain.outdated(chunk, this.look)) && (built === 0 || performance.now() - started < budget)) {
          chunk = this.terrain.build(cx, cy, level, this.look);
          built++;
        }
        if (!chunk) continue;
        const [sx, sy] = cam.toScreen(cx * CHUNK, cy * CHUNK);
        // Snap to whole pixels so that no seams show between chunks.
        const left = Math.floor(sx);
        const top = Math.floor(sy);
        ctx.drawImage(chunk.canvas, left, top, Math.ceil(sx + size) - left, Math.ceil(sy + size) - top);
      }
    }
  }

  private hueOf(settlementId: number): number {
    const s = this.sim.settlements.get(settlementId);
    return s ? (this.sim.cultures[s.cultureId]?.hue ?? 30) : 30;
  }

  /** Towns and people seen from high up: shapes and dots. */
  private drawDistant(ctx: CanvasRenderingContext2D, frame: Frame, view: View): void {
    const cam = this.camera;
    const sim = this.sim;
    const z = cam.zoom;
    for (const b of sim.buildings.values()) {
      if (b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1) continue;
      const info = BUILDINGS[b.type];
      const [sx, sy] = cam.toScreen(b.x, b.y);
      if (b.type === BT.Field) {
        const own = hash2(b.x, b.y, 12);
        ctx.fillStyle = css(b.ripe ? mix([226, 190, 92], [200, 156, 76], own) : b.sown ? mix([122, 150, 72], [158, 172, 88], own) : mix([128, 98, 68], [162, 130, 90], own));
        ctx.fillRect(sx + z * 0.08, sy + z * 0.08, info.w * z - z * 0.16, info.h * z - z * 0.16);
        continue;
      }
      if (b.type === BT.Fire) {
        ctx.fillStyle = '#f0913a';
        ctx.fillRect(sx + z * 0.2, sy + z * 0.2, Math.max(1.5, z * 0.6), Math.max(1.5, z * 0.6));
        continue;
      }
      ctx.fillStyle = b.type === BT.Tent ? '#b89268' : b.type >= BT.Granary ? '#e0d4b8' : '#6e4a36';
      ctx.fillRect(sx, sy, Math.max(1.5, info.w * z * 0.86), Math.max(1.5, info.h * z * 0.86));
    }
    const r = Math.max(1.4, Math.min(3.4, z * 0.34));
    const colors = new Map<number, string>();
    for (const p of sim.people.values()) {
      if (sim.age(p) < 3) continue;
      const [x, y] = this.personAt(p, frame.alpha);
      if (x < view.x0 || x > view.x1 || y < view.y0 || y > view.y1) continue;
      let color = colors.get(p.settlementId);
      if (!color) {
        color = css(hsl(this.hueOf(p.settlementId), 80, 62));
        colors.set(p.settlementId, color);
      }
      const [sx, sy] = cam.toScreen(x, y);
      ctx.fillStyle = 'rgba(20,12,8,0.65)';
      ctx.fillRect(sx - r / 2 - 0.6, sy - r / 2 - 0.6, r + 1.2, r + 1.2);
      ctx.fillStyle = color;
      ctx.fillRect(sx - r / 2, sy - r / 2, r, r);
    }
  }

  private drawClose(ctx: CanvasRenderingContext2D, frame: Frame, view: View): void {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;
    const list: Drawable[] = [];
    const inside = (x: number, y: number) => x >= view.x0 && x <= view.x1 && y >= view.y0 && y <= view.y1;
    const dark = frame.calm ? 0 : 1 - daylight(sim.doy, sim.minute);
    const cold = sim.season() === 'Winter' || sim.season() === 'Autumn';
    const hour = Math.floor(sim.minute / 60);
    const cooking = hour === 6 || hour === 7 || hour >= 17;

    for (const b of sim.buildings.values()) {
      const info = BUILDINGS[b.type];
      if (!inside(b.x, b.y) && !inside(b.x + info.w, b.y + info.h)) continue;
      if (b.type === BT.Field) continue;
      list.push({
        y: b.y + info.h * (b.type === BT.Pen || b.type === BT.Market ? 0.1 : 0.86),
        draw: () => this.drawBuilding(ctx, b, frame, dark, cold, cooking),
      });
    }

    // Graves around each settlement.
    for (const s of sim.settlements.values()) {
      for (const g of s.graves) {
        if (!inside(g.x, g.y)) continue;
        list.push({
          y: g.y,
          draw: () => {
            const [sx, sy] = cam.toScreen(g.x, g.y);
            drawGrave(ctx, sx, sy, z * 0.5, !!s.knows[T.masonry]);
          },
        });
      }
    }

    for (const a of sim.animals) {
      const x = a.px + (a.x - a.px) * frame.alpha;
      const y = a.py + (a.y - a.py) * frame.alpha;
      if (!inside(x, y)) continue;
      list.push({ y, draw: () => this.drawWildAnimal(ctx, a, x, y, frame) });
    }

    // Babies are drawn in the arms of whoever carries them.
    const babies = new Map<number, Person>();
    for (const p of sim.people.values()) {
      if (sim.age(p) >= 3) continue;
      const carer = sim.people.get(p.motherId) ?? sim.people.get(p.fatherId);
      if (carer && carer.settlementId === p.settlementId) babies.set(carer.id, p);
    }

    for (const p of sim.people.values()) {
      const age = sim.age(p);
      if (age < 3 && babies.size && !frame.calm) {
        const carer = sim.people.get(p.motherId) ?? sim.people.get(p.fatherId);
        if (carer && babies.get(carer.id) === p) continue;
      }
      const [x, y] = this.personAt(p, frame.alpha);
      if (!inside(x, y)) continue;
      list.push({
        y,
        draw: () => {
          const [sx, sy] = cam.toScreen(x, y);
          if (p.id === frame.selected) this.selectionRing(ctx, sx, sy, frame.time);
          drawFigure(ctx, this.figure(p, sx, sy, frame, babies.get(p.id)));
        },
      });
    }

    list.sort((a, b) => a.y - b.y);
    for (const item of list) item.draw();
  }

  private selectionRing(ctx: CanvasRenderingContext2D, sx: number, sy: number, time: number): void {
    const z = this.camera.zoom;
    ctx.strokeStyle = '#ffd66b';
    ctx.lineWidth = Math.max(1.5, z * 0.05);
    ctx.beginPath();
    ctx.ellipse(sx, sy, z * (0.3 + Math.sin(time * 0.004) * 0.025), z * 0.14, 0, 0, 7);
    ctx.stroke();
  }

  private drawBuilding(ctx: CanvasRenderingContext2D, b: Building, frame: Frame, dark: number, cold: boolean, cooking: boolean): void {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;
    const hue = this.hueOf(b.settlementId);
    const sprite = buildingSprite(this.make, b.type, hue);
    const [sx, sy] = cam.toScreen(b.x + sprite.ox, b.y + sprite.oy);
    const w = sprite.w * z;
    const h = sprite.h * z;
    const [bx, by] = cam.toScreen(b.x, b.y);
    const info = BUILDINGS[b.type];

    if (b.progress < 1) {
      // A building site: foundation, the walls as far as they have risen, and scaffolding.
      ctx.fillStyle = 'rgba(122,96,66,0.8)';
      ctx.fillRect(bx + z * 0.06, by + info.h * z * 0.4, info.w * z * 0.88, info.h * z * 0.54);
      const shown = Math.max(0.04, b.progress);
      const cut = sy + h - h * shown * 0.85;
      ctx.save();
      ctx.beginPath();
      ctx.rect(sx, cut, w, sy + h - cut);
      ctx.clip();
      ctx.drawImage(sprite.canvas, sx, sy, w, h);
      ctx.restore();
      ctx.strokeStyle = '#8a6a40';
      ctx.lineWidth = Math.max(1, z * 0.045);
      ctx.beginPath();
      for (let i = 0; i <= info.w * 2; i++) {
        const px = bx + z * 0.08 + (i / (info.w * 2)) * (info.w * z - z * 0.16);
        ctx.moveTo(px, by + info.h * z * 0.92);
        ctx.lineTo(px, by + info.h * z * 0.2);
      }
      for (const t of [0.34, 0.62]) {
        ctx.moveTo(bx + z * 0.06, by + info.h * z * t);
        ctx.lineTo(bx + info.w * z - z * 0.06, by + info.h * z * t);
      }
      ctx.stroke();
      return;
    }

    ctx.drawImage(sprite.canvas, sx, sy, w, h);

    if (b.type === BT.Fire) {
      drawFlame(ctx, bx + z * 0.5, by + z * 0.7, z * (dark > 0.4 ? 0.5 : 0.36), frame.time, b.id);
      if (z >= 18) drawSmoke(ctx, bx + z * 0.5, by + z * 0.3, z * 0.28, frame.time, b.id);
      return;
    }
    if (b.type === BT.Pen) {
      this.drawPenned(ctx, b, frame);
      return;
    }
    if (b.type === BT.Mill) {
      this.drawWheel(ctx, bx + z * 0.84, by + z * 0.66, z * 0.3, frame.time);
      return;
    }
    const smoke = SMOKE[b.type];
    if (smoke && z >= 18 && !frame.calm) {
      const used = isDwelling(b.type)
        ? b.householdId >= 0 && (cooking || (cold && hash2(b.id, sim.day, 1) < 0.5))
        : b.type === BT.Factory || (dark < 0.6 && hash2(b.id, Math.floor(sim.minute / 90), 2) < 0.6);
      if (used) {
        const strong = b.type === BT.Factory ? 0.42 : 0.2;
        for (const [dx, dy] of smoke) drawSmoke(ctx, bx + dx * z, by + dy * z, z * strong, frame.time, b.id + dx * 10);
      }
    }
  }

  private drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, time: number): void {
    ctx.strokeStyle = '#6b4a2c';
    ctx.lineWidth = Math.max(1, r * 0.16);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 7);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + time * 0.001;
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * r * 1.16, y + Math.sin(a) * r * 1.16);
    }
    ctx.stroke();
  }

  private drawPenned(ctx: CanvasRenderingContext2D, b: Building, frame: Frame): void {
    const s = this.sim.settlements.get(b.settlementId);
    if (!s || s.livestock <= 0) return;
    const z = this.camera.zoom;
    const pens = s.buildings.filter((id) => this.sim.buildings.get(id)?.type === BT.Pen);
    const share = Math.ceil(s.livestock / Math.max(1, pens.length));
    const shown = Math.min(5, share);
    // Goats mostly, with the odd boar or cow.
    for (let i = 0; i < shown; i++) {
      const roll = hash2(b.id, i, 3);
      const species = roll < 0.62 ? 3 : roll < 0.8 ? 1 : 2;
      const drift = Math.sin(frame.time * 0.00025 + i * 2 + b.id);
      const wx = b.x + 0.35 + hash2(b.id, i, 4) * 1.3 + drift * 0.14;
      const wy = b.y + 0.55 + (i / Math.max(1, shown)) * 1.15;
      const [sx, sy] = this.camera.toScreen(wx, wy);
      drawAnimal(ctx, species, sx, sy, z * 0.34, Math.cos(frame.time * 0.00025 + i * 2 + b.id), frame.time + i * 900, false, false);
    }
  }

  private drawWildAnimal(ctx: CanvasRenderingContext2D, a: Animal, x: number, y: number, frame: Frame): void {
    const [sx, sy] = this.camera.toScreen(x, y);
    const moving = !frame.calm && Math.hypot(a.x - a.px, a.y - a.py) > 0.01;
    drawAnimal(ctx, a.species, sx, sy, this.camera.zoom * 0.42, a.tx - a.x, frame.time + a.id * 137, moving, a.age < 1);
  }

  private colors(p: Person, s: Settlement | undefined) {
    const sim = this.sim;
    const culture = s?.cultureId ?? 0;
    const woven = !!s?.knows[T.weaving];
    const elder = sim.age(p) > 55;
    let c = this.figureCache.get(p.id);
    if (!c || c.culture !== culture || c.woven !== woven || c.elder !== elder) {
      const hue = sim.cultures[culture]?.hue ?? 30;
      const shade = 40 + (p.id % 7) * 3;
      const dyed = hsl(hue + ((p.id * 13) % 21) - 10, 48, shade);
      const tunic = woven ? dyed : mix(scale(HIDE, 1.05 + (p.id % 5) * 0.1), dyed, 0.34);
      const hair = elder ? mix(GREY_HAIR, hairColor(p.genes.hair), Math.max(0, 1 - (sim.age(p) - 55) / 15)) : hairColor(p.genes.hair);
      c = { tunic: css(tunic), trousers: css(scale(tunic, 0.55)), skin: css(skinColor(p.genes.skin)), hair: css(hair), culture, woven, elder };
      this.figureCache.set(p.id, c);
      if (this.figureCache.size > 20000) this.figureCache.clear();
    }
    return c;
  }

  /** How tall this person is drawn, in tiles. */
  heightOf(p: Person): number {
    const age = this.sim.age(p);
    const adult = (0.7 + p.genes.height * 0.16) * (p.female ? 0.95 : 1);
    if (age >= 17) return adult;
    return adult * (0.42 + 0.58 * Math.pow(Math.max(0, age) / 17, 0.8));
  }

  figure(p: Person, sx: number, sy: number, frame: Frame, baby?: Person): Figure {
    const sim = this.sim;
    const s = sim.settlements.get(p.settlementId);
    const c = this.colors(p, s);
    const z = this.camera.zoom;
    const t = p.task;
    const moving = !frame.calm && Math.hypot(p.x - p.px, p.y - p.py) > 0.004;
    const { pose, held } = frame.calm ? { pose: 'stand' as Pose, held: undefined } : poseOf(p, moving);
    const loaded = !frame.calm && t.phase === 'back' && t.good >= 0 && t.amount > 0;
    const load = loaded ? css(GOOD_COLORS[t.good] ?? [150, 130, 100]) : t.act === A.Migrate && p.id % 2 ? css(HIDE) : undefined;
    return {
      x: sx,
      y: sy,
      h: Math.max(7, this.heightOf(p) * z),
      facing: p.facing,
      pose,
      t: frame.time + p.id * 397,
      skin: c.skin,
      hair: c.hair,
      longHair: p.female,
      tunic: c.tunic,
      trousers: c.trousers,
      elder: c.elder,
      load,
      held: load && held !== 'rod' ? undefined : held,
      baby: baby ? css(skinColor(baby.genes.skin)) : undefined,
      detail: z >= CLOSE_ZOOM,
    };
  }

  private drawAtmosphere(ctx: CanvasRenderingContext2D, frame: Frame, view: View): void {
    const sim = this.sim;
    const cam = this.camera;
    const light = daylight(sim.doy, sim.minute);
    const dark = 1 - light;
    const w = cam.width;
    const h = cam.height;
    const weather = sim.weather.kind;

    if (weather === 'cloudy' || weather === 'rain' || weather === 'snow' || weather === 'storm') {
      ctx.fillStyle = weather === 'storm' ? 'rgba(40,48,70,0.24)' : 'rgba(90,100,120,0.11)';
      ctx.fillRect(0, 0, w, h);
    }
    // Warm light at dawn and dusk.
    const dusk = 1 - Math.abs(light - 0.5) * 2;
    if (dusk > 0.05) {
      ctx.fillStyle = `rgba(255,128,46,${0.13 * dusk})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (dark > 0.02) {
      ctx.fillStyle = `rgba(12,18,52,${0.6 * dark})`;
      ctx.fillRect(0, 0, w, h);
    }
    if (dark > 0.25) this.drawLights(ctx, frame, view, dark);

    if (weather === 'rain' || weather === 'storm') {
      ctx.strokeStyle = 'rgba(190,210,240,0.38)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      const count = Math.round((w * h) / (weather === 'storm' ? 2600 : 4800));
      for (let i = 0; i < count; i++) {
        const x = (hash2(i, 1, 9) * (w + 200) + frame.time * 0.12) % (w + 200) - 100;
        const y = (hash2(i, 2, 9) * h + frame.time * (0.7 + hash2(i, 3, 9) * 0.3)) % h;
        ctx.moveTo(x, y);
        ctx.lineTo(x + 3, y + 13);
      }
      ctx.stroke();
    } else if (weather === 'snow') {
      ctx.fillStyle = 'rgba(244,248,255,0.8)';
      const count = Math.round((w * h) / 6000);
      for (let i = 0; i < count; i++) {
        const y = (hash2(i, 2, 9) * h + frame.time * (0.035 + hash2(i, 3, 9) * 0.04)) % h;
        const x = (hash2(i, 1, 9) * w + Math.sin(frame.time * 0.001 + i) * 18 + w) % w;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  private drawLights(ctx: CanvasRenderingContext2D, frame: Frame, view: View, dark: number): void {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;
    const strength = Math.min(1, (dark - 0.25) / 0.5);
    const late = sim.minute < 5 * 60 || sim.minute > 22 * 60;
    const previous = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    const shine = (wx: number, wy: number, radius: number, a: number) => {
      const [sx, sy] = cam.toScreen(wx, wy);
      const r = Math.max(2.5, radius * z);
      ctx.globalAlpha = a * strength;
      ctx.drawImage(this.glow, sx - r, sy - r, r * 2, r * 2);
    };
    for (const b of sim.buildings.values()) {
      if (b.progress < 1 || b.x < view.x0 || b.x > view.x1 || b.y < view.y0 || b.y > view.y1) continue;
      if (b.type === BT.Fire) {
        const flicker = 1 + Math.sin(frame.time * 0.012 + b.id) * 0.06;
        shine(b.x + 0.5, b.y + 0.6, 3.4 * flicker, 0.7);
        continue;
      }
      const spots = LIGHTS[b.type];
      if (!spots) continue;
      if (isDwelling(b.type)) {
        // Most households are dark and asleep in the small hours.
        if (b.householdId < 0 || (late && hash2(b.id, sim.day, 6) > 0.12)) continue;
      } else if (late && b.type !== BT.Hospital && b.type !== BT.Temple) continue;
      if (z < FIGURE_ZOOM) shine(b.x + BUILDINGS[b.type].w / 2, b.y + 0.6, 1.4, 0.7);
      else for (const [x, y, r] of spots) shine(b.x + x, b.y + y, r * 4.2, 0.55);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = previous;
  }

  private drawSelection(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;

    const town = sim.settlements.get(frame.selectedSettlement);
    if (town) {
      const [sx, sy] = cam.toScreen(town.x + 0.5, town.y + 0.5);
      ctx.strokeStyle = 'rgba(255,214,107,0.75)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(sx, sy, (7 + Math.sqrt(town.members.length) * 1.1) * z, 0, 7);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const p = sim.people.get(frame.selected);
    if (!p) return;
    const [x, y] = this.personAt(p, frame.alpha);
    const [sx, sy] = cam.toScreen(x, y);

    // The road still ahead.
    if (!frame.calm && p.task.phase !== 'do' && p.pathStep < p.path.length) {
      ctx.strokeStyle = 'rgba(255,214,107,0.8)';
      ctx.lineWidth = Math.max(1.5, Math.min(3, z * 0.08));
      ctx.setLineDash([2, 6]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      let lx = sx;
      let ly = sy;
      for (let i = p.pathStep; i < p.path.length; i += 2) {
        [lx, ly] = cam.toScreen(p.path[i], p.path[i + 1]);
        ctx.lineTo(lx, ly);
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, 7);
      ctx.stroke();
    }

    if (z < FIGURE_ZOOM) {
      ctx.strokeStyle = '#ffd66b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(sx, sy, 7 + Math.sin(frame.time * 0.005) * 2, 0, 7);
      ctx.stroke();
    }
    const top = sy - Math.max(7, this.heightOf(p) * z) - 10;
    this.tag(ctx, p.name, sx, top, true);
  }

  private tag(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, strong: boolean): void {
    ctx.font = `${strong ? 600 : 500} 12px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = 'rgba(28,22,16,0.86)';
    roundRect(ctx, x - w / 2, y - 18, w, 19, 5);
    ctx.fill();
    ctx.fillStyle = strong ? '#ffd66b' : '#f1e8d6';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y - 8);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  private drawBubbles(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const sim = this.sim;
    const cam = this.camera;
    ctx.font = '12px system-ui, sans-serif';
    let drawn = 0;
    const taken: [number, number, number][] = [];
    // The selected person speaks first, so their words are never crowded out.
    const bubbles = sim.bubbles.slice().sort((a, b) => Number(b.personId === frame.selected) - Number(a.personId === frame.selected));
    // Nobody else's words may cover the selected person's name.
    const chosen = sim.people.get(frame.selected);
    if (chosen) {
      const [x, y] = this.personAt(chosen, frame.alpha);
      const [sx, sy] = cam.toScreen(x, y);
      taken.push([sx, sy - Math.max(7, this.heightOf(chosen) * cam.zoom) - 7, ctx.measureText(chosen.name).width + 18]);
    }
    for (const bubble of bubbles) {
      if (drawn >= 14) break;
      const p = sim.people.get(bubble.personId);
      if (!p) continue;
      const [x, y] = this.personAt(p, frame.alpha);
      const [sx, sy] = cam.toScreen(x, y);
      if (sx < -100 || sy < 0 || sx > cam.width + 100 || sy > cam.height + 60) continue;
      const top = sy - this.heightOf(p) * cam.zoom - (p.id === frame.selected ? 32 : 8);
      const w = ctx.measureText(bubble.text).width + 16;
      if (p.id !== frame.selected && taken.some(([tx, ty, tw]) => Math.abs(tx - sx) < (tw + w) / 2 && Math.abs(ty - top) < 24)) continue;
      taken.push([sx, top, w]);
      drawn++;
      ctx.fillStyle = 'rgba(250,245,232,0.95)';
      roundRect(ctx, sx - w / 2, top - 22, w, 20, 8);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx - 4, top - 3);
      ctx.lineTo(sx, top + 3);
      ctx.lineTo(sx + 4, top - 3);
      ctx.fill();
      ctx.fillStyle = '#2c2318';
      ctx.textAlign = 'center';
      ctx.fillText(bubble.text, sx, top - 8);
      ctx.textAlign = 'left';
    }
  }

  private drawLabels(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;
    this.labels = [];
    const fade = Math.max(0, Math.min(1, (40 - z) / 16));
    if (fade <= 0) return;
    const taken: Label[] = [];
    const towns = [...sim.settlements.values()].sort((a, b) => b.members.length - a.members.length);
    ctx.textAlign = 'center';
    ctx.globalAlpha = fade;
    for (const s of towns) {
      const radius = Math.min(14, 3 + Math.sqrt(s.members.length) * 0.5);
      const [sx, sy0] = cam.toScreen(s.x + 0.5, s.y - radius);
      const sy = Math.max(sy0, cam.toScreen(0, s.y)[1] - 150);
      if (sx < -80 || sy < -20 || sx > cam.width + 80 || sy > cam.height + 20) continue;
      const size = s.members.length > 220 ? 16 : s.members.length > 80 ? 14 : 12;
      ctx.font = `600 ${size}px Georgia, 'Times New Roman', serif`;
      const sub = `${s.members.length}${s.nomadic ? ', on the move' : ''}`;
      const w = Math.max(ctx.measureText(s.name).width, 40) + 12;
      const label = { id: s.id, x: sx - w / 2, y: sy - size - 6, w, h: size + 22 };
      if (taken.some((o) => label.x < o.x + o.w && label.x + label.w > o.x && label.y < o.y + o.h && label.y + label.h > o.y)) continue;
      taken.push(label);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(24,18,10,0.82)';
      ctx.lineWidth = 3.5;
      ctx.strokeText(s.name, sx, sy);
      ctx.fillStyle = s.id === frame.selectedSettlement ? '#ffd66b' : '#fbf3df';
      ctx.fillText(s.name, sx, sy);
      ctx.font = '11px system-ui, sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeText(sub, sx, sy + 13);
      ctx.fillStyle = css(hsl(this.hueOf(s.id), 65, 78));
      ctx.fillText(sub, sx, sy + 13);
    }
    this.labels = taken;
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  private drawHover(ctx: CanvasRenderingContext2D, frame: Frame): void {
    const hover = frame.hover;
    if (!hover) return;
    const sim = this.sim;
    const cam = this.camera;
    if (hover.kind === 'person') {
      const p = sim.people.get(hover.id);
      if (!p || p.id === frame.selected) return;
      const [x, y] = this.personAt(p, frame.alpha);
      const [sx, sy] = cam.toScreen(x, y);
      this.tag(ctx, `${p.name}, ${Math.floor(sim.age(p))}`, sx, sy - Math.max(7, this.heightOf(p) * cam.zoom) - 8, false);
    } else if (hover.kind === 'building') {
      const b = sim.buildings.get(hover.id);
      if (!b) return;
      const info = BUILDINGS[b.type];
      const [sx, sy] = cam.toScreen(b.x + info.w / 2, b.y);
      let text = info.name;
      if (b.progress < 1) text += `, being built (${Math.round(b.progress * 100)}%)`;
      else if (b.type === BT.Field) text += b.ripe ? ', ripe' : b.sown ? `, growing (${Math.round(b.growth * 100)}%)` : ', fallow';
      else if (isDwelling(b.type)) {
        const h = sim.households.get(b.householdId);
        const head = h ? sim.people.get(h.members[0]) : undefined;
        const others = (sim.settlements.get(b.settlementId)?.households.filter((id) => sim.households.get(id)?.homeId === b.id).length ?? 1) - 1;
        if (head) text += `, home of ${head.name}${others > 0 ? ` and ${others} other ${others === 1 ? 'family' : 'families'}` : ''}`;
      }
      this.tag(ctx, text, sx, sy - 6, false);
    } else if (hover.kind === 'animal') {
      const a = sim.animals.find((o) => o.id === hover.id);
      if (!a) return;
      const [sx, sy] = cam.toScreen(a.x, a.y);
      this.tag(ctx, ANIMAL_NAMES[a.species], sx, sy - cam.zoom * 0.8, false);
    }
  }

  /** What is under a point of the screen. */
  pick(sx: number, sy: number, alpha: number): Pick | null {
    const sim = this.sim;
    const cam = this.camera;
    const z = cam.zoom;
    const [wx, wy] = cam.toWorld(sx, sy);
    if (z < 22) {
      for (const l of this.labels) {
        if (sx >= l.x && sx <= l.x + l.w && sy >= l.y && sy <= l.y + l.h) return { kind: 'settlement', id: l.id };
      }
    }
    let best: Person | undefined;
    let bestD = Math.max(9, z * 0.45);
    for (const p of sim.people.values()) {
      const [x, y] = this.personAt(p, alpha);
      if (Math.abs(x - wx) > 3 || Math.abs(y - wy) > 3) continue;
      const [px, py] = cam.toScreen(x, y);
      const mid = z >= FIGURE_ZOOM ? py - this.heightOf(p) * z * 0.5 : py;
      const d = Math.hypot(px - sx, mid - sy) + (sim.age(p) < 3 ? 6 : 0);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (best) return { kind: 'person', id: best.id };
    if (z >= FIGURE_ZOOM) {
      for (const a of sim.animals) {
        if (Math.abs(a.x - wx) < 0.5 && wy - a.y < 0.2 && a.y - wy < 0.7) return { kind: 'animal', id: a.id };
      }
    }
    if (z >= CHUNK_ZOOM) {
      const world = sim.world;
      if (world.inBounds(Math.floor(wx), Math.floor(wy))) {
        const id = world.building[world.idx(Math.floor(wx), Math.floor(wy))];
        if (id >= 0 && sim.buildings.has(id)) return { kind: 'building', id };
      }
    }
    if (z < FIGURE_ZOOM) {
      let town: Settlement | undefined;
      let d = Math.max(4, 14 / z);
      for (const s of sim.settlements.values()) {
        const dist = Math.hypot(s.x - wx, s.y - wy);
        if (dist < d) {
          d = dist;
          town = s;
        }
      }
      if (town) return { kind: 'settlement', id: town.id };
    }
    return null;
  }

  /** The whole world in a small picture, with the current view marked. */
  drawMinimap(ctx: CanvasRenderingContext2D, width: number, height: number, selected: number): void {
    const sim = this.sim;
    const world = sim.world;
    const cam = this.camera;
    const k = width / world.w;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.terrain.overview(this.look), 0, 0, width, height);
    for (const s of sim.settlements.values()) {
      ctx.fillStyle = css(hsl(this.hueOf(s.id), 85, 62));
      ctx.strokeStyle = 'rgba(20,14,8,0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(s.x * k, s.y * k, Math.max(1.8, Math.sqrt(s.members.length) * 0.28), 0, 7);
      ctx.fill();
      ctx.stroke();
    }
    const p = sim.people.get(selected);
    if (p) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(p.x * k - 1.5, p.y * k - 1.5, 3, 3);
    }
    const [x0, y0] = cam.toWorld(0, 0);
    const [x1, y1] = cam.toWorld(cam.width, cam.height);
    ctx.strokeStyle = '#fff6df';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(Math.max(0, x0 * k), Math.max(0, y0 * k), Math.min(width, x1 * k) - Math.max(0, x0 * k), Math.min(height, y1 * k) - Math.max(0, y0 * k));
  }

  /** A place worth looking at when the world is first shown. */
  firstView(): { x: number; y: number } {
    let best: Settlement | undefined;
    for (const s of this.sim.settlements.values()) {
      const water = this.sim.world.findNear(s.x, s.y, 8, (i) => this.sim.world.biome[i] === B.River) >= 0 ? 30 : 0;
      const score = s.members.length + water;
      if (!best || score > best.members.length) best = s;
    }
    return best ? { x: best.x + 0.5, y: best.y + 0.5 } : { x: this.sim.world.w / 2, y: this.sim.world.h / 2 };
  }
}

interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const ANIMAL_NAMES = ['Red deer', 'Wild boar', 'Aurochs', 'Wild goat', 'Wild horse', 'Wolf'];

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** What a person's body is doing, from what they are busy with. */
export function poseOf(p: Person, moving: boolean): { pose: Pose; held?: Figure['held'] } {
  const t = p.task;
  const hunter: Figure['held'] = p.known[T.bow] ? 'bow' : 'spear';
  if (moving || (t.phase !== 'do' && t.act !== A.Idle && t.act !== A.Carried)) {
    const held: Figure['held'] =
      t.act === A.Hunt || t.act === A.Raid
        ? hunter
        : t.act === A.Chop
          ? 'axe'
          : t.act === A.Mine
            ? 'pick'
            : t.act === A.Fish
              ? 'rod'
              : t.act === A.Gather || t.act === A.Herbs
                ? 'basket'
                : t.act === A.Herd || t.act === A.Explore || t.act === A.Migrate
                  ? 'staff'
                  : undefined;
    return { pose: moving ? 'walk' : 'stand', held };
  }
  switch (t.act) {
    case A.Sleep:
      return { pose: 'lie' };
    case A.Eat:
    case A.Warm:
    case A.Rest:
    case A.Story:
    case A.Childcare:
    case A.Learn:
    case A.Cook:
    case A.Tailor:
    case A.Pottery:
    case A.Preserve:
      return { pose: 'sit' };
    case A.Water:
      return { pose: 'bend' };
    case A.Gather:
    case A.Herbs:
      return { pose: 'bend', held: 'basket' };
    case A.Farm:
      return { pose: 'bend' };
    case A.Hunt:
      return { pose: 'hunt', held: hunter };
    case A.Raid:
      return { pose: 'chop', held: 'axe' };
    case A.Fish:
      return { pose: 'fish', held: 'rod' };
    case A.Chop:
      return { pose: 'chop', held: 'axe' };
    case A.Mine:
      return { pose: 'chop', held: 'pick' };
    case A.Build:
    case A.Toolmaking:
    case A.Smith:
      return { pose: 'chop', held: 'hammer' };
    case A.Heal:
    case A.Worship:
    case A.Experiment:
      return { pose: 'kneel' };
    case A.Socialize:
    case A.Court:
    case A.Teach:
    case A.Trade:
    case A.Govern:
      return { pose: 'talk' };
    case A.Play:
      return { pose: 'play' };
    case A.Mourn:
      return { pose: 'mourn' };
    case A.Study:
      return { pose: 'read', held: 'book' };
    case A.Festival:
      return { pose: 'dance' };
    case A.Herd:
    case A.Explore:
      return { pose: 'stand', held: 'staff' };
    default:
      return { pose: 'stand' };
  }
}
