/**
 * The ships of a fleet, in the build of their age and the colour of their state: galleys under oar and
 * one square sail, tall ships with a row of guns, ironclads, and the warships of now and after.
 */
import type { Arms } from '../shared/war.ts';
import { type Brush, line, oval, poly, rect } from './draw.ts';
import { crate, hull, lying } from './movingArt.ts';
import { type Sprite, sprite } from './warSprites.ts';
import { colours, type Dye } from './wear.ts';

/** Half length, half beam and freeboard. */
const SIZES: Record<Arms, [number, number, number]> = { bronze: [17, 4, 3.4], iron: [19, 4.4, 3.8], powder: [18, 6, 6.4], rifle: [22, 6, 4.2], motor: [26, 5.4, 5], drone: [23, 5.4, 4] };

export const shipLength = (arms: Arms) => SIZES[arms][0];

function flag(c: Brush, x: number, y: number, dye: Dye, chief: boolean) {
  const { coat, dark } = colours(dye);
  if (chief) poly(c, '#f0c64a', x, y - 4, x + 15, y - 1.5, x, y + 6);
  poly(c, coat, x + 1, y - 2, x + 11, y, x + 1, y + 4);
  line(c, dark, 0.8, x + 1, y + 4, x + 11, y);
  if (chief) oval(c, '#f0c64a', x, y - 4, 1.8, 1.8);
}

