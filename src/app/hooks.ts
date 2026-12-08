import { useEffect, useState } from 'preact/hooks';

/** Run once when a component appears, and clean up when it goes. The only place effects are used. */
export function useMountEffect(effect: () => void | (() => void)): void {
  useEffect(effect, []);
}

/** Redraw the component whenever a store reports a change. */
export function useStore(store: { subscribe(listener: () => void): () => void }): void {
  const [, setVersion] = useState(0);
  useMountEffect(() => {
    const redraw = () => setVersion((v) => (v + 1) % 1000000);
    const off = store.subscribe(redraw);
    // Effects run a moment after the first drawing. Whatever changed in between is caught up here.
    redraw();
    return off;
  });
}
