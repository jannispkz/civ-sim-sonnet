/**
 * Names on the map: which ones to show at a zoom, where to put them so that none overlap, and
 * the picture of rendered text they are cut from.
 */
import type { Earth, Feature, FeatureKind } from '../shared/earth.ts';
import { wrapLon, type Camera } from './camera.ts';
import { CANALS, type CanalId } from './canal.ts';
import type { Rgb } from './layers.ts';
import type { PlacedCity } from './scene.ts';
import { NEWS_RADIUS } from './news.ts';
import type { StraitMark } from './trade.ts';
import { MARK_LIFT, MARK_RADIUS, warAlpha, warSize, type BattleMark } from './war.ts';

export const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'P052', 'C059', 'Century Schoolbook', 'Noto Serif', Georgia, serif";

export type Tone = 'day' | 'night';

interface Style {
  size: number;
  italic?: boolean;
  weight?: number;
  /** Extra space between letters, in pixels. */
  spacing?: number;
  upper?: boolean;
  color: string;
  halo: string;
  haloWidth: number;
}

const INK = '#231c14';
const CREAM = 'rgba(247, 241, 226, 0.7)';
const NIGHT_TEXT = 'rgba(226, 220, 204, 0.92)';
const NIGHT_HALO = 'rgba(4, 7, 13, 0.85)';

function featureStyle(kind: FeatureKind, rank: number): Style {
  const big = rank <= 1 ? 1 : rank <= 3 ? 0.5 : 0;
  switch (kind) {
    case 'ocean':
      return { size: 19, italic: true, spacing: 7, color: 'rgba(206, 224, 232, 0.86)', halo: 'rgba(16, 36, 52, 0.5)', haloWidth: 2.5 };
    case 'sea':
      return { size: 11.5 + big * 3, italic: true, spacing: 1.5 + big, color: 'rgba(204, 223, 232, 0.9)', halo: 'rgba(16, 36, 52, 0.55)', haloWidth: 2.2 };
    case 'lake':
    case 'river':
      return { size: 11 + big * 1.5, italic: true, spacing: 0.4, color: '#1d4a66', halo: 'rgba(247, 241, 226, 0.55)', haloWidth: 1.8 };
    case 'mountains':
      return { size: 10.5 + big * 2, italic: true, spacing: 1.6 + big, color: 'rgba(84, 62, 44, 0.95)', halo: 'rgba(247, 241, 226, 0.7)', haloWidth: 2.2 };
    case 'island':
      return { size: 10.5 + big * 2, italic: true, spacing: 0.6, color: 'rgba(52, 43, 32, 0.95)', halo: CREAM, haloWidth: 2.2 };
    default:
      return { size: 10 + big * 2.5, spacing: 2.6 + big * 1.6, upper: true, color: 'rgba(72, 60, 44, 0.9)', halo: 'rgba(247, 241, 226, 0.66)', haloWidth: 2.2 };
  }
}

function nightly(style: Style): Style {
  return { ...style, color: NIGHT_TEXT, halo: NIGHT_HALO };
}

/** Closer than these the map is houses and people, and names across them would only be in the way. */
const FEATURE_LAST_PX = 5000;
const TOWN_LAST_PX = 9000;
const TOWN_ABOVE_PX = 2600;

/** Where the name of a country is tried, in its own heights up and down from the middle. */
const NUDGES = [0, -1.1, 1.1, -2.2, 2.2];
/** The sizes states are lettered in: a name grows and shrinks with its land on the screen. */
const STATE_SIZES = [12, 14, 16, 19, 22];
/** Letter spacing as a share of the size, and the width a letter then takes. */
const STATE_SPACING = 0.27;
const STATE_LETTER = 0.93;
/** How quickly a name follows its country, and the seconds the name of a fallen state takes to go. */
const FOLLOW = 3.2;
const FALLEN_SECONDS = 2;

/**
 * The size for the name of a state whose land is so many pixels wide and high. One that is
 * lettered already changes only when its land has clearly outgrown the size it has.
 */
