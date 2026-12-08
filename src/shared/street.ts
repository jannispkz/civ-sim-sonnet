/**
 * The contract between the map app and the street level (src/street), where individual people live.
 */
import type { Earth } from './earth.ts';
import type { HistoryClient } from './world.ts';

/** A person someone has followed. They stay the same person from then on. */
export interface FollowedPerson {
  id: string;
  name: string;
  /** Where they live now, or died. */
  cell: number;
  born: number;
  /** -1 while alive. */
  died: number;
  /** One line for a list, such as "potter, 31, in Ubari". */
  note: string;
}

/** Permanent individuals of one world. Implemented by `createRegister` in src/street. */
export interface Register {
  readonly seed: string;
  followed(): FollowedPerson[];
  subscribe(listener: () => void): () => void;
  forget(id: string): void;
  /** For saving with the world; pass back to `createRegister`. */
  serialize(): string;
}

export type CreateRegister = (seed: string, saved?: string) => Register;

/** Props of the `StreetScreen` component exported by src/street. It fills its parent. */
export interface StreetScreenProps {
  earth: Earth;
  /** The history is paused while this screen is open; the screen may advance it to skip years. */
  history: HistoryClient;
  register: Register;
  cell: number;
  /** Reopen on a followed person. */
  follow?: string;
  /** Pick someone worth watching as soon as the street opens, and follow them. */
  followSomeone?: boolean;
  /** The followed person moved, or the view moved to another cell. */
  onMove?: (cell: number) => void;
  onExit: () => void;
}
