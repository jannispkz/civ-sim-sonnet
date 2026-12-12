/**
 * The start screen and what stands behind it: going on with a world, beginning another, sending one
 * to someone, keeping one in a file, deleting and having it back, and the planet that shows its past.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import type { AtlasMap } from '../src/atlas/map.ts';
import type { ColourNotes } from '../src/atlas/colours.ts';
import type { Layer } from '../src/atlas/layers.ts';
import type { WorldSnapshot } from '../src/shared/world.ts';
import type { SavedWorld, WorldMeta } from '../src/app/storage.ts';

const page = openPage(1280, 720);
const { render } = await import('preact');
const { StartScreen } = await import('../src/app/Screens.tsx');
const { Shell } = await import('../src/app/session.ts');
const { databaseVault, memoryVault } = await import('../src/app/storage.ts');
const { Backdrop, emptyWorld } = await import('../src/app/backdrop.ts');
const { Keyframes } = await import('../src/app/keyframes.ts');
const { PICTURE, factsOf, miniature } = await import('../src/app/miniature.ts');
const { fileName, fromFile, toFile } = await import('../src/app/parcel.ts');
const { SWATCHES, mapColours } = await import('../src/atlas/colours.ts');
const { linkTo, sharedIn } = await import('../src/app/share.ts');
const { inPlace } = await import('../src/app/squeeze.ts');
const { worldTitle } = await import('../src/app/branches.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { Flag } = await import('../src/shared/earth.ts');
const { CELLS, cellAt } = await import('../src/shared/grid.ts');
const { fakeIndexedDB } = await import('./idb.ts');

const earth = readEarth();
const root = document.createElement('div');
document.body.append(root);
afterAll(async () => {
  render(null, root);
  await page.close();
});

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const button = (name: string) => {
  const match = [...root.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name);
  if (!match) throw new Error(`No button called ${name}`);
  return match;
};
const click = async (name: string) => {
  button(name).click();
  await page.frames(3);
};
const until = async (what: () => unknown) => {
  const start = Date.now();
  while (!what()) {
    if (Date.now() - start > 20_000) throw new Error('Waited too long');
    await Bun.sleep(5);
  }
};

const state = (id: number, name: string, population: number) => ({ id, name, hue: id * 70, government: 'monarchy', capital: 0, ruler: '', founded: 0, population, areaKm2: 1, overlord: 0, atWarWith: [] }) as unknown as WorldSnapshot['polities'][number];

/** An Earth split between two states along a meridian, the eastern one far greater. */
function split(year: number): WorldSnapshot {
  const world = emptyWorld();
  for (let c = 0; c < CELLS; c++) {
    if (!(earth.flags[c] & Flag.Land)) continue;
    world.cells.polity[c] = c % 1440 < 720 ? 1 : 2;
    world.cells.population[c] = 500;
  }
  return { ...world, year, polities: [state(1, 'Westmark', 1e6), state(2, 'Ostmark', 9e6)], stats: { ...world.stats, population: 1e7, states: 2 } };
}

const meta = (id: string, more: Partial<WorldMeta> = {}): WorldMeta => ({ id, seed: 'ember 412', mode: 'real', year: 1348, population: 2.1e8, states: 43, finished: false, savedAt: 5, ...more });

/** The colours noted with a world: these two states had the sixth and the tenth, which are far from their own hues. */
const noted = (): ColourNotes => ({ political: [[1, [{ from: 300, slot: 5, since: 300 }]], [2, [{ from: 300, slot: 9, since: 300 }]]], faith: [], culture: [] });