export function stateSize(width: number, height: number, letters: number, now = 0): number {
  const room = (width * 0.9 - 20) / (Math.max(3, letters) * STATE_LETTER);
  const want = Math.min(12 + Math.max(0, room - 13) * 0.32, Math.max(12, height * 0.34));
  const off = (size: number) => Math.abs(size - want) - (size === now ? 0.9 : 0);
  return STATE_SIZES.reduce((best, size) => (off(size) < off(best) ? size : best));
}

/** Zoom (screen pixels per degree) from which a feature of a rank is named. */
const RANK_PX = [0, 5, 10, 21, 42, 85, 150];

interface Candidate {
  key: string;
  text: string;
  style: Style;
  lon: number;
  lat: number;
  priority: number;
  minPx: number;
  maxPx: number;
  /** Radius of the symbol the name belongs to; 0 centres the name on the point. */
  point: number;
  angle: number;
  /** A sideways nudge in pixels, across the angle, so that a river's name sits beside it. */
  lift: number;
  /** For a settlement: how far its houses reach, in degrees. */
  reach?: number;
  /** For the name of a country: its height in degrees, within which the name may be moved. */
  room?: number;
  /** For the name of a state: how wide its land is in degrees, by which it is sized. */
  span?: number;
}

/** A name written across a country: a state, or a stretch of one faith or culture. */
export interface Territory {
  key: string;
  text: string;
  /** What kind of thing it names: states are lettered in capitals. */
  kind: 'state' | 'group';
  lon: number;
  lat: number;
  /** Rough width and height of the country in degrees. */
  width: number;
  height: number;
  cells: number;
  /** The colour of the country on the map. */
  color: Rgb;
}

interface Metrics {
  width: number;
  height: number;
}

interface Shown {
  candidate: Candidate;
  metrics: Metrics;
  dx: number;
  dy: number;
  alpha: number;
  target: number;
  /** Which of the four sides of its symbol the name took, to keep it there. */
  side: number;
  /** Fading out only to come back on another side. */
  moving?: boolean;
  /** Where the name of a country is and how large, on its way to where it should be. */
  lon: number;
  lat: number;
  size: number;
  /** The picture it was last cut from, used until one of its new size is drawn. */
  picture?: string;
  /** The size that picture was drawn in, the size and tone last looked up, and whether that one is still to be drawn. */
  drawn?: number;
  wants?: number;
  tone?: Tone;
  late?: boolean;
  /** Its state is no more: it goes slowly. */
  fallen?: boolean;
}

interface Slot {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const LABEL_STRIDE = 11;

export class Labels {
  private features: Candidate[] = [];
  private cities: Candidate[] = [];
  private territories: Candidate[] = [];
  private pins: readonly BattleMark[] = [];
  private pinned = '';
  private notes: readonly { lon: number; lat: number; dx: number; dy: number }[] = [];
  private jumped = true;
  /** Change without movement. */
  still = false;
  private canals: Candidate[] = [];
  private straits: Candidate[] = [];
  private readonly shown = new Map<string, Shown>();
  private readonly metrics = new Map<string, Metrics>();
  private readonly slots = new Map<string, Slot>();
  private readonly scratch: HTMLCanvasElement | OffscreenCanvas;
  private readonly context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private shelfX = 1;
  private shelfY = 1;
  private shelfHeight = 0;
  private last = { lon: 1e9, lat: 0, scale: 0, curl: 0, at: -1e9 };
  private stale = true;
  private tone: Tone = 'day';
  /** Instances ready for the shader. */
  data = new Float32Array(LABEL_STRIDE * 256);
  count = 0;
  /** Called with a rendered name to copy into the picture. */
  onRaster: (x: number, y: number, image: ImageData) => void = () => {};

  constructor(
    earth: Earth,
    readonly atlasSize: number,
    private readonly dpr: number,
    onLand: (lon: number, lat: number) => boolean,
    createCanvas: (width: number, height: number) => HTMLCanvasElement | OffscreenCanvas,
  ) {
    this.scratch = createCanvas(1024, 96);
    this.context = this.scratch.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
    this.features = featureCandidates(earth, onLand);
  }

