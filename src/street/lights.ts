/**
 * The towns after dark: windows that go out as each household goes to bed, and the fires, torches
 * and lamps of the age. Nothing here is kept; it all follows from the hour and the people's plans.
 */
import { roll } from '../shared/rng.ts';
import { paintProp } from './art.ts';
import { flame, glow } from './blaze.ts';
import type { Walker } from './day.ts';
import { type Brush, lamplight, rect } from './draw.ts';
import { eraOf } from './family.ts';
import type { Building, Ground, Prop, Weather } from './place.ts';
import { canvas } from './terrain.ts';

const clamp = (v: number, low = 0, high = 1) => Math.max(low, Math.min(high, v));

/** How dark it is at a minute of the day, and how warm a low sun makes things. */
export function skyLight(minute: number, weather: Weather): { night: number; warm: number } {
  const night = clamp((45 - Math.min(minute - weather.dawn, weather.dusk - minute)) / 160, 0, 0.67);
  const long = weather.dusk - weather.dawn;
  // Where the sun does not set, or does not rise, there is no hour of long shadows.
  if (long < 1 || long > 1439) return { night, warm: 0 };
  const near = (at: number) => clamp(1 - Math.abs(minute - at) / 95);
  const low = Math.max(near(weather.dawn + 20), near(weather.dusk - 25));
  return { night, warm: low * (weather.sky === 'Clear' ? 0.27 : 0.12) };
}

/** When a household is up. */
export interface Hours {
  wake: number;
  bed: number;
}
export function hoursOf(w: Walker): Hours {
  const last = w.plan[w.plan.length - 1];
  return { wake: w.plan[1]?.start ?? 360, bed: last.kind === 'sleep' ? last.start : 1415 };
}
/** The hours of a house none of whose people are among those in the streets, kept as `planDay` keeps them. */
export function usualHours(key: number, industrial: boolean, weather: Weather): Hours {
  const shift = Math.round((roll(key, 54) - 0.44) * (industrial ? 200 : 106));
  const wake = (industrial ? 370 : clamp(weather.dawn, 270, 500)) + shift;
  const finish = (industrial ? 985 : Math.min(weather.dusk - 110, 985)) + shift;
  return { wake, bed: Math.min(1415, finish + (industrial ? 300 : 250)) };
}

const HOMES: ReadonlySet<Building> = new Set<Building>(['tent', 'adobe', 'hut', 'cottage', 'villa', 'shack', 'terrace']);
const FLATS: ReadonlySet<Building> = new Set<Building>(['apartment', 'tower', 'arcology', 'platform']);
const GREAT: ReadonlySet<Building> = new Set<Building>(['temple', 'shrine', 'civic', 'hall', 'palace', 'landmark']);
const WORKS: ReadonlySet<Building> = new Set<Building>(['factory', 'station', 'hospital', 'fusion', 'farmtower', 'biodome', 'pad', 'kiln']);

/** How many of a building's lights burn: none, one or so, some, or all that are lit of an evening. */
export type Level = 0 | 1 | 2 | 3;
export function lampLevel(p: Prop, hours: Hours, minute: number, weather: Weather): Level {
  if (p.broken || p.drowned || p.charred) return 0;
  const k = p.kind, jitter = roll(p.key, 3);
  const morning = minute < 720;
  // Lamps are lit one house after another at dusk, and put out the same way once it is light.
  if (morning ? minute >= weather.dawn + 5 + roll(p.key, 4) * 35 : minute < weather.dusk - 40 + jitter * 55) return 0;
  if (k === 'fire' || k === 'lamp') return 3;
  if (HOMES.has(k)) {
    // Here and there somebody sits up with a light.
    const owl: Level = roll(p.key, 8) < 0.06 ? 1 : 0;
    if (morning) return minute >= hours.wake ? 3 : owl;
    return minute < hours.bed - 20 ? 3 : minute < hours.bed ? 1 : owl;
  }
  if (FLATS.has(k)) {
    if (morning) return minute < 315 + jitter * 60 ? 1 : 2;
    return minute < 1260 + jitter * 70 ? 3 : minute < 1365 + jitter * 60 ? 2 : 1;
  }
  if (k === 'office') return morning ? 0 : minute < 1180 + jitter * 90 ? 3 : minute < 1350 ? 1 : jitter < 0.15 ? 1 : 0;
  if (GREAT.has(k)) return !morning && minute < 1320 + jitter * 60 ? 2 : 1;
  if (WORKS.has(k)) return !morning && minute < 1320 + jitter * 60 ? 2 : 1;
  if (k === 'market' || k === 'school') return !morning && minute < 1230 + jitter * 60 ? 2 : 0;
  return 0;
}

