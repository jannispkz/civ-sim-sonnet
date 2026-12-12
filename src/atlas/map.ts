/**
 * The map: a WebGL2 picture of the Earth and of one snapshot of history on it.
 *
 * The ground (land, sea and the layer's colours) is the costly part, so it is painted into a
 * picture of its own and only repainted when the view or the world changes. Lines, settlements,
 * markers and names are cheap and are drawn over it every frame.
 */
import { Flag, type Earth } from '../shared/earth.ts';
import type { Lane, Source, StraitInfo } from '../shared/goods.ts';
import { geographyOf } from '../shared/geography.ts';
import { HEIGHT, WIDTH, cellAt } from '../shared/grid.ts';
import type { ChronicleEvent, RouteKind, WorldSnapshot } from '../shared/world.ts';
import { bakeNoise, staticsOf, type StaticLayers } from './bake.ts';
import { Borders } from './borders.ts';
import { campColours, fillCamps } from './camps.ts';
import { Camera, wrapLon } from './camera.ts';
import { canalSegments, canalsOf } from './canal.ts';
import { mapColours } from './colours.ts';
import { QuadBuffer, Shader, Texture, type GL } from './gl.ts';
import { FLAT, SUN } from './globe.ts';
import { Fields, Towns } from './growth.ts';
import { Labels } from './labels.ts';
import { LAYERS, RAMPS, type Layer, type Rgb } from './layers.ts';
import { NEWS_STRIDE, News, type Disc } from './news.ts';
import { drawNewsAtlas } from './newsArt.ts';
import { NEWS_FRAGMENT, NEWS_VERTEX } from './newsShaders.ts';
import { CellPacker, ROUTE_KINDS, buildRoutes, citySprites, eraOf, fillPalette, lookYear, patches, placeCities, routeSignature, segmentRuns, sortSegments, stateShapes, type PlacedCity, type SortedSegments } from './scene.ts';
import { goodColour, laneAt, straitMarks, tradeLines, type StraitMark } from './trade.ts';
import {
  BLIT_FRAGMENT,
  COVER_FRAGMENT,
  FULLSCREEN_VERTEX,
  GROUND_FRAGMENT,
  LABEL_FRAGMENT,
  LABEL_VERTEX,
  LINE_FRAGMENT,
  LINE_VERTEX,
  MARKER_FRAGMENT,
  MARKER_VERTEX,
  PATH_SAMPLES,
  SPRITE_FRAGMENT,
  SPRITE_VERTEX,
  WAR_FRAGMENT,
  WAR_VERTEX,
} from './shaders.ts';
import { Router, type Way } from './route.ts';
import { Streams, movesBetween } from './streams.ts';
import { MARK_LIFT, MARK_RADIUS, WAR_STRIDE, WAY_SAMPLES, WarMemory, armsLike, battleMarks, frontStations, markAt, quietWars, refugeCell, standoffAt, standoffs, warAlpha, warQuads, warSize, type BattleMark, type FrontStation, type Ground, type ShownBattle, type Standoff } from './war.ts';
import { drawWarAtlas } from './warArt.ts';

const MASK_WIDTH = 4096;
const MASK_HEIGHT = 2048;
const ATLAS = 2048;
export const MAX_MARKERS = 30000;
/** Milliseconds of a frame given to finding the ways armies take. */
const ROUTE_MILLISECONDS = 3;
/** While history runs, the names of faiths and cultures are placed afresh this often at most. */
const RENAME_SECONDS = 1.5;
/** While more are being found, the art takes up the new ones this often. */
const REBUILD_SECONDS = 0.15;
/** While land changes hands the ground is painted this often, and less where that is hard work. */
const SWEEP_SECONDS = 1 / 30;
const SWEEP_SLOW_SECONDS = 1 / 12;
/** Frames stopped for this long, as behind another tab: what happened meanwhile is not news. */
const ASLEEP_SECONDS = 2.5;
/** History counts as running while the last update is no older than this. */
const RUNNING_SECONDS = 1.2;
/** What has been on the map is explained for this long after. */
const EXPLAIN_SECONDS = 20;

export interface Pick {
  lon: number;
  lat: number;
  cell: number;
  land: boolean;
  /** A settlement under the pointer, if any. */
  city: PlacedCity | null;
  /** The point is off the planet, in space. Then lon and lat are only where the camera looks. */
  space: boolean;
}

/** A picture laid over the ground and everything standing on it, under the marks and names. */
export interface Cover {
  image: HTMLCanvasElement;
  /** 0 to 1. */
  alpha: number;
  /** Nothing of the map under it can be seen, so it need not be painted. */
  opaque: boolean;
}

interface Ripple {
  lon: number;
  lat: number;
  color: Rgb;
  born: number;
  radius: number;
  life: number;
}

interface LineBatch {
  buffer: QuadBuffer;
  vao: WebGLVertexArrayObject;
  /** The weights below which this kind of line is left out at some zoom, falling. */
  thresholds: number[];
  sorted: SortedSegments | null;
}

/** The weight classes of each kind of line. They match the least weights `frame` asks for. */
const LINE_CLASSES: Record<RouteKind | 'river', number[]> = {
  river: [0.9, 0.4],
  sea: [0.55, 0.3],
  track: [],
  road: [0.45, 0.2],
  rail: [0.5, 0.25],
  air: [0.35],
  maglev: [0.4],
  space: [],
};

export interface MapStats {
  /** Share of full sharpness the ground was last painted at. */
  quality: number;
  markers: number;
  labels: number;
  cities: number;
  groundPaints: number;
  frames: number;
}

export function webgl2(canvas: HTMLCanvasElement): GL | null {
  if (typeof WebGL2RenderingContext === 'undefined') return null;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  return gl instanceof WebGL2RenderingContext ? gl : null;
}

export class AtlasMap {
  readonly stats: MapStats = { quality: 1, markers: 0, labels: 0, cities: 0, groundPaints: 0, frames: 0 };
  /** Marker speed: 0 stops them, 1 is watching pace. */
  motion = 1;
  /** Fill the map with exactly `MAX_MARKERS` markers, for measuring. */
  crowd = false;
  /** For measuring only: bits that leave out lines (1), settlements (2), markers (4), labels (8) and war (16). */
  mute = 0;
  /** No world is being watched: the map is a picture behind the start screen, without names or marks of war. */
  bare = false;
  /** Asked every frame, once the camera has moved, for what lies over the map close up. */
  closeUp: ((now: number) => Cover | null) | null = null;
  private covered = false;

