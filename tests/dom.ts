/**
 * A stand-in browser page for tests: a DOM without layout, canvases that really draw, and a
 * frame clock the test turns by hand.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { createCanvas, Path2D, type Canvas } from '@napi-rs/canvas';

export const SCREEN = { width: 1440, height: 860 };

/**
 * The picture behind each canvas element, for every page of the process: the app keeps painted
 * pictures for as long as it is loaded, which here is across test files, so a later page draws
 * canvases made on an earlier one. Handed one it does not know, `@napi-rs/canvas` takes the
 * element for one of its own and replaces its prototype, which breaks it for good.
 */
const backing = new WeakMap<object, { canvas: Canvas; context: unknown }>();

export function openPage(width = SCREEN.width, height = SCREEN.height) {
  GlobalRegistrator.register({ width, height, url: 'http://localhost/' });

  const surfaceOf = (element: HTMLCanvasElement) => {
    let entry = backing.get(element);
    const w = element.width || 1;
    const h = element.height || 1;
    if (!entry || entry.canvas.width !== w || entry.canvas.height !== h) {
      const canvas = createCanvas(w, h);
      const context = canvas.getContext('2d');
      const draw = context.drawImage.bind(context) as (...args: unknown[]) => void;
      context.drawImage = ((image: object, ...rest: unknown[]) => draw(backing.get(image)?.canvas ?? image, ...rest)) as typeof context.drawImage;
      entry = { canvas, context };
      backing.set(element, entry);
    }
    return entry;
  };
  const proto = window.HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
  proto.getContext = function (this: HTMLCanvasElement) {
    return surfaceOf(this).context;
  };
  proto.setPointerCapture = () => {};
  Object.assign(globalThis, { Path2D });
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    const box = this.classList.contains('map') ? { width, height } : { width: 216, height: 144 };
    return { x: 0, y: 0, left: 0, top: 0, right: box.width, bottom: box.height, ...box, toJSON: () => box } as DOMRect;
  };

  const frames = new Map<number, FrameRequestCallback>();
  let handle = 0;
  let now = performance.now();
  window.requestAnimationFrame = globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => (frames.set(++handle, callback), handle);
  window.cancelAnimationFrame = globalThis.cancelAnimationFrame = (id: number) => void frames.delete(id);

  return {
    /** Run animation frames, a sixtieth of a second apart, and let the interface redraw. */
    async frames(count: number): Promise<void> {
      for (let i = 0; i < count; i++) {
        now += 1000 / 60;
        const due = [...frames.values()];
        frames.clear();
        for (const callback of due) callback(now);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
    picture(element: HTMLCanvasElement): Buffer {
      return surfaceOf(element).canvas.toBuffer('image/png');
    },
    /**
     * Lets the effects Preact has put off until after a paint run before the page goes. Their
     * queue belongs to the process, not the page: closing the page drops the timer that was to
     * empty it, and then no effect of any later page ever runs.
     */
    async close(): Promise<void> {
      // In rounds: the timer that is due sets another, and what runs may mount something more.
      for (let round = 0; round < 3; round++) await new Promise((resolve) => setTimeout(resolve, 50));
      await GlobalRegistrator.unregister();
    },
  };
}
