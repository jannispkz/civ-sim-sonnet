/**
 * Which colour each state, faith and culture takes on the map, in the legend and wherever else it
 * is shown. A world gives everything a hue of its own, picked blind, so neighbours often came out
 * alike. Here everything takes one of a few colours that are easy to tell apart: its own hue where
 * that is free, another where a neighbour or one of the largest already has it. Once it has a
 * colour it keeps it, whatever happens to its rank, until it comes to touch another in the same one.
 */
import { WIDTH } from '../shared/grid.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import { hex, type Rgb } from './layers.ts';

export type ColourKind = 'political' | 'faith' | 'culture';

export const SWATCHES: readonly Rgb[] = ['#d6493f', '#f2993a', '#edd54a', '#a2cc45', '#27855a', '#52c9c2', '#3d74d0', '#a066c4', '#e070a8', '#9c6436', '#f5b3a8', '#b4cbf4'].map(hex);

/** So many of the largest are kept apart from each other, near or far: the legend lists the first five. */
const LEADERS = 8;
/** A world in motion is looked over this often at most, unless something new has appeared in it. */
const EVERY_MS = 1000;
/** Swatches closer than this (OKLab, times 100) are too much alike for neighbours. */
const ALIKE = 14;

function oklab([r, g, b]: Rgb): [number, number, number] {
  const lin = (v: number) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const [x, y, z] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [100 * (0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s), 100 * (1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s), 100 * (0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s)];
}

const LABS = SWATCHES.map(oklab);
export const swatchDistance = (a: number, b: number): number => Math.hypot(LABS[a][0] - LABS[b][0], LABS[a][1] - LABS[b][1], LABS[a][2] - LABS[b][2]);

function hueOf([r, g, b]: Rgb): number {
  const top = Math.max(r, g, b);
  const span = top - Math.min(r, g, b) || 1;
  const sixth = top === r ? (g - b) / span : top === g ? 2 + (b - r) / span : 4 + (r - g) / span;
  return (sixth * 60 + 360) % 360;
}
const HUES = SWATCHES.map(hueOf);
const apart = (a: number, b: number): number => Math.abs((((a - b) % 360) + 540) % 360 - 180);

export interface Coloured {
  id: number;
  name: string;
  hue: number;
}

/** The swatches from the nearest to a hue to the furthest. Entities of one hue still start on different ones. */
function preference(entity: Coloured): number[] {
  return SWATCHES.map((_, slot) => slot).sort((a, b) => apart(HUES[a], entity.hue) - apart(HUES[b], entity.hue) || ((a + entity.id) % SWATCHES.length) - ((b + entity.id) % SWATCHES.length));
}

export class ColourBook {
  /** By id and name, so that two worlds do not hand their colours to each other. */
  private readonly slots: Record<ColourKind, Map<string, number>> = { political: new Map(), faith: new Map(), culture: new Map() };
  private readonly checked: Record<ColourKind, { world: WorldSnapshot | null; at: number }> = { political: { world: null, at: -Infinity }, faith: { world: null, at: -Infinity }, culture: { world: null, at: -Infinity } };

  private entities(world: WorldSnapshot, kind: ColourKind): readonly Coloured[] {
    return kind === 'political' ? world.polities : kind === 'faith' ? world.faiths : world.cultures;
  }

  /** Looks a world over and moves apart any two that would be taken for one. `land` lists the land cells. */
  settle(world: WorldSnapshot, kind: ColourKind, land: ArrayLike<number>, now = performance.now()): void {
    const last = this.checked[kind];
    if (last.world === world) return;
    const entities = this.entities(world, kind);
    const known = this.slots[kind];
    if (now - last.at < EVERY_MS && entities.every((e) => known.has(`${e.id}:${e.name}`))) return;
    last.world = world;
    last.at = now;

    const ids = kind === 'political' ? world.cells.polity : kind === 'faith' ? world.cells.faith : world.cells.culture;
    const people = world.cells.population;
    const sizes = new Map<number, number>();
    const pairs = new Set<number>();
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      const id = ids[c];
      if (id === 0) continue;
      sizes.set(id, (sizes.get(id) ?? 0) + people[c]);
      const east = ids[c % WIDTH === WIDTH - 1 ? c - WIDTH + 1 : c + 1];
      const south = c + WIDTH < ids.length ? ids[c + WIDTH] : 0;
      if (east !== 0 && east !== id) pairs.add(id * 65536 + east);
      if (south !== 0 && south !== id) pairs.add(id * 65536 + south);
    }
    const touching = new Map<number, number[]>();
    const meet = (a: number, b: number) => {
      const list = touching.get(a);
      if (list) list.push(b);
      else touching.set(a, [b]);
    };
    for (const pair of pairs) {
      const a = Math.floor(pair / 65536);
      const b = pair % 65536;
      meet(a, b);
      meet(b, a);
    }

    // The largest choose first. Those who hold no land choose last, and hinder nobody.
    const order = entities.slice().sort((a, b) => (sizes.get(b.id) ?? -1) - (sizes.get(a.id) ?? -1) || a.id - b.id);
    const taken = new Map<number, number>();
    const leaders: number[] = [];
    order.forEach((entity, rank) => {
      const key = `${entity.id}:${entity.name}`;
      const there = sizes.has(entity.id);
      const near: number[] = [];
      for (const other of touching.get(entity.id) ?? []) {
        const slot = taken.get(other);
        if (slot !== undefined) near.push(slot);
      }
      const leader = there && rank < LEADERS;
      if (leader) near.push(...leaders);
      let slot = known.get(key);
      if (slot === undefined || near.includes(slot)) {
        const wished = preference(entity);
        slot =
          wished.find((s) => near.every((n) => swatchDistance(s, n) >= ALIKE)) ??
          wished.find((s) => !near.includes(s)) ??
          // Hemmed in by every colour there is: the one fewest of those round it have.
          wished.reduce((best, s) => (near.filter((n) => n === s).length < near.filter((n) => n === best).length ? s : best));
        known.set(key, slot);
      }
      if (there) taken.set(entity.id, slot);
      if (leader) leaders.push(slot);
    });
  }

  private slot(kind: ColourKind, entity: Coloured): number {
    return this.slots[kind].get(`${entity.id}:${entity.name}`) ?? preference(entity)[0];
  }

  rgb(kind: ColourKind, entity: Coloured): Rgb {
    return SWATCHES[this.slot(kind, entity)];
  }

  /** The hue of that colour, for the armies of a state. */
  hue(kind: ColourKind, entity: Coloured): number {
    return HUES[this.slot(kind, entity)];
  }
}

/** The one book the whole page reads, so that the map and the legend always agree. */
export const mapColours = new ColourBook();
