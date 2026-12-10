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
  person: Close | null;
  /** How far under water the rest of the world is heard, 0 to 1. */
  under: number;
  /** How much falling snow takes off the top of everything, 0 to 1. */
  hush: number;
}

export const SILENT: Scape = { beds: [], emitters: [], person: null, under: 0, hush: 0 };
