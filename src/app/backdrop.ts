/**
 * The planet behind the start screen, living through the history of the world last played: first as
 * it was left, then from its beginning, again and again. The pictures are the ones its timeline has.
 */
import { mapColours } from '../atlas/colours.ts';
import type { AtlasMap } from '../atlas/map.ts';
import type { Earth } from '../shared/earth.ts';
import { CELLS } from '../shared/grid.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import { Keyframes } from './keyframes.ts';
import type { Codec } from './squeeze.ts';
import type { Vault, WorldMeta } from './storage.ts';

/** Milliseconds each picture stays, and those of the years before there are any states. */
const BEAT = 1400;
const QUIET_BEAT = 300;
/** How long the world stays as it was left. */
const REST = 9000;

/** Whether the user would rather have things stand still. */
export const prefersStill = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The Earth with nobody on it. */
export function emptyWorld(): WorldSnapshot {
  return {
    year: -9999,
    cells: {
      population: new Float32Array(CELLS),
      polity: new Uint16Array(CELLS),
      culture: new Uint16Array(CELLS),
      faith: new Uint16Array(CELLS),
      farmed: new Uint8Array(CELLS),
      forest: new Uint8Array(CELLS).fill(255),
      urban: new Uint8Array(CELLS),
      light: new Uint8Array(CELLS),
      wealth: new Uint8Array(CELLS),
      strife: new Uint8Array(CELLS),
    },
    polities: [],
    cities: [],
    cultures: [],
    faiths: [],
    routes: [],
    stats: { population: 0, urbanShare: 0, lifeExpectancy: 0, literacy: 0, incomePerHead: 0, states: 0, largestStateKm2: 0, farmingOrigins: 0, internetShare: 0, warming: 0 },
  };
}

export class Backdrop {
  /** Whose history is on show, and the year it is at. */
  now: { world: string; year: number } | null = null;
  private turn = 0;
  private world: string | null = null;

  constructor(
    private readonly on: { earth: Earth; codec: Codec; vault: Vault; map: () => AtlasMap | null },
    /** Told whenever `now` changes. */
    private readonly changed: () => void,
  ) {}

  /** Shows the history of a world, or the empty Earth. Asked for the one already on show, it carries on. */
  show(world: WorldMeta | null): void {
    const map = this.on.map();
    if (!map || (world && world.id === this.world)) return;
    const was = this.world;
    this.stop();
    if (world) {
      this.world = world.id;
      void this.play(world.id, this.turn).catch((error: unknown) => console.warn('The history behind the start screen could not be shown.', error));
    } else if (was !== null || map.peopled) {
      map.setLayer('natural');
      map.setWorld(emptyWorld());
    }
  }

  /** Leaves the planet as it is, for a world that is about to be opened. */
  stop(): void {
    this.turn++;
    this.world = null;
    if (!this.now) return;
    this.now = null;
    this.changed();
  }

  private async play(id: string, turn: number): Promise<void> {
    const past = await this.on.vault.past(id);
    if (turn !== this.turn || !past || past.frames.length === 0) return;
    const pictures = new Keyframes(this.on.earth, this.on.codec);
    pictures.frames = past.frames.sort((a, b) => a.year - b.year);
    for (const [key, bytes] of past.routes) pictures.routes.set(key, bytes);
    let at = pictures.frames.length - 1;
    for (;;) {
      const snapshot = await pictures.decode(pictures.frames[at]);
      const map = this.on.map();
      if (turn !== this.turn || !map) return;
      // The states wear what they wore when the world was played, then as now.
      if (!this.now) {
        mapColours.open(past.colours);
        mapColours.write(snapshot.year);
      }
      const peopled = snapshot.polities.length > 0;
      map.setLayer(peopled ? 'political' : 'natural');
      map.setWorld(snapshot);
      this.now = { world: id, year: snapshot.year };
      this.changed();
      const last = at === pictures.frames.length - 1;
      if (last && (prefersStill() || pictures.frames.length < 3)) return;
      await this.wait(last ? REST : peopled ? BEAT : QUIET_BEAT);
      if (turn !== this.turn) return;
      at = last ? 0 : at + 1;
    }
  }

  /** Waits, and then for as long as the page is out of sight. */
  private async wait(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
    if (document.visibilityState !== 'hidden') return;
    await new Promise((resolve) => document.addEventListener('visibilitychange', resolve, { once: true }));
  }
}