/** A saved world with a timeline of its own, though no engine could run it on. */
async function saved(more: Partial<WorldMeta> = {}): Promise<SavedWorld> {
  const pictures = new Keyframes(earth);
  await pictures.add({ ...emptyWorld(), year: -9000 });
  await pictures.add(split(400));
  await pictures.add(split(1340));
  const entry = meta('ember-1', more);
  return {
    meta: entry,
    data: {
      id: entry.id,
      history: new Uint8Array([72, 1, 2, 3, 250]),
      register: '{"people":[]}',
      series: { years: [-9000, 400], values: { population: [4e6, 1e7], millionCities: [NaN, 2] } } as unknown as SavedWorld['data']['series'],
      view: { lon: 12, lat: 40, scale: 30 },
      layer: 'faith',
      sawToday: false,
      colours: noted(),
    },
    frames: pictures.frames,
    routes: pictures.routes,
    checkpoints: [
      { blob: 'b1', year: -9000, step: 3, size: 3, bytes: new Uint8Array([1, 2, 3]) },
      { blob: 'b2', year: 400, step: 90, size: 2, bytes: new Uint8Array([9, 8]) },
    ],
  };
}

describe('a link to a world', () => {
  const at = { origin: 'https://hearth.example', pathname: '/play/' };

  test('carries its seed and its kind of history', () => {
    const link = linkTo({ seed: 'a & b?', mode: 'real' }, at);
    expect(link.startsWith('https://hearth.example/play/?')).toBe(true);
    expect(sharedIn(new URL(link).search)).toEqual({ seed: 'a & b?', mode: 'real' });
    expect(sharedIn(new URL(linkTo({ seed: 'loom 7', mode: 'wild' }, at)).search)).toEqual({ seed: 'loom 7', mode: 'wild' });
  });

  test('offers nothing without a seed, and takes none that is too long', () => {
    expect(sharedIn('')).toBeNull();
    expect(sharedIn('?world=%20&mode=real')).toBeNull();
    // This one is for screenshots: it begins a world by itself.
    expect(sharedIn('?seed=hearth&mode=wild')).toBeNull();
    expect(sharedIn(`?world=${'x'.repeat(90)}`)?.seed.length).toBe(40);
  });
});

describe('the picture of a world', () => {
  test('shows its states on their land, and the sea', () => {
    const pixels = miniature(split(1348), earth);
    const { width, height } = PICTURE;
    expect(pixels.length).toBe(width * height * 4);
    const at = (lon: number, lat: number) => {
      const o = (Math.floor(((84 - lat) / 150) * height) * width + Math.floor(((lon + 180) / 360) * width)) * 4;
      return [...pixels.subarray(o, o + 3)];
    };
    expect(earth.flags[cellAt(-100, 42)] & Flag.Land).toBeTruthy();
    const apart = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));
    expect(apart(at(-100, 42), at(90, 55))).toBeGreaterThan(60);
    expect(at(-150, 10)).toEqual([27, 43, 58]);
    expect(apart(at(90, 55), at(-150, 10))).toBeGreaterThan(60);
  });

  test('has the colours the world noted, and leaves those of the map alone', () => {
    const at = (pixels: Uint8ClampedArray) => {
      const o = (Math.floor((42 / 150) * PICTURE.height) * PICTURE.width + Math.floor((80 / 360) * PICTURE.width)) * 4;
      return [...pixels.subarray(o, o + 3)];
    };
    const nearest = (c: number[]) => SWATCHES.map((s, i) => [Math.hypot(...s.map((v, k) => v - c[k])), i]).sort((a, b) => a[0] - b[0])[0][1];
    const before = JSON.stringify(mapColours.notes());
    expect(nearest(at(miniature(split(1348), earth, noted())))).toBe(5);
    expect(JSON.stringify(mapColours.notes())).toBe(before);
  });

  test('comes with its age and its largest state', () => {
    expect(factsOf(split(1348), earth)).toMatchObject({ age: 'The middle centuries', largest: 'Ostmark' });
    expect(factsOf(emptyWorld(), earth).largest).toBeUndefined();
  });
});

