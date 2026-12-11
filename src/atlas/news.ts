/**
 * News with a face: each kind of news has its own small mark over the place it came from, which can
 * be pointed at to read and clicked for its story. Few show at once, and the weightiest first. They
 * stay until enough history has gone by, so that a world standing still keeps them to be read.
 */
import type { ChronicleEvent } from '../shared/world.ts';
import type { Camera } from './camera.ts';
import type { Rgb } from './layers.ts';
import { warAlpha, warSize } from './war.ts';

/** The faces, in the order they are drawn into their picture (see newsArt.ts). */
export const NEWS = ['invention', 'sowing', 'founding', 'state', 'crown', 'fall', 'war', 'treaty', 'plague', 'famine', 'faith', 'voyage', 'free', 'disaster', 'record', 'launch', 'milestone'] as const;
export type NewsKind = (typeof NEWS)[number];

/** How a mark moves as it arrives. After that it is still. */
export const Stir = { Rise: 0, Glow: 1, Drop: 2, Topple: 3, Spread: 4, Halo: 5, Shine: 6, Join: 7, Climb: 8, Rock: 9, Shake: 10 } as const;

interface Face {
  color: Rgb;
  stir: number;
}

/** The colour of each face's rim and the way it moves. The picture says the kind; the colour only helps. */
export const FACES: Record<NewsKind, Face> = {
  invention: { color: [226, 142, 30], stir: Stir.Glow },
  sowing: { color: [142, 148, 40], stir: Stir.Rise },
  founding: { color: [176, 112, 62], stir: Stir.Rise },
  state: { color: [58, 112, 168], stir: Stir.Rise },
  crown: { color: [206, 158, 34], stir: Stir.Drop },
  fall: { color: [120, 112, 104], stir: Stir.Topple },
  war: { color: [186, 52, 40], stir: Stir.Shake },
  treaty: { color: [52, 138, 104], stir: Stir.Join },
  plague: { color: [112, 70, 148], stir: Stir.Spread },
  famine: { color: [160, 122, 62], stir: Stir.Topple },
  faith: { color: [92, 152, 206], stir: Stir.Halo },
  voyage: { color: [40, 128, 150], stir: Stir.Rock },
  free: { color: [206, 88, 40], stir: Stir.Rise },
  disaster: { color: [92, 84, 88], stir: Stir.Shake },
  record: { color: [228, 178, 40], stir: Stir.Shine },
  launch: { color: [118, 104, 196], stir: Stir.Climb },
  milestone: { color: [132, 124, 112], stir: Stir.Rise },
};

/** Which face a piece of news wears, or none: what the user did has a sign of its own. */
export function newsKind(event: Pick<ChronicleEvent, 'kind' | 'text' | 'act' | 'importance'>): NewsKind | null {
  if (event.act) return null;
  const { text } = event;
  switch (event.kind) {
    case 'farming':
      return 'sowing';
    case 'invention':
    case 'industry':
      // The same thing found out again far from the first time is told in the chronicle only.
      return event.importance >= 2 ? 'invention' : null;
    case 'city':
      // In time every great city passes a million: only the first is a record.
      return event.importance >= 2 && /million|largest city/.test(text) ? 'record' : 'founding';
    case 'state':
      return / joins /.test(text) ? 'treaty' : 'state';
    case 'empire':
      return 'crown';
    case 'person':
      return /throne|crown/.test(text) ? 'crown' : null;
    case 'collapse':
      return 'fall';
    case 'war':
      return 'war';
    case 'treaty':
      if (/cold war sets in| arm against /.test(text)) return 'war';
      return / falls apart/.test(text) ? 'fall' : 'treaty';
    case 'peace':
      return 'treaty';
    case 'plague':
      return 'plague';
    case 'famine':
      return 'famine';
    case 'faith':
      return 'faith';
    case 'voyage':
      return 'voyage';
    case 'revolution':
      return 'free';
    case 'disaster':
    case 'climate':
      return 'disaster';
    case 'space':
      return 'launch';
    case 'milestone':
      return event.importance >= 2 ? 'milestone' : null;
    default:
      return null;
  }
}

