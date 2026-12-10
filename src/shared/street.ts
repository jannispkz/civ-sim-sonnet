/**
 * The contract between the map app and the street level (src/street), where individual people live.
 */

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
