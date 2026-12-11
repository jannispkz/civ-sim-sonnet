/** Draws a surface away from the page, so that nothing stalls while it is made. */
import type { Body } from './bodies.ts';
import { drawSurface } from './surface.ts';

const scope = self as unknown as { onmessage: ((event: MessageEvent<Body>) => void) | null; postMessage(message: unknown, transfer: ArrayBuffer[]): void };

scope.onmessage = (event) => {
  const surface = drawSurface(event.data);
  scope.postMessage(surface, [surface.pixels.buffer as ArrayBuffer]);
};