  setTone(tone: Tone): void {
    if (tone === this.tone) return;
    this.tone = tone;
    this.stale = true;
  }

  setCities(placed: readonly PlacedCity[]): void {
    this.cities = placed
      .filter((p) => p.city.name)
      .map((p) => {
        const c = p.city;
        const grand = c.kind === 'metropolis' ? 2 : c.kind === 'city' ? 1 : 0;
        return {
          key: `c${c.id}:${c.name}:${grand}${c.capital ? 'k' : ''}${c.ruined ? 'r' : ''}`,
          text: c.name,
          style: {
            size: 11 + grand * 1.25 + (c.capital ? 0.5 : 0),
            weight: c.capital ? 700 : 400,
            italic: c.ruined,
            color: c.ruined ? 'rgba(70, 62, 52, 0.85)' : INK,
            halo: CREAM,
            haloWidth: 2.4,
          },
          lon: p.lon,
          lat: p.lat,
          priority: 40 + Math.log10(p.importance + 10) * 6 - p.minPx * 0.04,
          minPx: p.minPx * 1.08,
          maxPx: TOWN_LAST_PX,
          point: p.radius,
          angle: 0,
          lift: 0,
          reach: p.footprint,
        };
      });
    this.stale = true;
  }

  /** `lived` is whether the world has only moved on since the last time, and not jumped to another year. */
  setTerritories(shapes: readonly Territory[], lived = false): void {
    this.jumped = !lived;
    this.territories = shapes.map((s) => {
      const [r, g, b] = s.color.map((v) => Math.round(v * 0.24));
      const state = s.kind === 'state';
      return {
        // The colour is part of the picture, so a name is drawn again when its country changes colour.
        key: `${s.key}:${s.text}:${r},${g},${b}`,
        text: s.text,
        style: { size: state ? 14 : 13.5, spacing: state ? 14 * STATE_SPACING : 0.8, upper: state, italic: !state, weight: 600, color: `rgba(${r}, ${g}, ${b}, 0.95)`, halo: 'rgba(250, 245, 232, 0.78)', haloWidth: 2.4 },
        lon: s.lon,
        lat: s.lat,
        priority: 70 + Math.log10(s.cells + 1) * 8,
        // Shown once its land is wide enough to hold the name; never deep inside a city.
        minPx: (s.text.length * (state ? 12 : 7) + 20) / Math.max(0.5, s.width * 0.9),
        maxPx: 2600 / Math.max(1, s.width),
        point: 0,
        angle: 0,
        lift: 0,
        room: s.height,
        span: state ? s.width : undefined,
      };
    });
    this.stale = true;
  }

  /** The marks of battle drawn over the map. Names are put where the marks will not lie on them. */
  setPins(marks: readonly BattleMark[]): void {
    const shown = marks.filter((m) => !m.covered);
    const mark = shown.map((m) => `${m.lon.toFixed(2)},${m.lat.toFixed(2)},${Math.round(m.minPx)}`).join(';');
    if (mark === this.pinned) return;
    this.pinned = mark;
    this.pins = shown;
    this.stale = true;
  }

  /** The marks of the news, and how far each floats from its place, which names keep clear of too. */
  setNotes(notes: readonly { lon: number; lat: number; dx: number; dy: number }[]): void {
    this.notes = notes;
    this.crowded = true;
  }
  /** The marks have moved since the names were laid out. */
  private crowded = false;

  /** The canals dug by now. A cut a few pixels long is found by its name. */
  setCanals(open: readonly CanalId[]): void {
    const dug = CANALS.filter((canal) => open.includes(canal.id));
    if (dug.map((canal) => `n${canal.id}`).join() === this.canals.map((c) => c.key).join()) return;
    this.canals = dug.map(({ id, name, line }) => {
      const middle = 2 * Math.floor(line.length / 4);
      return {
        key: `n${id}`,
        text: name,
        style: featureStyle('river', 1),
        lon: line[middle],
        lat: line[middle + 1],
        priority: 100,
        minPx: 0,
        maxPx: FEATURE_LAST_PX,
        point: 6,
        angle: 0,
        lift: 0,
      };
    });
    this.stale = true;
  }