/** Radius of a mark in screen pixels at size 1, and how far it floats from its place. */
export const NEWS_RADIUS = 13;
const LIFT = 31;
/** Where a mark may float, from its place: above, or to a side where something is in the way. */
const SIDES: readonly [number, number][] = [
  [0, LIFT],
  [-28, 18],
  [28, 18],
  [0, LIFT * 2],
  [-40, 44],
  [40, 44],
];
/** The most at once, the most of one kind, and how many there may be for small news to be let in. */
const AT_ONCE = 6;
const OF_A_KIND = 2;
const SMALL_UNTIL = 3;
/** Seconds of running history each stays, by its importance, and how long one waits for room. */
const STAYS = [0, 6, 10, 14];
const WAITS = 3.5;
const KEPT = 40;
/** Seconds a mark takes to come and to go. */
const COMES = 0.25;
const GOES = 0.6;
/** Seconds of movement when a mark arrives. */
export const STIR_SECONDS = 3.2;
/** Where marks may stand is worked out again this often while the view moves, in seconds. */
const LOOK_AGAIN = 0.12;

export interface Note {
  event: ChronicleEvent;
  kind: NewsKind;
  lon: number;
  lat: number;
  /** When it was first shown, by the map's clock. */
  born: number;
  /** Seconds of running history since it came in. */
  age: number;
  /** Given room on the map, and where it floats. */
  shown: boolean;
  side: number;
  alpha: number;
}

/** Something on screen that marks keep clear of. */
export interface Disc {
  x: number;
  y: number;
  r: number;
}

/** Floats a mark: place and offset, then kind, when it came, opacity and radius, then colour and movement. */
export const NEWS_STRIDE = 12;

export class News {
  notes: Note[] = [];
  /** Which marks show and where has changed since this was last read. */
  moved = false;
  readonly data = new Float32Array(NEWS_STRIDE * (AT_ONCE + KEPT));
  count = 0;
  private stale = false;
  private seen = { lon: 1e9, lat: 0, px: 0, at: -Infinity };

  add(event: ChronicleEvent, lon: number, lat: number): void {
    const kind = newsKind(event);
    if (!kind || this.notes.some((n) => n.event.id === event.id)) return;
    this.notes.push({ event, kind, lon, lat, born: -1, age: 0, shown: false, side: 0, alpha: 0 });
    if (this.notes.length > KEPT) {
      const least = this.notes.filter((n) => !n.shown).sort((a, b) => weight(a) - weight(b))[0];
      this.notes = this.notes.filter((n) => n !== least);
    }
    this.stale = true;
  }

  clear(): void {
    if (this.notes.length === 0) return;
    this.notes = [];
    this.moved = true;
  }

  /** One frame. `running` is whether history is moving on. Returns whether anything is to be drawn anew. */
  update(camera: Camera, now: number, dt: number, running: boolean, others: () => readonly Disc[]): boolean {
    if (this.notes.length === 0 && this.count === 0) return false;
    for (const note of this.notes) {
      if (running) note.age += dt;
      if (note.shown ? note.age > STAYS[note.event.importance] : note.alpha <= 0 && note.age > WAITS) {
        if (note.shown) this.moved = true;
        note.shown = false;
        note.age = Infinity;
      }
    }
    const turned = Math.abs(camera.px / this.seen.px - 1) > 0.02 || Math.hypot((camera.lon - this.seen.lon) * camera.scaleX, (camera.lat - this.seen.lat) * camera.px) > 12;
    if (this.stale || ((turned || running) && now - this.seen.at > LOOK_AGAIN)) {
      this.seen = { lon: camera.lon, lat: camera.lat, px: camera.px, at: now };
      this.stale = false;
      this.place(camera, now, others());
    }
    let busy = false;
    for (const note of this.notes) {
      const target = note.shown ? 1 : 0;
      if (note.alpha !== target) {
        note.alpha = target ? Math.min(1, note.alpha + dt / COMES) : Math.max(0, note.alpha - dt / GOES);
        busy = true;
      }
      if (note.alpha > 0 && now - note.born < STIR_SECONDS) busy = true;
    }
    this.notes = this.notes.filter((n) => n.alpha > 0 || n.age !== Infinity);
    const had = this.count;
    this.write();
    return busy || had !== this.count;
  }

