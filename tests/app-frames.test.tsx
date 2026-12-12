/** The frame clock behind the map carries on when a picture fails to draw. */
import { expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import type { Shell } from '../src/app/session.ts';

test('one drawing error does not stop the frames, and is not told every frame', async () => {
  const page = openPage();
  const { render } = await import('preact');
  const { MapView } = await import('../src/app/MapView.tsx');
  const told: unknown[] = [];
  const report = console.error;
  console.error = (...args: unknown[]) => told.push(args[0]);
  const broken = new TypeError('no such picture');
  let drawn = 0;
  let ticks = 0;
  const near = {
    frame() {
      drawn++;
      throw broken;
    },
  };
  const shell = {
    camera: { resize() {}, update() {}, panBy() {} },
    session: { near, tick: () => ticks++ },
    sound: { frame() {} },
    attach() {},
  } as unknown as Shell;
  const root = document.createElement('div');
  document.body.append(root);
  try {
    render(<MapView shell={shell} />, root);
    // The loop is set going a moment after the first drawing.
    await new Promise((done) => setTimeout(done, 60));
    await page.frames(30);
    expect(drawn).toBe(30);
    expect(ticks).toBe(30);
    expect(told).toEqual([broken]);
  } finally {
    render(null, root);
    console.error = report;
    await page.close();
  }
});

test('a fire is drawn wherever it stands, also left of the middle of a town', async () => {
  const page = openPage();
  try {
    const { flame } = await import('../src/street/blaze.ts');
    const drawn: unknown[] = [];
    const brush = { drawImage: (image: unknown) => drawn.push(image) } as unknown as Parameters<typeof flame>[0];
    for (const seed of [-16, -5, 0, 5]) for (const time of [0, 0.3, 4]) flame(brush, seed, 0, 6, time, seed);
    expect(drawn.length).toBe(12);
    expect(drawn.every(Boolean)).toBe(true);
  } finally {
    await page.close();
  }
});
