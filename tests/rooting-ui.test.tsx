/** Following a people, a state or a town on the page: the choice a new world begins with, the strip, the story sheet, looking back, branching and saving. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import { pointAt, type RootingData } from '../src/app/tale.ts';

const page = openPage(1280, 800);
const { render } = await import('preact');
const { App } = await import('../src/app/App.tsx');
const { Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { concernOf, follow, onShow } = await import('../src/app/follow.ts');
const { connect } = await import('../src/history/client.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { count } = await import('../src/app/format.ts');
const { secondsAt, yearAtSeconds } = await import('../src/app/timeline.ts');

const earth = readEarth();
const history = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const vault = memoryVault();
const shell = new Shell(earth, vault, { createHistoryClient: history, createRegister });
const root = document.createElement('div');
const errors: unknown[] = [];
const report = console.error;

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const click = async (name: string, within = '') => {
  const match = all(`${within} button`).find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name);
  if (!match) throw new Error(`No button called ${name}`);
  match.click();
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
/** Runs the history on in steps, as watching would. */
const runTo = async (year: number) => {
  for (let at = session().status.year; at < year; at = session().status.year) {
    await session().history.advanceTo(Math.min(year, yearAtSeconds(secondsAt(at) + 20)));
    await page.frames(1);
  }
  await page.frames(3);
};
let first = '';
/** How the world stood in its first years with somebody followed. */
let hash = 0;

beforeAll(async () => {
  localStorage.setItem('hearth2.toured', '1');
  console.error = (...args: unknown[]) => errors.push(args);
  document.body.append(root);
  render(<App shell={shell} />, root);
  await shell.begin('rooting', 'real');
  session().setPace('paused');
  await page.frames(3);
}, 60_000);

afterAll(async () => {
  shell.session?.close();
  render(null, root);
  console.error = report;
  await page.close();
});

describe('the choice a new world begins with', () => {
  test('offers a few peoples far apart, each with a line about how they live', () => {
    const offers = all('.choosing li');
    expect(offers.length).toBeGreaterThanOrEqual(3);
    for (const offer of offers) expect(offer.querySelector('span')?.textContent).toMatch(/people .+\.$/);
    expect(new Set(offers.map((o) => o.textContent)).size).toBe(offers.length);
    expect(find('.strip')).toBeNull();
  });

  test('is let go of in one click, and does not come back', async () => {
    await click('Nobody');
    expect(find('.choosing')).toBeNull();
    expect(session().rooting.tale).toBeNull();
    await runTo(session().status.year + 60);
    expect(find('.choosing')).toBeNull();
    expect(find('.strip')).toBeNull();
  });
});

describe('the strip', () => {
  test('follows a people from its card, and says how many they are and their place', async () => {
    const culture = session().live.cultures[3];
    session().openCard('culture', culture.id);
    await page.frames(3);
    await click(`Follow ${culture.name}`);
    expect(session().rooting.follows({ kind: 'culture', id: culture.id })).toBe(true);
    expect(find('.strip')?.getAttribute('aria-label')).toBe(`Following the ${culture.name}`);
    const standing = session().rooting.standing!;
    expect(find('.strip-facts')?.textContent).toContain(count(standing.people));
    expect(find('.strip-facts')?.textContent).toContain(`of ${standing.of}`);
    first = culture.name;
  });

  test('keeps a course as years go by, and history runs as it would have', async () => {
    await runTo(-8000);
    expect(session().rooting.tale!.course.length).toBeGreaterThan(5);
    hash = (await session().history.fingerprint()).hash;
    const world = await history({ seed: 'rooting', mode: 'real' });
    await world.advanceTo(session().status.year);
    expect((await world.fingerprint()).hash).toBe(hash);
    world.dispose();
  }, 120_000);

  test('says how much the news concerns them', () => {
    const { standing } = session().rooting;
    expect(concernOf(session(), { text: `The ${first} sow the first fields.`, cell: -1 })).toBe(2);
    expect(concernOf(session(), { text: 'A flood.', cell: standing!.heart })).toBe(1);
    expect(concernOf(session(), { text: 'A flood.', cell: -1 })).toBe(0);
  });

  test('opens their story, with a chart to read by keyboard', async () => {
    await click('Their story', '.strip');
    expect(find('.sheet')?.textContent).toContain(`The story of the ${first}`);
    const slider = find('.tale-read')!;
    const before = slider.getAttribute('aria-valuetext');
    slider.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    await page.frames(3);
    expect(slider.getAttribute('aria-valuetext')).not.toBe(before);
    session().openSheet(null);
    await page.frames(2);
  });

  test('looking back shows them as they were then', async () => {
    const now = find('.strip-facts')!.textContent;
    session().scrub(-9500);
    await until(() => session().replay && session().shown.year < -9000);
    await page.frames(3);
    expect(find('.strip-facts')!.textContent).not.toBe(now);
    expect(find('.strip-news')).toBeNull();
    // As many as were counted when it was lived through: few people are not made into many by the way the past is kept.
    const then = onShow(session())!.standing!;
    const lived = pointAt(session().rooting.tale!, session().shown.year + 30)!;
    expect(then.people / lived[1]).toBeGreaterThan(0.85);
    expect(then.people / lived[1]).toBeLessThan(1.15);
    session().leaveReplay(true);
    await page.frames(3);
    expect(find('.strip-facts')!.textContent).toBe(now);
  });
});