/** The colour of the light in a building: flame, gas, or one of the electric whites. */
function colourOf(ground: Ground, p: Prop): { colour: string; wired: boolean } {
  const wired = p.kind !== 'fire' && p.kind !== 'kiln' && (p.kind === 'arcology' || p.kind === 'fusion' || p.variant < ground.place.has.electricity);
  if (!wired) return { colour: ground.industrial ? '#ffcb6b' : '#ffa845', wired };
  if (ground.future.size && roll(p.key, 12) < 0.3) return { colour: '#a6f7ff', wired };
  return { colour: ground.modern && roll(p.key, 12) < 0.16 ? '#d6e9fd' : '#ffe49b', wired };
}

const halos = new Map<string, HTMLCanvasElement>();
/** A soft pool of light of a colour. */
export function halo(colour: string): HTMLCanvasElement {
  let found = halos.get(colour);
  if (!found) {
    found = canvas(64, 64);
    const c = found.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, colour + 'ff');
    g.addColorStop(0.45, colour + '66');
    g.addColorStop(1, colour + '00');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    halos.set(colour, found);
  }
  return found;
}

/** A flame out of doors: a torch on its post, a brazier, or a fire on the ground. */
export interface Flame {
  u: number;
  v: number;
  high: number;
  size: number;
  key: number;
}

/**
 * The open flames of a town: camp fires wherever they burn, and before gas and electricity a fire on
 * a village square, and torches at the gates and great doors of a town and along its main streets.
 */
export function flamesOf(ground: Ground): Flame[] {
  const found: Flame[] = ground.props.filter((p) => p.kind === 'fire' && !p.drowned).map((p) => ({ u: p.u, v: p.v, high: 0, size: 9, key: p.key }));
  const era = eraOf(ground.place);
  if (ground.ruined || ground.camp || ground.radius <= 0 || ground.place.population < 1 || ground.industrial || ground.modern || era === 'band') return found;
  const add = (u: number, v: number, high: number, size = 5) => {
    if (ground.depth(u, v) < -0.2) found.push({ u, v, high, size, key: found.length * 37 + ground.key % 997 });
  };
  if (era === 'village') {
    add(1.4, 1.2, 0, 8);
    return found;
  }
  for (const p of ground.props) {
    if (p.drowned || p.broken) continue;
    if (p.kind === 'gate') {
      add(p.u - p.to!.u * 0.7, p.v - p.to!.v * 0.7, 17);
      add(p.u + p.to!.u * 0.7, p.v + p.to!.v * 0.7, 17);
    } else if (p.kind === 'temple' || p.kind === 'shrine' || p.kind === 'palace' || p.kind === 'hall') {
      add(p.u + 1.7, p.v + 0.5, 9);
      add(p.u + 0.5, p.v + 1.7, 9);
    } else if (p.kind === 'market') add(p.u + 0.9, p.v + 0.9, 11);
  }
  for (const [u, v] of [[1.8, 1.8], [-1.8, 1.8], [1.8, -1.8]]) add(u, v, 9);
  let posts = 0;
  for (const street of ground.layout.streets) {
    if (!street.major || street.bridge) continue;
    let walked = 0;
    for (let i = 1; i < street.points.length && posts < 40; i++) {
      const a = street.points[i - 1], b = street.points[i];
      walked += Math.hypot(b.u - a.u, b.v - a.v);
      const out = Math.hypot(b.u, b.v);
      if (walked < 6 || out < 3 || out > ground.radius) continue;
      walked = 0;
      posts++;
      add(b.u + 0.35, b.v + 0.35, 11, 4);
    }
  }
  return found;
}

interface Group {
  shown: readonly Prop[];
  slice: { image: HTMLCanvasElement; x: number; y: number } | null;
}
interface Layer {
  /** What the layer shows: the picture it was cut to, and the level of every light in it. */
  of: Group['slice'];
  levels: string;
  epoch: string;
  image: HTMLCanvasElement | null;
}
/** What a town is lit by on one frame. */
export interface Night {
  /** Where the light is painted, set up as the town itself is. */
  c: Brush;
  minute: number;
  weather: Weather;
  residents: readonly Walker[];
  time: number;
}

/** Buildings repainted for their lights in one frame, in one town. */
const BUDGET = 90;

/**
 * The lights of one town, kept a row at a time like its buildings, so that what stands in front hides
 * what burns behind. A row is painted again only when one of its lights is lit or put out.
 */
export class TownLights {
  private layers = new Map<number, Layer>();
  private hours = new Map<Prop, Hours>();
  private plans: Walker['plan'] | undefined;
  private flames: Map<number, Flame[]> | null = null;
  private epoch = '';
  private budget = 0;