  /** The straits, named on the map of trade only. */
  setStraits(marks: readonly StraitMark[]): void {
    const straits = marks.map(
      ({ lon, lat, color, text }): Candidate => ({
        key: `x${text}`,
        text,
        style: { size: 12, weight: 600, color: 'rgba(38, 34, 34, 0.96)', halo: `rgba(${color.join(', ')}, 0.9)`, haloWidth: 2.6 },
        lon,
        lat,
        priority: 130,
        minPx: 3,
        maxPx: FEATURE_LAST_PX,
        point: 8,
        angle: 0,
        lift: 0,
      }),
    );
    if (straits.map((c) => c.key).join() === this.straits.map((c) => c.key).join()) return;
    this.straits = straits;
    this.stale = true;
  }

  private font(style: Style): string {
    return `${style.italic ? 'italic ' : ''}${style.weight ?? 400} ${(style.size * this.dpr).toFixed(2)}px ${SERIF}`;
  }

  private styled(candidate: Candidate): Style {
    return this.tone === 'night' ? nightly(candidate.style) : candidate.style;
  }

  private measure(candidate: Candidate): Metrics {
    const key = pictureOf(candidate);
    let m = this.metrics.get(key);
    if (m) return m;
    const style = candidate.style;
    const ctx = this.context;
    ctx.font = this.font(style);
    (ctx as { letterSpacing?: string }).letterSpacing = `${(style.spacing ?? 0) * this.dpr}px`;
    const text = style.upper ? candidate.text.toUpperCase() : candidate.text;
    const pad = Math.ceil(style.haloWidth * this.dpr) + 2;
    m = { width: Math.ceil(ctx.measureText(text).width) + pad * 2, height: Math.ceil(style.size * this.dpr * 1.42) + pad * 2 };
    this.metrics.set(key, m);
    return m;
  }

  /** Draws one name and hands it over; false when the picture is full. */
  private raster(label: Shown): boolean {
    const key = `${this.tone}:${pictureOf(label.candidate)}`;
    if (this.slots.has(key)) return true;
    const { width, height } = label.metrics;
    if (width > 1024 || height > 96) return true;
    if (this.shelfX + width + 1 > this.atlasSize) {
      this.shelfX = 1;
      this.shelfY += this.shelfHeight + 1;
      this.shelfHeight = 0;
    }
    if (this.shelfY + height + 1 > this.atlasSize) return false;
    const style = this.styled(label.candidate);
    const ctx = this.context;
    ctx.clearRect(0, 0, width, height);
    ctx.font = this.font(style);
    (ctx as { letterSpacing?: string }).letterSpacing = `${(style.spacing ?? 0) * this.dpr}px`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    const text = style.upper ? label.candidate.text.toUpperCase() : label.candidate.text;
    const pad = Math.ceil(style.haloWidth * this.dpr) + 2;
    ctx.strokeStyle = style.halo;
    ctx.lineWidth = style.haloWidth * 2 * this.dpr;
    ctx.strokeText(text, pad, height / 2);
    ctx.fillStyle = style.color;
    ctx.fillText(text, pad, height / 2);
    const image = ctx.getImageData(0, 0, width, height);
    // The shader blends with the alpha already multiplied in.
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255;
      d[i] *= a;
      d[i + 1] *= a;
      d[i + 2] *= a;
    }
    this.onRaster(this.shelfX, this.shelfY, image);
    this.slots.set(key, { x: this.shelfX, y: this.shelfY, width, height });
    this.shelfX += width + 1;
    this.shelfHeight = Math.max(this.shelfHeight, height);
    return true;
  }

