/**
 * Which colour each state, faith and culture takes on the map, in the legend and wherever else it
 * is shown. A world gives everything a hue of its own, picked blind, so neighbours often came out
 * alike. Here everything takes one of a few colours that are easy to tell apart, and keeps it for as
 * long as it lives, whatever becomes of its rank, its name or its borders: a change of colour on the
 * map means that land changed hands. Only when two in the very same colour come to touch does the
 * one that has worn it for the shorter time take another.
 *
 * The book remembers when each colour was taken, so that the past is shown in the colours it had
 * and looking at it changes nothing in the present.
 */
import { WIDTH } from '../shared/grid.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import { hex, type Rgb } from './layers.ts';

const KINDS = ['political', 'faith', 'culture'] as const;
export type ColourKind = (typeof KINDS)[number];

export const SWATCHES: readonly Rgb[] = ['#d6493f', '#f2993a', '#edd54a', '#a2cc45', '#27855a', '#52c9c2', '#3d74d0', '#a066c4', '#e070a8', '#9c6436', '#f5b3a8', '#b4cbf4'].map(hex);

/** One of so many of the largest looks for a colour that none of the others has: the legend lists the first five. */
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
const between = (a: readonly number[], b: readonly number[]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const swatchDistance = (a: number, b: number): number => between(LABS[a], LABS[b]);
/** Whether one of two colours could be taken for the other. */
export const tooAlike = (a: Rgb, b: Rgb): boolean => between(oklab(a), oklab(b)) < ALIKE;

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
  /** The year it began: of a state or faith, and of a culture. */
  founded?: number;
  born?: number;
}

/** A colour taken in a year, and since when its owner has been seen in it. */
interface Spell {
  from: number;
  slot: number;
  since: number;
}

/** The colours of a world, to be kept with it: for each kind and id, the spells one after another. Plain data. */
export type ColourNotes = Record<ColourKind, [id: number, spells: Spell[]][]>;

function spellAt(spells: readonly Spell[], year: number): Spell {
  let found = spells[0];
  for (const spell of spells) if (spell.from <= year) found = spell;
  return found;
}

/** The swatches from the nearest to a hue to the furthest. Entities of one hue still start on different ones. */
function preference(entity: Coloured): number[] {
  return SWATCHES.map((_, slot) => slot).sort((a, b) => apart(HUES[a], entity.hue) - apart(HUES[b], entity.hue) || ((a + entity.id) % SWATCHES.length) - ((b + entity.id) % SWATCHES.length));
}

/** What is wrong with a colour for one who is choosing, by what is in the way. */
const WRONG = { neighbour: 1000, alike: 30, beyond: 10, leader: 12 };

interface Page {
  /** The colours each has had, oldest first, by its id: a name may change, an id never does. */
  spells: Map<number, Spell[]>;
  /** The world looked at last, when, and the year it showed. */
  world: WorldSnapshot | null;
  at: number;
  year: number;
  /** The year history has come to. Whatever is before it is the past. */
  head: number;
}

const blank = (): Page => ({ spells: new Map(), world: null, at: -Infinity, year: -Infinity, head: -Infinity });

export class ColourBook {
  private pages: Record<ColourKind, Page> = { political: blank(), faith: blank(), culture: blank() };

  /** Begins the book of another world, or takes up the one that was kept with it. */
  open(notes?: ColourNotes): void {
    this.pages = { political: blank(), faith: blank(), culture: blank() };
    if (notes) for (const kind of KINDS) for (const [id, spells] of notes[kind]) this.pages[kind].spells.set(id, spells);
  }

  notes(): ColourNotes {
    const of = (kind: ColourKind): ColourNotes[ColourKind] => [...this.pages[kind].spells].map(([id, spells]) => [id, spells.slice()]);
    return { political: of('political'), faith: of('faith'), culture: of('culture') };
  }

  /** History is being written in this year: what was noted of later years belonged to another course of it. */
  write(year: number): void {
    for (const kind of KINDS) {
      const page = this.pages[kind];
      if (year === page.head) continue;
      if (year < page.head || page.head === -Infinity) {
        page.world = null;
        for (const [id, spells] of page.spells) {
          const kept = spells.filter((spell) => spell.from <= year);
          if (kept.length) page.spells.set(id, kept);
          else page.spells.delete(id);
        }
      }
      page.head = year;
    }
  }

  /** Looks a world over, gives colours to whatever is new in it and moves apart any two that would be taken for one. `land` lists the land cells. */
  settle(world: WorldSnapshot, kind: ColourKind, land: ArrayLike<number>, now = performance.now()): void {
    const page = this.pages[kind];
    page.year = world.year;
    if (page.world === world) return;
    page.world = world;
    const entities: readonly Coloured[] = kind === 'political' ? world.polities : kind === 'faith' ? world.faiths : world.cultures;
    if (world.year >= page.head && now - page.at < EVERY_MS && entities.every((e) => page.spells.has(e.id))) return;
    page.at = now;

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
    this.arrange(kind, world.year, entities, sizes, pairs);
  }