  private readonly gl: GL;
  private readonly statics: StaticLayers;
  private readonly packer: CellPacker;
  private readonly labels: Labels;
  private readonly landMask: Uint8Array;
  private dpr = 1;
  private layer: Layer = 'natural';
  private camps = false;
  /** On the map of trade: the good shown alone, or all of them. */
  private good: number | null = null;
  private world: WorldSnapshot | null = null;
  private pending: WorldSnapshot | null = null;
  private stage = 0;
  private placed: PlacedCity[] = [];
  /** The war art of the world on show (see war.ts). */
  private readonly warMemory = new WarMemory();
  private battles: BattleMark[] = [];
  private warUnder = 0;
  private readonly router: Router;
  private warShown: ShownBattle[] = [];
  private warFronts: FrontStation[] = [];
  private wars: Standoff[] = [];
  /** Ways have been found that the art does not follow yet. */
  private found = false;
  private builtAt = 0;
  /** The ways the war art follows, one to a row. */
  private readonly warWays: WebGLTexture;
  /** Change the map lets you see (see growth.ts, borders.ts, streams.ts and news.ts). */
  private readonly fields = new Fields();
  private readonly towns = new Towns();
  private readonly borders = new Borders();
  private readonly streams = new Streams();
  private readonly news = new News();
  private told: ChronicleEvent[] = [];
  /** The pending world does not follow from the one on show by years that were watched. */
  private jump = true;
  private lived = false;
  /** When the last watched years were taken in, and when the moving borders were last painted. */
  private livedAt = -Infinity;
  private sweptAt = 0;
  /** The moving borders as the shader has them: when they were written, when the last of them arrives and until when there is something to see. */
  private sweep = { stamp: -1, settled: -Infinity, until: -Infinity };
  /** The frame before took in a good part of a new world, so that it says nothing of what a paint costs. */
  private laden = false;
  private readonly before = new Uint16Array(WIDTH * HEIGHT);
  /** States that are gone but whose land still shows, and the colours there were before the last change of them. */
  private ghostly: ReadonlySet<number> = new Set();
  private readonly ghostColours = new Uint8Array(256 * 256 * 4);
  private statesInPalette = false;
  private bordersKept = false;
  private readonly quiet = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private readonly seen = { streams: -Infinity, news: -Infinity, taken: -Infinity };
  private routeMark = -1;
  /** When the names across the countries were last placed, and whether the world has moved on since. */
  private namedAt = -Infinity;
  private namesDue = false;
  private selection: { lon: number; lat: number } | null = null;
  private aim: { spots: readonly { lon: number; lat: number }[]; color: Rgb } = { spots: [], color: [255, 255, 255] };
  private ripples: Ripple[] = [];
  private last = 0;
  private groundDirty = true;
  private sharpenAt = Infinity;
  private quality = 1;
  private slow = 0;
  private fast = 0;
  private retryAfter = 2;
  private sinceDrop = 0;
  private clocks = new Float32Array(7);
  /** The drift of the stars behind the planet, and the view they were last moved for. */
  private readonly sky = { x: 0, y: 0, lon: 0, lat: 0 };
  private disposed = false;
  private paintedLast = false;
  private redraw = true;