describe('a world in a file', () => {
  test('comes back whole', async () => {
    const vault = memoryVault();
    const world = await saved({ name: 'The long peace', age: 'The middle centuries', picture: 'data:image/webp;base64,AAAA', parent: { id: 'gone', year: 12, line: [3] } });
    await vault.save(world);
    const file = await toFile((await vault.load('ember-1'))!, vault, inPlace);
    const back = await fromFile(file, inPlace);
    expect(back.meta).toEqual({ ...world.meta, savedAt: 0 });
    expect(back.data).toEqual(world.data);
    expect(back.frames).toEqual(world.frames);
    expect([...back.routes]).toEqual([...world.routes]);
    expect(back.checkpoints).toEqual(world.checkpoints!);
  });

  test('is refused in plain words when it is something else, cut short or newer', async () => {
    const vault = memoryVault();
    await vault.save(await saved());
    const file = await toFile((await vault.load('ember-1'))!, vault, inPlace);
    const read = (blob: Blob) => fromFile(blob, inPlace).then(() => 'read', (error: Error) => error.message);
    expect(await read(new Blob(['a holiday photograph']))).toBe('That file does not hold a world.');
    expect(await read(new Blob([]))).toBe('That file does not hold a world.');
    expect(await read(file.slice(0, file.size - 1))).toContain('cut short');
    expect(await read(file.slice(0, 40))).toContain('cut short');
    const header = (text: string) => new Blob(['HEARTH\r\n', new Uint8Array(new Uint32Array([text.length]).buffer), text]);
    expect(await read(header('null'))).toBe('That file does not hold a world.');
    expect(await read(header('{"version":1,"meta":{}}'))).toBe('That file does not hold a world.');
    expect(await read(header('{"version":2}'))).toContain('newer version');
  });

  test('never makes the page fetch a picture from elsewhere', async () => {
    const vault = memoryVault();
    await vault.save(await saved({ picture: 'https://elsewhere.example/seen.png' }));
    const back = await fromFile(await toFile((await vault.load('ember-1'))!, vault, inPlace), inPlace);
    expect(back.meta.picture).toBeUndefined();
  });

  test('leaves out colours that make no sense, and is read all the same', async () => {
    const vault = memoryVault();
    const world = await saved();
    (world.data.colours!.political[0][1][0] as { slot: number }).slot = 99;
    await vault.save(world);
    const back = await fromFile(await toFile((await vault.load('ember-1'))!, vault, inPlace), inPlace);
    expect(back.data.colours).toBeUndefined();
    expect(back.frames.length).toBe(3);
  });

  test('keeps whom the viewer follows, and leaves out what makes no sense of it', async () => {
    const vault = memoryVault();
    const world = await saved();
    const rooting: NonNullable<SavedWorld['data']['rooting']> = {
      tale: {
        line: [{ kind: 'state', id: 4, name: 'Arn', hue: 20, from: 100, until: 300, how: 'Bol took it.' }, { kind: 'culture', id: 2, name: 'Alar', hue: 80, from: 300 }],
        course: [[100, 5000, 3, 12, 0.1], [300, 0, 0, 0, 0]],
        moments: [{ year: 300, kind: 'fall', text: 'Bol took it.', weight: 5, tone: 'bad', cell: 7, war: 3 }],
        said: { realm: 120 },
      },
      wagers: [{ war: 3, year: 290, names: ['Bol', 'Arn'], pick: 1, ended: 300, right: false }],
    };
    world.data.rooting = rooting;
    await vault.save(world);
    const again = async () => (await fromFile(await toFile((await vault.load('ember-1'))!, vault, inPlace), inPlace)).data.rooting;
    expect(await again()).toEqual(rooting);
    world.data.rooting = { ...rooting, tale: { ...rooting.tale!, line: [] } };
    await vault.save(world);
    expect(await again()).toBeUndefined();
    world.data.rooting = { tale: null, wagers: [{ ...rooting.wagers[0], pick: 5 as 0 }] };
    await vault.save(world);
    expect(await again()).toBeUndefined();
  });

  test('is brought in beside the world it was made from, and leaves that one alone', async () => {
    const vault = memoryVault();
    const shell = new Shell(earth, vault);
    const world = await saved();
    await vault.save(world);
    const file = await toFile((await vault.load('ember-1'))!, vault, inPlace);
    await shell.importWorld(file);
    expect(shell.error).toBeNull();
    expect(shell.worlds.length).toBe(2);
    const copy = shell.worlds.find((w) => w.id !== 'ember-1')!;
    expect((await vault.load(copy.id))!.data.id).toBe(copy.id);
    expect((await vault.load('ember-1'))!.meta).toEqual(world.meta);
    // Deleting one leaves the other the moments they share.
    await shell.remove('ember-1');
    expect(await vault.blob('b1')).not.toBeNull();

    await shell.importWorld(new Blob(['no']));
    expect(shell.error).toBe('That file does not hold a world.');
    expect(shell.busy).toBeNull();
    expect(shell.worlds.length).toBe(1);
  });

  test('has a name any system takes', () => {
    expect(fileName('ember 412', '1348')).toBe('Hearth, ember 412, 1348.hearth');
    expect(fileName('a/b\\c: "d"?', '2,000 BCE')).toBe('Hearth, a b c d , 2,000 BCE.hearth');
  });
});

