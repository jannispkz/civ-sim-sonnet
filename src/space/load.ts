/** The surfaces, each drawn once and kept. */
import type { Body } from './bodies.ts';
import { drawSurface, type Surface } from './surface.ts';

const kept = new Map<Body, Promise<Surface>>();

export function surfaceOf(body: Body): Promise<Surface> {
  let surface = kept.get(body);
  if (!surface) {
    surface = new Promise<Surface>((resolve) => {
      if (typeof Worker === 'undefined') return resolve(drawSurface(body));
      const worker = new Worker(new URL('./surface.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<Surface>) => {
        worker.terminate();
        resolve(event.data);
      };
      // A worker that cannot start is no reason to show nothing.
      worker.onerror = () => {
        worker.terminate();
        resolve(drawSurface(body));
      };
      worker.postMessage(body);
    });
    kept.set(body, surface);
  }
  return surface;
}
