import { describe, expect, test } from 'bun:test';
import { Camera, wrapLon } from '../src/atlas/camera.ts';
import { project, unproject, type Globe } from '../src/atlas/globe.ts';
import { ORBIT_HEIGHT, buildRoutes } from '../src/atlas/scene.ts';

const RAD = Math.PI / 180;
const globe = (curl: number, lon = 15, lat = 20, scale = 6): Globe => ({ curl, lon, lat, scale, stretch: 1 });

function camera(width = 1920, height = 1080): Camera {
  const c = new Camera();
  c.resize(width, height);
  c.view = { lon: 15, lat: 0, scale: c.minScale };
  c.update(0);
  return c;
}

function run(c: Camera, seconds = 3): void {
  for (let i = 0; i < seconds * 60; i++) c.update(1 / 60);
}

describe('the projection', () => {
  test('is the flat map when nothing is curled', () => {
    const p = project(globe(0), 45, -10);
    expect(p).toEqual({ x: 30 * 6, y: -30 * 6, facing: 1 });
    // And barely differs from it just past flat.
    const near = project(globe(0.003), 45, -10);
    expect(Math.abs(near.x - p.x)).toBeLessThan(1);
    expect(Math.abs(near.y - p.y)).toBeLessThan(1);
  });

  test('never moves the middle of the view', () => {
    for (const curl of [0, 0.1, 0.5, 0.9, 1]) {
      const p = project(globe(curl, -70, 55), -70, 55);
      expect(p.x).toBeCloseTo(0, 9);
      expect(p.y).toBeCloseTo(0, 9);
      expect(p.facing).toBeCloseTo(1, 9);
    }
  });

  test('is a globe when fully curled: the quarter turn is on the rim, the far side is hidden', () => {
    const g = globe(1, 0, 0);
    const radius = 6 / RAD;
    const rim = project(g, 90, 0);
    expect(rim.x).toBeCloseTo(radius, 6);
    expect(rim.facing).toBeCloseTo(0, 6);
    expect(project(g, 0, 90).y).toBeCloseTo(radius, 6);
    expect(project(g, 170, 5).facing).toBeLessThan(0);
    expect(unproject(g, radius * 1.01, 0)).toBeNull();
  });

  test('takes a point of the screen back to the place it came from, at every stage', () => {
    for (const curl of [0, 0.2, 0.5, 0.8, 1]) {
      for (const [lon, lat] of [
        [0, 0],
        [175, 40],
        [-120, -65],
      ]) {
        const g = globe(curl, lon, lat);
        for (let dx = -60; dx <= 60; dx += 30) {
          for (let dy = -40; dy <= 40; dy += 20) {
            const place: [number, number] = [wrapLon(lon + dx), Math.max(-85, Math.min(85, lat + dy))];
            const p = project(g, ...place);
            if (p.facing < 0.1) continue;
            const back = unproject(g, p.x, p.y)!;
            expect(wrapLon(back[0] - place[0])).toBeCloseTo(0, 5);
            expect(back[1]).toBeCloseTo(place[1], 5);
          }
        }
      }
    }
  });
});

describe('from map to planet and back', () => {
  test('one turn of the wheel past the whole world makes the planet, one turn in unrolls it', () => {
    const c = camera();
    c.zoomAt(960, 540, 0.85);
    run(c);
    expect(c.curl).toBe(1);
    expect(c.scale).toBeCloseTo(c.globeScale, 3);
    c.zoomAt(960, 540, 1.17);
    run(c);
    expect(c.curl).toBe(0);
    expect(c.scale).toBeCloseTo(c.minScale, 3);
    expect(c.lon).toBeCloseTo(15, 5);
  });

  test('a touch beyond the map springs back to it', () => {
    const c = camera();
    c.zoomAt(960, 540, 0.97);
    run(c);
    expect(c.curl).toBe(0);
  });

  test('changes without a jump at any step', () => {
    const c = camera();
    let last = { curl: 0, px: c.px, y: c.toScreen(80, 30) };
    for (let i = 0; i <= 200; i++) {
      c.view = { lon: 15, lat: 0, scale: c.minScale * (1 - i / 200) + c.outerScale * (i / 200) };
      const now = { curl: c.curl, px: c.px, y: c.toScreen(80, 30) };
      expect(now.curl).toBeGreaterThanOrEqual(last.curl);
      expect(Math.abs(now.px - last.px)).toBeLessThan(0.2);
      expect(Math.hypot(now.y[0] - last.y[0], now.y[1] - last.y[1])).toBeLessThan(12);
      last = now;
    }
    expect(last.curl).toBe(1);
  });

  test('keeps you over what you were looking at', () => {
    const c = camera();
    c.view = { lon: 105, lat: 34, scale: 30 };
    for (let i = 0; i < 30; i++) {
      c.zoomAt(960, 540, 0.83);
      run(c, 0.05);
    }
    run(c);
    expect(c.curl).toBe(1);
    expect(c.lon).toBeCloseTo(105, 1);
    expect(c.lat).toBeCloseTo(34, 1);
  });

  test('grows about the place under the pointer', () => {
    const c = camera();
    c.view = { lon: 20, lat: 10, scale: c.globeScale };
    const aim = c.see(1150, 420)!;
    for (let i = 0; i < 16; i++) {
      c.zoomAt(1150, 420, 1.2);
      run(c, 0.07);
    }
    run(c);
    expect(c.curl).toBe(0);
    const under = c.toWorld(1150, 420);
    expect(Math.abs(wrapLon(under[0] - aim[0]))).toBeLessThan(2);
    expect(Math.abs(under[1] - aim[1])).toBeLessThan(2);
  });

  test('stays as far along when the window changes size', () => {
    const c = camera();
    c.view = { lon: 0, lat: 40, scale: c.globeScale };
    c.resize(900, 1200);
    expect(c.curl).toBe(1);
    expect(c.lat).toBeCloseTo(40, 5);
    c.view = { lon: 0, lat: 0, scale: c.minScale };
    c.resize(2400, 1300);
    expect(c.curl).toBe(0);
  });
});

