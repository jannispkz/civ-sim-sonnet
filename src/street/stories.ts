/**
 * The clock of every battle, sickness and famine being watched. A story starts when the viewer arrives and runs at its own
 * pace whether or not history moves; when history does move on fast, the story keeps up with it.
 * Nothing here is saved or told to history: leave and come back, and it is played from the start.
 */
import { FRESH_YEARS } from '../shared/war.ts';
import type { Blow } from './blow.ts';
import { lengthOf, type Plot } from './story.ts';

/** What can be told: a battle, or a town's sickness or famine. */
export interface Tale {
  /** The war clock's reading at the story's first second, and a disaster that has come down on it. */
  since: number;
  blow: Blow | null;
  plot: Plot | null;
  /** The years of history the story stands for; a battle's are those it stays news. */
  spans?: number;
}

export interface Story {
  /** Seconds it has got to. */
  t: number;
  /** A disaster that has come down on it. */
  blow: Blow | null;
  /** The years since history fought it, and when it was last on screen, both as of the last frame. */
  age: number;
  seen: number;
}

/** Milliseconds out of sight after which a battle is told again from the start. */
const FORGOTTEN = 12_000;

export interface Frame {
  /** The war's own clock, and how long the frame was. */
  clock: number;
  dt: number;
  /** Time is passing. */
  moving: boolean;
  /** The view has got there: until then the story waits at its first second. */
  arrived: boolean;
  now: number;
}

export class Stories {
  private readonly all = new Map<string, Story>();

  /** Moves a battle's story on by a frame, and sets the battle's own clock and harm to match. */
  follow(key: string, battle: Tale, age: number, frame: Frame): Story {
    let story = this.all.get(key);
    if (!story || frame.now - story.seen > FORGOTTEN) this.all.set(key, (story = { t: 0, blow: null, age, seen: frame.now }));
    else if (frame.moving && frame.arrived) {
      const years = Math.max(0, age - story.age);
      // Never slower than history, so that years running by still see it through, in order.
      story.t += Math.max(frame.dt, battle.plot ? (years * lengthOf(battle.plot)) / (battle.spans ?? FRESH_YEARS) : 0);
    }
    story.age = age;
    story.seen = frame.now;
    battle.since = frame.clock - story.t;
    battle.blow = story.blow;
    return story;
  }

  get(key: string): Story | undefined {
    return this.all.get(key);
  }

  /** Tells a battle again from the start, as if nothing had come down on it. */
  again(key: string): void {
    const story = this.all.get(key);
    if (!story) return;
    story.t = 0;
    story.blow = null;
  }

  clear(): void {
    this.all.clear();
  }
}
