/**
 * The way to the Moon and Mars and back through the interface, in a page without WebGL: the globes
 * are absent there, but the names, the panels and the ground of a settlement are all drawn.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import type { ChronicleEvent, FutureInfo, SpaceInfo } from '../src/shared/world.ts';

const page = openPage(1280, 720);
const { render } = await import('preact');
const { App } = await import('../src/app/App.tsx');
const { Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { connect } = await import('../src/history/client.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');

const history = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const shell = new Shell(readEarth(), memoryVault(), { createHistoryClient: history, createRegister });
const root = document.createElement('div');
const errors: unknown[] = [];
const report = console.error;

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const text = (selector: string) => find(selector)?.textContent ?? '';
const press = async (name: string, within = '.app') => {
  const match = [...root.querySelectorAll<HTMLElement>(`${within} button`)].find((b) => b.textContent?.trim().startsWith(name) || b.getAttribute('aria-label') === name);
  if (!match) throw new Error(`No button called ${name} in ${within}`);
  match.click();
  await page.frames(4);
};
const key = async (k: string) => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: k }));
  await page.frames(4);
};
const session = () => shell.session!;

/** Puts people beyond the Earth in the world on screen, as a later history would. */
async function peopled(moon: number, mars: number, more: Partial<SpaceInfo> = {}): Promise<void> {
  const space: SpaceInfo = { ports: 2, colonies: true, fusion: 0, moon: { name: 'Tycho Station', landed: 2071, since: 2080, child: 2121 }, mars: { name: 'Ares', landed: 2120, since: 2140 }, ...more };
  session().shown.future = { moon, mars, seaRise: 0, space } as FutureInfo;
  session().world.emit();
  await page.frames(4);
}

beforeAll(async () => {
  console.error = (...args: unknown[]) => errors.push(args);
  document.body.append(root);
  render(<App shell={shell} />, root);
  await shell.begin('beyond', 'real');
  session().tour = null;
  session().ui.emit();
  await page.frames(6);
});

afterAll(async () => {
  shell.session?.close();
  render(null, root);
  console.error = report;
  await page.close();
});

describe('travelling to other worlds', () => {
  test('is offered from the globe', async () => {
    expect(find('.travel')).toBeNull();
    const camera = shell.camera;
    camera.flyTo(camera.lon, camera.lat, camera.globeScale, 0);
    await page.frames(4);
    expect(find('.travel')).not.toBeNull();
  });

  test('goes to the Moon, where nobody is yet', async () => {
    await press('Moon', '.travel');
    expect(session().away?.body).toBe('moon');
    expect(find('.space canvas')).not.toBeNull();
    expect(find('.layers')).toBeNull();
    expect(text('.away-panel h2')).toBe('The Moon');
    expect(text('.away-panel')).toContain('Nobody from Earth has set foot here');
    // The keys that belong to the map do nothing out here.
    const layer = session().layer;
    await key('3');
    expect(session().layer).toBe(layer);
    expect(session().away?.body).toBe('moon');
  });

  test('lists settlements once history is there, and goes down to one with time standing still', async () => {
    session().setPace('watch');
    await peopled(900, 0);
    expect(text('.settlements')).toContain('Tycho Station');
    expect(text('.away-panel')).toContain('First child born');
    await press('Tycho Station', '.settlements');
    expect(session().away?.settlement).toStartWith('moon:');
    expect(session().history.status.pace).toBe('paused');
    // Down through the flight, onto the ground.
    await page.frames(90);
    expect(session().spaceView?.onGround).toBe(true);
    expect(text('.away-panel')).toContain('Power');
    const before = { ...session().spaceView!.view };
    await press('Farms', '.away-panel');
    await page.frames(30);
    expect(session().spaceView!.view.x).not.toBeCloseTo(before.x);
    await key('ArrowLeft');
    await key('+');
  });

  test('comes back up and home by Escape, and history takes up its pace again', async () => {
    await key('Escape');
    expect(session().away).toEqual({ body: 'moon', settlement: null, focus: null });
    expect(session().history.status.pace).toBe('watch');
    await key('Escape');
    expect(session().away).toBeNull();
    expect(find('.space')).toBeNull();
    expect(find('.layers')).not.toBeNull();
    session().setPace('paused');
  });

  test('shows a first visit, an abandoned station and a great city without trouble', async () => {
    await press('Mars', '.travel');
    for (const [people, mars] of [
      [0, { name: '', landed: 2120 }],
      [0, { name: '', landed: 2120, since: 2140 }],
      [3_000_000, { name: 'Ares', landed: 2120, since: 2140, free: true }],
    ] as const) {
      await peopled(0, people, { mars });
      session().land(null);
      await page.frames(4);
      find('.settlements button')!.click();
      await page.frames(100);
      expect(session().spaceView?.onGround).toBe(true);
    }
    // Years turned back to before anyone came: there is nothing to stand on.
    await peopled(0, 0, { mars: undefined });
    await page.frames(10);
    expect(session().away?.settlement).toBeNull();
    session().travel(null);
    await page.frames(4);
  });

  test('is left for home by reaching for the powers', async () => {
    session().travel('moon');
    await page.frames(4);
    await key('g');
    expect(session().away).toBeNull();
    expect(session().powersOpen).toBe(true);
    await key('g');
  });

  test('is where news from there leads, and the map is where news from Earth leads back', async () => {
    const news: ChronicleEvent = { id: 999_999, year: 2121, kind: 'space', importance: 3, text: 'A child is born on the Moon.', cell: -1, body: 'moon' };
    session().visit(news);
    await page.frames(4);
    expect(session().away?.body).toBe('moon');
    expect(text('.story')).toContain('On the Moon.');
    expect(text('.story')).not.toContain('whole world');
    session().select(session().shown.cities[0]?.cell ?? 0);
    await page.frames(4);
    expect(session().away).toBeNull();
    expect(find('.layers')).not.toBeNull();
    expect(errors).toEqual([]);
  });
});