describe('the planet', () => {
  const planet = (lon = 15, lat = 20): Camera => {
    const c = camera();
    c.view = { lon, lat, scale: c.globeScale };
    return c;
  };

  test('is picked on its near side, and space is nobody place', () => {
    const c = planet();
    const [x, y] = c.toScreen(30, 35);
    const at = c.see(x, y)!;
    expect(at[0]).toBeCloseTo(30, 5);
    expect(at[1]).toBeCloseTo(35, 5);
    expect(c.see(100, 100)).toBeNull();
    expect(c.locate(-165, -20).facing).toBeLessThan(0);
  });

  test('spins under a drag, glides on, and stays still if held before letting go', () => {
    const c = planet();
    c.grab(960, 540);
    for (let i = 1; i <= 10; i++) {
      c.update(1 / 60);
      c.drag(960 + i * 10, 540 + i * 5, 1 / 60);
    }
    expect(c.lon).toBeLessThan(0);
    expect(c.lat).toBeGreaterThan(25);
    const released = c.lon;
    c.release();
    run(c, 2);
    expect(c.lon).toBeLessThan(released - 5);

    c.grab(960, 540);
    c.drag(1000, 540, 1 / 60);
    run(c, 0.5);
    c.release();
    const held = c.lon;
    run(c, 1);
    expect(c.lon).toBe(held);
  });

  test('cannot be tipped over a pole', () => {
    const c = planet();
    c.panBy(0, -100000);
    expect(c.lat).toBeLessThanOrEqual(85);
    expect(c.lat).toBeGreaterThan(80);
  });

  test('is turned by the arrow keys', () => {
    const c = planet(15, 0);
    c.panBy(140, 0);
    expect(c.lon).toBeGreaterThan(30);
    c.panBy(0, -110);
    expect(c.lat).toBeGreaterThan(10);
  });

  test('is flown down from to any place', () => {
    const c = planet(-120, 40);
    c.inset = { top: 56, right: 0, bottom: 92, left: 350 };
    c.flyTo(139, 36, 34, 1.6);
    run(c, 4);
    expect(c.curl).toBe(0);
    const [lon, lat] = c.toWorld(...c.focus);
    expect(lon).toBeCloseTo(139, 2);
    expect(lat).toBeCloseTo(36, 2);
  });

  test('is not passed through on a flight across the flat map', () => {
    const c = camera();
    c.view = { lon: -100, lat: 40, scale: 60 };
    c.flyTo(100, -20, 60, 1.5);
    for (let i = 0; i < 240; i++) {
      c.update(1 / 60);
      expect(c.curl).toBe(0);
    }
  });

  test('comes back as it was saved', () => {
    const c = planet(100, 47);
    const other = camera();
    other.view = c.view;
    expect(other.view).toEqual(c.view);
    expect(other.curl).toBe(1);
  });
});

describe('the climb to orbit', () => {
  test('rises off the planet, while everything else stays on the ground', () => {
    const points = [0, 0, 2, 2.5, 6, 4.6, 12, 5.8, 20, 6.2];
    const scene = buildRoutes(
      [
        { kind: 'space', weight: 1, points },
        { kind: 'rail', weight: 1, points },
      ],
      { samples: 24, maxRows: 10, maxMarkers: 100 },
    );
    const up = scene.segments.space;
    expect(up[6]).toBe(0);
    for (let o = 0; o < up.length; o += 8) {
      expect(up[o + 7]).toBeGreaterThan(up[o + 6]);
      if (o) expect(up[o + 6]).toBe(up[o - 1]);
    }
    expect(up[up.length - 1]).toBeCloseTo(ORBIT_HEIGHT, 6);
    expect(scene.segments.rail.filter((_, i) => i % 8 >= 6).every((v) => v === 0)).toBe(true);
  });
});
