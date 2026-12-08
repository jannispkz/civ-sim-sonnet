import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';

const page = openPage();
const { render } = await import('preact');
const { App } = await import('../src/ui/App.tsx');
const { Game, SPEEDS } = await import('../src/ui/game.ts');
const { Sim } = await import('../src/sim/sim.ts');

const game = new Game(Sim.create({ seed: 'test', population: 220, pace: 1 }));
const root = document.createElement('div');
const errors: unknown[] = [];
const report = console.error;

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const button = (name: string) => {
  const all = [...root.querySelectorAll('button')];
  const match = all.find((b) => b.textContent === name) ?? all.find((b) => b.textContent?.includes(name) || b.getAttribute('aria-label') === name);
  if (!match) throw new Error(`No button called ${name}`);
  return match;
};
const click = async (name: string) => {
  button(name).click();
  await page.frames(20);
};
const key = async (k: string) => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: k }));
  window.dispatchEvent(new window.KeyboardEvent('keyup', { key: k }));
  await page.frames(5);
};

beforeAll(async () => {
  console.error = (...args: unknown[]) => errors.push(args);
  document.body.append(root);
  render(<App game={game} fresh />, root);
  await page.frames(5);
});

afterAll(async () => {
  render(null, root);
  console.error = report;
  await page.close();
});

describe('the interface', () => {
  test('greets a newcomer and lets them follow someone', async () => {
    expect(find('.welcome')?.textContent).toContain('people are waking up');
    await click('Follow someone');
    expect(find('.welcome')).toBeNull();
    expect(game.following).toBe(true);
    const person = game.sim.people.get(game.selected)!;
    expect(find('.inspector h2')?.textContent).toBe(person.name);
    for (const part of ['Body and mind', 'Family']) expect(find('.inspector')?.textContent).toContain(part);
  });

  test('keeps the camera on them while time runs', async () => {
    game.setSpeed(3);
    const before = game.sim.now;
    await page.frames(600);
    expect(game.sim.now - before).toBeGreaterThan(150);
    const person = game.sim.people.get(game.selected)!;
    const camera = game.renderer.camera;
    expect(Math.abs(camera.x - person.x)).toBeLessThan(2);
    expect(Math.abs(camera.y - person.y)).toBeLessThan(2.5);
    expect(find('.timeline li')).not.toBeNull();
  }, 60_000);

  test('pauses, changes speed and lets go from the keyboard', async () => {
    await key(' ');
    expect(game.speed).toBe(0);
    await key(' ');
    expect(game.speed).toBe(3);
    await key('2');
    expect(game.speed).toBe(2);
    await key('f');
    expect(game.following).toBe(false);
    await key('Escape');
    expect(find('.inspector')).toBeNull();
  });

  test('shows the chronicle, the peoples, what is known and the figures', async () => {
    for (const tab of ['Chronicle', 'Peoples', 'Knowledge', 'World']) {
      await click(tab);
      expect(find('.side h2')).not.toBeNull();
      expect(find('.side-body')!.textContent!.length).toBeGreaterThan(40);
    }
  });

  test('opens a settlement and fast forwards through years', async () => {
    await click('Peoples');
    find('.side .list-row')!.click();
    await page.frames(10);
    expect(find('.inspector')?.textContent).toContain('Who lives here');
    game.setSpeed(SPEEDS.length - 2);
    const year = game.sim.year;
    await page.frames(240);
    expect(game.sim.year).toBeGreaterThan(year + 1);
    expect(game.sim.mode).toBe('macro');
    await click('Meet someone');
    expect(game.sim.mode).toBe('micro');
    expect(find('.inspector h2')?.textContent).toBe(game.sim.people.get(game.selected)!.name);
  }, 120_000);

  test('finds people by name', async () => {
    const someone = [...game.sim.people.values()][3];
    const input = find('.search input') as HTMLInputElement;
    input.value = someone.name.slice(0, 4);
    input.dispatchEvent(new window.Event('input', { bubbles: true }) as unknown as Event);
    await page.frames(5);
    expect(find('.search ul')!.textContent).toContain(someone.name.slice(0, 4));
  });

  test('makes a new world', async () => {
    await click('New world');
    expect(find('.dialog')).not.toBeNull();
    const before = game.sim;
    await click('Begin');
    await new Promise((resolve) => setTimeout(resolve, 80));
    await page.frames(20);
    expect(game.sim).not.toBe(before);
    expect(find('.dialog')).toBeNull();
    await click('How this works');
    expect(find('.dialog')?.textContent).toContain('Nobody is steering them');
    find('.dialog button[aria-label="Close"]')!.click();
    await page.frames(20);
    expect(find('.dialog')).toBeNull();
  }, 30_000);

  test('raises no errors along the way', () => {
    expect(errors).toEqual([]);
  });
});
