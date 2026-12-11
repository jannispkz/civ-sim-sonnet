/** Finding the way: searching for places and years, skipping to what is worth seeing, and following up the news. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';

const page = openPage(1280, 800);
const { render } = await import('preact');
const { App } = await import('../src/app/App.tsx');
const { Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { parseYear, search } = await import('../src/app/search.ts');
const { connect } = await import('../src/history/client.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { formatYear } = await import('../src/shared/time.ts');
const { secondsAt, yearAtSeconds } = await import('../src/app/timeline.ts');
const { cellLat, cellLon } = await import('../src/shared/grid.ts');

const earth = readEarth();
const history = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const shell = new Shell(earth, memoryVault(), { createHistoryClient: history, createRegister });
const root = document.createElement('div');
const errors: unknown[] = [];
const report = console.error;

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const button = (name: string) => {
  const buttons = all('button');
  const match = buttons.find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name);
  if (!match) throw new Error(`No button called ${name}`);
  return match;
};
const click = async (name: string) => {
  button(name).click();
  await page.frames(3);
};
const key = async (k: string, on: EventTarget = window) => {
  on.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  await page.frames(3);
};
const until = async (what: () => unknown, ms = 30_000) => {
  const start = Date.now();
  while (!what()) {
    if (Date.now() - start > ms) throw new Error('Waited too long');
    await page.frames(2);
  }
};
const session = () => shell.session!;
/** Runs the history on in steps, as watching would, so that the timeline fills. */
const runTo = async (year: number) => {
  for (let at = session().status.year; at < year; at = session().status.year) {
    await session().history.advanceTo(Math.min(year, yearAtSeconds(secondsAt(at) + 40)));
    await page.frames(1);
  }
  await page.frames(3);
};
/** Types into the search box. */
const type = async (text: string) => {
  const input = find('.find input') as HTMLInputElement;
  input.value = text;
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  await page.frames(3);
};

beforeAll(async () => {
  console.error = (...args: unknown[]) => errors.push(args);
  document.body.append(root);
  render(<App shell={shell} />, root);
  await shell.begin('test', 'real');
  await runTo(-3000);
}, 120_000);

afterAll(async () => {
  shell.session?.close();
  render(null, root);
  console.error = report;
  await page.close();
});

describe('reading a year', () => {
  test('takes years as people write them', () => {
    expect(parseYear('1500')).toBe(1500);
    expect(parseYear(' 1500 CE ')).toBe(1500);
    expect(parseYear('AD 79')).toBe(79);
    expect(parseYear('500 BCE')).toBe(-499);
    expect(parseYear('500bc')).toBe(-499);
    expect(parseYear('-500')).toBe(-499);
    expect(parseYear('10,000 BCE')).toBe(-9999);
    expect(parseYear('the year 800')).toBe(800);
    expect(formatYear(parseYear('3,000 BC')!)).toBe('3,000 BCE');
  });

  test('and nothing else', () => {
    for (const words of ['', 'Nile', '0', '-5 CE', 'AD 5 BC', '20,000 BCE', '99999', '15th century']) expect(parseYear(words)).toBeNull();
  });
});