  private clearAtlas(): void {
    this.slots.clear();
    this.shelfX = 1;
    this.shelfY = 1;
    this.shelfHeight = 0;
  }

  /** Chooses which names to show for the current view. Cheap enough to run several times a second. */
  private layout(camera: Camera, showTerritories: boolean): void {
    const px = camera.px;
    const w = camera.width;
    const h = camera.height;
    const d = this.dpr;
    const pool: Candidate[] = [];
    const gather = (list: Candidate[]) => {
      for (const c of list) {
        if (px < c.minPx || px > c.maxPx) continue;
        const { x, y, facing } = camera.locate(c.lon, c.lat);
        // Names near the rim of the planet are crushed and half behind it.
        if (facing < 0.3 || x < -80 || x > w + 80 || y < -30 || y > h + 30) continue;
        pool.push(c);
      }
    };
    gather(this.features);
    gather(this.cities);
    gather(this.straits);
    // On the map of trade a canal is one of the straits.
    if (!this.straits.length) gather(this.canals);
    if (showTerritories) gather(this.territories);
    // A name already on screen keeps its place against a slightly better newcomer: no flicker.
    const rank = (c: Candidate) => c.priority + ((this.shown.get(c.key)?.target ?? 0) > 0 ? 4 : 0);
    pool.sort((a, b) => rank(b) - rank(a));

    const tile = 96;
    const columns = Math.ceil((w + 200) / tile) + 1;
    const grid = new Map<number, number[][]>();
    const free = (x0: number, y0: number, x1: number, y1: number): boolean => {
      for (let gy = Math.floor((y0 + 100) / tile); gy <= Math.floor((y1 + 100) / tile); gy++) {
        for (let gx = Math.floor((x0 + 100) / tile); gx <= Math.floor((x1 + 100) / tile); gx++) {
          for (const box of grid.get(gy * columns + gx) ?? []) if (x0 < box[2] && x1 > box[0] && y0 < box[3] && y1 > box[1]) return false;
        }
      }
      return true;
    };
    const claim = (x0: number, y0: number, x1: number, y1: number): void => {
      const box = [x0, y0, x1, y1];
      for (let gy = Math.floor((y0 + 100) / tile); gy <= Math.floor((y1 + 100) / tile); gy++) {
        for (let gx = Math.floor((x0 + 100) / tile); gx <= Math.floor((x1 + 100) / tile); gx++) {
          const k = gy * columns + gx;
          const list = grid.get(k);
          if (list) list.push(box);
          else grid.set(k, [box]);
        }
      }
    };

    // The marks of battle take their room first: no name is written where one will cover it.
    if (warAlpha(px) >= 0.5) {
      const size = warSize(px);
      for (const mark of this.pins) {
        if (px < mark.minPx * 0.93) continue;
        const { x, y, facing } = camera.locate(mark.lon, mark.lat);
        if (facing <= 0.08 || x < -40 || x > w + 40 || y < -20 || y > h + 80) continue;
        const r = MARK_RADIUS * size * mark.scale;
        const up = y - MARK_LIFT * size;
        claim(x - r - 2, up - r - 2, x + r + 2, up + r * 1.5);
      }
    }

    if (warAlpha(px) >= 0.5) {
      const size = warSize(px);
      const r = NEWS_RADIUS * size + 2;
      for (const note of this.notes) {
        const { x, y, facing } = camera.locate(note.lon, note.lat);
        if (facing <= 0.08 || x < -40 || x > w + 40 || y < -20 || y > h + 80) continue;
        claim(x + note.dx * size - r, y - note.dy * size - r, x + note.dx * size + r, y - note.dy * size + r);
      }
    }

    const kept = new Set<string>();
    const sameName = new Map<string, [number, number][]>();
    let placed = 0;
    for (const c of pool) {
      if (placed >= 260) break;
      if (c.span !== undefined) {
        const size = stateSize(c.span * px, c.room! * px, c.text.length, this.shown.get(c.key)?.candidate.style.size);
        if (size !== c.style.size) c.style = { ...c.style, size, spacing: size * STATE_SPACING };
      }
      const m = this.measure(c);
      const lw = m.width / d;
      const lh = m.height / d;
      const [x, y] = camera.toScreen(c.lon, c.lat);
      // The same river or lake is often listed in several pieces. One name in sight is enough.
      const twins = sameName.get(c.text);
      if (twins?.some(([tx, ty]) => Math.abs(tx - x) < 420 && Math.abs(ty - y) < 300)) continue;
      const before = this.shown.get(c.key);
      let chosen: { dx: number; dy: number; side: number } | null = null;
      // Where the houses show, the name stands above the town rather than across them.
      const above = c.reach !== undefined && px >= TOWN_ABOVE_PX;
      const point = above ? Math.max(c.point, c.reach! * px * 0.75) : c.point;
      if (c.point > 0) {
        const gap = point + 3;
        const sides: [number, number][] = [
          [gap + lw / 2 - 3, 0],
          [-(gap + lw / 2 - 3), 0],
          [0, -(gap + lh / 2 - 4)],
          [0, gap + lh / 2 - 4],
        ];
        const first = above ? 2 : (before?.side ?? 0);
        for (let k = 0; k < 4 && !chosen; k++) {
          const side = (first + k) % 4;
          const [dx, dy] = sides[side];
          if (free(x + dx - lw / 2 + 3, y + dy - lh / 2 + 4, x + dx + lw / 2 - 3, y + dy + lh / 2 - 4)) chosen = { dx, dy, side };
        }
        if (chosen) claim(x - c.point - 1, y - c.point - 1, x + c.point + 1, y + c.point + 1);
      } else {
        // Slanted names claim the box they sweep.
        const cos = Math.abs(Math.cos(c.angle));
        const sin = Math.abs(Math.sin(c.angle));
        const bw = lw * cos + lh * sin;
        const bh = lw * sin + lh * cos;
        const dx = -Math.sin(c.angle) * c.lift;
        const dy = -Math.cos(c.angle) * c.lift;
        // A name cut off by the edge of the map reads badly; it waits until it fits.
        const inside = x + dx - bw / 2 > -4 && x + dx + bw / 2 < w + 4;
        // The name of a country may move up or down within it, out of the way of what is there.
        const most = c.room === undefined ? 0 : Math.max(bh * 1.3, c.room * px * 0.35);
        const first = before?.side ?? 0;
        for (let k = 0; inside && k < NUDGES.length && !chosen; k++) {
          const side = (first + k) % NUDGES.length;
          const down = dy + NUDGES[side] * bh;
          if (Math.abs(down - dy) > most) continue;
          if (free(x + dx - bw / 2 + 3, y + down - bh / 2 + 3, x + dx + bw / 2 - 3, y + down + bh / 2 - 3)) {
            chosen = { dx, dy: down, side };
            claim(x + dx - bw / 2, y + down - bh / 2, x + dx + bw / 2, y + down + bh / 2);
          }
        }
      }
      if (!chosen) continue;
      if (c.point > 0) claim(x + chosen.dx - lw / 2 + 2, y + chosen.dy - lh / 2 + 4, x + chosen.dx + lw / 2 - 2, y + chosen.dy + lh / 2 - 4);
      placed++;
      kept.add(c.key);
      if (twins) twins.push([x, y]);
      else sameName.set(c.text, [[x, y]]);
      if (before) {
        before.candidate = c;
        before.metrics = m;
        before.target = 1;
        before.fallen = false;
        // A visible name does not jump to another side of its dot; it fades out and back in.
        before.moving = before.side !== chosen.side && before.alpha > 0.05;
        if (before.moving) before.target = 0;
        else {
          before.dx = chosen.dx;
          before.dy = chosen.dy;
          before.side = chosen.side;
        }
      } else {
        this.shown.set(c.key, { candidate: c, metrics: m, dx: chosen.dx, dy: chosen.dy, alpha: 0, target: 1, side: chosen.side, lon: c.lon, lat: c.lat, size: c.style.size });
      }
    }
    const standing = new Set(this.territories.map((c) => c.key.split(':', 1)[0]));
    for (const [key, label] of this.shown) {
      if (kept.has(key)) continue;
      if (label.target > 0) label.fallen = showTerritories && !this.jumped && label.candidate.span !== undefined && !standing.has(key.split(':', 1)[0]);
      label.target = 0;
    }
  }

