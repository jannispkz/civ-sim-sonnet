import { useEffect, useState } from 'preact/hooks';
import type { Game } from './game.ts';

/** Run once when a component appears, and clean up when it goes. */
export function useMountEffect(effect: () => void | (() => void)): void {
  useEffect(effect, []);
}

/** Redraw the component whenever the game reports a change (a few times a second). */
export function useGame(game: Game): void {
  const [, setVersion] = useState(0);
  useMountEffect(() => game.subscribe(() => setVersion((v) => (v + 1) % 1000000)));
}
