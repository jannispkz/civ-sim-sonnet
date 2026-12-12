/** Links that carry a world to someone else: its seed and its kind of history, which give it again from the start. */
import type { Mode } from '../shared/world.ts';

/** The longest seed the start screen takes. */
export const SEED_LENGTH = 40;

export interface Shared {
  seed: string;
  mode: Mode;
}

/** The address that offers a world on the start screen. It begins nothing by itself. */
export function linkTo({ seed, mode }: Shared, at: { origin: string; pathname: string } = location): string {
  return `${at.origin}${at.pathname}?${new URLSearchParams({ world: seed, mode })}`;
}

/** The world an address offers, if it does. */
export function sharedIn(search: string): Shared | null {
  const query = new URLSearchParams(search);
  const seed = query.get('world')?.trim().slice(0, SEED_LENGTH);
  return seed ? { seed, mode: query.get('mode') === 'real' ? 'real' : 'wild' } : null;
}

/** Puts a text on the clipboard. Says whether it could: a page not served safely may not. */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