describe('a deleted world', () => {
  test('is out of the list at once, can be had back, and then goes for good', async () => {
    const vault = memoryVault();
    const shell = new Shell(earth, vault);
    await vault.save(await saved());
    await vault.save({ ...(await saved()), meta: meta('loom-1', { seed: 'loom', savedAt: 9 }) });
    await shell.refresh();
    await shell.discard('loom-1');
    expect(shell.worlds.map((w) => w.id)).toEqual(['ember-1']);
    await shell.restore();
    expect(shell.worlds.map((w) => w.id)).toEqual(['loom-1', 'ember-1']);
    expect((await vault.list())[0].discarded).toBeUndefined();

    // Only the last one waits.
    await shell.discard('loom-1');
    await shell.discard('ember-1');
    expect(shell.worlds).toEqual([]);
    expect((await vault.list()).map((w) => w.id)).toEqual(['ember-1']);
    await shell.restore();
    expect(shell.worlds.map((w) => w.id)).toEqual(['ember-1']);
  });

  test('is removed on the next visit if the page was closed before that', async () => {
    const vault = memoryVault();
    await vault.save(await saved({ discarded: Date.now() - 60_000 }));
    const shell = new Shell(earth, vault);
    await shell.refresh();
    expect(shell.worlds).toEqual([]);
    await Bun.sleep(20);
    expect(await vault.list()).toEqual([]);
  });
});

test('the browser\'s database keeps a name, forgets it, and gives the timeline alone', async () => {
  const base = fakeIndexedDB();
  try {
    const vault = databaseVault();
    const world = await saved();
    await vault.save(world);
    await vault.amend('ember-1', { name: 'The long peace' });
    expect((await vault.load('ember-1'))!.meta.name).toBe('The long peace');
    await vault.amend('ember-1', { name: undefined });
    expect('name' in (await vault.list())[0]).toBe(false);
    await vault.amend('nobody', { name: 'x' });
    expect((await vault.list()).length).toBe(1);
    expect((await vault.past('ember-1'))!.frames.map((f) => f.year)).toEqual([-9000, 400, 1340]);
    expect(await vault.past('nobody')).toBeNull();
  } finally {
    base.remove();
  }
});

test('a name takes the place of the seed, also for a branch', () => {
  expect(worldTitle(meta('a'))).toBe('ember 412');
  expect(worldTitle(meta('a', { name: 'The long peace' }))).toBe('The long peace');
  expect(worldTitle(meta('b', { parent: { id: 'a', year: 900 }, name: 'What if' }))).toBe('What if');
});