  /** The rules themselves: `sizes` has the people of all who hold land, and `pairs` who touches whom (one id times 65536, plus the other). */
  arrange(kind: ColourKind, year: number, entities: readonly Coloured[], sizes: ReadonlyMap<number, number>, pairs: Iterable<number>): void {
    const page = this.pages[kind];
    page.year = year;
    const touching = new Map<number, Set<number>>();
    const meet = (a: number, b: number) => {
      const others = touching.get(a);
      if (others) others.add(b);
      else touching.set(a, new Set([b]));
    };
    for (const pair of pairs) {
      const a = Math.floor(pair / 65536);
      const b = pair % 65536;
      meet(a, b);
      meet(b, a);
    }
    const none: ReadonlySet<number> = new Set();
    const around = (id: number) => touching.get(id) ?? none;

    const worn = new Map<number, Spell>();
    for (const e of entities) {
      const spells = page.spells.get(e.id);
      if (spells) worn.set(e.id, spellAt(spells, year));
    }
    // The largest first. Those who hold no land come last, and hinder nobody.
    const size = (e: Coloured) => sizes.get(e.id) ?? -1;
    const ranked = entities.slice().sort((a, b) => size(b) - size(a) || a.id - b.id);
    const leaders = ranked.slice(0, LEADERS).filter((e) => sizes.has(e.id));

    /** The colour least in the way of those around, then nearest to its own hue. */
    const choose = (entity: Coloured, first: boolean): number => {
      const wrong = new Array<number>(SWATCHES.length).fill(0);
      const near = around(entity.id);
      const beyond = new Set<number>();
      for (const id of near) {
        const slot = worn.get(id)?.slot;
        if (slot !== undefined) for (let s = 0; s < wrong.length; s++) wrong[s] += s === slot ? WRONG.neighbour : swatchDistance(s, slot) < ALIKE ? WRONG.alike : 0;
        for (const next of around(id)) if (next !== entity.id && !near.has(next)) beyond.add(next);
      }
      for (const id of beyond) {
        const slot = worn.get(id)?.slot;
        if (slot !== undefined) wrong[slot] += WRONG.beyond;
      }
      if (first && leaders.includes(entity)) {
        for (const other of leaders) {
          const slot = worn.get(other.id)?.slot;
          if (slot !== undefined) for (let s = 0; s < wrong.length; s++) wrong[s] += s === slot ? WRONG.leader : swatchDistance(s, slot) < ALIKE ? WRONG.leader / 2 : 0;
        }
      }
      return preference(entity).reduce((best, s) => (wrong[s] < wrong[best] ? s : best));
    };

    for (const entity of ranked) {
      if (worn.has(entity.id)) continue;
      const spell = { from: year, slot: choose(entity, true), since: Math.min(year, entity.founded ?? entity.born ?? year) };
      worn.set(entity.id, spell);
      page.spells.set(entity.id, [spell]);
    }

    const give = (entity: Coloured, slot: number) => {
      const spells = page.spells.get(entity.id)!;
      const kept = spells.filter((other) => other.from !== year);
      const spell = { from: year, slot, since: year };
      kept.push(spell);
      // What is put right in the past does not reach into the present.
      if (year < page.head && !spells.some((other) => other.from > year)) kept.push({ ...worn.get(entity.id)!, from: page.head });
      page.spells.set(entity.id, kept.sort((a, b) => a.from - b.from));
      worn.set(entity.id, spell);
    };
    const standing = ranked.filter((e) => sizes.has(e.id)).sort((a, b) => worn.get(a.id)!.since - worn.get(b.id)!.since);
    const byId = new Map(standing.map((e) => [e.id, e]));
    /** Those around one that wear a colour. */
    const wearing = (entity: Coloured, slot: number) => [...around(entity.id)].flatMap((id) => (worn.get(id)?.slot === slot ? (byId.get(id) ?? []) : []));
    /** Gives one another colour, if there is one that nobody around it has. */
    const change = (entity: Coloured): boolean => {
      // In the past, the colour it is known to have taken later will do if it can.
      const later = page.spells.get(entity.id)!.find((spell) => spell.from > year);
      const slot = later && !wearing(entity, later.slot).length ? later.slot : choose(entity, false);
      if (wearing(entity, slot).length) return false;
      give(entity, slot);
      return true;
    };

    // Those who have worn theirs longest are asked first, so whoever finds its colour taken is the one to change.
    const asked = new Set<Coloured>();
    for (const entity of standing) {
      asked.add(entity);
      const twins = wearing(entity, worn.get(entity.id)!.slot).filter((other) => asked.has(other));
      if (!twins.length || change(entity)) continue;
      // One hemmed in by every colour there is cannot: then those it was mistaken for do.
      if (twins.map(change).every(Boolean)) continue;
      // They are as hemmed in as it is. It takes the colour fewest people around it wear, and those make room.
      const people = SWATCHES.map((_, slot) => wearing(entity, slot).reduce((sum, e) => sum + size(e), 0));
      const slot = people.indexOf(Math.min(...people));
      const few = wearing(entity, slot);
      give(entity, slot);
      few.forEach(change);
    }
    page.head = Math.max(page.head, year);
  }

  private slot(kind: ColourKind, entity: Coloured): number {
    const page = this.pages[kind];
    const spells = page.spells.get(entity.id);
    return spells ? spellAt(spells, page.year).slot : preference(entity)[0];
  }

  rgb(kind: ColourKind, entity: Coloured): Rgb {
    return SWATCHES[this.slot(kind, entity)];
  }

  /** Whether two wear colours that could be taken for each other. Neighbours never wear the same one, but two far apart may. */
  alike(kind: ColourKind, a: Coloured, b: Coloured): boolean {
    return swatchDistance(this.slot(kind, a), this.slot(kind, b)) < ALIKE;
  }
}

/** The one book the whole page reads, so that the map and the legend always agree. */
export const mapColours = new ColourBook();
