/**
 * The interface from the start screen to a saved world and back, in a page without WebGL: the map
 * is absent there, and everything else has to work without it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { openPage } from './dom.ts';
import { townReach } from '../src/atlas/scene.ts';
import type { HistoryClient } from '../src/shared/world.ts';

const page = openPage(1280, 720);
const { render } = await import('preact');
const { App } = await import('../src/app/App.tsx');
const { PeopleSheet } = await import('../src/app/Sheets.tsx');
const { StartScreen } = await import('../src/app/Screens.tsx');
const { Session, Shell } = await import('../src/app/session.ts');
const { memoryVault } = await import('../src/app/storage.ts');
const { connect } = await import('../src/history/client.ts');
const { createRegister } = await import('../src/street/index.ts');
const { readEarth } = await import('../src/earth/node.ts');
const { formatYear, TODAY } = await import('../src/shared/time.ts');
const { secondsAt, yearAtSeconds } = await import('../src/app/timeline.ts');
const { cellLat, cellLon } = await import('../src/shared/grid.ts');
const { ART_PER_DEGREE, geographyOf } = await import('../src/shared/geography.ts');
const { ATLAS_SCALE, MAX_SCALE } = await import('../src/atlas/camera.ts');

const earth = readEarth();
const vault = memoryVault();
// The real engine, run in a Bun worker behind the same client the page uses.
const history = (options: Parameters<typeof connect>[1]) => connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)) as unknown as Parameters<typeof connect>[0], options);
const shell = new Shell(earth, vault, { createHistoryClient: history, createRegister });
const root = document.createElement('div');
const errors: unknown[] = [];
const report = console.error;

const find = (selector: string) => root.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...root.querySelectorAll<HTMLElement>(selector)];
const button = (name: string) => {
  const buttons = all('button');
  const match = buttons.find((b) => b.textContent?.trim() === name || b.getAttribute('aria-label') === name) ?? buttons.find((b) => b.textContent?.includes(name));
  if (!match) throw new Error(`No button called ${name}`);
  return match;
};
const click = async (name: string) => {
  button(name).click();
  await page.frames(3);
};
const key = async (k: string) => {
  window.dispatchEvent(new window.KeyboardEvent('keydown', { key: k }));
  await page.frames(3);
};
/** Waits for something that takes a few turns of the event loop. */
const until = async (what: () => unknown, ms = 20_000) => {
  const start = Date.now();
  while (!what()) {
    if (Date.now() - start > ms) throw new Error('Waited too long');
    await page.frames(2);
  }
};
const session = () => shell.session!;
/** Begins a world from the start screen, whose form is put away while there are worlds to go on with. */
const beginNew = async () => {
  await until(() => !shell.looking && !shell.busy && find('.start'));
  if (!find('form.seed')) await click('New world');
  find('form.seed')!.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => shell.session);
};
/** The number the masthead shows for a year, without its era. */
const numberOf = (year: number) => formatYear(year).replace(/ (BCE|CE)$/, '');

beforeAll(async () => {
  console.error = (...args: unknown[]) => errors.push(args);
  document.body.append(root);
  render(<App shell={shell} />, root);
  // The form comes up once the page knows there are no worlds to go on with.
  await until(() => find('form.seed'));
  await page.frames(3);
});

afterAll(async () => {
  shell.session?.close();
  render(null, root);
  console.error = report;
  await page.close();
});