describe('the start screen', () => {
  const shown = async (worlds: WorldMeta[], more: object = {}) => {
    const resumed: string[] = [];
    const shell = { store: { subscribe: () => () => {} }, scenery: { subscribe: () => () => {} }, backdrop: { now: null }, worlds, busy: null, error: null, invited: null, discarded: null, resume: async (id: string) => void resumed.push(id), ...more };
    render(null, root);
    render(<StartScreen shell={shell as never} />, root);
    await page.frames(2);
    return resumed;
  };

  test('puts going on before beginning again', async () => {
    const resumed = await shown([meta('a', { age: 'The middle centuries', largest: 'Ostmark' }), meta('b', { seed: 'loom' })]);
    expect(find('form.seed')).toBeNull();
    expect(find('.start-card button')?.textContent).toBe('Continue ember 412, 1348');
    expect(find('.world')?.textContent).toContain('1348, the middle centuries');
    expect(find('.world')?.textContent).toContain('in 43 states, the largest Ostmark');
    button('Continue ember 412, 1348').click();
    expect(resumed).toEqual(['a']);
    await click('New world');
    expect(find('form.seed')).not.toBeNull();
    expect(find('.saved')).toBeNull();
    await click('Your worlds');
    expect(find('.saved')).not.toBeNull();
  });

  test('gives a new seed each time, and says so when there is such a world already', async () => {
    await shown([]);
    const seed = () => (find('#seed') as HTMLInputElement).value;
    const seen = new Set([seed()]);
    for (let i = 0; i < 8; i++) {
      await click('Surprise me with another seed');
      seen.add(seed());
    }
    expect(seen.size).toBeGreaterThan(4);

    const resumed = await shown([meta('a')], { invited: { seed: 'ember 412', mode: 'real' } });
    expect(seed()).toBe('ember 412');
    expect(find('.lede')?.textContent).toContain('Someone sent you this world');
    expect((root.querySelector('.modes input[value="real"]') as HTMLInputElement).checked).toBe(true);
    await click('Open it');
    expect(resumed).toEqual(['a']);
    // The other kind of history is another world.
    (root.querySelector('.modes input[value="wild"]') as HTMLInputElement).click();
    await page.frames(2);
    expect(root.textContent).not.toContain('You have this world already');
  });

  test('offers nothing before it knows which worlds there are', async () => {
    await shown([], { looking: true });
    expect(find('form.seed')).toBeNull();
    expect(find('.start-card button')).toBeNull();
  });
});

describe('the planet behind the start screen', () => {
  const stand = async () => {
    const vault = memoryVault();
    await vault.save(await saved());
    const seen: [Layer, number][] = [];
    let layer: Layer = 'natural';
    const map = { peopled: false, setLayer: (l: Layer) => void (layer = l), setWorld: (w: WorldSnapshot) => void seen.push([layer, w.year]) } as unknown as AtlasMap;
    const backdrop = new Backdrop({ earth, codec: inPlace, vault, map: () => map }, () => {});
    return { vault, seen, backdrop };
  };

  test('shows the world as it was left, and stops when told to', async () => {
    const { seen, backdrop } = await stand();
    backdrop.show(meta('ember-1'));
    await until(() => seen.length > 0);
    expect(seen).toEqual([['political', 1340]]);
    expect(backdrop.now).toEqual({ world: 'ember-1', year: 1340 });
    // Asked again for the same one, it does not start over.
    backdrop.show(meta('ember-1'));
    expect(backdrop.now).not.toBeNull();
    backdrop.stop();
    expect(backdrop.now).toBeNull();
    await Bun.sleep(50);
    expect(seen.length).toBe(1);
  });

  test('gives the states the colours they had in that world', async () => {
    const { seen, backdrop } = await stand();
    mapColours.open();
    backdrop.show(meta('ember-1'));
    await until(() => seen.length > 0);
    const [west, east] = split(1340).polities;
    expect([mapColours.rgb('political', west), mapColours.rgb('political', east)]).toEqual([SWATCHES[5], SWATCHES[9]]);
    backdrop.stop();
    mapColours.open();
  });

  test('empties when the last world is gone', async () => {
    const { seen, backdrop } = await stand();
    backdrop.show(meta('ember-1'));
    await until(() => seen.length > 0);
    backdrop.show(null);
    expect(seen.at(-1)).toEqual(['natural', -9999]);
    expect(backdrop.now).toBeNull();
  });
});