describe('saving and branching', () => {
  test('a branch is cut back to the year it begins in, and the original keeps all of it', async () => {
    const original = session().id;
    const length = session().rooting.tale!.course.length;
    session().scrub(-9000);
    await until(() => session().replay && session().shown.year < -8500);
    await page.frames(3);
    await click('Branch from here');
    await until(() => session().id !== original, 60_000);
    const year = session().live.year;
    const { tale, standing } = session().rooting;
    expect(tale!.line[0].name).toBe(first);
    expect(tale!.course.every((p) => p[0] <= year)).toBe(true);
    expect(tale!.course.length).toBeGreaterThan(0);
    expect(standing!.year).toBe(year);
    expect(find('.strip')).not.toBeNull();
    // A branch is no new world: nobody is offered.
    expect(find('.choosing')).toBeNull();
    const branch = session().id;
    await shell.switchTo(original);
    await page.frames(3);
    expect(session().rooting.tale!.course.length).toBeGreaterThanOrEqual(length);
    expect(session().rooting.who?.name).toBe(first);
    await shell.remove(branch);
  }, 120_000);

  test('a world saved before anyone could be followed still opens', async () => {
    const id = session().id;
    await shell.leave();
    const saved = (await vault.load(id))!;
    delete (saved.data as { rooting?: RootingData }).rooting;
    await vault.save(saved);
    await shell.resume(id);
    await page.frames(3);
    expect(session().rooting.tale).toBeNull();
    expect(find('.strip')).toBeNull();
    expect((await session().history.fingerprint()).hash).toBe(hash);
  }, 60_000);
});

describe('states and towns', () => {
  test('are found by search and followed, one at a time', async () => {
    await runTo(-2500);
    const town = session().live.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    session().selectCity(town);
    await page.frames(5);
    await click(`Follow ${town.name}`);
    expect(find('.strip-who')?.textContent).toBe(town.name);
    // Its years before it was followed come from the pictures kept of the past.
    await until(() => session().rooting.tale!.course.length > 2);

    const [state] = session().live.polities;
    session().openCard('state', state.id);
    await page.frames(3);
    await click(`Follow ${state.name}`);
    expect(find('.strip-who')?.textContent).toBe(state.name);
    expect(find('.strip-facts')?.textContent).toContain(state.ruler);
    expect(all('.strip')).toHaveLength(1);

    const people = session().live.cultures[0];
    const { search } = await import('../src/app/search.ts');
    expect(search(session().live, earth, people.name).some((hit) => JSON.stringify(hit).includes('People'))).toBe(true);
  }, 120_000);

  test('when a state is gone the strip says so and offers who carries it on', async () => {
    follow(session(), { kind: 'state', id: session().live.polities[0].id });
    const { rooting } = session();
    const end = session().live.year + 2500;
    while (!rooting.heirs.length && session().status.year < Math.min(end, 0)) await runTo(session().status.year + 50);
    await page.frames(3);
    expect(rooting.heirs.length).toBeGreaterThan(0);
    const [heir] = rooting.heirs;
    const offers = all('.strip-heirs button');
    expect(offers.length).toBe(rooting.heirs.length + 1);
    offers[0].click();
    await page.frames(3);
    expect(rooting.follows(heir)).toBe(true);
    expect(rooting.tale!.line).toHaveLength(2);
    expect(find('.strip-heirs')).toBeNull();
    session().openSheet('tale');
    await page.frames(3);
    expect(all('.tale-line li')).toHaveLength(2);
    session().openSheet(null);
    await page.frames(2);
  }, 180_000);

  test('a war is asked about once, and the answer is counted', async () => {
    const { rooting } = session();
    const [a, b] = session().live.polities;
    const side = (p: typeof a) => ({ id: p.id, name: p.name, hue: p.hue, people: p.population });
    rooting.question = { war: 12345, sides: [side(a), side(b)], year: session().live.year, text: `${a.name} has gone to war with ${b.name}.`, left: 20 };
    session().tidings.emit();
    await page.frames(3);
    expect(find('.guess')?.textContent).toContain('Who will win?');
    all('.guess-sides button')[1].click();
    await page.frames(3);
    expect(find('.guess')).toBeNull();
    expect(rooting.wagers.at(-1)).toMatchObject({ war: 12345, pick: 1 });
    session().openSheet('tale');
    await page.frames(3);
    expect(find('.tale-guesses')?.textContent).toContain(`${b.name} to beat ${a.name}`);
    session().openSheet(null);
    await page.frames(2);
  });

  test('stops in one click', async () => {
    all('.strip-close')[0].click();
    await page.frames(3);
    expect(find('.strip')).toBeNull();
    expect(session().rooting.tale).toBeNull();
  });

  test('nothing went wrong on the way', () => {
    expect(errors).toEqual([]);
  });
});
