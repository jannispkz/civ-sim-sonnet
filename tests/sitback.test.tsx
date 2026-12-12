/**
 * Sitting back, through the interface: how it is offered, what the app does with the camera, and
 * that the first touch gives everything back. In a page without WebGL, on a clock turned by hand.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import type { Lead } from '../src/app/director.ts';
import type { ChronicleEvent, HistoryClient, Pace, Watching } from '../src/shared/world.ts';

const page = openPage(1280, 720);
const { render } = await import('preact');
const { App } = await import('../src/app/App.tsx');
const { Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { connect } = await import('../src/history/client.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { cellLat, cellLon } = await import('../src/shared/grid.ts');

const history = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const shell = new Shell(readEarth(), memoryVault(), { createHistoryClient: history, createRegister });
const root = document.createElement('div');
const errors: unknown[] = [];
const report = console.error;
const realNow = performance.now.bind(performance);
let clock = realNow();

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const text = (selector: string) => find(selector)?.textContent ?? '';
const press = async (name: string, within = '.app') => {
  const match = [...root.querySelectorAll<HTMLElement>(`${within} button`)].find((b) => b.textContent?.trim() === name);
  if (!match) throw new Error(`No button called ${name} in ${within}`);
  match.click();
  await page.frames(3);
};
const key = async (k: string, on: EventTarget = window) => {
  on.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  await page.frames(3);
};
const session = () => shell.session!;
const sitback = () => session().sitback;

/** Lets so many seconds of the page's clock go by, or fewer if something comes about. */
const pass = async (seconds: number, until: () => unknown = () => false): Promise<void> => {
  for (let t = 0; t < seconds && !until(); t += 0.1) {
    clock += 100;
    await page.frames(6);
  }
};

/** News as the history would send it, of a place where people live. */
let sent = 0;
const tell = (more: Partial<ChronicleEvent>): ChronicleEvent => {
  const event = { id: 900_000 + sent++, year: session().status.year, kind: 'city', importance: 3, cell: town().cell, text: 'Something has happened.', ...more } as ChronicleEvent;
  (session().history.events as ChronicleEvent[]).push(event);
  return event;
};
const town = () => session().live.cities.find((c) => !c.ruined && session().live.cells.population[c.cell] >= 1)!;

/** What the page has asked of the history's clock. */
const asked: [Pace, Watching | undefined][] = [];

beforeAll(async () => {
  console.error = (...args: unknown[]) => errors.push(args);
  performance.now = () => clock;
  localStorage.setItem('hearth2.toured', '1');
  document.body.append(root);
  render(<App shell={shell} />, root);
  // The page looks for saved worlds first, and takes as long as a busy computer needs.
  const opened = Date.now();
  while (!find('#seed') && Date.now() - opened < 10_000) await page.frames(2);
  const seed = find('#seed') as HTMLInputElement;
  seed.value = 'sit';
  seed.dispatchEvent(new window.Event('input', { bubbles: true }));
  root.querySelectorAll<HTMLInputElement>('.modes input')[1].click();
  await page.frames(2);
  find('form.seed')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  const began = Date.now();
  while (!find('.choosing') && Date.now() - began < 30_000) await page.frames(2);
}, 60_000);

afterAll(async () => {
  shell.session?.close();
  render(null, root);
  console.error = report;
  performance.now = realNow;
  await page.close();
});