  constructor(private readonly ground: Ground, private readonly bucket: (depth: number) => number) {}

  /** By day nothing need be kept. */
  rest() {
    if (this.layers.size) this.layers.clear();
  }

  begin(night: Night) {
    this.budget = BUDGET;
    const { residents, minute, weather } = night;
    // A new day brings new plans, and with them new hours for every door.
    if (residents[0]?.plan !== this.plans) {
      this.plans = residents[0]?.plan;
      this.hours.clear();
      for (const w of residents) {
        if (w.gone) continue;
        const house = this.ground.houseAt(w.home);
        if (!house) continue;
        const own = hoursOf(w), had = this.hours.get(house);
        this.hours.set(house, had ? { wake: Math.min(had.wake, own.wake), bed: Math.max(had.bed, own.bed) } : own);
      }
    }
    this.epoch = `${weather.day}:${Math.floor(minute / 6)}`;
    if (!this.flames) {
      this.flames = new Map();
      for (const f of flamesOf(this.ground)) {
        const row = this.bucket(f.u + f.v), list = this.flames.get(row);
        if (list) list.push(f);
        else this.flames.set(row, [f]);
      }
    }
  }

  private level(p: Prop, night: Night): Level {
    if (this.ground.place.population < 1) return 0;
    const hours = this.hours.get(p) ?? usualHours(p.key, this.ground.industrial || this.ground.modern, night.weather);
    return lampLevel(p, hours, night.minute, night.weather);
  }

  /** Paints the lights of one row over those behind it, which what stands in the row has hidden. */
  row(i: number, group: Group | undefined, night: Night, dark: (p: Prop) => boolean) {
    const c = night.c;
    if (group?.slice) {
      c.globalCompositeOperation = 'destination-out';
      c.drawImage(group.slice.image, group.slice.x, group.slice.y);
      c.globalCompositeOperation = 'source-over';
      let layer = this.layers.get(i);
      if (!layer || layer.of !== group.slice || layer.epoch !== this.epoch) {
        const levels = group.shown.map((p) => dark(p) ? 0 : this.level(p, night));
        const said = levels.join('');
        if (layer && layer.of === group.slice && layer.levels === said) layer.epoch = this.epoch;
        else if (this.budget > 0) {
          this.budget -= group.shown.length;
          layer = { of: group.slice, levels: said, epoch: this.epoch, image: this.paint(group, levels, night.weather) };
          this.layers.set(i, layer);
        }
      }
      if (layer?.image) c.drawImage(layer.image, group.slice.x, group.slice.y);
    }
    for (const f of this.flames?.get(i) ?? []) {
      const at = this.ground.project(f.u, f.v);
      const flicker = Math.sin(night.time * 9 + f.key) * 0.07 + Math.sin(night.time * 23 + f.key * 3) * 0.05;
      glow(c, at.x, at.y - f.high * 0.4, f.size * 6.5, 0.62 + flicker);
      if (f.high) rect(c, '#5a432c', at.x - 0.5, at.y - f.high, 1.4, f.high);
      flame(c, at.x, at.y - f.high + 2, f.size, night.time, f.key);
    }
  }

  private paint(group: Group, levels: readonly Level[], weather: Weather): HTMLCanvasElement | null {
    if (!levels.some((l) => l > 0)) return null;
    const { x, y, image } = group.slice!;
    const out = canvas(image.width, image.height), c = out.getContext('2d')!;
    const ground = this.ground;
    group.shown.forEach((p, i) => {
      const level = levels[i];
      const at = ground.project(p.u, p.v);
      const { colour, wired } = colourOf(ground, p);
      c.save();
      c.translate(Math.round(at.x) - x, Math.round(at.y) - y);
      if (level) {
        // The light spilt on the ground, over which the building itself is then cut out.
        const street = p.kind === 'lamp';
        const wide = street ? 38 : p.kind === 'fire' ? 56 : FLATS.has(p.kind) || GREAT.has(p.kind) ? 34 : 25;
        c.globalAlpha = (street ? 0.75 : (wired ? 0.3 : 0.42) * (0.4 + level * 0.2));
        c.drawImage(halo(colour), -wide - (street ? 2 : 5), -wide * 0.5 + (street ? 0 : 4), wide * 2, wide);
        c.globalAlpha = 1;
      }
      let n = 0;
      const share = [0, 0.18, 0.45, wired ? 0.82 : 0.66][level];
      const home = HOMES.has(p.kind);
      lamplight(c, colour, () => {
        const i = n++;
        return level > 0 && ((home && i === 0) || p.kind === 'lamp' || p.kind === 'fire' || roll(p.key, i, 77) < share);
      }, () => paintProp(c, ground, p, weather));
      c.restore();
    });
    return out;
  }
}
