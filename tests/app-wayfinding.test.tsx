/** Finding the way: searching for places and years, skipping to what is worth seeing, and following up the news. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import type { ChronicleEvent, EventKind } from '../src/shared/world.ts';

const page = openPage(1280, 800);
const { render } = await import('preact');
const { App } = await import('../src/app/App.tsx');
const { Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { parseYear, search } = await import('../src/app/search.ts');
const { connect } = await import('../src/history/client.ts');
const { momentAmong, seenKinds } = await import('../src/shared/moments.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { formatYear } = await import('../src/shared/time.ts');
const { secondsAt, yearAtSeconds } = await import('../src/app/timeline.ts');
const { cellLat, cellLon, distanceKm } = await import('../src/shared/grid.ts');
const { Twins, contrast } = await import('../src/app/otherwise.ts');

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
    expect(find('.leap button')?.textContent).toBe('Skip to the next big moment');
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
    // The list draws only the rows that show, newest first: scroll down to it as a reader would.
    const list = find('.chronicle-list')!;
    const row = () => all('.chronicle .event').find((r) => r.textContent?.includes(old.text));
    for (let top = 0; !row() && top < 62 * session().events(3).length; top += 400) {
      list.scrollTop = top;
      list.dispatchEvent(new window.Event('scroll'));
      await page.frames(2);
    }
    row()!.click();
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

describe('what would have happened otherwise', () => {
  /** The two greatest towns, far enough apart that a blow on one misses the other. */
  const towns = () => {
    const standing = [...session().live.cities].filter((c) => !c.ruined).sort((a, b) => b.population - a.population);
    return [standing[0], standing.find((c) => distanceKm(c.cell, standing[0].cell) > 3000)!];
  };
  const sizeIn = (cities: { id: number; population: number; ruined: boolean }[], id: number) => {
    const city = cities.find((c) => c.id === id);
    return city && !city.ruined ? city.population : 0;
  };
  let first: ReturnType<typeof towns>[number];
  let second: ReturnType<typeof towns>[number];

  test('is one button on the news of an act, and leaves the world watched as it was', async () => {
    [first, second] = towns();
    session().setPace('paused');
    expect((await session().history.act({ kind: 'meteor', cell: first.cell, size: 'city' })).ok).toBe(true);
    await until(() => button('What would have happened otherwise?'));
    const before = await session().history.fingerprint();
    await click('What would have happened otherwise?');
    expect(find('.otherwise .bar')).not.toBeNull();
    await until(() => find('.otherwise .verdict'), 120_000);

    expect(find('.otherwise .verdict')!.textContent).toContain(`Without it, ${first.name} would be home to`);
    expect(find('.sheet .sub')!.textContent).toContain(first.name);
    const row = all('.otherwise tbody tr').find((r) => r.querySelector('th')!.textContent === first.name)!;
    expect([...row.querySelectorAll('td')].map((d) => d.textContent)).toEqual(['In ruins', expect.stringContaining('people')]);
    expect(all('.otherwise-maps canvas').length).toBe(2);
    // An act leaves a world like ours steered, so none of the difference is put down to that.
    expect(find('.otherwise')!.textContent).not.toContain('steering');
    expect(await session().history.fingerprint()).toEqual(before);

    const compared = find('.sheet')!.textContent!.match(/Compared in ([^.]+)\./)![1];
    await click('Look 100 years further');
    await until(() => find('.otherwise .verdict') && !find('.otherwise .bar'), 120_000);
    expect(find('.sheet')!.textContent).not.toContain(`Compared in ${compared}.`);
    find('.otherwise .actions .quiet')!.click();
    await page.frames(3);
    expect(find('.otherwise')).toBeNull();
    // The map is left on the place.
    await until(() => Math.abs(shell.camera.lat - cellLat(first.cell)) < 8);
    expect(await session().history.fingerprint()).toEqual(before);
  }, 240_000);

  test('answers for meddling with states, and for the sea, which touches no one place', () => {
    const world = session().live;
    const state = [...world.polities].sort((a, b) => b.population - a.population)[0];
    const gone = { ...world, polities: world.polities.filter((p) => p.id !== state.id) };
    const record = { year: world.year, step: 0, event: 0, title: '', result: '' };
    const war = contrast({ ...record, act: { kind: 'war', cell: state.capital, other: state.capital } }, gone, world, session().keyframes.land, [state]);
    expect(war.said).toBe(`Without it, ${state.name} would still stand. As things are it is gone.`);
    expect(war.rows[0]).toMatchObject({ label: state.name, with: 'Gone' });
    const sea = contrast({ ...record, act: { kind: 'sea', metres: 20 } }, world, world, session().keyframes.land);
    expect(sea.cell).toBe(-1);
    expect(sea.rows.map((r) => r.label)).toEqual(['People in the world', 'States in the world']);
    expect(sea.said).toBe('The world holds about as many people either way.');
  });

  test('keeps everything else that was done, before and after', async () => {
    await runTo(session().status.year + 10);
    expect((await session().history.act({ kind: 'meteor', cell: second.cell, size: 'city' })).ok).toBe(true);
    await until(() => session().acts.length === 2);
    const [a, b] = session().acts;

    const earlier = new Twins(session(), a);
    await earlier.start();
    expect(earlier.failed).toBeNull();
    expect(earlier.dropped).toBe(0);
    expect(earlier.worlds!.with.year).toBe(earlier.worlds!.without.year);
    expect(earlier.result!.year).toBeGreaterThanOrEqual(a.year + 99);
    expect(sizeIn(earlier.worlds!.without.cities, first.id)).toBeGreaterThan(sizeIn(earlier.worlds!.with.cities, first.id));
    // The blow struck later falls in both: at most a village has come back where the town stood.
    for (const world of [earlier.worlds!.with, earlier.worlds!.without]) expect(sizeIn(world.cities, second.id)).toBeLessThan(second.population / 2);
    earlier.dispose();

    const later = new Twins(session(), b);
    await later.start();
    expect(later.failed).toBeNull();
    expect(sizeIn(later.worlds!.without.cities, second.id)).toBeGreaterThan(sizeIn(later.worlds!.with.cities, second.id));
    // The one struck first is struck either way.
    for (const world of [later.worlds!.with, later.worlds!.without]) expect(sizeIn(world.cities, first.id)).toBeLessThan(first.population / 2);
    later.dispose();

    // The list of what was done asks the same.
    await key('g');
    all('.powers-done button')
      .find((x) => x.textContent === 'What otherwise?')!
      .click();
    await page.frames(3);
    expect(session().sheet).toBe('otherwise');
    await key('Escape');
    expect(session().sheet).toBeNull();
    session().closeStory();
    expect(errors).toEqual([]);
  }, 240_000);
});