describe('sitting back', () => {
  afterEach(() => session().rooting.leave());

  test('is offered when a world begins, once it is settled whom to follow, and can be refused', async () => {
    expect(find('.sit-bar')).toBeNull();
    await press('Nobody', '.choosing');
    expect(text('.sit-bar')).toContain('Would you like to sit back?');
    expect(sitback().on).toBe(false);
    await press('Not now', '.sit-bar');
    expect(find('.sit-bar')).toBeNull();
    // It can still be had from the masthead.
    expect(text('.sit-toggle')).toBe('Sit back');
  });

  test('starts from a button or a key, and sets history going', async () => {
    // Far enough for towns and states, which the rest of these tests visit.
    session().setPace('paused');
    await session().history.advanceTo(-2400);
    await page.frames(3);
    expect(town()).toBeDefined();
    const client = session().history as { -readonly [K in keyof HistoryClient]: HistoryClient[K] };
    const set = client.setPace.bind(client);
    // From here the history stands still, so that nothing happens but what the test tells of.
    client.setPace = (pace, how) => {
      asked.push([pace, how]);
      set('paused');
    };
    await key('b');
    expect(sitback().on).toBe(true);
    expect(asked.at(-1)?.[0]).toBe('watch');
    expect(text('.sit-bar.on')).toContain('Sit back. The story comes to you.');
    expect(text('.sit-toggle')).toBe('Take over');
    await key('b');
    expect(sitback().on).toBe(false);
    expect(text('.sit-bar')).toContain('The map is yours.');
    await press('Sit back again', '.sit-bar');
    expect(sitback().on).toBe(true);
  }, 120_000);

  test('puts what happens to whoever is followed before the rest, and keeps them in view', async () => {
    const own = session().live.polities[0];
    expect(session().rooting.follow({ kind: 'state', id: own.id })).toBe(true);
    const heard: Lead[] = [];
    const { director } = sitback();
    const hear = director.hear.bind(director);
    director.hear = (leads, at) => heard.push(...leads);
    tell({ kind: 'state', importance: 1, cell: own.capital, text: `${own.name} has a new law.` });
    tell({ kind: 'disaster', importance: 1, cell: -1, text: 'A mountain smokes.' });
    await pass(6, () => heard.some((l) => l.text.includes('mountain smokes')));
    director.hear = hear;
    const theirs = (part: string) => heard.find((l) => l.text.includes(part))?.threads.some((t) => director.followed.has(t));
    expect([theirs('has a new law'), theirs('mountain smokes')]).toEqual([true, false]);
    expect(find('.strip')).not.toBeNull();
    // Nobody is asked to guess while the app shows the story.
    expect(find('.guess')).toBeNull();
  }, 30_000);

  test('flies to what happens, on the layer that explains it, and says what it is', async () => {
    const { camera } = shell;
    expect(sitback().ownLayer).toBe('natural');
    const state = session().live.polities[0];
    const event = tell({ kind: 'state', cell: state.capital, text: `${state.name} is founded again.` });
    await pass(6, () => sitback().caption?.text === event.text);
    expect(text('.sit-bar.on')).toContain(event.text);
    expect(session().layer).toBe('political');
    await pass(2);
    // The state is in the middle of what is in view, or near it.
    expect(Math.abs(camera.lon - cellLon(event.cell))).toBeLessThan(25);
    expect(Math.abs(camera.lat - cellLat(event.cell))).toBeLessThan(25);
    expect(asked.some(([, how]) => (how?.linger ?? 0) > 4)).toBe(true);
    // What is kept, if the world is saved now, is the user's own layer.
    expect(sitback().ownLayer).toBe('natural');
  }, 60_000);

  for (const [what, touch] of [
    ['a key', () => key('ArrowLeft')],
    ['a press on the map', () => Promise.resolve(void find('.map')!.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true, clientX: 600, clientY: 300 })))],
    ['the wheel', () => Promise.resolve(void find('.map')!.dispatchEvent(Object.assign(new window.WheelEvent('wheel', { bubbles: true, deltaY: 1 }), { clientX: 600, clientY: 300 })))],
    ['a button elsewhere', () => Promise.resolve(void find('.pace button')!.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true })))],
  ] as const) {
    test(`gives everything back at once to ${what}`, async () => {
      if (!sitback().on) sitback().start();
      const { camera } = shell;
      // As a scene of a cold war would leave the map.
      session().setLayer('political');
      session().setCamps(true);
      camera.flyTo(camera.lon + 40, camera.lat, camera.scale, 4);
      await page.frames(2);
      expect(camera.flying).toBe(true);
      await touch();
      expect(sitback().on).toBe(false);
      expect(camera.flying).toBe(false);
      expect(session().layer).toBe('natural');
      expect(session().camps).toBe(false);
      await page.frames(3);
      expect(text('.sit-bar')).toContain('The map is yours.');
      find('.map')!.dispatchEvent(new window.PointerEvent('pointerup', { bubbles: true, clientX: 600, clientY: 300 }));
    });
  }

  test('is not stopped by its own buttons, nor by Shift alone', async () => {
    sitback().start();
    await page.frames(2);
    await key('Shift');
    find('.sit-told')!.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true }));
    expect(sitback().on).toBe(true);
    await key('Enter', find('.sit-bar button')!);
    expect(sitback().on).toBe(true);
    await press('Take over', '.sit-bar');
    expect(sitback().on).toBe(false);
  });

  test('goes down among the houses for an ordinary day, and comes up again with nobody followed', async () => {
    sitback().start();
    const { near } = session();
    await pass(90, () => near.close);
    expect(near.close).toBe(true);
    expect(text('.sit-bar.on')).toMatch(/ordinary day|feast day/);
    await pass(60, () => !near.close);
    expect(near.close).toBe(false);
    expect(near.following).toBeNull();
    // The years that were not seen meanwhile are made up for.
    await pass(6, () => asked.some(([, how]) => (how?.away ?? 0) > 5));
    expect(asked.some(([, how]) => (how?.away ?? 0) > 5)).toBe(true);
    sitback().stop();
  }, 120_000);

  test('cuts instead of flying for those who want less motion', async () => {
    const media = globalThis.matchMedia;
    globalThis.matchMedia = ((query: string) => ({ matches: query.includes('reduce') })) as typeof matchMedia;
    try {
      sitback().start();
      const event = tell({ kind: 'invention', cell: town().cell, text: 'A thing is made for the first time.' });
      await pass(8, () => sitback().caption?.text === event.text);
      expect(sitback().caption?.text).toBe(event.text);
      expect(shell.camera.flying).toBe(false);
      expect(Math.abs(shell.camera.lon - cellLon(event.cell))).toBeLessThan(1);
    } finally {
      globalThis.matchMedia = media;
    }
    sitback().stop();
    // The user's own flights are flights again.
    shell.camera.flyTo(0, 20, 20, 1);
    expect(shell.camera.flying).toBe(true);
  }, 30_000);

  test('broke nothing on the way', () => {
    expect(errors).toEqual([]);
  });
});