  /**
   * Advances fades, re-runs the layout when the view has changed enough, and refills `data`.
   * Returns whether anything is still fading, so that the map keeps drawing.
   */
  update(camera: Camera, now: number, dt: number, showTerritories: boolean): boolean {
    // Names make way for marks with the next change of the world, or soon if there is none.
    if (this.crowded && now - this.last.at > 400) this.stale = true;
    const moved = Math.abs(camera.px / this.last.scale - 1) > 0.03 || Math.abs(camera.curl - this.last.curl) > 0.04 || Math.hypot((camera.lon - this.last.lon) * camera.scaleX, (camera.lat - this.last.lat) * camera.px) > 28;
    if ((this.stale || moved) && now - this.last.at > (this.stale ? 0 : 90)) {
      if (this.stale && this.slots.size > 0 && this.toneOfSlots !== this.tone) this.clearAtlas();
      this.toneOfSlots = this.tone;
      this.layout(camera, showTerritories);
      this.crowded = false;
      this.last = { lon: camera.lon, lat: camera.lat, scale: camera.px, curl: camera.curl, at: now };
      this.stale = false;
    }

    // Draw a few missing names a frame; text is the slow part and nobody minds a short fade.
    let budget = 14;
    for (const label of this.shown.values()) {
      if (budget <= 0) break;
      if (label.target <= 0) continue;
      const known = label.late === false && label.wants === label.candidate.style.size && label.tone === this.tone;
      if (this.slots.has(known ? label.picture! : `${this.tone}:${pictureOf(label.candidate)}`)) continue;
      budget--;
      if (!this.raster(label)) {
        // Full. Start over; what is on screen gets drawn again over the next frames.
        this.clearAtlas();
        break;
      }
    }

    if (this.data.length < this.shown.size * LABEL_STRIDE) this.data = new Float32Array(this.shown.size * LABEL_STRIDE * 2);
    let o = 0;
    let fading = false;
    const step = dt / 0.22;
    const d = this.dpr;
    const follow = this.still || this.jumped ? 1 : 1 - Math.exp(-dt * FOLLOW);
    for (const [key, label] of this.shown) {
      if (label.late !== false || label.wants !== label.candidate.style.size || label.tone !== this.tone) {
        const own = `${this.tone}:${pictureOf(label.candidate)}`;
        label.wants = label.candidate.style.size;
        label.tone = this.tone;
        label.late = !this.slots.has(own);
        if (!label.late) [label.picture, label.drawn] = [own, label.wants];
      }
      const slot = label.picture === undefined ? undefined : this.slots.get(label.picture);
      const target = slot ? label.target : 0;
      if (label.alpha < target) label.alpha = Math.min(target, label.alpha + step);
      else if (label.alpha > target) label.alpha = Math.max(target, label.alpha - (label.fallen ? dt / FALLEN_SECONDS : step * 1.4));
      if (label.alpha !== label.target) fading = true;
      if (label.alpha <= 0 && label.target <= 0) {
        this.shown.delete(key);
        // Gone from where it was: placed again at once, even if nothing else has changed.
        if (label.moving) this.stale = true;
        continue;
      }
      if (!slot || label.alpha <= 0) continue;
      const c = label.candidate;
      const east = wrapLon(c.lon - label.lon);
      const north = c.lat - label.lat;
      const size = c.style.size;
      // The name of a country slides along with it and grows with it; every other one stays where it is.
      if (c.room === undefined || Math.hypot(east, north) * camera.px < 0.4) [label.lon, label.lat] = [c.lon, c.lat];
      else {
        label.lon = wrapLon(label.lon + east * follow);
        label.lat += north * follow;
        fading = true;
      }
      if (c.room === undefined || Math.abs(size - label.size) < 0.12) label.size = size;
      else {
        label.size += (size - label.size) * follow;
        fading = true;
      }
      const scale = label.size / label.drawn!;
      this.data[o] = label.lon;
      this.data[o + 1] = label.lat;
      this.data[o + 2] = label.dx * d;
      this.data[o + 3] = -label.dy * d;
      this.data[o + 4] = slot.x;
      this.data[o + 5] = slot.y;
      this.data[o + 6] = slot.width;
      this.data[o + 7] = slot.height;
      this.data[o + 8] = label.alpha;
      this.data[o + 9] = c.angle;
      this.data[o + 10] = Math.abs(scale - 1) < 0.001 ? 1 : scale;
      o += LABEL_STRIDE;
    }
    this.count = o / LABEL_STRIDE;
    return fading;
  }
  private toneOfSlots: Tone = 'day';

