/** On a phone the panels lie over the map: what the camera flies to must come out in the part they leave free. */
import { describe, expect, test } from 'bun:test';
import { type Covering, insets } from '../src/app/insets.ts';
import { Camera } from '../src/atlas/camera.ts';

const phone = { width: 380, height: 780, sitting: false, chronicle: false, beside: false, street: false };
/** Where the panel that comes up from the foot begins, as the styles lay it out. */
const panelTop = (c: Covering) => (c.street ? (c.beside ? c.height * 0.62 - 148 : 564) : c.beside ? c.height * 0.48 - 8 : 621);

function arrives(covering: Covering, scale: number, late = false): [number, number] {
  const camera = new Camera();
  camera.resize(covering.width, covering.height);
  camera.view = { lon: 5, lat: 48, scale: 20 };
  // A panel may come up before the flight sets out, or on the way.
  if (!late) camera.clear(insets(covering));
  camera.flyTo(83, 25.5, scale, 1.6);
  for (let i = 0; i < 20; i++) camera.update(1 / 60);
  if (late) camera.clear(insets(covering));
  for (let i = 0; i < 900; i++) camera.update(1 / 60);
  expect(camera.scale).toBeCloseTo(scale, 0);
  return camera.toScreen(83, 25.5);
}

describe('flying to a place on a phone', () => {
  const cases: [string, Partial<Covering>, number][] = [
    ['with nothing open', {}, 60],
    ['with a people followed', { followed: true }, 60],
    ['with its panel open', { beside: true }, 60],
    ['with the chronicle open', { chronicle: true }, 60],
    ['down to its streets', { street: true }, 48000],
    ['to follow someone there', { street: true, beside: true }, 48000],
  ];
  for (const [name, change, scale] of cases) {
    for (const late of [false, true]) {
      test(`${name}${late ? ', when the panel comes up on the way' : ''}, it is not behind a panel`, () => {
        for (const width of [320, 360, 380, 430]) {
          for (const height of [640, 780, 900]) {
            const covering = { ...phone, ...change, width, height };
            const [x, y] = arrives(covering, scale, late);
            expect(Math.abs(x - width / 2)).toBeLessThan(2);
            expect(y).toBeGreaterThan(100);
            // The strip of the followed ends at 374; on the lowest windows there is hardly room under it.
            if (covering.followed && height >= 780) expect(y).toBeGreaterThan(374);
            expect(y).toBeLessThan(panelTop({ ...covering, beside: covering.beside || covering.chronicle }) - 20);
          }
        }
      });
    }
  }

  test('a place tapped low on the map is brought out from under its panel, and one in the open stays put', () => {
    for (const [name, scale, change] of [['planet', 0.7, {}], ['whole map', 1.2, {}], ['region', 30, {}], ['country', 4000, {}], ['streets', 24000, { street: true }]] as const) {
      for (const height of [640, 780, 900]) {
        const camera = new Camera();
        camera.resize(380, height);
        camera.flyTo(20, 10, scale, 0);
        for (let i = 0; i < 60; i++) camera.update(1 / 60);
        const before = camera.scale;
        const covering = { ...phone, ...change, height, beside: true };
        camera.clear(insets(covering));
        const tapped = camera.see(210, height * 0.6)!;
        expect([name, tapped !== null]).toEqual([name, true]);
        camera.uncover(...tapped);
        for (let i = 0; i < 300; i++) camera.update(1 / 60);
        const [x, y] = camera.toScreen(...tapped);
        expect([name, height, y < panelTop(covering) - 15, y > 100, x > 20 && x < 360]).toEqual([name, height, true, true, true]);
        expect(camera.scale).toBeCloseTo(before, 6);
        const still = [camera.lon, camera.lat];
        camera.uncover(...tapped);
        for (let i = 0; i < 60; i++) camera.update(1 / 60);
        expect(Math.hypot(camera.lon - still[0], camera.lat - still[1]) * camera.px).toBeLessThan(height === 640 ? 12 : 2);
      }
    }
  });

  test('a wide window is as it was', () => {
    const wide = { ...phone, width: 1440, height: 860 };
    expect(insets(wide)).toEqual({ top: 56, bottom: 92, left: 0, right: 0 });
    expect(insets({ ...wide, beside: true, street: true })).toEqual({ top: 56, bottom: 92, left: 0, right: 372 });
    expect(insets({ ...wide, chronicle: true })).toEqual({ top: 56, bottom: 92, left: 350, right: 0 });
    expect(insets({ ...wide, sitting: true, beside: true })).toEqual({ top: 56, bottom: 176, left: 0, right: 0 });
    expect(insets({ ...wide, sitting: true, followed: true })).toEqual({ top: 110, bottom: 176, left: 0, right: 0 });
    expect(insets({ ...wide, width: 700, beside: true })).toEqual({ top: 56, bottom: 92, left: 0, right: 0 });
  });
});
