/** The road to a war and home again as the map shows it: how far, how long, and where along it. */
import { describe, expect, test } from 'bun:test';
import { along, framing, joined, measure, travel, walkSeconds } from '../src/app/journey.ts';

// Two degrees east along the equator, then one north, the last stretch over water.
const way = [10, 0, 0, 12, 0, 0, 12, 1, 1];

describe('a journey on the map', () => {
  test('is measured along the way, and over water', () => {
    const road = measure(way);
    expect(road.km).toBeCloseTo(333.6, 0);
    expect(road.wet).toBeCloseTo(111.2, 0);
    expect(along(road, 0)).toMatchObject({ lon: 10, lat: 0, wet: false, passed: 0 });
    expect(along(road, road.km / 3).lon).toBeCloseTo(11, 3);
    expect(along(road, road.km)).toMatchObject({ lon: 12, lat: 1, wet: true, passed: 1 });
    expect(along(road, road.km * 2).lat).toBe(1);
  });

  test('takes as long as its age would', () => {
    expect(travel(340, 0, 'iron')).toBe('About 340 km, some 14 days on foot.');
    expect(travel(24, 0, 'bronze')).toBe('About 25 km, a day on foot.');
    expect(travel(3000, 2800, 'powder')).toBe('About 3,000 km, some 27 days under sail.');
    expect(travel(900, 300, 'rifle')).toBe('About 900 km, some 4 days by train and by steamer.');
    expect(travel(2400, 0, 'bronze')).toBe('About 2,400 km, some 4 months on foot.');
    expect(walkSeconds(20)).toBeLessThan(walkSeconds(900));
    expect(walkSeconds(40_000)).toBe(13);
  });

  test('is walked in parts as one, and back again, and carries on round the planet', () => {
    const on = [-348, 1, 0, -347, 1, 0];
    expect(joined([way, on], false)).toEqual([...way, 12, 1, 0, 13, 1, 0]);
    expect(joined([way, on], true).slice(0, 6)).toEqual([13, 1, 0, 12, 1, 0]);
    expect(joined([way], false)).toEqual(way);
  });

  test('is framed whole, short of where the towns are drawn', () => {
    const none = { top: 0, right: 0, bottom: 0, left: 0 };
    const view = framing(way, 1000, 800, none, 1800, 3);
    expect(view.lon).toBe(11);
    expect(view.lat).toBe(0.5);
    expect(view.scale).toBeCloseTo(350, 0);
    expect(framing([10, 0, 0, 10.01, 0, 0], 1000, 800, none, 1800, 3).scale).toBe(1800);
    expect(framing([-170, 0, 0, 170, 0, 0], 1000, 800, none, 1800, 3).scale).toBe(3);
  });
});
