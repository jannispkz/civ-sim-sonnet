/** What is to be heard at one moment, in words the engine can play. Nothing here makes a sound. */
import type { SoundName } from './bank.ts';

/** A place in the stereo field, and how strongly something is heard from there. */
export interface Spot {
  pan: number;
  gain: number;
}

/** A sound that goes on: water, a crowd, a fire. */
export interface Bed {
  id: string;
  sound: SoundName;
  gain: number;
  pan: number;
}

/** A sound that comes now and then, each time from one of its spots. */
export interface Emitter {
  id: string;
  sound: SoundName;
  /** Mean seconds between one and the next. */
  every: number;
  /** Kept to its time, as a loom or a monitor is. */
  steady?: boolean;
  spots: Spot[];
}

/** A sound due at a moment of its own, such as a volley that is seen to be fired. */
export interface Due {
  /** The same every time it is asked about, so that it is played once. */
  key: number;
  sound: SoundName;
  /** Seconds from now. */
  in: number;
  pan: number;
  gain: number;
}

export interface Steps {
  sound: SoundName;
  /** Steps in a second. */
  cadence: number;
  gain: number;
}

/** The person followed: heard clearly while all else sinks. */
export interface Close {
  beds: Bed[];
  emitters: Emitter[];
  steps: Steps | null;
}

export interface Scape {
  beds: Bed[];
  emitters: Emitter[];
  shots?: Due[];
  person: Close | null;
  /** How far under water the rest of the world is heard, 0 to 1. */
  under: number;
  /** How much falling snow takes off the top of everything, 0 to 1. */
  hush: number;
  /** What the world is turned up by, 1 for not at all: a height where everything is soft and seldom, or a battle. */
  lift: number;
}

export const SILENT: Scape = { beds: [], emitters: [], person: null, under: 0, hush: 0, lift: 1 };