function paintShip(c: Brush, arms: Arms, dye: Dye, heading: number, frame: number, chief: boolean) {
  const at = lying(heading), size = SIZES[arms];
  const [l, b, d] = size;
  const { coat, dark, light } = colours(dye);
  const near = at(0, 1)[1] >= 0 ? 1 : -1;
  const pole = (t: number, from: number, to: number) => {
    line(c, '#5e4a36', 1.2, ...at(t, 0, from), ...at(t, 0, to));
    return at(t, 0, to);
  };
  const sail = (t: number, low: number, high: number, wide: number, cloth: string, stripe?: string) => {
    poly(c, cloth, ...at(t + 0.5, -wide, high), ...at(t + 0.5, wide, high), ...at(t + 4, wide, (low + high) / 2), ...at(t + 2.5, wide * 0.9, low), ...at(t + 4.5, 0, low + 1), ...at(t + 2.5, -wide * 0.9, low), ...at(t + 4, -wide, (low + high) / 2));
    if (stripe) for (const w of [-wide * 0.45, wide * 0.45]) line(c, stripe, 2.2, ...at(t + 1.5, w, high - 0.5), ...at(t + 3.5, w, low + 1));
    line(c, '#5e4a36', 1, ...at(t + 0.5, -wide - 1, high), ...at(t + 0.5, wide + 1, high));
  };
  /** Oars, all dipping together. */
  const oars = (side: number) => {
    for (let t = -l * 0.6; t <= l * 0.55; t += 4) line(c, '#d6b682', 0.9, ...at(t, side * b * 0.85, d * 0.7), ...at(t + (frame ? -2.5 : 1.5), side * (b + 7), -0.5));
  };

  if (arms === 'bronze' || arms === 'iron') {
    oars(-near);
    hull(c, at, size, '#7a5232', '#a9865a', '#dcbb84', '#4b3322');
    line(c, coat, 1.6, ...at(-l * 0.9, near * b * 0.72, d * 0.75), ...at(l * 0.7, near * b * 0.7, d * 0.75));
    // The ram at the bow, an eye painted above it, and the stern curled up.
    line(c, arms === 'bronze' ? '#c99a45' : '#8d9092', 2.6, ...at(l - 2, 0, 0.5), ...at(l + 6, 0, 0.5));
    const [ex, ey] = at(l * 0.6, near * b * 0.6, d * 0.6);
    rect(c, '#f4eedc', ex - 1, ey - 1, 3, 2);
    rect(c, '#26211d', ex, ey - 1, 1, 2);
    line(c, '#7a5232', 2.4, ...at(-l, 0, d), ...at(-l - 3, 0, d + 8), ...at(-l + 1, 0, d + 11));
    for (let t = -l * 0.5; t <= l * 0.5; t += 4.5) {
      const [x, y] = at(t, near * b * 0.75, d + 0.5);
      oval(c, '#3a2c20', x, y, 2.2, 2.2);
      oval(c, light, x, y, 1.4, 1.4);
    }
    pole(0, d, d + 24);
    sail(0, d + 8, d + 22, 9, '#efe3c0', coat);
    const [x, y] = pole(-l * 0.8, d, d + 11);
    flag(c, x, y, dye, chief);
    oars(near);
  } else if (arms === 'powder') {
    hull(c, at, size, '#4a3222', '#b18d5c', '#d9b57c', '#33241a');
    // A broad band along the side with a row of gun ports.
    line(c, chief ? '#f0c64a' : '#d8bd78', 2.6, ...at(-l * 0.9, near * b * 0.74, d * 0.55), ...at(l * 0.65, near * b * 0.74, d * 0.55));
    for (let t = -l * 0.7; t <= l * 0.5; t += 5) {
      const [x, y] = at(t, near * b * 0.8, d * 0.55);
      rect(c, '#1c1410', x - 1, y - 1.5, 2.6, 3);
    }
    crate(c, at, -l + 1, -l + 9, -b * 0.65, b * 0.65, d, d + 5, '#85603f', '#6b4d33', '#b18d5c');
    const masts: [number, number][] = [[-9, 28], [1, 36], [10, 30]];
    if (at(1, 0)[1] < 0) masts.reverse();
    for (const [t, tall] of masts) {
      const [x, y] = pole(t, d, d + tall);
      sail(t, d + 7, d + 18, 8, '#f1e8d0');
      sail(t, d + 20, d + tall - 3, 6, '#f7f0dc');
      if (t === 1) flag(c, x, y, dye, chief);
    }
    line(c, '#5e4a36', 1, ...at(l - 1, 0, d), ...at(l + 8, 0, d + 6));
    const [x, y] = pole(-l, d + 5, d + 16);
    flag(c, x, y, dye, false);
  } else if (arms === 'rifle') {
    hull(c, at, size, '#33383c', '#7d7568', '#a8a090', '#7c342b');
    line(c, coat, 1.8, ...at(-l * 0.9, near * b * 0.74, d * 0.6), ...at(l * 0.6, near * b * 0.74, d * 0.6));
    const turret = (t: number, aft: boolean) => {
      crate(c, at, t - 3.5, t + 3.5, -3, 3, d, d + 4, '#565d62', '#434a4f', '#727a80');
      line(c, '#26282c', 1.8, ...at(t, 0, d + 2.5), ...at(t + (aft ? -10 : 10), 0, d + 3));
    };
    const parts: [number, () => void][] = [
      [l * 0.55, () => turret(l * 0.55, false)],
      [0, () => {
        crate(c, at, -7, 6, -3.6, 3.6, d, d + 5, '#8f8a7c', '#76716a', '#aaa494');
        for (const t of [-4, 2]) {
          crate(c, at, t - 1.8, t + 1.8, -1.8, 1.8, d + 5, d + 15, '#35383c', '#26282c', '#4a4d52');
          crate(c, at, t - 2, t + 2, -2, 2, d + 11, d + 13, coat, dark, light);
        }
      }],
      [-l * 0.6, () => turret(-l * 0.6, true)],
    ];
    parts.sort((p, q) => at(p[0], 0)[1] - at(q[0], 0)[1]);
    for (const [, paint] of parts) paint();
    const [x, y] = pole(9, d, d + 24);
    flag(c, x, y, dye, chief);
  } else {
    const pale = arms === 'drone';
    const tone = pale ? ['#b9c6ce', '#dfe6ea', '#f4f8f9', '#6a7880'] : ['#6f777e', '#8e969c', '#aab2b8', '#7c342b'];
    hull(c, at, size, tone[0], tone[1], tone[2], tone[3]);
    line(c, coat, 2, ...at(l * 0.35, near * b * 0.78, d * 0.55), ...at(l * 0.65, near * b * 0.55, d * 0.55));
    const gun = () => {
      crate(c, at, l * 0.45, l * 0.65, -2.6, 2.6, d, d + 3.4, tone[1], tone[0], tone[2]);
      line(c, '#3a3f44', 1.4, ...at(l * 0.62, 0, d + 2), ...at(l * 0.9, 0, d + 2.6));
    };
    const house = () => {
      crate(c, at, -8, 5, -3.8, 3.8, d, d + 7, tone[1], tone[0], tone[2]);
      crate(c, at, 0, 4, -3, 3, d + 7, d + 11, tone[2], tone[1], '#e8eef0');
      line(c, '#3d5a66', 1.6, ...at(-1, near * 3.2, d + 9), ...at(4, near * 3.2, d + 9));
      if (!pale) crate(c, at, -6, -3, -2, 2, d + 7, d + 13, '#4a5056', '#383d42', '#5c636a');
    };
    const parts: [number, () => void][] = [[l * 0.55, gun], [0, house], [-l * 0.65, () => crate(c, at, -l * 0.8, -l * 0.55, -2.4, 2.4, d, d + (pale ? 2 : 3), tone[1], tone[0], tone[2])]];
    parts.sort((p, q) => at(p[0], 0)[1] - at(q[0], 0)[1]);
    for (const [, paint] of parts) paint();
    const [x, y] = pole(-1, d + 11, d + 24);
    line(c, '#5e4a36', 1, x - 4, y + 5, x + 4, y + 5);
    flag(c, x, y, dye, chief);
    if (pale) {
      const [gx, gy] = at(8, near * b * 0.8, d * 0.6);
      rect(c, '#6ff2ff', gx - 2, gy - 1, 4, 2);
    }
  }
}

export function ship(arms: Arms, dye: Dye, heading: number, frame: number, chief: boolean): Sprite {
  const oared = arms === 'bronze' || arms === 'iron';
  return sprite(`ship:${arms}:${dye}:${heading}:${oared ? frame : 0}:${chief}`, 120, 108, 60, 78, (c) => paintShip(c, arms, dye, heading, frame, chief));
}