describe('skipping to the next big moment', () => {
  const event = (kind: EventKind, importance: 1 | 2 | 3, more: Partial<ChronicleEvent> = {}): ChronicleEvent => ({ id: 1, year: 0, kind, importance, text: kind, cell: 5, ...more });

  test('stops for turning points and for the first of the great things', () => {
    const seen = seenKinds([event('faith', 1), event('city', 3)]);
    // A temple raised in a small realm is not yet the first faith.
    expect(seen.has('faith')).toBe(false);
    expect(momentAmong([event('famine', 2), event('invention', 1), event('city', 2)], seen)).toBeNull();
    expect(momentAmong([event('war', 1)], seen)?.kind).toBe('war');
    expect(momentAmong([event('war', 2)], seen)).toBeNull();
    expect(momentAmong([event('invention', 3)], seen)?.kind).toBe('invention');
    expect(momentAmong([event('plague', 2), event('state', 3), event('disaster', 3, { fork: true, cell: -1 })], seen)?.kind).toBe('disaster');
    expect(momentAmong([event('act', 3, { act: true })], seen)).toBeNull();
  });

  test('runs a new world to its first fields, stops there and shows it', async () => {
    await shell.leave();
    await shell.begin('test', 'real');
    await page.frames(3);
    await click('Skip to the next big moment');
    expect(find('.leap')?.textContent).toContain('Looking for the next big moment');
    await until(() => session().race === null, 90_000);
    const found = session().story!.event;
    expect(found.importance).toBe(3);
    expect(found.kind).toBe('farming');
    // It stopped at the very step it happened.
    expect(session().status.year).toBeGreaterThanOrEqual(found.year);
    expect(session().status.year - found.year).toBeLessThanOrEqual(5);
    expect(session().status.pace).toBe('paused');
    expect(find('.story .eyebrow')?.textContent).toBe('The next big moment: Farming');
    expect(find('.story-text')?.textContent).toBe(found.text);
    expect(session().herald).toBeNull();

    // And again, from the keyboard, which can also call it off.
    await key('n');
    expect(session().race?.moments).toBe(true);
    await key(' ');
    expect(session().race).toBeNull();
    expect(session().status.pace).toBe('paused');
    await Bun.sleep(300);
    await page.frames(3);
    expect(session().story).toBeNull();
    expect(errors).toEqual([]);
  }, 180_000);
});