describe('the atlas interface', () => {
  test('opens on the start screen and begins a world with a tour', async () => {
    expect(find('.start h1')?.textContent).toBe('Hearth');
    expect(find('.saved')).toBeNull();
    const seed = find('#seed') as HTMLInputElement;
    seed.value = 'test';
    seed.dispatchEvent(new window.Event('input', { bubbles: true }));
    await page.frames(2);
    // Two kinds of history are offered, and nobody steering is the one already chosen.
    const modes = all('.modes input') as HTMLInputElement[];
    expect(modes.map((m) => [m.value, m.checked])).toEqual([['wild', true], ['real', false]]);
    // The rest of these tests watch a history that keeps to the real calendar.
    modes[1].click();
    await page.frames(2);
    await beginNew();
    await page.frames(3);
    expect(find('.start')).toBeNull();
    expect(session().seed).toBe('test');
    expect(session().status.pace).toBe('watch');
    expect(find('.date-number')?.textContent).toBe('10,000');
    expect(find('.mode-name')?.textContent).toBe('Like real history');

    // A newcomer is shown round once. The tour opens when the world has begun, which can be a few frames after it appears.
    await until(() => find('.tour-card'));
    expect(find('.tour-card h3')?.textContent).toBe('The Earth, 10,000 BCE');
    await click('Next');
    expect(find('.tour-card h3')?.textContent).toBe('Time');
    expect(find('.tour-ring')).not.toBeNull();
    await key('Escape');
    expect(find('.tour')).toBeNull();
    expect(localStorage.getItem('hearth2.toured')).toBe('1');
  }, 60_000);

  test('pauses and changes pace from the keyboard', async () => {
    await key(' ');
    expect(session().status.pace).toBe('paused');
    await key('.');
    expect(session().status.pace).toBe('watch');
    await key('.');
    expect(session().status.pace).toBe('fast');
    expect(button('Fast').getAttribute('aria-pressed')).toBe('true');
    await key(',');
    await key(',');
    expect(session().status.pace).toBe('paused');
    await key(' ');
    expect(session().status.pace).toBe('watch');
    await key(' ');
    expect(session().status.pace).toBe('paused');
  });

  test('keeps Space for time after a click, and for the button reached with Tab', async () => {
    const layer = all('.layers button')[0];
    /** A key pressed while something has the focus. Says whether the page took it for itself. */
    const press = async (on: EventTarget, k: string) => {
      const event = new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
      on.dispatchEvent(event);
      await page.frames(3);
      return event.defaultPrevented;
    };
    session().setPace('paused');
    // As a mouse does it: down on the button, which takes the focus, and then the click.
    layer.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true }));
    layer.focus();
    layer.click();
    await page.frames(2);
    expect(await press(layer, 'Enter')).toBe(false);
    expect(await press(layer, ' ')).toBe(true);
    expect(session().status.pace).toBe('watch');
    expect(document.activeElement).not.toBe(layer);
    expect(await press(document.body, ' ')).toBe(true);
    expect(session().status.pace).toBe('paused');

    // Tab brings the focus back to the same button, which now answers to both keys itself.
    await press(document.body, 'Tab');
    layer.focus();
    expect(await press(layer, ' ')).toBe(false);
    expect(await press(layer, 'Enter')).toBe(false);
    expect(session().status.pace).toBe('paused');
    expect(document.activeElement).toBe(layer);
    layer.blur();
  });

  test('turns the sound off and on, by the speaker and by M, and remembers it', async () => {
    await click('Turn sound off');
    expect(shell.sound.muted).toBe(true);
    expect(localStorage.getItem('hearth2.sound')).toContain('"muted":true');
    expect(button('Turn sound on').getAttribute('aria-pressed')).toBe('false');
    await key('m');
    expect(shell.sound.muted).toBe(false);
    expect(button('Turn sound off').getAttribute('aria-pressed')).toBe('true');
    const slider = find('.sound-volume input') as HTMLInputElement;
    slider.value = '30';
    slider.dispatchEvent(new window.Event('input', { bubbles: true }));
    expect(shell.sound.volume).toBe(0.3);
    expect(localStorage.getItem('hearth2.sound')).toContain('"volume":0.3');
  });

  test('shows the date, the layers and their legends as history runs', async () => {
    // In steps, as watching would: the statistics and the keyframes fill along the way.
    for (let year = session().status.year; year < -3000; year = session().status.year) {
      await session().history.advanceTo(Math.min(-3000, yearAtSeconds(secondsAt(year) + 5)));
      await page.frames(1);
    }
    await page.frames(3);
    const world = session().live;
    // The engine moves in steps, so it lands on the first step at or after the year asked for.
    expect(world.year).toBeGreaterThanOrEqual(-3000);
    expect(world.year).toBeLessThan(-2990);
    expect(find('.date-number')?.textContent).toBe(numberOf(world.year));
    expect(find('.date-era')?.textContent).toBe('BCE');
    expect(find('.age')?.textContent).toContain('The first cities');
    expect(find('.age')?.textContent).toContain('states');
    expect(session().series.years.length).toBeGreaterThan(10);
    await until(() => session().keyframes.frames.length >= 5);

    expect(find('.legend')?.getAttribute('aria-label')).toBe('Legend: Natural');
    await key('2');
    expect(session().layer).toBe('political');
    expect(find('.legend')?.getAttribute('aria-label')).toBe('Legend: Political');
    expect(all('.legend .key').length).toBeGreaterThan(2);
    for (const [k, layer] of [['3', 'population'], ['4', 'faith'], ['5', 'culture'], ['6', 'wealth'], ['7', 'night']] as const) {
      await key(k);
      expect(session().layer).toBe(layer);
      expect(find('.legend')).not.toBeNull();
    }
    all('.layers button')[1].click();
    await page.frames(3);
    expect(session().layer).toBe('political');
  }, 120_000);

  test('lists the chronicle by importance', async () => {
    await key('c');
    expect(find('.chronicle h2')?.textContent).toBe('Chronicle');
    const notable = session().events(2).length;
    expect(notable).toBeGreaterThan(3);
    expect(all('.chronicle .event').length).toBeGreaterThan(0);
    expect(all('.chronicle .event').length).toBeLessThan(40);
    expect(all('.chronicle .segmented button').map((b) => b.textContent)).toEqual(['Turning points', 'Notable', 'Everything']);
    await click('Everything');
    const everything = session().events().length;
    await click('Turning points');
    const turning = session().events().length;
    expect(everything).toBeGreaterThan(notable);
    expect(notable).toBeGreaterThanOrEqual(turning);
    expect(turning).toBeGreaterThan(0);
    for (const row of all('.chronicle .event')) expect(row.classList.contains('importance-3')).toBe(true);
    // Clicking an entry is safe without a map to fly.
    all('.chronicle .event')[0].click();
    await page.frames(3);
    await click('Close the chronicle');
    expect(find('.chronicle')).toBeNull();
  });

  test('tells what is in a place, and opens the cards of its state, culture and faith', async () => {
    const world = session().live;
    const city = world.cities.find((c) => c.capital && !c.ruined)!;
    const polity = world.polities.find((p) => p.id === city.polity)!;
    session().selectCity(city);
    await until(() => session().selection?.place);
    await page.frames(3);
    expect(find('.place h2')?.textContent).toBe(city.name);
    const text = find('.place')!.textContent!;
    for (const part of ['People', 'State', polity.name, 'Life', 'Follow someone here']) expect(text).toContain(part);

    await click(polity.name);
    expect(session().card).toEqual({ kind: 'state', id: polity.id });
    expect(find('.card h2')?.textContent).toContain(polity.name);
    expect(find('.card')?.textContent).toContain(polity.ruler);
    expect(find('.place')).toBeNull();
    const capitalRow = () => all('.card .row').find((row) => row.querySelector('dt')?.textContent === 'Capital')!.querySelector('dd')!;
    // The city asked about is a capital, so it is the one its state's card names, and can be gone to.
    expect(capitalRow().querySelector('button')?.textContent).toBe(city.name);
    // A capital with no town on its cell says so.
    const info = session().polity(polity.id)!;
    const seat = info.capital;
    info.capital = 0;
    session().ui.emit();
    await page.frames(3);
    expect(capitalRow().textContent).toBe('No town');
    info.capital = seat;
    session().ui.emit();
    await page.frames(3);
    await key('Escape');
    expect(find('.card')).toBeNull();
    expect(find('.place h2')?.textContent).toBe(city.name);

    const culture = session().culture(world.cells.culture[city.cell])!;
    await click(culture.name);
    expect(find('.card h2')?.textContent).toContain(culture.name);
    expect(find('.card')?.textContent).toContain('How it sounds');
    await click('Show on the map');
    expect(session().layer).toBe('culture');
    await key('Escape');

    const faith = session().faith(world.cells.faith[city.cell]);
    if (faith) {
      await click(faith.name);
      expect(session().card).toEqual({ kind: 'faith', id: faith.id });
      expect(find('.card h2')?.textContent).toContain(faith.name);
      await key('Escape');
    }
    await key('Escape');
    expect(session().selection).toBeNull();
    expect(find('.place')).toBeNull();

    // Open country answers too, and the sea has nobody to follow.
    session().select(world.cities[0].cell + 3);
    await until(() => session().selection?.place);
    expect(find('.place h2')?.textContent?.length).toBeGreaterThan(2);
    await key('Escape');
  });

  test('draws the world in numbers and lists the shortcuts', async () => {
    await key('s');
    expect(find('.sheet h2')?.textContent).toBe('The world in numbers');
    expect(all('.sheet .chart svg').length).toBe(9);
    for (const path of all('.sheet svg path')) expect(path.getAttribute('d')).not.toContain('NaN');
    // The keys read a chart, and are not passed on to move the map under it.
    const plot = find('.sheet [role="slider"]')!;
    const now = plot.getAttribute('aria-valuetext');
    let passedOn = 0;
    const count = () => passedOn++;
    window.addEventListener('keydown', count);
    plot.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    await page.frames(3);
    plot.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    await page.frames(3);
    expect(plot.getAttribute('aria-valuetext')).not.toBe(now);
    expect(find('.chart-tip')).not.toBeNull();
    expect(passedOn).toBe(0);
    window.removeEventListener('keydown', count);
    await key('?');
    expect(find('.sheet h2')?.textContent).toBe('Keys');
    expect(find('.sheet')?.textContent).toContain('Space');
    await key('Escape');
    expect(find('.sheet')).toBeNull();
  });

  test('looks back along the timeline and returns to the present', async () => {
    expect(find('.timeline canvas')).not.toBeNull();
    const frames = session().keyframes.frames;
    const present = session().live;
    await key('[');
    expect(session().replay).not.toBeNull();
    expect(session().replay!.year).toBe(frames[frames.length - 2].year);
    await until(() => session().shown !== present);
    expect(session().shown.year).toBe(frames[frames.length - 2].year);
    expect(find('.pace-name')?.textContent).toBe('Looking back');
    expect(find('.timeline')?.classList.contains('past')).toBe(true);

    session().scrub(-9000);
    await until(() => session().shown.year < -8000);
    await page.frames(3);
    // The date is the one asked for; the map shows the last picture of the world taken before it.
    expect(find('.date-number')?.textContent).toBe('9,001');
    expect(session().shown.year).toBeLessThanOrEqual(-9000);
    expect(session().shown.polities.length).toBe(0);
    // The chronicle and a chosen place show only what had happened by then.
    expect(session().eventsUntil(session().events(1))).toBeLessThan(session().events(1).length);
    const before = session().shown.stats.population;
    expect(before).toBeLessThan(present.stats.population / 2);

    await key(']');
    expect(session().replay!.year).toBeGreaterThan(-9000);
    await click('Return to the present');
    expect(session().replay).toBeNull();
    expect(session().shown).toBe(present);
    expect(session().status.pace).toBe('paused');
    expect(find('.date-number')?.textContent).toBe(numberOf(present.year));
  });

  /** Comes back up to the height of a region. */
  const comeUp = async () => {
    shell.camera.flyTo(shell.camera.lon, shell.camera.lat, 40, 0);
    await until(() => !session().near.close);
    await page.frames(3);
  };
  /** A press and release on the map, as a click makes them. */
  const tap = async (x: number, y: number) => {
    for (const type of ['pointerdown', 'pointerup']) find('.map')!.dispatchEvent(new window.PointerEvent(type, { button: 0, clientX: x, clientY: y, bubbles: true }));
    await page.frames(3);
  };
  /** A notch of the wheel over the middle of the map. The stand-in page leaves the pointer's place out of wheel events. */
  const wheel = (deltaY: number) => {
    const event = new window.WheelEvent('wheel', { deltaY, bubbles: true, cancelable: true });
    Object.defineProperties(event, { clientX: { value: 640 }, clientY: { value: 360 } });
    find('.map')!.dispatchEvent(event);
  };

  test('flies down to a town, follows someone and comes back up', async () => {
    const world = session().live;
    const city = world.cities.find((c) => c.capital && !c.ruined)!;
    session().setPace('watch');
    session().selectCity(city);
    await until(() => session().selection?.place);
    await click('Follow someone here');
    expect(session().selection).toBeNull();
    // Someone is followed on arrival, without another click.
    await until(() => find('.hs-dossier'), 60_000);
    expect(session().near.close).toBe(true);
    expect(session().near.following?.cell).toBe(city.cell);
    expect(session().status.pace).toBe('paused');
    // It is the same page: the map and what frames it stay where they were.
    expect(find('.top')).not.toBeNull();
    expect(find('.map canvas')).not.toBeNull();
    expect(find('.timeline')).not.toBeNull();
    await until(() => find('.near-where b')?.textContent === city.name);
    expect(session().register.followed().length).toBe(1);
    const person = session().register.followed()[0];

    // Space, comma and full stop now work the people's time.
    await key(' ');
    expect(session().near.pace).toBe(0);
    await key(' ');
    expect(session().near.pace).toBe(1);
    await key('.');
    expect(session().near.pace).toBe(2);
    expect(find('.near-time button.on')?.textContent).toBe('15 min');
    await key(',');
    expect(session().near.pace).toBe(1);

    // Closing the panel stays where it was; only zooming out takes the time controls away.
    const { lon, lat, scale } = shell.camera;
    await click('Close person details');
    expect(find('.hs-dossier')).toBeNull();
    expect([shell.camera.lon, shell.camera.lat, shell.camera.scale]).toEqual([lon, lat, scale]);
    expect(find('.near-bar')).not.toBeNull();
    await comeUp();
    expect(find('.near-bar')).toBeNull();
    expect(session().status.pace).toBe('watch');
    session().setPace('paused');
    expect(find('.toolbar .badge')?.textContent).toBe('1');

    await key('p');
    expect(find('.sheet h2')?.textContent).toBe('People');
    expect(find('.followed .person strong')?.textContent).toBe(person.name);
    // A death before 1 CE is a negative year, and is said like any other.
    const dead = document.createElement('div');
    const book = { followed: () => [{ id: 'a', name: 'Yagui', born: -57, died: -40, cell: 0, note: '' }, { id: 'b', name: 'Ada', born: -57, died: -1, cell: 0, note: '' }] };
    render(<PeopleSheet session={{ ui: session().ui, register: book } as unknown as Parameters<typeof PeopleSheet>[0]['session']} />, dead);
    expect([...dead.querySelectorAll('.followed .minor')].map((e) => e.textContent)).toEqual(['Born 58 BCE, died 41 BCE', 'Born 58 BCE']);
    render(null, dead);
    find('.followed .person')!.click();
    await until(() => find('.hs-dossier'), 60_000);
    expect(session().near.following?.p.id).toBe(person.id);
    expect(find('.hs-dossier')?.textContent).toContain(person.name);

    // Their road to a war is walked on the map, with time standing still, and then the view goes back to them.
    const walker = session().near.following!.p;
    const war = { from: session().near.date - 0.5, until: session().near.date + 2, cell: walker.birthCell + 12, march: walker.birthCell, attacking: true as const };
    session().march(walker, war, false);
    await until(() => find('.journey-told small')?.textContent?.includes('About'));
    expect(find('.journey-told b')?.textContent).toBe(`${walker.name.split(' ')[0]} marches to war`);
    expect(find('.journey-map .journey-way')).not.toBeNull();
    expect(find('.hs-dossier')).toBeNull();
    expect(session().status.pace).toBe('paused');
    await click('Skip');
    expect(find('.journey-told')).toBeNull();
    await until(() => find('.hs-dossier'), 60_000);
    expect(session().near.following?.p.id).toBe(person.id);

    // Going to someone who has left for a war shows their road first, by itself, and only once.
    const kept = (session().register as unknown as { get(id: string): { served?: typeof war } }).get(person.id);
    kept.served = { ...war, from: session().status.year - 0.25 };
    session().seek(person.id);
    expect(session().journey?.home).toBe(false);
    session().endJourney(true);
    await until(() => session().near.following?.p.id === person.id, 60_000);
    session().seek(person.id);
    expect(session().journey).toBeNull();
    delete kept.served;
    await until(() => find('.hs-dossier'), 60_000);
    await key('Escape');
    expect(session().near.following).toBeNull();
    await comeUp();

    // Anyone on Earth: a peopled place somewhere.
    await session().followAnyone();
    await until(() => find('.hs-dossier'), 60_000);
    expect(world.cells.population[session().near.following!.cell]).toBeGreaterThan(0);
    await comeUp();
    // Far up, nobody is followed any more.
    expect(session().near.following).toBeNull();
  }, 300_000);

  test('zooming in puts houses and people on the map, and a click follows one', async () => {
    const world = session().live;
    const city = world.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    const spot = geographyOf(earth).townSpot(city.cell, city.id);
    shell.camera.flyTo(spot.lon, spot.lat, 900, 0);
    await page.frames(3);
    expect(session().near.stats.towns).toBe(0);
    expect(find('.near-bar')).toBeNull();
    // The wheel goes on past where the map used to stop, with nothing to push through.
    for (let i = 0; i < 6; i++) wheel(-600);
    await until(() => session().near.close && session().near.stats.people > 0, 60_000);
    await until(() => find('.near-where b')?.textContent === city.name);

    const near = session().near;
    // The wheel zoomed about a point a little off the town, which carried the town out of the
    // window. Drag it back, so that whoever is clicked stands in it and not far out in the country.
    shell.camera.grab(...shell.camera.toScreen(spot.lon, spot.lat));
    shell.camera.drag(425, 310, 0);
    shell.camera.release();
    await page.frames(3);
    const stage = near.focus!.stage;
    const [sx, sy] = shell.camera.toScreen(spot.lon, spot.lat);
    expect([Math.round(sx), Math.round(sy)]).toEqual([425, 310]);
    const z = shell.camera.px / ART_PER_DEGREE;
    const on = (w: { x: number; y: number }): [number, number] => [sx + w.x * z, sy + (w.y - 5) * z];
    const walker = stage.walkers.find((w) => {
      const [x, y] = on(w);
      return x > 50 && x < 800 && y > 120 && y < 500 && near.pick(x, y)?.p.id === w.p.id;
    })!;
    expect(walker).toBeDefined();
    await tap(...on(walker));
    expect(near.following?.p.id).toBe(walker.p.id);
    await until(() => find('.hs-dossier'));
    // A drag lets go of them, and they can be found again.
    shell.camera.grab(400, 300);
    shell.camera.drag(700, 300, 0.1);
    shell.camera.release();
    await until(() => !near.tracking);
    await until(() => all('.near-do button').some((b) => b.textContent?.startsWith('Find ')));

    // Looking at a town changes nothing in the world.
    const before = await session().history.fingerprint();
    wheel(900);
    await page.frames(10);
    expect(await session().history.fingerprint()).toEqual(before);

    // Past the edge of town its name leaves the bar, and the sky stays as it was.
    shell.camera.flyTo(spot.lon, spot.lat + Math.max(0.055, townReach(city.population, world.year) * 1.15), 20_000, 0);
    await until(() => near.close && near.focus !== null && near.here?.cell !== city.cell);
    await until(() => find('.near-where b')?.textContent !== city.name);

    // Open sea is just sea.
    shell.camera.flyTo(-140, 0, 20_000, 0);
    await until(() => near.stats.wanted === 0);
    expect(near.caption()).toBeNull();

    // Looking back at the past comes up to where the past can be seen.
    shell.camera.flyTo(spot.lon, spot.lat, 20_000, 0);
    await until(() => near.close);
    session().scrub(session().status.year - 500);
    await until(() => shell.camera.scale <= ATLAS_SCALE);
    expect(near.close).toBe(false);
    wheel(-5000);
    await page.frames(60);
    expect(shell.camera.scale).toBeLessThanOrEqual(ATLAS_SCALE);
    session().leaveReplay(false);
    expect(shell.camera.ceiling).toBe(MAX_SCALE);
    await comeUp();
  }, 300_000);

  test('saves the world, leaves, and continues it from the start screen', async () => {
    const year = session().live.year;
    const id = session().id;
    const frames = session().keyframes.frames.length;
    await click('Menu');
    await click('Save and leave this world');
    await until(() => !shell.session && find('.saved li'));
    expect(find('.start h1')?.textContent).toBe('Hearth');
    const listed = await vault.list();
    expect(listed.map((w) => w.id)).toEqual([id]);
    expect(find('.saved .world')?.textContent).toContain('test');
    expect(find('.saved .world')?.textContent).toContain('Like real history');
    expect(find('.saved .world')?.textContent).toContain(formatYear(year));

    find('.saved .world')!.click();
    await until(() => shell.session);
    await page.frames(3);
    expect(session().id).toBe(id);
    expect(session().live.year).toBe(year);
    expect(session().status.pace).toBe('paused');
    expect(session().layer).toBe('culture');
    expect(session().keyframes.frames.length).toBe(frames);
    expect(session().series.years.length).toBeGreaterThan(10);
    // A saved world keeps where it stood as its last sample, so Compare reads its present and not an older sample.
    expect(session().series.years.at(-1)).toBe(year);
    // Everyone followed above is still followed.
    expect(session().register.followed().length).toBe(3);
    expect(session().events(1).length).toBeGreaterThan(50);
    expect(find('.tour')).toBeNull();
    expect(find('.date-number')?.textContent).toBe(numberOf(year));
    // The past of a continued world can still be looked at.
    await key('[');
    await until(() => session().shown.year < year);
    await key('End');
    expect(session().replay).toBeNull();

    // It runs on from where it stood.
    await session().history.advanceTo(year + 20);
    expect(session().live.year).toBe(year + 20);
    await session().save();
    expect((await vault.list())[0].year).toBe(year + 20);

    // The world can move on a little while it is being written. That is still a save, so a branch can be made from it.
    const history = session().history;
    const write = history.save.bind(history);
    history.save = async () => {
      const bytes = await write();
      await history.advanceTo(session().live.year + 5);
      return bytes;
    };
    expect(await session().save(true)).toBe(true);
    history.save = write;
  }, 60_000);

  test('shows the card about today once, and never over someone\'s day', () => {
    const base = session().live;
    // A shell of its own, so nothing here lands among the saved worlds of the other tests.
    const apart = new Shell(earth, memoryVault(), { createHistoryClient: history, createRegister });
    /** A session over a history that goes wherever the test says. */
    const at = (year: number) => {
      let listener: Parameters<HistoryClient['subscribe']>[0] = () => {};
      const client: { -readonly [K in keyof HistoryClient]: HistoryClient[K] } = {
        seed: 'test',
        status: { year, pace: 'paused', finished: year >= TODAY },
        snapshot: { ...base, year },
        events: [],
        subscribe: (f) => ((listener = f), () => {}),
        setPace(pace) {
          client.status = { ...client.status, pace };
        },
        advanceTo: async () => {},
        act: async () => ({ ok: false, reason: 'not here' }),
        preview: async () => ({ reason: 'not here', where: '', people: 0, states: [], notes: [] }),
        teachable: async () => [],
        place: () => session().history.place(0),
        somewhere: async () => 0,
        save: async () => new Uint8Array(),
        fingerprint: async () => ({ year, hash: 0 }),
        checkpoints: () => () => {},
        dispose() {},
      };
      const own = new Session(apart, client, createRegister('test'), null);
      const move = (to: number) => {
        client.status = { year: to, pace: client.status.pace, finished: to >= TODAY };
        client.snapshot = { ...base, year: to };
        listener({ status: client.status, snapshot: client.snapshot });
      };
      return { own, move };
    };

    const once = at(2020);
    once.move(TODAY);
    expect(once.own.today).toBe(true);
    once.own.setPace('watch');
    expect(once.own.today).toBe(false);
    once.move(TODAY + 2);
    once.move(TODAY + 60);
    expect(once.own.today).toBe(false);

    /** Brings the view of that shell down among people, or up again. */
    const view = (own: InstanceType<typeof Session>, scale: number) => {
      apart.camera.flyTo(10, 50, scale, 0);
      own.near.frame(performance.now());
    };
    const near = at(2020);
    view(near.own, 20_000);
    expect(near.own.near.close).toBe(true);
    near.move(TODAY);
    expect(near.own.today).toBe(false);
    view(near.own, 40);
    expect(near.own.today).toBe(true);

    const far = at(2020);
    view(far.own, 20_000);
    far.move(2090);
    view(far.own, 40);
    expect(far.own.today).toBe(false);
    expect(far.own.sawToday).toBe(true);
    for (const own of [once.own, near.own, far.own]) own.close();
  });

  test('lists the five latest worlds, and the older ones when asked', async () => {
    const meta = (n: number, parent?: string) => ({ id: `w${n}`, seed: `seed ${n}`, year: -9000, population: 5_000_000, states: 0, finished: false, savedAt: n, ...(parent ? { parent: { id: parent, year: -9500 } } : null) });
    const resumed: string[] = [];
    // Eight worlds, newest first, and a branch of the oldest.
    const worlds = [8, 7, 6, 5, 4, 3, 2, 1].map((n) => meta(n)).concat(meta(0, 'w1'));
    const still = { subscribe: () => () => {} };
    const books = { store: still, scenery: still, backdrop: { now: null }, looking: false, discarded: null, worlds, busy: null, error: null, resume: async (id: string) => void resumed.push(id) };
    const start = document.createElement('div');
    render(<StartScreen shell={books as unknown as typeof shell} />, start);
    const names = () => [...start.querySelectorAll('.saved .world strong')].map((e) => e.textContent);
    const toggle = () => start.querySelector<HTMLElement>('.saved .all')!;
    expect(names()).toEqual(['seed 8', 'seed 7', 'seed 6', 'seed 5', 'seed 4']);
    expect(toggle().textContent).toBe('Show all 9 worlds');

    toggle().click();
    await page.frames(3);
    expect(names()).toEqual(['seed 8', 'seed 7', 'seed 6', 'seed 5', 'seed 4', 'seed 3', 'seed 2', 'seed 1', `Branch from ${formatYear(-9500)}`]);
    [...start.querySelectorAll<HTMLElement>('.saved .world')][7].click();
    expect(resumed).toEqual(['w1']);

    toggle().click();
    await page.frames(3);
    expect(names().length).toBe(5);
    render(null, start);

    // Five or fewer need no control.
    render(<StartScreen shell={{ ...books, worlds: worlds.slice(0, 5) } as unknown as typeof shell} />, start);
    expect(toggle()).toBeNull();
    render(null, start);
  });

  test('forgets a saved world when asked', async () => {
    await shell.leave();
    await until(() => find('.saved li'));
    expect(button('Continue').textContent).toContain(`Continue test, ${formatYear(shell.worlds[0].year)}`);
    await click('More for test');
    await click('Delete');
    await until(() => !find('.saved'));
    // It can be had back for a moment, and a second time it is let go.
    await click('Undo');
    await until(() => find('.saved li'));
    expect(shell.worlds.length).toBe(1);
    await click('More for test');
    await click('Delete');
    await until(() => !find('.saved'));
    await shell.remove(shell.discarded!.id);
    expect(await vault.list()).toEqual([]);
  });

  test('begins a world where anything can happen, and keeps it that way', async () => {
    await beginNew();
    await page.frames(3);
    expect(session().mode).toBe('wild');
    expect(find('.mode-name')?.textContent).toBe('Anything can happen');
    expect(find('.age')?.textContent).toContain(session().live.wild!.age);
    await session().history.advanceTo(-8000);
    await shell.leave();
    await until(() => find('.saved li'));
    expect((await vault.list())[0].mode).toBe('wild');
    find('.saved .world')!.click();
    await until(() => shell.session);
    expect(session().mode).toBe('wild');
    await shell.leave();
  }, 60_000);

  test('uses a power: opens the bar, aims, asks, does it, and shows what was done', async () => {
    await beginNew();
    await page.frames(3);
    await session().history.advanceTo(-3000);
    await until(() => session().live.year >= -3000 && session().keyframes.frames.length >= 3);
    await key('Escape');
    // No bar until it is asked for, and no powers button is missing from the toolbar.
    expect(find('.powers')).toBeNull();
    await key('g');
    expect(find('.powers')).not.toBeNull();
    expect(all('.powers-group button').map((b) => b.textContent)).toContain('Earthquake');

    // Choosing a power asks for a place.
    await click('Earthquake');
    expect(session().aim).toBe('earthquake');
    expect(find('.aim-hint')?.textContent).toContain('Click where it falls. Esc to cancel.');
    // A click on the sea is not a place for an earthquake.
    expect(session().aimAt({ cell: 0, lon: 0, lat: 0, land: false })).toBe(true);
    expect(session().plan).toBeNull();
    await page.frames(2);
    expect(find('.aim-hint')?.textContent).toContain('needs land');
    // Escape puts the power down again.
    await key('Escape');
    expect(session().aim).toBeNull();

    // A town to aim at.
    const city = session().live.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    await click('Earthquake');
    expect(session().aimAt({ cell: city.cell, lon: cellLon(city.cell), lat: cellLat(city.cell), land: true })).toBe(true);
    await page.frames(3);
    expect(find('.power-card')).not.toBeNull();
    expect(find('.power-card')?.textContent).toContain('Earthquake');
    expect(find('.power-reach')?.textContent).toContain('people');
    // The map marks the chosen spot, and the card's buttons are not part of what scrolls on a low window.
    expect(session().aimSpots).toEqual([{ lon: cellLon(city.cell), lat: cellLat(city.cell) }]);
    expect(find('.power-body')).not.toBeNull();
    expect(find('.power-actions')!.closest('.power-body')).toBeNull();

    // Powers are off in the past, and Cancel leaves the world as it was.
    await click('Cancel');
    expect(find('.power-card')).toBeNull();
    expect(session().acts.length).toBe(0);
    expect(session().aimSpots).toEqual([]);
    await click('Earthquake');
    session().aimAt({ cell: city.cell, lon: cellLon(city.cell), lat: cellLat(city.cell), land: true });
    await page.frames(2);
    await click('Do it');
    await until(() => session().acts.length === 1);
    await page.frames(3);
    expect(find('.power-card')).toBeNull();
    expect(session().acts[0].result.length).toBeGreaterThan(0);
    expect(session().acts[0].title).toContain('earthquake');

    // The chronicle says it, as something the user did, and the herald too.
    const act = session().turning.find((e) => e.act)!;
    expect(act.kind).toBe('act');
    expect(act.text).toContain('You');
    expect(find('.herald.you')).not.toBeNull();
    await click('Chronicle');
    expect(find('.event.act')).not.toBeNull();
    await click('Chronicle');
    // It is pinned in the timeline, apart from the turning points.
    const { paintTimeline } = await import('../src/app/Timeline.tsx');
    const canvas = find('.timeline canvas') as HTMLCanvasElement;
    const pins = paintTimeline(canvas, session(), 800);
    if (canvas.getContext('2d')) expect(pins.some((p) => p.event.act)).toBe(true);

    // In the past the bar is there but off, with a hint to come back.
    session().scrub(-6000);
    await page.frames(3);
    expect(find('.powers-hint')?.textContent).toContain('Return to the present');
    expect((button('Meteor') as HTMLButtonElement).disabled).toBe(true);
    await click('Return to the present');
    await key('g');
    expect(find('.powers')).toBeNull();
    await shell.leave();
  }, 120_000);

  test('groups the powers, aims at two states one after the other, and teaches from a list', async () => {
    await beginNew();
    await page.frames(3);
    await session().history.advanceTo(-1000);
    await until(() => session().live.year >= -1000);
    // Paused, so that every act below is done at one step.
    session().setPace('paused');
    await key('Escape');
    await key('g');
    // Three families, each with its own colour class, wrath first.
    const groups = all('.powers-group');
    expect(groups.map((g) => g.querySelector('.powers-kind')?.textContent)).toEqual(['Wrath', 'Gifts', 'Meddling']);
    expect(groups.map((g) => g.className)).toEqual(['powers-group g-wrath', 'powers-group g-gifts', 'powers-group g-meddling']);
    expect([...groups[1].querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Teach', 'Send someone great']);
    expect([...groups[2].querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Start a war', 'Force a truce', 'Break up an empire', 'Merge two states']);

    // Two states: a land cell of each of the two largest.
    const live = session().live;
    const [a, b] = live.polities.slice().sort((x, y) => y.population - x.population);
    const cellOf = (id: number) => live.cells.polity.findIndex((owner) => owner === id);
    const at = (cell: number, land = true) => ({ cell, lon: cellLon(cell), lat: cellLat(cell), land });
    await click('Start a war');
    expect(find('.aim-hint')?.textContent).toContain('Click the first state.');
    // The sea is no state.
    session().aimAt(at(0, false));
    await page.frames(2);
    expect(find('.aim-hint')?.textContent).toContain('No state holds that place');
    session().aimAt(at(cellOf(a.id)));
    await page.frames(2);
    expect(session().plan).toBeNull();
    expect(session().aimFirst?.cell).toBe(cellOf(a.id));
    expect(session().aimSpots.length).toBe(1);
    expect(find('.aim-hint')?.textContent).toContain(`${a.name}. Now click the second state.`);
    // The same state again is not a second one.
    session().aimAt(at(cellOf(a.id)));
    await page.frames(2);
    expect(find('.aim-hint')?.textContent).toContain('same state');
    session().aimAt(at(cellOf(b.id)));
    await until(() => session().planPreview !== null);
    await page.frames(2);
    expect(session().plan?.other).toBe(cellOf(b.id));
    expect(session().aimSpots.length).toBe(2);
    expect(find('.power-card')?.className).toContain('g-meddling');
    expect(find('.power-about')?.textContent).toContain(a.name);
    expect(find('.power-about')?.textContent).toContain(b.name);
    expect(find('.power-about')?.textContent).toContain('provinces');
    // Esc puts it all down, and the pace is left alone.
    const pace = session().status.pace;
    await key('Escape');
    expect(session().plan).toBeNull();
    expect(session().aimFirst).toBeNull();
    expect(session().aimSpots).toEqual([]);
    expect(session().status.pace).toBe(pace);

    // Teach: the card lists what the place lacks, and Do it waits for a choice.
    const city = live.cities.filter((c) => !c.ruined).sort((x, y) => y.population - x.population)[0];
    await click('Teach');
    session().aimAt(at(city.cell));
    await until(() => session().planOptions !== null);
    await page.frames(2);
    expect(find('.arts')).not.toBeNull();
    expect((button('Do it') as HTMLButtonElement).disabled).toBe(true);
    const art = all('.art-list button.art')[0];
    art.click();
    await until(() => session().planPreview !== null);
    await page.frames(2);
    expect((button('Do it') as HTMLButtonElement).disabled).toBe(false);
    await click('Do it');
    await until(() => session().acts.length === 1);
    await page.frames(3);
    expect(find('.herald.you')?.className).toContain('g-gifts');

    // Then the war, done, in the meddling colour.
    await click('Start a war');
    session().aimAt(at(cellOf(a.id)));
    session().aimAt(at(cellOf(b.id)));
    await until(() => session().planPreview !== null);
    await click('Do it');
    await until(() => session().acts.length === 2);
    await page.frames(3);
    expect(find('.herald.you')?.className).toContain('g-meddling');
    expect(session().turning.filter((e) => e.act).map((e) => e.group)).toEqual(['gifts', 'meddling']);
    // The bar lists what was done, in each family's colour, with a way back from each, long before today.
    await until(() => session().acts.every((a) => session().checkpoints.list.some((c) => c.step === a.step)) && !session().checkpoints.busy);
    session().ui.emit();
    await page.frames(2);
    expect(all('.powers-done li').map((li) => li.className)).toEqual(['g-gifts', 'g-meddling']);
    expect(all('.powers-done button.undo').length).toBe(2);
    expect(find('.powers-done')?.textContent).toContain(session().acts[1].title);
    // Both were done at one step, the world being paused. Undoing the war keeps the gift.
    expect(session().acts[0].step).toBe(session().acts[1].step);
    const before = session().id;
    all('.powers-done button.undo')[1].click();
    await until(() => session().id !== before, 120_000);
    await page.frames(3);
    expect(session().acts.map((a) => a.act.kind)).toEqual(['teach']);
    await shell.leave();
  }, 120_000);


  // Rewinding and branching, in the one page these tests share.
  let originalId = '';
  let parentFrames = 0;


  test('rewind: runs a world a while, keeping checkpoints on the way', async () => {
    for (const w of await vault.list()) await shell.remove(w.id);
    await until(() => !find('.saved'));
    const seed = find('#seed') as HTMLInputElement;
    seed.value = 'branching';
    seed.dispatchEvent(new window.Event('input', { bubbles: true }));
    await page.frames(2);
    (all('.modes input')[1] as HTMLInputElement).click();
    await page.frames(2);
    await beginNew();
    originalId = session().id;
    await session().history.advanceTo(-6000);
    await page.frames(3);
    await until(() => session().checkpoints.list.length >= 5 && !session().checkpoints.busy);
    expect(session().checkpoints.list[0].year).toBeLessThan(-9990);
    parentFrames = session().keyframes.frames.length;
    expect(parentFrames).toBeGreaterThan(5);
  }, 90_000);

  test('rewind: offers a branch when looking back, and makes one at that year', async () => {
    expect(find('.branch-offer')).toBeNull();
    session().scrub(-8000);
    await until(() => session().replay);
    await page.frames(3);
    expect(find('.branch-offer')).not.toBeNull();
    await click('Branch from here');
    await until(() => session().id !== originalId, 60_000);
    await page.frames(3);

    // A new world, paused where the old one was looked at, which is not the original.
    expect(session().parent).toEqual({ id: originalId, year: expect.any(Number) });
    expect(session().parent!.year).toBeLessThanOrEqual(-7990);
    expect(session().parent!.year).toBeGreaterThan(-8200);
    expect(session().status.pace).toBe('paused');
    expect(session().live.year).toBe(session().parent!.year);
    expect(session().replay).toBeNull();
    // It is saved as a world of its own, named for where it began.
    const listed = await vault.list();
    expect(listed.length).toBe(2);
    expect(listed.find((w) => w.id === session().id)?.parent?.id).toBe(originalId);
    expect(find('.branch-banner')?.textContent).toContain('branched from');
    expect(find('.branch-banner')?.textContent).toContain(formatYear(session().parent!.year));

    // The timeline before the branch is the original's, kept as it was.
    expect(session().keyframes.frames.length).toBeGreaterThan(1);
    expect(session().keyframes.frames.length).toBeLessThan(parentFrames);
    expect(session().series.years.length).toBeGreaterThan(3);
    // Its statistics hold the moment it began, so that Compare need not guess across it.
    expect(session().series.years.at(-1)).toBe(session().parent!.year);
    // The original is the way it was left, and nothing the branch does reaches it.
    expect((await vault.load(originalId))!.meta.year).toBeGreaterThanOrEqual(-6000);
  }, 120_000);

  test('rewind: runs on, and compares with the original', async () => {
    const branchYear = session().live.year;
    await session().history.advanceTo(branchYear + 400);
    await page.frames(3);
    await click('Close');
    expect(find('.branch-banner')).toBeNull();
    session().openSheet('compare');
    await until(() => find('.compare'));
    await until(() => find('.compare .verdict'));
    expect(find('.compare')?.textContent).toContain('Branched');
    expect(all('.compare table tr').length).toBeGreaterThanOrEqual(5);
    expect(find('.compare .verdict')?.textContent?.length).toBeGreaterThan(10);
    expect(find('.compare svg')).not.toBeNull();
    // No acts yet in this build, so no row for them.
    expect(find('.compare')?.textContent).not.toContain('Acts');

    // A branch of this branch says which world it came from, not only the seed all three share.
    const first = session().id;
    session().openSheet(null);
    session().scrub(branchYear + 200);
    await until(() => session().replay);
    await page.frames(3);
    await click('Branch from here');
    await until(() => session().id !== first, 60_000);
    await page.frames(3);
    expect(session().parent).toEqual({ id: first, year: expect.any(Number), line: [branchYear] });
    const from = `"branching, branch from ${formatYear(branchYear)}"`;
    expect(find('.branch-banner')?.textContent).toContain(`branched from ${from}`);
    session().openSheet('compare');
    await until(() => find('.compare .verdict'));
    expect(find('.sheet')?.textContent).toContain(`from ${from}`);
    // The two are the same up to where one stands, so their numbers are too.
    const people = all('.compare .cmp-table tr').find((row) => row.querySelector('th')?.textContent === 'People')!;
    const [then, now] = [...people.querySelectorAll('td')].map((td) => td.textContent);
    expect(now).toBe(then!);
    expect(find('.compare .verdict')?.textContent).toContain('still the same');
    const second = session().id;
    await click('Open the original');
    await until(() => shell.session && session().id === first, 60_000);
    await shell.remove(second);
    session().openSheet('compare');
    await until(() => find('.compare .verdict'));
  }, 120_000);

  test('rewind: opens the original, which lists its branch, and a branch can be deleted', async () => {
    const branchId = session().id;
    await click('Open the original');
    await until(() => shell.session && session().id === originalId, 60_000);
    await page.frames(3);
    expect(session().parent).toBeUndefined();
    expect(session().live.year).toBeGreaterThanOrEqual(-6000);
    session().openSheet('menu');
    await page.frames(3);
    expect(find('.sheet')?.textContent).toContain('Branches of this world');
    await shell.leave();
    await until(() => find('.saved li'));
    // The branch is listed under its original.
    expect(all('.saved li').length).toBe(2);
    expect(all('.saved li')[1].classList.contains('branch')).toBe(true);
    await shell.remove(branchId);
    await until(() => all('.saved li').length === 1);
    expect((await vault.load(originalId))?.checkpoints?.length).toBeGreaterThan(3);
    expect(await vault.load(branchId)).toBeNull();
  }, 60_000);

  test('acts and rewind: a branch before an act has none, compares, undoes, and the original keeps it', async () => {
    for (const w of await vault.list()) await shell.remove(w.id);
    await until(() => !find('.saved'));
    const seed = find('#seed') as HTMLInputElement;
    seed.value = 'acting';
    seed.dispatchEvent(new window.Event('input', { bubbles: true }));
    await page.frames(2);
    (all('.modes input')[1] as HTMLInputElement).click();
    await page.frames(2);
    await beginNew();
    const original = session().id;
    await session().history.advanceTo(-3500);
    await until(() => session().live.year >= -3500 && session().keyframes.frames.length >= 3);
    session().setPace('paused');
    const city = session().live.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    session().choose('meteor');
    session().aimAt({ cell: city.cell, lon: cellLon(city.cell), lat: cellLat(city.cell), land: true });
    await page.frames(2);
    await click('Do it');
    await until(() => session().acts.length === 1);
    const record = session().acts[0];
    // A checkpoint was taken just before it, and the Today card can offer to go back to it.
    await until(() => session().checkpoints.list.some((c) => c.step === record.step) && !session().checkpoints.busy);
    await session().history.advanceTo(record.year + 250);
    await page.frames(3);
    session().today = true;
    session().ui.emit();
    await page.frames(3);
    expect(find('.turns.acts')?.textContent).toContain('What you did');
    expect(find('.turns.acts button.undo')?.textContent).toBe('Undo: branch from just before it');
    session().today = false;
    session().ui.emit();

    // Look back to before it and branch: the branch has no meteor, and says its powers work.
    session().scrub(record.year - 30);
    await until(() => session().replay);
    await page.frames(3);
    await click('Branch from here');
    await until(() => session().id !== original, 120_000);
    await page.frames(3);
    expect(session().acts.length).toBe(0);
    expect(find('.branch-banner')?.textContent).toContain('Your powers work in this world too. Press G.');
    const branch = session().id;
    await session().history.advanceTo(record.year + 100);
    await page.frames(3);
    expect(session().acts.length).toBe(0);

    // The branch's own population path: the original lost people to the meteor, the branch did not.
    session().openSheet('compare');
    await until(() => find('.compare .verdict'));
    expect(find('.compare .verdict')?.textContent).toContain(`Only the original had ${record.title.charAt(0).toLowerCase()}${record.title.slice(1)}`);
    const rows = all('.compare table tr').map((r) => r.textContent ?? '');
    expect(rows.some((r) => r.includes('What you did') && r.includes('none') && r.includes('one:'))).toBe(true);
    await click('Open the original');
    await until(() => shell.session && session().id === original, 60_000);
    await page.frames(3);
    expect(session().acts.map((a) => a.step)).toEqual([record.step]);

    // Undo from the Today card: a branch from the checkpoint just before the act, with none done.
    session().today = true;
    session().ui.emit();
    await page.frames(3);
    await click('Undo: branch from just before it');
    await until(() => session().id !== original, 120_000);
    await page.frames(3);
    expect(session().acts.length).toBe(0);
    expect(session().live.year).toBe(record.year);
    expect(session().parent).toEqual({ id: original, year: record.year });
    const undone = session().id;
    await shell.switchTo(original);
    await until(() => shell.session && session().id === original, 60_000);
    expect(session().acts.map((a) => a.step)).toEqual([record.step]);

    // A world saved without checkpoints can be rebuilt, and the acts are done again on the way.
    const { rebuildPast } = await import('../src/app/rebuild.ts');
    session().checkpoints.cutAfter(-99999);
    expect(session().checkpoints.list.length).toBe(0);
    await rebuildPast(shell, session());
    expect(session().rebuilding).toBeNull();
    await until(() => session().checkpoints.list.length > 3);
    expect(session().checkpoints.list.some((c) => c.step === record.step)).toBe(true);
    await shell.leave();
    await shell.remove(branch);
    await shell.remove(undone);
  }, 600_000);

  test('blesses the person followed, and the world keeps it', async () => {
    await beginNew();
    await page.frames(3);
    await session().history.advanceTo(-3000);
    await until(() => session().live.year >= -3000);
    await key('Escape');
    const city = session().live.cities.filter((c) => !c.ruined).sort((a, b) => b.population - a.population)[0];
    session().meet(city.cell);
    await until(() => find('.hs-dossier'), 60_000);
    const dossier = () => find('.hs-dossier')!;
    const name = dossier().querySelector('h2')!.textContent!;
    const first = name.split(' ')[0];
    const before = Number(dossier().dataset.death);

    // The Fate action offers blessings and curses.
    await click('Fate');
    expect(find('.hs-fate-card')?.getAttribute('aria-label')).toBe(`The fate of ${name}`);
    const groups = all('.hs-fate-group').map((g) => [g.querySelector('h4')!.textContent, [...g.querySelectorAll('button')].map((b) => b.textContent)]);
    expect(groups).toEqual([
      ['Bless', ['A long life', 'Many children', 'Good health']],
      ['Curse', ['An early death', 'No children', 'A sickly life']],
    ]);
    // It asks first, and Back changes nothing.
    await click('A long life');
    expect(find('.hs-fate-card h4')?.textContent).toBe(`Bless ${first} with a long life?`);
    expect(find('.hs-fate-card')?.textContent).toContain('about 25 years later');
    await click('Back');
    expect(session().acts.length).toBe(0);
    await click('A long life');
    await click('Do it');
    await until(() => find('.hs-fate-card.done'));
    expect(find('.hs-fate-card.done')?.textContent).toContain(`You blessed ${first} with a long life in`);

    // The act is the world's: recorded, told as something the user did, in its own colour.
    expect(session().acts.length).toBe(1);
    expect(session().acts[0].act).toEqual(expect.objectContaining({ kind: 'fate', fate: 'long-life', name }));
    const event = session().history.events.find((e) => e.group === 'fate')!;
    expect(event.act).toBe(true);
    expect(event.text).toContain(`You blessed ${name}`);
    expect(event.text).toContain('with a long life.');
    // The life has changed for real, and says so.
    const after = Number(dossier().dataset.death);
    expect(after - before).toBeGreaterThan(21.9);
    expect(after - before).toBeLessThan(28.1);
    expect(find('.hs-fate-mark.bless')?.textContent).toContain('Blessed by you with a long life');
    await click('Life');
    expect(find('.hs-life')?.textContent).toContain('Blessed by you with a long life.');
    // The same blessing again is not offered.
    await click('Close');
    await click('Fate');
    expect((button('A long life') as HTMLButtonElement).disabled).toBe(true);
    expect(button('A long life').title).toContain('already blessed with a long life');
    await click('Cancel');
    // The register keeps the changed life.
    const kept = JSON.parse(session().register.serialize());
    expect(kept.version).toBe(2);
    expect(kept.people.some((row: unknown[]) => row[4] === name && Array.isArray(row[15]) && (row[15] as { fate: string }[])[0].fate === 'long-life')).toBe(true);

    await click('Close person details');
    shell.camera.flyTo(shell.camera.lon, shell.camera.lat, 40, 0);
    await until(() => !session().near.close);
    await click('Chronicle');
    expect(find('.event.act.g-fate')).not.toBeNull();
    await click('Chronicle');
    const { paintTimeline } = await import('../src/app/Timeline.tsx');
    const canvas = find('.timeline canvas') as HTMLCanvasElement;
    if (canvas.getContext('2d')) expect(paintTimeline(canvas, session(), 800).some((p) => p.event.group === 'fate')).toBe(true);

    // The fate is in the lists of what was done, in violet, with Undo; the Today card too.
    const followedId = session().register.followed().find((f) => f.name === name)!.id;
    const book = session().register as unknown as { get(id: string): { death: number | null; fates?: unknown[] } | undefined };
    expect(book.get(followedId)!.death).toBe(after);
    await key('g');
    await until(() => session().checkpoints.list.some((c) => c.step === session().acts[0].step) && !session().checkpoints.busy);
    session().today = true;
    session().ui.emit();
    await page.frames(3);
    expect(all('.powers-done li').map((li) => li.className)).toEqual(['g-fate']);
    expect(all('.turns.acts li.g-fate').length).toBeGreaterThanOrEqual(2);
    expect(find('.powers-done')?.textContent).toContain(`${name} blessed with a long life`);
    // Undo: a branch from just before the fate, where the life is the one it was.
    const blessedWorld = session().id;
    find('.powers-done button.undo')!.click();
    await until(() => session().id !== blessedWorld, 120_000);
    await page.frames(3);
    expect(session().acts.length).toBe(0);
    // The world it came from keeps its blessing.
    expect(book.get(followedId)!.death).toBe(after);
    const branchBook = session().register as unknown as typeof book;
    expect(branchBook.get(followedId)!.death).toBe(before);
    expect(branchBook.get(followedId)!.fates).toBeUndefined();
    await shell.leave();
  }, 240_000);

  test('raised no errors on the way', () => {
    expect(errors).toEqual([]);
  });
});
