/**
 * The stand-in history is not the real engine, but the interface is built against it: it has to
 * keep the contract, repeat itself from a seed, and survive a save.
 */
import { describe, expect, test } from 'bun:test';
import { createStandinHistory } from '../src/app/standin/history.ts';
import { createRegister } from '../src/app/standin/street.tsx';
import { readEarth } from '../src/earth/node.ts';
import { Flag } from '../src/shared/earth.ts';
import { CELLS, cellAt } from '../src/shared/grid.ts';
import { START_YEAR } from '../src/shared/time.ts';
import type { HistoryUpdate, WorldSnapshot } from '../src/shared/world.ts';

const earth = readEarth();
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A few numbers that differ if two worlds differ anywhere that matters. */
function print(world: WorldSnapshot, derived = true): string {
  let people = 0;
  let owned = 0;
  let farmed = 0;
  for (let c = 0; c < CELLS; c++) {
    people += world.cells.population[c];
    owned += world.cells.polity[c] * (c % 97);
    farmed += world.cells.farmed[c];
  }
  const kept = [world.year, Math.round(people), owned, world.cities.length, world.polities.map((p) => p.name).join(), Math.round(world.stats.population)];
  // Worked land and routes are worked out afresh after a save, a part at a time while running:
  // they agree only between two worlds that ran the same way.
  return (derived ? [...kept, farmed, world.routes.length] : kept).join(' | ');
}

describe('the stand-in history', () => {
  test('starts ten thousand years before the common era, with foragers and no states', () => {
    const history = createStandinHistory(earth, { seed: 'test' });
    const world = history.snapshot;
    expect(history.status).toEqual({ year: START_YEAR, pace: 'paused', finished: false });
    expect(world.year).toBe(START_YEAR);
    expect(world.polities.length).toBe(0);
    expect(world.stats.population).toBeGreaterThan(1e6);
    expect(world.stats.population).toBeLessThan(2e7);
    expect(world.cells.population.length).toBe(CELLS);
    // Nobody lives in the sea, or yet on the islands people had not reached.
    expect(world.cells.population[cellAt(-30, 30)]).toBe(0);
    expect(world.cells.population[cellAt(175.5, -39)]).toBe(0);
    expect(world.cells.population[cellAt(36, 33.5)]).toBeGreaterThan(0);
    history.dispose();
    }, 30_000);

  test('tells the same history twice from one seed, and another from another', async () => {
    const a = createStandinHistory(earth, { seed: 'test' });
    const b = createStandinHistory(earth, { seed: 'test' });
    const c = createStandinHistory(earth, { seed: 'other' });
    await Promise.all([a.advanceTo(-9400), b.advanceTo(-9400), c.advanceTo(-9400)]);
    expect(a.snapshot.year).toBe(-9399);
    expect(print(a.snapshot)).toBe(print(b.snapshot));
    expect(print(a.snapshot)).not.toBe(print(c.snapshot));
    expect(a.events).toEqual(b.events);
    for (const history of [a, b, c]) history.dispose();
  }, 60_000);

  test('runs by the clock, tells its listeners and stops when paused', async () => {
    const history = createStandinHistory(earth, { seed: 'test' });
    const updates: HistoryUpdate[] = [];
    const off = history.subscribe((update) => updates.push(update));
    history.setPace('max');
    expect(history.status.pace).toBe('max');
    await wait(900);
    history.setPace('paused');
    const year = history.status.year;
    expect(year).toBeGreaterThan(START_YEAR + 20);
    expect(updates.length).toBeGreaterThan(5);
    expect(updates.some((u) => u.snapshot)).toBe(true);
    // The last word after a pause carries the world as it stands.
    expect(history.snapshot.year).toBe(year);
    const told = updates.length;
    await wait(150);
    expect(updates.length).toBe(told);
    expect(history.status.year).toBe(year);
    off();
    history.setPace('watch');
    await wait(100);
    history.setPace('paused');
    expect(updates.length).toBe(told);
    history.dispose();
  }, 30_000);

  test('grows states, answers for a place, and carries on from a save', async () => {
    const history = createStandinHistory(earth, { seed: 'test' });
    await history.advanceTo(-3900);
    const world = history.snapshot;
    expect(world.polities.length).toBeGreaterThan(10);
    expect(world.cities.length).toBeGreaterThan(300);
    expect(world.routes.length).toBeGreaterThan(300);
    expect(history.events.length).toBeGreaterThan(50);
    for (let i = 1; i < history.events.length; i++) expect(history.events[i].year).toBeGreaterThanOrEqual(history.events[i - 1].year);

    // Every state named in a cell is in the list, and every city stands on land.
    const ids = new Set(world.polities.map((p) => p.id));
    for (let c = 0; c < CELLS; c += 13) if (world.cells.polity[c]) expect(ids.has(world.cells.polity[c])).toBe(true);
    for (const city of world.cities) expect(earth.flags[city.cell] & Flag.Land).toBeTruthy();

    const capital = world.cities.find((c) => c.capital && !c.ruined)!;
    const place = await history.place(capital.cell);
    expect(place.cell).toBe(capital.cell);
    expect(place.year).toBe(world.year);
    expect(place.population).toBeCloseTo(world.cells.population[capital.cell], 0);
    expect(place.polity?.id).toBe(world.cells.polity[capital.cell]);
    expect(place.settlement).not.toBeNull();
    expect(place.economy.farmShare + place.economy.industryShare + place.economy.serviceShare).toBeCloseTo(1, 5);
    expect(place.techniques).toContain('farming');

    const somewhere = await history.somewhere(7);
    expect(world.cells.population[somewhere]).toBeGreaterThan(0);
    expect(await history.somewhere(7)).toBe(somewhere);

    const saved = await history.save();
    const again = createStandinHistory(earth, { seed: 'test', saved });
    expect(again.status.year).toBe(history.status.year);
    expect(print(again.snapshot, false)).toBe(print(world, false));
    expect(again.events).toEqual(history.events);
    expect(again.snapshot.routes.length).toBeGreaterThan(300);
    // From there it runs on. Worked land is rebuilt on loading, so the two worlds drift apart a
    // little: the stand-in promises a world that carries on, not the very same one.
    await Promise.all([history.advanceTo(-3850), again.advanceTo(-3850)]);
    expect(again.snapshot.year).toBe(history.snapshot.year);
    expect(again.snapshot.stats.population / history.snapshot.stats.population).toBeCloseTo(1, 2);
    expect(again.events.length).toBeGreaterThan(history.events.length - 10);
    history.dispose();
    again.dispose();
  }, 120_000);
});

describe('the stand-in register', () => {
  test('keeps who is followed through a save', () => {
    const register = createRegister('test') as ReturnType<typeof createRegister> & { follow(person: { id: string; name: string; cell: number; born: number; died: number; note: string }): void };
    let told = 0;
    const off = register.subscribe(() => told++);
    register.follow({ id: 'a', name: 'Ama', cell: 5, born: -3920, died: -1, note: 'potter' });
    register.follow({ id: 'b', name: 'Bel', cell: 6, born: -3910, died: -1, note: 'herder' });
    register.follow({ id: 'a', name: 'Ama', cell: 5, born: -3920, died: -1, note: 'potter' });
    expect(told).toBe(2);
    const again = createRegister('test', register.serialize());
    expect(again.followed().map((p) => p.name)).toEqual(['Ama', 'Bel']);
    again.forget('a');
    expect(again.followed().map((p) => p.name)).toEqual(['Bel']);
    off();
    register.forget('b');
    expect(told).toBe(2);
  });
});