  /** The names on screen right now, for tests and for the curious. */
  visible(): string[] {
    return [...this.shown.values()].filter((l) => l.target > 0).map((l) => l.candidate.text);
  }
}

/** A name in the size it is wanted: each size is a picture of its own. */
const pictureOf = (c: Candidate): string => `${c.key}@${c.style.size}`;

function featureCandidates(earth: Earth, onLand: (lon: number, lat: number) => boolean): Candidate[] {
  const out: Candidate[] = [];
  // A river's name runs along it. Find the piece of the river nearest the point given.
  const riverAngle = (index: number, f: Feature): number => {
    let best = Infinity;
    let angle = 0;
    const k = Math.cos((f.lat * Math.PI) / 180);
    for (const river of earth.rivers) {
      if (river.feature !== index) continue;
      const p = river.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const d = ((p[i] - f.lon) * k) ** 2 + (p[i + 1] - f.lat) ** 2;
        if (d >= best) continue;
        best = d;
        const j = Math.min(p.length - 2, i + 8);
        const from = Math.max(0, i - 8);
        angle = Math.atan2(p[j + 1] - p[from + 1], (p[j] - p[from]) * k);
      }
    }
    if (angle > Math.PI / 2) angle -= Math.PI;
    if (angle < -Math.PI / 2) angle += Math.PI;
    return Math.max(-1.1, Math.min(1.1, angle));
  };
  earth.features.forEach((f, index) => {
    if (index === 0 || !f.name) return;
    const rank = Math.min(6, Math.max(0, f.rank));
    let minPx = RANK_PX[rank];
    let maxPx = FEATURE_LAST_PX;
    // Hundreds of lakes share one rank; keep them for the closer views.
    if (f.kind === 'lake') minPx = Math.max(minPx, 60);
    if (f.kind === 'ocean') maxPx = 46;
    else if (f.kind === 'sea' && rank <= 1) maxPx = 260;
    else if (f.kind !== 'river' && f.kind !== 'lake' && rank <= 1) maxPx = 220;
    else if (f.kind !== 'river' && f.kind !== 'lake' && rank <= 3) maxPx = 520;
    const water = f.kind === 'ocean' || f.kind === 'sea';
    const angle = f.kind === 'river' ? riverAngle(index, f) : 0;
    out.push({
      key: `f${index}`,
      text: f.name,
      // An island's name usually lies on the water around it, and is then lettered like a sea.
      style: f.kind === 'island' && !onLand(f.lon, f.lat) ? { ...featureStyle('sea', rank), spacing: 0.8 } : featureStyle(f.kind, rank),
      lon: f.lon,
      lat: f.lat,
      priority: (water ? 64 : 30) - rank * 5 + (f.kind === 'ocean' ? 40 : 0),
      minPx,
      maxPx,
      point: 0,
      angle,
      lift: f.kind === 'river' ? 9 : 0,
    });
  });
  return out;
}