  /** Gives room to the weightiest. One that has its place keeps it unless something weightier needs it. */
  private place(camera: Camera, now: number, others: readonly Disc[]): void {
    const size = warSize(camera.px);
    const discs = others.slice();
    const kinds = new Map<NewsKind, number>();
    let taken = 0;
    for (const note of this.notes.filter((n) => n.age !== Infinity).sort((a, b) => weight(b) - weight(a) || b.event.id - a.event.id)) {
      const at = camera.locate(note.lon, note.lat);
      const inView = at.facing > 0.12 && at.x > 10 && at.y > 10 && at.x < camera.width - 10 && at.y < camera.height - 10;
      let side = -1;
      if (inView && taken < AT_ONCE && (kinds.get(note.kind) ?? 0) < OF_A_KIND && (note.event.importance > 1 || taken < SMALL_UNTIL)) {
        const r = (NEWS_RADIUS + 3) * size;
        const free = (k: number): boolean => {
          const [x, y] = [at.x + SIDES[k][0] * size, at.y - SIDES[k][1] * size];
          return discs.every((d) => Math.hypot(d.x - x, d.y - y) > d.r + r);
        };
        // It stays on its side while that is free.
        side = note.shown && free(note.side) ? note.side : SIDES.findIndex((_, k) => free(k));
        // Nothing is better than a mark that hops about.
        if (note.alpha > 0.5 && side !== note.side) side = -1;
      }
      if (side < 0) {
        if (note.shown) this.moved = true;
        note.shown = false;
        continue;
      }
      if (!note.shown || note.side !== side) this.moved = true;
      if (!note.shown && note.alpha <= 0) note.born = now;
      note.shown = true;
      note.side = side;
      taken++;
      kinds.set(note.kind, (kinds.get(note.kind) ?? 0) + 1);
      discs.push({ x: at.x + SIDES[side][0] * size, y: at.y - SIDES[side][1] * size, r: NEWS_RADIUS * size });
    }
  }

  private write(): void {
    let o = 0;
    // The weightiest last, over the rest.
    for (const note of this.notes) {
      if (note.alpha <= 0) continue;
      const { color, stir } = FACES[note.kind];
      const [dx, dy] = SIDES[note.side];
      this.data.set([note.lon, note.lat, dx, dy, NEWS.indexOf(note.kind), note.born, note.alpha, NEWS_RADIUS * (note.event.importance === 1 ? 0.82 : 1), color[0] / 255, color[1] / 255, color[2] / 255, stir], o);
      o += NEWS_STRIDE;
    }
    this.count = o / NEWS_STRIDE;
  }

  /** The marks on show and how far each floats from its place, for names to keep clear of. */
  discs(): { lon: number; lat: number; dx: number; dy: number }[] {
    return this.notes.filter((n) => n.shown).map((n) => ({ lon: n.lon, lat: n.lat, dx: SIDES[n.side][0], dy: SIDES[n.side][1] }));
  }

  /** The news whose mark is under a point of the screen, or null. */
  at(camera: Camera, x: number, y: number): ChronicleEvent | null {
    if (warAlpha(camera.px) < 0.5) return null;
    const size = warSize(camera.px);
    let best: Note | null = null;
    let near = NEWS_RADIUS * size + 3;
    for (const note of this.notes) {
      if (!note.shown) continue;
      const at = camera.locate(note.lon, note.lat);
      if (at.facing <= 0.08) continue;
      const d = Math.hypot(at.x + SIDES[note.side][0] * size - x, at.y - SIDES[note.side][1] * size - y);
      if (d < near) [near, best] = [d, note];
    }
    return best?.event ?? null;
  }
}

const weight = (n: Note): number => n.event.importance * 10 + (n.event.fork ? 10 : 0) + (n.shown ? 6 : 0) - Math.min(8, n.age * 0.5);