  private readonly ground: Shader;
  private readonly blit: Shader;
  private readonly cover: Shader;
  private readonly coverTexture: WebGLTexture;
  private readonly lines: Shader;
  private readonly markers: Shader;
  private readonly sprites: Shader;
  private readonly text: Shader;
  private readonly war: Shader;
  private readonly warAtlas: WebGLTexture;
  private readonly warBuffer: QuadBuffer;
  private readonly warVao: WebGLVertexArrayObject;
  private readonly newsMarks: Shader;
  private readonly newsAtlas: WebGLTexture;
  private readonly newsBuffer: QuadBuffer;
  private readonly newsVao: WebGLVertexArrayObject;
  private readonly tex: {
    mask: Texture;
    before: Texture;
    flip: Texture;
    base: Texture;
    terrain: Texture;
    human: Texture;
    social: Texture;
    density: Texture;
    ahead: Texture;
    noise: Texture;
    palette: Texture;
    polity: Texture;
    category: Texture;
    paths: Texture | null;
    text: Texture;
  };
  private readonly palette = new Uint8Array(256 * 256 * 4);
  private target: { texture: WebGLTexture; frame: WebGLFramebuffer; width: number; height: number } | null = null;
  private painted = { width: 1, height: 1 };
  private readonly rivers: LineBatch;
  private readonly canals: LineBatch;
  private readonly routes: Record<RouteKind, LineBatch>;
  /** The trade lanes, one batch for each good that leads on one. Filled only while their map is on show. */
  private readonly trade: { good: number; batch: LineBatch }[] = [];
  private traded: { world: WorldSnapshot; good: number | null } | null = null;
  private straits: StraitMark[] = [];
  private sources: Source[] = [];
  private tradeClock = 0;
  private readonly markerBuffer: QuadBuffer;
  private readonly markerVao: WebGLVertexArrayObject;
  private readonly spriteBuffer: QuadBuffer;
  private readonly spriteVao: WebGLVertexArrayObject;
  private readonly overlayBuffer: QuadBuffer;
  private readonly overlayVao: WebGLVertexArrayObject;
  private readonly labelBuffer: QuadBuffer;
  private readonly labelVao: WebGLVertexArrayObject;
  private spriteData = new Float32Array(12 * 1024);
  private readonly overlayData = new Float32Array(12 * 64);

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly earth: Earth,
    gl: GL,
    readonly camera = new Camera(),
  ) {
    this.gl = gl;
    this.statics = staticsOf(earth);
    this.packer = new CellPacker(this.statics);

    this.ground = new Shader(gl, FULLSCREEN_VERTEX, GROUND_FRAGMENT);
    this.blit = new Shader(gl, FULLSCREEN_VERTEX, BLIT_FRAGMENT);
    this.cover = new Shader(gl, FULLSCREEN_VERTEX, COVER_FRAGMENT);
    this.coverTexture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.coverTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.lines = new Shader(gl, LINE_VERTEX, LINE_FRAGMENT);
    this.markers = new Shader(gl, MARKER_VERTEX, MARKER_FRAGMENT);
    this.sprites = new Shader(gl, SPRITE_VERTEX, SPRITE_FRAGMENT);
    this.text = new Shader(gl, LABEL_VERTEX, LABEL_FRAGMENT);
    this.war = new Shader(gl, WAR_VERTEX, WAR_FRAGMENT);
    this.warAtlas = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.warAtlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawWarAtlas(document.createElement('canvas')));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.warWays = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.warWays);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    this.newsMarks = new Shader(gl, NEWS_VERTEX, NEWS_FRAGMENT);
    this.newsAtlas = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.newsAtlas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, drawNewsAtlas(document.createElement('canvas')));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.newsBuffer = new QuadBuffer(gl, NEWS_STRIDE);
    this.newsVao = this.newsBuffer.layout([
      [0, 4],
      [1, 4],
      [2, 4],
    ]);
    this.warBuffer = new QuadBuffer(gl, WAR_STRIDE);
    this.warVao = this.warBuffer.layout([
      [0, 4],
      [1, 4],
      [2, 4],
      [3, 4],
    ]);

    const cells = { width: WIDTH, height: HEIGHT, repeatX: true };
    const rgba = { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE };
    const ids = { internal: gl.R16UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_SHORT, filter: gl.NEAREST };
    const mask = drawMask(earth);
    this.landMask = mask.land;
    this.router = new Router(earth, this.onLand);
    this.tex = {
      mask: new Texture(gl, { width: MASK_WIDTH, height: MASK_HEIGHT, internal: gl.RG8, format: gl.RG, type: gl.UNSIGNED_BYTE, repeatX: true, mipmaps: true }, mask.pixels),
      base: new Texture(gl, { ...cells, ...rgba }, this.statics.base),
      terrain: new Texture(gl, { ...cells, ...rgba }, this.statics.terrain),
      human: new Texture(gl, { ...cells, ...rgba, mipmaps: true }, this.packer.human),
      social: new Texture(gl, { ...cells, ...rgba }, this.packer.social),
      density: new Texture(gl, { ...cells, internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE }, this.packer.density),
      ahead: new Texture(gl, { ...cells, ...rgba }, this.packer.ahead),
      noise: new Texture(gl, { width: 256, height: 256, ...rgba, repeatX: true, repeatY: true, mipmaps: true }, bakeNoise(256)),
      palette: new Texture(gl, { width: 256, height: 256, ...rgba, filter: gl.NEAREST }, this.palette),
      polity: new Texture(gl, { ...cells, ...ids }, this.packer.polity),
      before: new Texture(gl, { ...cells, ...ids }, this.packer.polity),
      flip: new Texture(gl, { ...cells, internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE }, this.borders.flip),
      category: new Texture(gl, { ...cells, ...ids }, this.packer.category),
      paths: null,
      text: new Texture(gl, { width: ATLAS, height: ATLAS, ...rgba }, null),
    };

    this.rivers = this.lineBatch(LINE_CLASSES.river);
    this.setLines(this.rivers, riverSegments(earth));
    this.canals = this.lineBatch([]);
    this.routes = Object.fromEntries(ROUTE_KINDS.map((k) => [k, this.lineBatch(LINE_CLASSES[k])])) as Record<RouteKind, LineBatch>;
    this.markerBuffer = new QuadBuffer(gl, 4);
    this.markerVao = this.markerBuffer.layout([[0, 4]]);
    this.spriteBuffer = new QuadBuffer(gl, 12);
    this.spriteVao = this.spriteBuffer.layout([
      [0, 4],
      [1, 4],
      [2, 4],
    ]);
    this.overlayBuffer = new QuadBuffer(gl, 12);
    this.overlayVao = this.overlayBuffer.layout([
      [0, 4],
      [1, 4],
      [2, 4],
    ]);
    this.labelBuffer = new QuadBuffer(gl, 11);
    this.labelVao = this.labelBuffer.layout([
      [0, 4],
      [1, 4],
      [2, 3],
    ]);

    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.labels = new Labels(earth, ATLAS, this.dpr, this.onLand, (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    });
    this.labels.onRaster = (x, y, image) => {
      gl.bindTexture(gl.TEXTURE_2D, this.tex.text.texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, image.width, image.height, gl.RGBA, gl.UNSIGNED_BYTE, image.data);
    };
    this.resize();
  }

  private lineBatch(thresholds: number[]): LineBatch {
    const buffer = new QuadBuffer(this.gl, 8);
    return {
      buffer,
      vao: buffer.layout([
        [0, 4],
        [1, 4],
      ]),
      thresholds,
      sorted: null,
    };
  }

  private setLines(batch: LineBatch, segments: Float32Array): void {
    batch.sorted = sortSegments(segments, batch.thresholds);
    batch.buffer.set(batch.sorted.data);
  }

  /** Matches the drawing surface to the element's size. Returns whether it changed. */
  resize(): boolean {
    const box = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(box.width * this.dpr));
    const height = Math.max(1, Math.round(box.height * this.dpr));
    if (this.canvas.width === width && this.canvas.height === height && this.target) return false;
    this.canvas.width = width;
    this.canvas.height = height;
    this.camera.resize(box.width, box.height);
    const gl = this.gl;
    if (this.target) {
      gl.deleteTexture(this.target.texture);
      gl.deleteFramebuffer(this.target.frame);
    }
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const frame = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.target = { texture, frame, width, height };
    this.groundDirty = true;
    return true;
  }

  /**
   * Shows a snapshot. The work is spread over the next few frames. `lived` says that it follows from
   * the one before by years that were watched going by: only then is what differs shown as change.
   * Otherwise the view has jumped, to another year or another world, and nothing in it is new.
   */
  setWorld(snapshot: WorldSnapshot, lived = false): void {
    if (snapshot === this.world || snapshot === this.pending) return;
    this.pending = snapshot;
    this.stage = 0;
    if (lived) return;
    this.jump = true;
    this.told = [];
    this.news.clear();
    this.seen.streams = this.seen.news = this.seen.taken = -Infinity;
  }

  /** Puts the mark of a piece of news over its place, and lets it tell who set out and where to. */
  tell(event: ChronicleEvent, lon: number, lat: number): void {
    this.told.push(event);
    this.news.add(event, lon, lat);
    this.redraw = true;
  }

  /** The news whose mark is under a point of the screen, if any. */
  newsAt(x: number, y: number): ChronicleEvent | null {
    return this.news.at(this.camera, x, y);
  }

  /** Whether settlers, news or land just taken have been on the map lately, so that the legend explains them. */
  lately(what: 'streams' | 'news' | 'taken'): boolean {
    return this.last - this.seen[what] < EXPLAIN_SECONDS;
  }

  /** Whether things are to change without moving. */
  private get still(): boolean {
    return this.quiet?.matches ?? false;
  }

  setLayer(layer: Layer): void {
    if (layer === this.layer) return;
    this.layer = layer;
    this.labels.setTone(layer === 'night' ? 'night' : 'day');
    this.layTrade();
    if (this.world) {
      this.uploadCategory(this.world);
      this.nameCountries(this.world);
    }
    this.groundDirty = true;
  }

  /** Whether the map of states paints each by the camp it is in. */
  setCamps(camps: boolean): void {
    if (camps === this.camps) return;
    this.camps = camps;
    if (this.world && this.layer === 'political') {
      this.uploadCategory(this.world);
      this.nameCountries(this.world);
    }
    this.groundDirty = true;
  }

  /** Which good the map of trade shows: its place in the list of goods, or null for all. */
  setGood(good: number | null): void {
    if (good === this.good) return;
    this.good = good;
    this.layTrade();
  }

  /** Lays out the lanes of the world on show, if their map is the one looked at. */
  private layTrade(): void {
    const world = this.layer === 'trade' ? this.world : null;
    if (world ? this.traded?.world === world && this.traded.good === this.good : !this.traded) return;
    this.traded = world && { world, good: this.good };
    const lines = tradeLines(world?.trade, this.good);
    while (this.trade.length < lines.length) this.trade.push({ good: 0, batch: this.lineBatch([0.25]) });
    this.trade.forEach((held, i) => {
      held.good = lines[i]?.good ?? 0;
      this.setLines(held.batch, lines[i]?.segments ?? new Float32Array(0));
    });
    this.straits = straitMarks(world?.trade?.straits ?? []);
    this.sources = this.good === null ? [] : (world?.trade?.sources ?? []).filter((source) => source.good === this.good);
    this.labels.setStraits(this.straits);
    this.redraw = true;
  }

  setSelection(place: { lon: number; lat: number } | null): void {
    this.selection = place;
    this.redraw = true;
  }

  /** Marks where a power is aimed: nowhere, one place, or two. Apart from the chosen place, which a click may move meanwhile. */
  setAim(spots: readonly { lon: number; lat: number }[], color: Rgb): void {
    const same = spots.length === this.aim.spots.length && color === this.aim.color && spots.every((s, i) => s.lon === this.aim.spots[i].lon && s.lat === this.aim.spots[i].lat);
    if (same) return;
    this.aim = { spots: spots.map(({ lon, lat }) => ({ lon, lat })), color };
    this.redraw = true;
  }

  /** A ripple where something just happened. */
  ripple(lon: number, lat: number, color: Rgb, strong = false): void {
    if (this.ripples.length > 30) this.ripples.shift();
    if (!strong) {
      this.ripples.push({ lon, lat, color, born: this.last, radius: 34, life: 2.6 });
    } else {
      // Three rings, one after the other, wide and slow: something just happened here.
      for (let k = 0; k < 3; k++) this.ripples.push({ lon, lat, color, born: this.last + k * 0.45, radius: 96, life: 3.6 });
    }
    this.redraw = true;
  }

  /** What is under a point of the screen. */
  pick(x: number, y: number): Pick {
    const seen = this.camera.see(x, y);
    const [lon, lat] = seen ?? [this.camera.lon, this.camera.lat];
    const cell = cellAt(lon, Math.max(-89.99, Math.min(89.99, lat)));
    let city: PlacedCity | null = null;
    let best = Infinity;
    const px = this.camera.px;
    for (const p of this.placed) {
      if (px < p.minPx) continue;
      const { x: cx, y: cy, facing } = this.camera.locate(p.lon, p.lat);
      if (facing <= 0.05) continue;
      const reach = Math.max(p.radius + 6, Math.min(60, p.footprint * px));
      const d = Math.hypot(cx - x, cy - y);
      if (d < reach && d / reach < best) {
        best = d / reach;
        city = p;
      }
    }
    return { lon, lat, cell, land: seen !== null && (this.earth.flags[cell] & Flag.Land) !== 0, city, space: seen === null };
  }

  /** On the map of trade: the strait or the busiest lane under a point of the screen. */
  tradeAt(x: number, y: number): { strait: StraitInfo } | { lane: Lane } | null {
    const trade = this.traded?.world.trade;
    if (!trade) return null;
    const mark = this.straits.find(({ lon, lat }) => {
      const at = this.camera.locate(lon, lat);
      return at.facing > 0.05 && Math.hypot(at.x - x, at.y - y) < 14;
    });
    const strait = mark && trade.straits.find((s) => s.id === mark.id);
    if (strait) return { strait };
    const pick = this.pick(x, y);
    const lane = pick.space ? null : laneAt(trade, pick.lon, pick.lat, 8 / this.camera.px, this.good);
    return lane && { lane };
  }

  /** The square of land under a point of the screen, and any town there; null over water or space. */
  landUnder(x: number, y: number): { cell: number; city: PlacedCity | null } | null {
    const pick = this.pick(x, y);
    if (pick.space || !this.onLand(pick.lon, pick.lat)) return null;
    let cell = pick.cell;
    // The drawn coast is finer than the grid: what shows as shore may be a square counted as sea.
    if (!(this.earth.flags[cell] & Flag.Land)) {
      const near = [cell - 1, cell + 1, cell - WIDTH, cell + WIDTH, cell - WIDTH - 1, cell - WIDTH + 1, cell + WIDTH - 1, cell + WIDTH + 1];
      cell = near.find((c) => c >= 0 && c < WIDTH * HEIGHT && this.earth.flags[c] & Flag.Land) ?? cell;
    }
    return { cell, city: pick.city };
  }

  /** Where a settlement is drawn (not the middle of its cell). */
  cityPlace(id: number): { lon: number; lat: number } | null {
    const p = this.placed.find((c) => c.city.id === id);
    return p ? { lon: p.lon, lat: p.lat } : null;
  }

  /** The battle mark under a point of the screen, if any. */
  battleAt(x: number, y: number): BattleMark | null {
    return this.mute & 16 ? null : markAt(this.camera, this.battles, x, y, this.last);
  }

  /** The war with no front whose fleet or host is under a point of the screen, if any. */
  standoffAt(x: number, y: number): { war: Standoff; wet: boolean } | null {
    return this.mute & 16 ? null : standoffAt(this.camera, this.wars, x, y);
  }

  /** The battles the map has marks for, whether or not this zoom shows them all. */
  get battleMarks(): readonly BattleMark[] {
    return this.battles;
  }

  /** The wars shown across water or empty land, having no border to stand on. */
  get standoffs(): readonly Standoff[] {
    return this.wars;
  }

  /** Whether the world on show, or the one about to be, has anyone in it. */
  get peopled(): boolean {
    return ((this.pending ?? this.world)?.stats.population ?? 0) > 0;
  }

  /** Whether ways asked for are still being found. */
  get routing(): boolean {
    return this.router.busy;
  }

  /** Armies, battles and troops on the borders of the world just taken in. */
  private placeWar(world: WorldSnapshot): void {
    this.warShown = this.warMemory.update(world, this.last);
    const quiet = quietWars(world);
    const fronts = frontStations(world.cells.polity, this.statics.land, quiet, this.warFronts);
    const far = standoffs(world, world.cells.polity, this.statics.land, this.earth.flags, quiet, fronts, this.wars);
    this.warFronts = [...fronts, ...far.touching];
    this.wars = far.apart;
    if (this.warShown.length > 0 || this.wars.length > 0 || this.streams.shown.length > 0) this.router.setRoads(world.routes, canalsOf(world));
    this.buildWar(world);
  }

  /** The war art, with whatever ways are known so far. Done again as more are found. */
  private buildWar(world: WorldSnapshot): void {
    this.found = false;
    this.builtAt = this.last;
    const geography = geographyOf(this.earth);
    const cities = new Map<number, PlacedCity>();
    // Where two settlements share a cell, the larger one stands for it.
    for (const p of this.placed) if ((cities.get(p.city.cell)?.city.population ?? -1) < p.city.population) cities.set(p.city.cell, p);
    const spot = (cell: number): { lon: number; lat: number } => cities.get(cell) ?? geography.townSpot(cell, cell + 1_000_000);
    const at = (cell: number) => ({ cell, lon: spot(cell).lon, lat: spot(cell).lat });
    const age = armsLike(lookYear(world));
    const ground: Ground = {
      spot,
      onLand: this.onLand,
      water: (cell) => (this.earth.flags[cell] & Flag.Land) === 0,
      way: (stops, arms) => this.router.way(stops, arms ?? age) ?? this.router.before(stops),
      flight: (battle) => {
        const town = cities.get(battle.cell);
        if (!town) return null;
        const refuge = refugeCell(battle, this.earth, world.cells.polity);
        const way: Way | undefined = refuge === null ? undefined : (this.router.way([at(refuge), at(battle.cell)], '', true) ?? this.router.before([at(refuge), at(battle.cell)], true));
        return way ? { way, people: town.city.population } : null;
      },
    };
    this.battles = battleMarks(this.warShown, ground);
    this.labels.setPins(this.mute & 16 ? [] : this.battles);
    for (const war of this.wars) {
      const stops = [at(war.from), at(war.to)];
      war.way = this.router.way(stops, age, false, true) ?? this.router.before(stops, false, true);
    }
    for (const stream of this.streams.shown) {
      const stops = [at(stream.from), at(stream.to)];
      // Families keep to dry land where they can; a voyage goes by sea.
      stream.way = this.router.way(stops, stream.great ? 'motor' : '', !stream.great, stream.great) ?? this.router.before(stops, !stream.great, stream.great);
    }
    const quads = warQuads(this.battles, this.warFronts, world, age, this.wars, this.streams.shown, this.still);
    this.warBuffer.set(quads.data, quads.count);
    this.warUnder = quads.under;
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.warWays);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, WAY_SAMPLES, Math.max(1, quads.rows), 0, gl.RGBA, gl.FLOAT, quads.rows > 0 ? quads.ways : null);
  }

  /** Draws a run of the war art. */
  private drawWar(first: number, count: number, alpha: number): void {
    const gl = this.gl;
    const target = this.target!;
    const s = this.war.use();
    this.common(s, target.width, target.height, this.dpr);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.warWays);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.warAtlas);
    s.i('uSprites', 0).i('uWays', 1).f('uTime', this.last).f('uPx', this.camera.px).f('uDpr', this.dpr).f('uSize', warSize(this.camera.px)).f('uAlpha', alpha).f('uStill', this.still ? 1 : 0);
    gl.bindVertexArray(this.warVao);
    this.warBuffer.draw(first, count);
  }

  visibleLabels(): string[] {
    return this.labels.visible();
  }

  private onLand = (lon: number, lat: number): boolean => {
    const x = Math.floor(((wrapLon(lon) + 180) / 360) * MASK_WIDTH) % MASK_WIDTH;
    const y = Math.min(MASK_HEIGHT - 1, Math.max(0, Math.floor(((90 - lat) / 180) * MASK_HEIGHT)));
    return this.landMask[y * MASK_WIDTH + x] > 127;
  };

  private uploadCategory(world: WorldSnapshot): void {
    if (this.statesInPalette) this.ghostColours.set(this.palette);
    this.statesInPalette = this.layer !== 'faith' && this.layer !== 'culture';
    // The states keep their colours whatever is shown: their armies and names wear them.
    mapColours.settle(world, 'political', this.statics.land);
    if (this.layer === 'faith' || this.layer === 'culture') {
      mapColours.settle(world, this.layer, this.statics.land);
      this.packer.packIds(this.layer === 'faith' ? world.cells.faith : world.cells.culture, this.packer.category);
      this.tex.category.set(this.packer.category);
      fillPalette(this.palette, this.layer === 'faith' ? world.faiths : world.cultures, this.layer);
    } else if (this.layer === 'political' && this.camps) {
      fillCamps(this.palette, world);
    } else {
      fillPalette(this.palette, world.polities, 'political');
    }
    // A state that has fallen keeps its colour until its land has faded or been taken over.
    if (this.statesInPalette) for (const id of this.ghostly) if (this.palette[id * 4 + 3] === 0) this.palette.set(this.ghostColours.subarray(id * 4, id * 4 + 4), id * 4);
    this.tex.palette.set(this.palette);
  }

  /** The names written across the map: of states, or on their own layers of faiths and cultures. */
  private nameCountries(world: WorldSnapshot): void {
    this.namedAt = this.last;
    this.namesDue = false;
    const layer = this.layer;
    if (layer !== 'faith' && layer !== 'culture') {
      const camps = layer === 'political' && this.camps ? campColours(world) : null;
      this.labels.setTerritories(
        stateShapes(world, this.statics.land).map(({ polity, ...shape }) => ({ ...shape, key: `s${polity.id}`, text: polity.name, kind: 'state' as const, color: camps?.get(polity.id) ?? mapColours.rgb('political', polity) })),
        this.lived,
      );
      return;
    }
    const entries = new Map<number, { id: number; name: string; hue: number }>((layer === 'faith' ? world.faiths : world.cultures).map((e) => [e.id, e]));
    const nth = new Map<number, number>();
    this.labels.setTerritories(
      patches(layer === 'faith' ? world.cells.faith : world.cells.culture, this.statics.land).flatMap((patch) => {
        const entry = entries.get(patch.id);
        if (!entry) return [];
        const k = nth.get(patch.id) ?? 0;
        nth.set(patch.id, k + 1);
        return [{ ...patch, key: `${layer}${patch.id}.${k}`, text: entry.name, kind: 'group' as const, color: mapColours.rgb(layer, entry) }];
      }),
    );
  }

  /** One slice of the work a new snapshot brings. Returns whether more is left. */
  private absorb(): boolean {
    const next = this.pending;
    if (!next) return false;
    switch (this.stage++) {
      case 0:
        this.lived = !this.jump && this.world !== null;
        this.packer.packHuman(next);
        this.packer.packSocial(next);
        return true;
      case 1:
        this.labels.still = this.borders.still = this.still;
        // The packing that follows carries the glow out over the shore with the rest.
        this.fields.update(next.cells.farmed, this.statics.land, this.packer.ahead, this.lived ? this.last - this.livedAt : null);
        this.livedAt = this.lived ? this.last : -Infinity;
        this.packer.packAhead(next);
        this.setOut(next);
        return true;
      case 2:
        this.moveBorders(next);
        return true;
      case 3:
        this.packer.packIds(next.cells.polity, this.packer.polity);
        // Told first who held the land before, the map looks no different until the new owners follow.
        if (this.borders.stamp !== this.sweep.stamp) {
          this.packer.packIds(this.borders.before, this.before);
          this.packer.carry(this.borders.flip);
          this.tex.before.set(this.before);
          this.tex.flip.set(this.borders.flip);
        }
        this.sweep = { stamp: this.borders.stamp, settled: this.borders.settled, until: this.borders.until };
        return true;
      case 4:
        this.tex.human.set(this.packer.human);
        this.tex.social.set(this.packer.social);
        this.tex.density.set(this.packer.density);
        this.tex.ahead.set(this.packer.ahead);
        return true;
      case 5:
        this.tex.polity.set(this.packer.polity);
        this.uploadCategory(next);
        this.world = next;
        this.groundDirty = true;
        return true;
      case 6: {
        this.placed = placeCities(next.cities, lookYear(next), geographyOf(this.earth));
        if (this.spriteData.length < this.placed.length * 12) this.spriteData = new Float32Array(this.placed.length * 24);
        this.towns.update(next.cities, this.last, this.lived);
        // All that remembers the world before has seen this one now: what comes next may be told as change.
        this.jump = false;
        this.spriteBuffer.set(this.spriteData, citySprites(this.placed, this.spriteData, this.towns));
        this.labels.setCities(this.placed);
        this.stats.cities = this.placed.length;
        this.redraw = true;
        return true;
      }
      case 7:
        // Finding where faiths and cultures lie takes a little work: in a running world it waits its turn.
        if (this.layer === 'faith' || this.layer === 'culture') this.namesDue = true;
        else this.nameCountries(next);
        this.redraw = true;
        return true;
      case 8:
        this.placeWar(next);
        this.layTrade();
        this.redraw = true;
        return true;
      default: {
        const mark = routeSignature(next.routes) ^ (this.crowd ? 1 : 0);
        if (mark !== this.routeMark) {
          this.routeMark = mark;
          this.setRoutes(next);
        }
        if (this.pending === next) this.pending = null;
        this.redraw = true;
        return false;
      }
    }
  }

  /** Who set out since the last picture, and where to. */
  private setOut(next: WorldSnapshot): void {
    if (this.lived && this.world) this.streams.update(movesBetween(this.world, next, this.told, this.statics.land), this.last);
    else this.streams.clear();
    this.told = [];
    if (this.streams.shown.length > 0) this.seen.streams = this.last;
  }

  /** Lets the land that changed hands go over to its new owners. */
  private moveBorders(next: WorldSnapshot): void {
    const { borders } = this;
    if (this.layer !== 'political') {
      // No other map shows them. They are taken up again from the world on show when this one does.
      borders.until = borders.settled = -Infinity;
      this.ghostly = new Set();
      this.bordersKept = false;
      return;
    }
    if (!this.lived) borders.reset(next.cells.polity);
    else {
      if (!this.bordersKept) borders.reset(this.world!.cells.polity);
      borders.update(next.cells.polity, this.statics.land, this.last, new Map(next.polities.map((p) => [p.id, p.capital])));
    }
    this.bordersKept = true;
    this.ghostly = borders.ghosts();
    if (this.last < borders.until) this.seen.taken = this.last;
  }

  /** The battle marks on screen, which news keeps clear of. */
  private battleDiscs = (): Disc[] => {
    const px = this.camera.px;
    const size = warSize(px);
    return this.battles.flatMap((mark) => {
      if (mark.covered || px < mark.minPx * 0.93) return [];
      const at = this.camera.locate(mark.lon, mark.lat);
      return at.facing > 0.08 ? [{ x: at.x, y: at.y - MARK_LIFT * size, r: (MARK_RADIUS + 4) * size }] : [];
    });
  };

  private drawNews(alpha: number): void {
    const gl = this.gl;
    const target = this.target!;
    const s = this.newsMarks.use();
    this.common(s, target.width, target.height, this.dpr);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.newsAtlas);
    s.i('uFaces', 0).f('uTime', this.last).f('uDpr', this.dpr).f('uSize', warSize(this.camera.px)).f('uAlpha', alpha).f('uStill', this.still ? 1 : 0);
    this.newsBuffer.set(this.news.data, this.news.count);
    gl.bindVertexArray(this.newsVao);
    this.newsBuffer.draw();
  }

  private setRoutes(world: WorldSnapshot): void {
    const gl = this.gl;
    const maxRows = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number);
    const scene = buildRoutes(world.routes, { samples: PATH_SAMPLES, maxRows, maxMarkers: MAX_MARKERS, exact: this.crowd });
    for (const kind of ROUTE_KINDS) this.setLines(this.routes[kind], scene.segments[kind]);
    const dug = canalsOf(world);
    this.setLines(this.canals, canalSegments(dug));
    this.labels.setCanals(dug);
    this.tex.paths?.dispose();
    this.tex.paths = new Texture(gl, { width: PATH_SAMPLES, height: Math.max(1, scene.rows), internal: gl.RG32F, format: gl.RG, type: gl.FLOAT, filter: gl.NEAREST }, scene.paths);
    this.markerBuffer.set(scene.markers, scene.markerCount);
    this.stats.markers = scene.markerCount;
  }

  /** Drops the sharpness of the ground while frames run long, and raises it again when they do not. */
  private govern(dt: number): void {
    this.sinceDrop += dt;
    // A paint's cost shows in the time until the frame after it.
    if (!this.paintedLast || this.laden) return;
    if (dt > 0.021) {
      this.fast = 0;
      if (++this.slow >= 4 && this.quality > 0.5) {
        this.quality = Math.max(0.5, this.quality - 0.25);
        this.slow = 0;
        // Each failed attempt to go back up waits twice as long before the next.
        if (this.sinceDrop < this.retryAfter * 1.5) this.retryAfter = Math.min(60, this.retryAfter * 2);
        this.sinceDrop = 0;
      }
    } else {
      this.slow = Math.max(0, this.slow - 1);
      this.fast += dt;
      if (this.fast > this.retryAfter && this.quality < 1) {
        this.quality = Math.min(1, this.quality + 0.25);
        this.fast = 0;
        this.sinceDrop = 0;
      }
    }
  }

  private common(shader: Shader, width: number, height: number, scale: number): void {
    const c = this.camera;
    shader.f('uCenter', c.lon, c.lat).f('uScale', c.scaleX * scale, c.px * scale).f('uView', width, height);
    shader.f('uCurl', c.curl).f('uSun', SUN[0], SUN[1], SUN[2]);
  }

  private paintGround(quality: number): void {
    const gl = this.gl;
    const target = this.target!;
    const width = Math.max(1, Math.round(target.width * quality));
    const height = Math.max(1, Math.round(target.height * quality));
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    const s = this.ground.use();
    this.common(s, width, height, (width / target.width) * this.dpr);
    s.f('uPx', this.camera.px).f('uQuality', (width / target.width) * this.dpr).f('uSky', this.sky.x, this.sky.y);
    s.i('uLayer', LAYERS.indexOf(this.layer)).f('uEra', eraOf(this.world ? lookYear(this.world) : -9999));
    s.f('uSince', this.last < this.sweep.until ? this.last - this.sweep.stamp : -1).f('uStill', this.still ? 1 : 0);
    const ramp = this.layer === 'wealth' ? RAMPS.wealth : RAMPS.population;
    s.fv(
      'uRamp',
      3,
      ramp.flatMap((c) => [c[0] / 255, c[1] / 255, c[2] / 255]),
    );
    const t = this.tex;
    const units: [string, Texture][] = [
      ['uMask', t.mask],
      ['uBase', t.base],
      ['uTerrain', t.terrain],
      ['uHuman', t.human],
      ['uSocial', t.social],
      ['uDensity', t.density],
      ['uNoise', t.noise],
      ['uPalette', t.palette],
      ['uPolity', t.polity],
      ['uCategory', this.layer === 'faith' || this.layer === 'culture' ? t.category : t.polity],
      ['uAhead', t.ahead],
      ['uBefore', t.before],
      ['uFlip', t.flip],
    ];
    units.forEach(([name, texture], unit) => {
      texture.bind(unit);
      s.i(name, unit);
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.painted = { width, height };
    this.stats.quality = quality;
    this.stats.groundPaints++;
  }

  private drawLines(batch: LineBatch, width: number, weightWidth: number, minWeight: number, color: number[], color2: number[] = color, dash: [number, number] = [0, 1], shift = 0): void {
    if (batch.buffer.count === 0 || !batch.sorted || color[3] <= 0) return;
    const gl = this.gl;
    const d = this.dpr;
    this.lines
      .f('uWidth', width * d)
      .f('uWeightWidth', weightWidth * d)
      .f('uMinWeight', minWeight)
      .f('uColor', color[0], color[1], color[2], color[3])
      .f('uColor2', color2[0], color2[1], color2[2], color2[3])
      .f('uDash', dash[0] * d, dash[1])
      .f('uShift', shift);
    gl.bindVertexArray(batch.vao);
    // Three copies of the world side by side cover any view, also one across the date line.
    // The planet has one copy, drawn whole: the vertex shader turns it to face the view.
    const round = this.camera.curl >= FLAT;
    const reachDegrees = round ? Infinity : this.camera.width / 2 / this.camera.scaleX + 0.5;
    for (const offset of round ? [0] : [-360, 0, 360]) {
      const runs = segmentRuns(batch.sorted, this.camera.lon - reachDegrees - offset, this.camera.lon + reachDegrees - offset, minWeight);
      if (runs.length === 0) continue;
      this.lines.f('uOffset', offset);
      for (let i = 0; i < runs.length; i += 2) batch.buffer.draw(runs[i], runs[i + 1]);
    }
  }

  /** The lanes of trade: a dark edge, the colour of the good, and dashes that run the way it goes. */
  private drawTrade(dt: number, zoom: number): void {
    this.tradeClock = (this.tradeClock + dt * this.motion * 0.9) % 1000;
    const px = this.camera.px;
    const least = px < 6 ? 0.25 : 0;
    const thin = 1 + Math.min(1.2, zoom * 0.2);
    const wide = 5 + Math.min(6, zoom * 1.1);
    for (const { batch } of this.trade) this.drawLines(batch, thin + 1.6, wide, least, [0.16, 0.13, 0.12, 0.5]);
    for (const { good, batch } of this.trade) {
      const [r, g, b] = goodColour(good).map((v) => v / 255);
      this.drawLines(batch, thin, wide, least, [r + (1 - r) * 0.5, g + (1 - g) * 0.5, b + (1 - b) * 0.5, 1], [r, g, b, 1], [22, 0.22], this.tradeClock);
    }
  }

  /** Draws one frame if anything changed. Call it from every animation frame. */
  frame(now: number): void {
    if (this.disposed || this.gl.isContextLost()) return;
    const seconds = now / 1000;
    if (this.last && seconds - this.last > ASLEEP_SECONDS && this.world) {
      this.jump = true;
      this.told = [];
      this.news.clear();
    }
    const dt = this.last ? Math.min(0.1, seconds - this.last) : 0.016;
    this.last = seconds;
    this.stats.frames++;
    const resized = this.resize();
    const moved = this.camera.update(dt) || resized;
    const laden = this.pending !== null;
    this.absorb();
    if (this.namesDue && this.world && seconds - this.namedAt > RENAME_SECONDS) this.nameCountries(this.world);
    if (this.router.busy) this.found ||= this.router.work(ROUTE_MILLISECONDS);
    // The art takes up new ways a few at a time, not one by one.
    if (this.found && this.world && (!this.router.busy || seconds - this.builtAt > REBUILD_SECONDS)) {
      this.buildWar(this.world);
      this.redraw = true;
    }
    if (moved) {
      this.groundDirty = true;
      const { camera, sky } = this;
      sky.x += wrapLon(camera.lon - sky.lon) * 2.2 * camera.curl;
      sky.y += (camera.lat - sky.lat) * 2.2 * camera.curl;
      sky.lon = camera.lon;
      sky.lat = camera.lat;
    }
    this.govern(dt);
    this.laden = laden;
    this.paintedLast = false;
    // Borders on the move are part of the ground. Once more at the end, for how they came to lie.
    const pace = this.quality < 1 || seconds > this.sweep.settled ? SWEEP_SLOW_SECONDS : SWEEP_SECONDS;
    if (this.layer === 'political' && this.sweptAt < this.sweep.until && seconds - this.sweptAt > pace) {
      this.sweptAt = seconds;
      this.groundDirty = true;
    }

    const c = this.camera;
    const px = c.px;
    const gl = this.gl;
    const night = this.layer === 'night';
    const plain = this.layer === 'natural';
    const warFade = warAlpha(px);
    const newsBusy = this.news.update(c, seconds, dt, seconds - this.livedAt < RUNNING_SECONDS, this.battleDiscs);
    if (this.news.moved) {
      this.news.moved = false;
      this.labels.setNotes(this.news.discs());
    }
    if (this.news.count > 0) this.seen.news = seconds;
    const lively = newsBusy || seconds < this.towns.until;
    const labelsBusy = this.labels.update(c, now, dt, !night);
    const hasMarkers = (this.stats.markers > 0 || this.traded !== null) && this.motion > 0;
    const hasRipples = this.ripples.length > 0;
    const warShows = this.warBuffer.count > 0 && !(this.mute & 16) && !this.bare ? warFade : 0;
    const hasWar = warShows > 0;
    const cover = this.closeUp?.(now) ?? null;
    // Once more after the cover goes, to clear it away.
    if (cover || this.covered) this.redraw = true;
    this.covered = cover !== null;
    const hidden = cover?.opaque ?? false;
    if (hidden) {
      // The ground is out of sight. What it missed is painted when it shows again.
    } else if (!this.groundDirty && seconds >= this.sharpenAt) {
      // The view has been still for a moment: paint the ground once more at full sharpness.
      this.sharpenAt = Infinity;
      this.paintGround(1);
    } else if (this.groundDirty) {
      this.paintGround(this.quality);
      this.paintedLast = true;
      this.groundDirty = false;
      this.sharpenAt = this.quality < 1 ? seconds + 0.2 : Infinity;
    } else if (!hasMarkers && !hasRipples && !labelsBusy && !hasWar && !lively && !this.redraw) {
      return;
    }
    this.redraw = false;

    const target = this.target!;
    gl.viewport(0, 0, target.width, target.height);
    gl.disable(gl.BLEND);
    if (!hidden) {
      this.blit.use().i('uImage', 0).f('uEdge', (this.painted.width - 0.5) / target.width, (this.painted.height - 0.5) / target.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      // Only the painted corner of the picture is stretched over the screen.
      gl.viewport(0, 0, Math.round((target.width * target.width) / this.painted.width), Math.round((target.height * target.height) / this.painted.height));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.viewport(0, 0, target.width, target.height);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const zoom = Math.log2(Math.max(1, px / 3.5));
    const fade = (from: number, to: number) => Math.min(1, Math.max(0, (px - from) / (to - from)));
    const quiet = plain ? 1 : night ? 0.5 : this.layer === 'trade' ? 0.18 : 0.45;

    if (!(this.mute & 1) && !hidden) {
    this.common(this.lines.use(), target.width, target.height, this.dpr);
    this.lines.f('uDim', night ? 0 : 0.6);
    const riverColor = night ? [0.1, 0.16, 0.24, 0.9] : plain ? [0.2, 0.43, 0.56, 0.95] : [0.3, 0.5, 0.62, 0.8];
    this.drawLines(this.rivers, Math.min(1.7, 0.45 + zoom * 0.12), Math.min(2.6, 0.5 + zoom * 0.28), px < 7 ? 0.9 : px < 26 ? 0.4 : 0, riverColor);
    // A canal is cut straight between banks of spoil, so that it is not taken for a river.
    const spoil = night ? [0.02, 0.03, 0.05, 0.9] : [0.93, 0.87, 0.68, 0.95];
    // Wider than a river at every zoom: from far off it is only a few pixels long.
    this.drawLines(this.canals, 5 + Math.min(2, zoom * 0.3), 0, 0, spoil);
    this.drawLines(this.canals, 2.6 + Math.min(1.4, zoom * 0.2), 0, 0, night ? [0.2, 0.34, 0.5, 1] : [0.17, 0.4, 0.56, 1]);
    const r = this.routes;
    const sea = night ? [0.5, 0.62, 0.78, 0.22] : [0.86, 0.93, 0.95, (0.2 + 0.16 * fade(5, 16)) * quiet];
    this.drawLines(r.sea, 0.8, 0.4, px < 6 ? 0.55 : px < 14 ? 0.3 : 0, sea, [sea[0], sea[1], sea[2], 0], [7, 0.55]);
    const track = [0.36, 0.25, 0.16, 0.85 * quiet * fade(15, 24) * (night ? 0 : 1)];
    this.drawLines(r.track, 1, 0.3, 0, track, [track[0], track[1], track[2], 0], [5, 0.45]);
    const road = night ? [0.9, 0.7, 0.4, 0.25 * fade(7, 12)] : [0.4, 0.25, 0.15, 0.62 * quiet * fade(7, 12)];
    this.drawLines(r.road, 0.55 + Math.min(0.6, zoom * 0.07), 0.8, px < 16 ? 0.45 : px < 40 ? 0.2 : 0, road);
    const rail = night ? [0.8, 0.75, 0.7, 0.2 * fade(5, 9)] : [0.17, 0.15, 0.17, 0.8 * quiet * fade(5, 9)];
    // A railway is a fine dark line with a beat in it, as on a printed map.
    this.drawLines(r.rail, 0.85 + Math.min(0.7, zoom * 0.09), 0.5, px < 10 ? 0.5 : px < 30 ? 0.25 : 0, rail, [rail[0], rail[1], rail[2], rail[3] * 0.35], [6, 0.62]);
    const air = night ? [1, 0.82, 0.55, 0.16] : [1, 1, 1, 0.2 * quiet];
    this.drawLines(r.air, 0.8, 0.5, px < 6 ? 0.35 : 0, air);
    // The lines of the future are meant to be noticed.
    const maglev = night ? [0.66, 0.6, 1, 0.45] : [0.55, 0.24, 0.9, 0.7 * quiet];
    this.drawLines(r.maglev, 0.8 + Math.min(0.8, zoom * 0.1), 0.4, px < 6 ? 0.4 : 0, maglev);
    const climb = [1, 0.7, 0.24, 0.95];
    this.lines.f('uDim', 0);
    this.drawLines(r.space, 1.3, 1.1, 0, climb, [climb[0], climb[1], climb[2], 0.15], [8, 0.55]);
    if (this.traded) this.drawTrade(dt, zoom);
    }

    if (this.spriteBuffer.count > 0 && !(this.mute & 2) && !hidden) {
      const s = this.sprites.use();
      this.common(s, target.width, target.height, this.dpr);
      s.f('uPx', px).f('uDpr', this.dpr).f('uEra', eraOf(this.world ? lookYear(this.world) : -9999)).f('uGlow', night ? 1 : 0).f('uTime', seconds).f('uStill', this.still ? 1 : 0);
      gl.bindVertexArray(this.spriteVao);
      this.spriteBuffer.draw();
    }

    if (this.stats.markers > 0 && this.tex.paths && !(this.mute & 4) && !hidden && !this.traded) {
      // Markers keep a gentle pace on screen: they slow down in world terms as the view closes in.
      const pace = this.motion * (px / 3.5) ** -0.72;
      for (let k = 0; k < 7; k++) this.clocks[k] += dt * pace;
      const size = (lo: number, hi: number) => (lo + (hi - lo) * Math.min(1, zoom / 8)) * this.dpr;
      const m = this.markers.use();
      this.common(m, target.width, target.height, this.dpr);
      this.tex.paths.bind(0);
      m.i('uPaths', 0).f('uGlow', night ? 1 : 0);
      m.fv('uClock', 1, this.clocks);
      m.fv('uSize', 1, [size(1.5, 4), size(1.5, 4), size(1.4, 6), size(1.6, 7.5), size(2.2, 8.5), size(2, 6.5), size(5, 11)]);
      m.fv('uShow', 1, [fade(15, 26), fade(9, 16), fade(6, 10), 1, 1, 1, 1]);
      m.fv('uKeep', 1, [1, 1, 1, 0.22 + 0.78 * fade(5, 14), 0.5 + 0.5 * fade(5, 12), 0.5 + 0.5 * fade(5, 12), 1]);
      const future = [0.86, 0.78, 1, 1, 0.95, 0.8];
      m.fv('uTint', 3, night ? [1, 0.8, 0.5, 1, 0.8, 0.5, 1, 0.85, 0.6, 1, 0.9, 0.7, 1, 0.95, 0.85, ...future] : [0.83, 0.62, 0.36, 0.9, 0.7, 0.42, 0.95, 0.9, 0.8, 0.98, 0.97, 0.92, 1, 1, 1, ...future]);
      gl.bindVertexArray(this.markerVao);
      this.markerBuffer.draw(0, this.stats.markers);
    }

    if (cover) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.coverTexture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cover.image);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.bindVertexArray(null);
      this.cover.use().i('uImage', 0).f('uAlpha', cover.alpha);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Over the close view while that is coming in, and gone before the houses stand clear.
    if (warShows > 0) this.drawWar(0, this.warUnder, warShows);

    // Ripples, the ring round the chosen place, and the mark where a power is aimed.
    let n = 0;
    const o = this.overlayData;
    this.ripples = this.ripples.filter((ripple) => seconds - ripple.born < ripple.life);
    for (const ripple of this.ripples) {
      if (seconds < ripple.born) continue;
      o.set([ripple.lon, ripple.lat, ripple.radius, 0, 9, 0, (seconds - ripple.born) / ripple.life, 0, ripple.color[0] / 255, ripple.color[1] / 255, ripple.color[2] / 255, 1], n++ * 12);
    }
    if (this.traded && !hidden) {
      for (const { lon, lat, color } of this.straits) o.set([lon, lat, 7, 0, 8, 0, 0, 0, color[0] / 255, color[1] / 255, color[2] / 255, 1], n++ * 12);
      const at = goodColour(this.good ?? 0).map((v) => v / 255);
      for (const { lon, lat } of this.sources) o.set([lon, lat, 12, 0, 8, 0, 0, 0, at[0], at[1], at[2], 1], n++ * 12);
    }
    if (this.selection) o.set([this.selection.lon, this.selection.lat, 15, 0, 8, 0, 0, 0, 1, 0.84, 0.42, 1], n++ * 12);
    for (const spot of this.aim.spots) o.set([spot.lon, spot.lat, 24, 0, 10, 0, 0, 0, this.aim.color[0] / 255, this.aim.color[1] / 255, this.aim.color[2] / 255, 1], n++ * 12);
    if (n > 0) {
      const s = this.sprites.use();
      this.common(s, target.width, target.height, this.dpr);
      s.f('uPx', px).f('uDpr', this.dpr);
      this.overlayBuffer.set(o, n);
      gl.bindVertexArray(this.overlayVao);
      this.overlayBuffer.draw();
    }

    this.stats.labels = this.labels.count;
    if (this.labels.count > 0 && !(this.mute & 8) && !this.bare) {
      const s = this.text.use();
      this.common(s, target.width, target.height, this.dpr);
      this.tex.text.bind(0);
      s.i('uText', 0).f('uAtlas', ATLAS, ATLAS);
      this.labelBuffer.set(this.labels.data, this.labels.count);
      gl.bindVertexArray(this.labelVao);
      this.labelBuffer.draw();
    }
    // The marks of battle lie over the names: they are there to be clicked.
    if (warShows > 0) this.drawWar(this.warUnder, this.warBuffer.count - this.warUnder, warShows);
    if (this.news.count > 0 && warFade > 0 && !this.bare) this.drawNews(warFade);
    gl.bindVertexArray(null);
  }

  /** Forces the next frame to repaint, for when something outside changed what should show. */
  invalidate(): void {
    this.groundDirty = true;
    this.routeMark = -1;
    if (this.world && !this.pending) {
      this.pending = this.world;
      this.stage = 4;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Rivers as line segments; the weight says how great the river is. */
function riverSegments(earth: Earth): Float32Array {
  let count = 0;
  for (const river of earth.rivers) count += Math.max(0, river.points.length / 2 - 1);
  const out = new Float32Array(count * 8);
  let o = 0;
  for (const river of earth.rivers) {
    const p = river.points;
    let along = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      // A river that crosses the date line is not drawn round the world.
      if (Math.abs(p[i + 2] - p[i]) > 180) continue;
      out[o] = p[i];
      out[o + 1] = p[i + 1];
      out[o + 2] = p[i + 2];
      out[o + 3] = p[i + 3];
      out[o + 4] = along;
      out[o + 5] = (river.size - 1) / 2;
      along += Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
      o += 8;
    }
  }
  return out.subarray(0, o);
}

/**
 * Draws the coasts and lakes into a picture finer than the grid: red is land, green is lake.
 * The outline of the land comes from here, not from the cells.
 */
function drawMask(earth: Earth): { pixels: Uint8Array; land: Uint8Array } {
  const canvas = document.createElement('canvas');
  canvas.width = MASK_WIDTH;
  canvas.height = MASK_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, MASK_WIDTH, MASK_HEIGHT);
  const trace = (rings: Float32Array[], color: string) => {
    ctx.fillStyle = color;
    // One path for all rings, filled by the even-odd rule: an inland sea is a ring inside a ring.
    ctx.beginPath();
    for (const ring of rings) {
      for (let i = 0; i < ring.length; i += 2) {
        const x = ((ring[i] + 180) / 360) * MASK_WIDTH;
        const y = ((90 - ring[i + 1]) / 180) * MASK_HEIGHT;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
    ctx.fill('evenodd');
  };
  trace(earth.coasts, '#f00');
  ctx.globalCompositeOperation = 'lighter';
  trace(earth.lakes, '#0f0');
  const image = ctx.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT).data;
  const pixels = new Uint8Array(MASK_WIDTH * MASK_HEIGHT * 2);
  const land = new Uint8Array(MASK_WIDTH * MASK_HEIGHT);
  for (let i = 0, n = MASK_WIDTH * MASK_HEIGHT; i < n; i++) {
    pixels[i * 2] = image[i * 4];
    pixels[i * 2 + 1] = image[i * 4 + 1];
    land[i] = image[i * 4 + 1] > 127 ? 0 : image[i * 4];
  }
  return { pixels, land };
}