describe('search and jump', () => {
  test('finds towns, states, real places and years', () => {
    const world = session().live;
    const state = [...world.polities].sort((a, b) => b.population - a.population)[0];
    const town = [...world.cities].filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    expect(search(world, earth, state.name)[0]).toMatchObject({ kind: 'state', id: state.id });
    expect(search(world, earth, town.name.toUpperCase()).some((h) => h.kind === 'town' && h.id === town.id)).toBe(true);
    expect(search(world, earth, 'the nile')[0]).toMatchObject({ kind: 'region', name: 'Nile', detail: 'River' });
    expect(search(world, earth, 'hokkaido')[0]).toMatchObject({ kind: 'region', detail: 'Island' });
    expect(search(world, earth, '1500')[0]).toMatchObject({ kind: 'year', year: 1500 });
    expect(search(world, earth, 'qqqqzzz')).toEqual([]);
  });

  test('opens with the slash key, and flies to what is chosen', async () => {
    await key('/');
    expect(find('.find')).not.toBeNull();
    const town = [...session().live.cities].filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    await type(town.name);
    expect(all('.find li').length).toBeGreaterThan(0);
    await key('Enter', find('.find input')!);
    expect(find('.find')).toBeNull();
    expect(session().selection?.cell).toBe(town.cell);
    await until(() => Math.abs(shell.camera.lat - cellLat(town.cell)) < 5 && Math.abs(shell.camera.lon - cellLon(town.cell)) < 5);

    await click('Find a place or a year');
    await type('Nile');
    find('.find li button')!.click();
    await page.frames(3);
    expect(session().selection).toBeNull();
    await until(() => Math.abs(shell.camera.lon - 31) < 8);

    await key('/');
    await key('Escape', find('.find input')!);
    expect(find('.find')).toBeNull();
  }, 60_000);

  test('looks back to a year gone by', async () => {
    const present = session().status.year;
    await key('/');
    await type('5000 BCE');
    await key('Enter', find('.find input')!);
    expect(session().replay?.year).toBe(-4999);
    expect(find('.date-number')?.textContent).toBe('5,000');
    expect(session().status.year).toBe(present);
    await click('Return to the present');
  });

  test('runs on to a year to come, and can be stopped on the way', async () => {
    const from = session().status.year;
    await key('/');
    await type(formatYear(from + 100));
    await key('Enter', find('.find input')!);
    expect(find('.leap')?.textContent).toContain('Running to');
    await until(() => session().race === null);
    expect(session().status.year).toBeGreaterThanOrEqual(from + 99);
    expect(session().status.year).toBeLessThan(from + 110);
    expect(find('.leap')).toBeNull();
    expect(session().status.pace).toBe('paused');

    session().goToYear(2000);
    await page.frames(3);
    await click('Stop');
    const stopped = session().status.year;
    // Nothing more is run once it has been stopped.
    await Bun.sleep(300);
    await page.frames(5);
    expect(session().status.year).toBeLessThan(2000);
    const after = (await session().history.fingerprint()).year;
    await Bun.sleep(300);
    expect((await session().history.fingerprint()).year).toBe(after);
    expect(after).toBeGreaterThanOrEqual(stopped);
    expect(errors).toEqual([]);
  }, 90_000);
});

describe('news that can be followed up', () => {
  const town = () => [...session().live.cities].filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
  const offered = () => all('.story .actions button').map((b) => b.textContent);
  const comeUp = async () => {
    shell.camera.flyTo(shell.camera.lon, shell.camera.lat, 40, 0);
    await until(() => !session().near.close);
    await page.frames(3);
  };

  test('opens from the chronicle with what can still be done, and rewinds to just before', async () => {
    session().setPace('paused');
    const old = session().events(3).find((e) => e.cell >= 0 && e.kind === 'state')!;
    await key('c');
    await click('Turning points');
    all('.chronicle .event')
      .find((row) => row.textContent?.includes(old.text))!
      .click();
    await page.frames(3);
    await key('c');
    expect(find('.story-text')?.textContent).toBe(old.text);
    expect(find('.story h2')?.textContent).toBe(formatYear(old.year));
    // It is long over: it cannot be watched, only gone back to.
    expect(offered()).not.toContain('Watch it there');
    expect(offered()).toContain('Rewind to just before');

    await click('Rewind to just before');
    expect(session().replay!.year).toBeLessThan(old.year);
    expect(session().replay!.year).toBeGreaterThanOrEqual(old.year - 5);
    expect(offered()).toEqual(['Return to the present']);
    await click('Return to the present');
    expect(session().replay).toBeNull();
    expect(find('.story')).not.toBeNull();
    await key('Escape');
    expect(find('.story')).toBeNull();
  }, 60_000);

  test('watches what is going on, with time standing still', async () => {
    const city = town();
    const news = { id: -1, year: session().status.year, kind: 'famine' as const, text: `The harvest fails at ${city.name}.`, cell: city.cell, importance: 2 as const };
    session().visit(news);
    await page.frames(3);
    expect(find('.story-where')?.textContent).toContain(`At ${city.name}`);
    expect(offered()).toContain('Watch it there');
    expect(offered()).toContain('Follow someone there');
    await click('Watch it there');
    expect(find('.story')).toBeNull();
    await until(() => session().near.close && !session().near.busy);
    expect(session().near.following).toBeNull();
    await comeUp();

    session().visit(news);
    await page.frames(3);
    await click('Follow someone there');
    await until(() => session().near.following);
    await key('Escape');
    await comeUp();
  }, 90_000);

  test('says so when a thing touched the whole world', async () => {
    session().visit({ id: -2, year: session().status.year, kind: 'disaster', text: 'Ash veils the sun.', cell: -1, importance: 3 });
    await page.frames(3);
    expect(find('.story-where')?.textContent).toBe('It touched the whole world.');
    expect(offered()).not.toContain('Watch it there');
    expect(offered()).not.toContain('Follow someone there');
    session().closeStory();
    expect(errors).toEqual([]);
  });
});
