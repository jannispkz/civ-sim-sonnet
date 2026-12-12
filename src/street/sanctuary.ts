/**
 * Houses of the gods. Each is of its land, its age and its kind of faith (see `sanctuaryOf`), and
 * carries nothing but the colour of the faith itself: the peoples here are invented, and so are their gods.
 */
import { block, type Brush, cone, cylinder, dome, eaves, gable, hip, line, openings, oval, poly, rect, solid, top, vault } from './draw.ts';
import { crown, since, stoneOf } from './monuments.ts';
import type { Prop } from './place.ts';
import { blend, hue, type Style, type Tone, tone } from './style.ts';
import { type Sanctuary, sanctuaryOf } from './ways.ts';
import type { FaithInfo } from '../shared/world.ts';

const gold = '#e3b845', dark = '#33302c', wood = '#8a6240';

/** Draws something with its own spot as the origin. */
function at(c: Brush, x: number, y: number, paint: () => void) {
  c.save();
  c.translate(x, y);
  paint();
  c.restore();
}

/** Square steps of earth, brick or stone, `tiers` of them, with a stair up the front. Gives back how high it is. */
function steps(c: Brush, size: number, tiers: number, high: number, inset: number, t: Tone, band?: string): number {
  let y = 4;
  for (let n = 0; n < tiers; n++) {
    const s = size - n * inset;
    at(c, 0, (s - size) / 2, () => {
      solid(c, 0, y, s, s, high, t);
      if (band) line(c, band, 1.1, -s, y - s / 2 - high + 1.4, 0, y - high + 1.4, s, y - s / 2 - high + 1.4);
    });
    y -= high;
  }
  const rise = tiers * high, run = (tiers * inset) / 2;
  const x = -size * 0.42, foot = 4 - size * 0.21;
  // The stair leans back with the steps.
  poly(c, t.top, x - 3, foot - 1.5, x + 3, foot + 1.5, x + 3 + run * 0.32, foot + 1.5 - rise - run * 0.36, x - 3 + run * 0.32, foot - 1.5 - rise - run * 0.36);
  for (let k = 0.08; k < 1; k += 0.1) {
    const dx = run * 0.32 * k, dy = (rise + run * 0.36) * k;
    line(c, t.side, 0.7, x - 3 + dx, foot - 1.5 - dy, x + 3 + dx, foot + 1.5 - dy);
  }
  return rise;
}

type Painter = (c: Brush, style: Style, stone: Tone, colour: string, temple: boolean) => void;

const PAINT: Record<Sanctuary, Painter> = {
  // Standing stones and painted posts round a mound.
  stones(c, style, stone, colour) {
    oval(c, '#8d9a5c', 0, 0, 15, 7.5);
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + 0.3;
      solid(c, Math.cos(a) * 13, Math.sin(a) * 6.5, 3, 3, 7 + (i % 3) * 2, stone);
    }
    solid(c, 0, 0, 4, 4, 19, tone(wood));
    for (let i = 0; i < 3; i++) block(c, 0, -5 - i * 5, 5, 5, 2.5, i % 2 ? colour : style.second, style.roof.side, style.accent);
    line(c, '#5a4c3a', 1, -14, -13, 0, -22, 14, -13);
    for (let i = 0; i < 6; i++) rect(c, i % 2 ? colour : style.second, -12 + i * 4.6, -15 - (3 - Math.abs(i - 2.5)) * 2.6, 2, 3);
  },
  // A stepped table of earth or stone for offerings, with jars and poles round it.
  altar(c, style, stone, colour) {
    oval(c, style.edge, 0, 0, 20, 10);
    oval(c, style.plaza, 0, -1, 18.5, 9.2);
    solid(c, 0, 5, 14, 14, 4, stone);
    solid(c, 0, 1, 10, 10, 4, stone);
    solid(c, 0, -3, 6, 6, 4, tone(blend(stone.front, colour, 0.4)));
    oval(c, '#4a3b30', 0, -10, 3.6, 1.8);
    poly(c, '#d0702e', -2, -10, -0.6, -15, 2, -10);
    for (const [x, y] of [[-17, 0], [17, -1]]) {
      line(c, wood, 1.4, x, y, x, y - 21);
      for (let k = 0; k < 3; k++) rect(c, k % 2 ? style.second : colour, x - 2, y - 21 + k * 4, 4, 3);
    }
    for (let i = 0; i < 4; i++) oval(c, '#a8603f', -8 + i * 5, 8 - (i % 2) * 2, 1.7, 2.1);
  },
  // A small house on posts where the old ones are given food.
  spirithouse(c, style, stone, colour) {
    oval(c, '#7f8f54', 0, 0, 17, 8.5);
    for (let i = 0; i < 6; i++) rect(c, stone.front, Math.cos(i * 1.05) * 15 - 1.5, Math.sin(i * 1.05) * 7.5 - 2, 3, 2.4);
    for (const [x, y] of [[0, 3], [-8, -1], [8, -1], [0, -5]]) line(c, wood, 1.5, x, y, x, y - 10);
    solid(c, 0, -6, 10, 10, 2, tone(wood));
    solid(c, 0, -9, 7, 7, 7, tone(blend(wood, colour, 0.35)));
    poly(c, dark, -2.4, -10.2, -4.6, -11.3, -4.6, -15.4, -2.4, -14.3);
    at(c, 0, -9, () => (style.family === 'eaves' ? eaves(c, 7, 7, 7, 7, style.crown, 4) : hip(c, 7, 7, 7, 10, style.crown, 3)));
    for (const x of [-15, 14]) {
      line(c, '#6b5338', 1, x, 1, x, -15);
      poly(c, x < 0 ? colour : style.second, x, -15, x + 5, -13.5, x + 4, -7, x, -8);
    }
  },
  // The biggest house in the village, with painted posts before it.
  lodge(c, style, _stone, colour) {
    const wall = style.wall;
    if (style.family === 'round') {
      cylinder(c, 0, -2, 18, 12, wall);
      for (let i = -2; i <= 2; i++) rect(c, colour, i * 7 - 1, -6 + (2 - Math.abs(i)) * 2, 2, 7);
      cone(c, 0, -14, 22, style.cover === 'felt' ? 13 : 25, style.roof);
      rect(c, dark, -5, 0, 5, 8);
    } else {
      solid(c, 0, 4, 18, 27, style.family === 'flat' ? 15 : 10, wall);
      at(c, 0, 4, () => {
        if (style.family === 'flat') block(c, 0, -15, 19, 28, 2, wall.front, wall.side, wall.top);
        else if (style.family === 'vault') vault(c, 18, 27, 10, 13, style.roof, wall.front);
        else if (style.family === 'hip') hip(c, 18, 27, 10, 21, style.roof, 4);
        else gable(c, 18, 27, 10, 20, style.roof, wall.front);
        poly(c, dark, -6.6, -3.3, -11, -5.5, -11, -13, -6.6, -10.8);
      });
    }
    for (const [x, y] of [[-22, 2], [-7, 11]]) {
      solid(c, x, y, 2.4, 2.4, 22, tone(wood));
      for (let k = 0; k < 3; k++) rect(c, k % 2 ? style.second : colour, x - 2.4, y - 21 + k * 6, 4.8, 3);
    }
  },
  // A great heap of earth with the god's house of poles and thatch on top.
  mound(c, style, _stone, colour) {
    const rise = steps(c, 28, 2, 8, 9, tone('#8f9657'));
    at(c, 0, -rise - 3, () => {
      solid(c, 0, 0, 11, 11, 7, style.wall);
      poly(c, dark, -4, -2, -7, -3.5, -7, -8, -4, -6.5);
      hip(c, 11, 11, 7, 13, style.roof, 3);
      line(c, wood, 1, 0, -26, 0, -32);
      poly(c, colour, 0, -32, 7, -30, 0, -27);
    });
  },
  // Terraces of brick climbing to a painted house.
  ziggurat(c, style, _stone, colour) {
    const rise = steps(c, 30, 4, 8, 6, style.wall, blend(style.wall.side, colour, 0.35));
    at(c, 0, -rise - 4, () => {
      solid(c, 0, 0, 8, 8, 8, tone(blend(colour, style.wall.front, 0.3)));
      poly(c, dark, -3, -1.5, -5.4, -2.7, -5.4, -7, -3, -5.8);
      block(c, 0, -8, 9, 9, 1.5, gold, '#b08a30', '#f2d98a');
    });
  },
  // A walled court with a tall painted gate.
  court(c, style, _stone, colour) {
    const t = style.wall;
    solid(c, 0, 5, 27, 27, 9, t);
    top(c, blend(style.road, t.top, 0.4), 0, -3, 23, 23);
    at(c, 2, -8, () => {
      solid(c, 0, 0, 13, 15, 15, t);
      openings(c, 13, 15, 15, dark, t.side, 'slit', false);
      block(c, 0, -15, 14, 16, 2, t.top, t.side, t.top);
    });
    at(c, -8, 1, () => {
      solid(c, 0, 0, 11, 4, 22, t);
      poly(c, colour, -2, -1, -9, -4.5, -9, -15, -5.5, -17.6, -2, -11.5);
      poly(c, dark, -3.6, -1.8, -7.4, -3.7, -7.4, -11.5, -5.5, -14, -3.6, -9.6);
      for (let i = 0; i < 11; i += 4) solid(c, -i, -i / 2 - 22, 2, 4, 3, t);
    });
  },
  // A square hall under one broad dome, its doorway set in a tall painted arch.
  domed(c, style, stone, colour) {
    const wall = style.walls === 'mud' ? tone(blend(stone.front, '#efdcb4', 0.35)) : stone;
    solid(c, 0, 4, 25, 25, 3, wall);
    solid(c, 0, 1, 21, 21, 16, wall);
    at(c, 0, 1, () => {
      openings(c, 21, 21, 15, '#3c4a50', colour, 'arch', false);
      poly(c, colour, -5, -2.5, -16, -8, -16, -26, -5, -20.5);
      poly(c, dark, -7, -3.5, -14, -7, -14, -16, -10.5, -21.5, -7, -12.5);
    });
    cylinder(c, 0, -24, 12, 5, wall);
    for (let i = -2; i <= 2; i++) rect(c, colour, i * 4.6 - 1, -27 + (2 - Math.abs(i)) * 1.8, 2, 3);
    dome(c, 0, -29, 13, tone(blend(colour, style.crown.front, 0.45)), 1.1);
  },
  // Two leaning towers with a gate between them, and the long hall behind.
  pylon(c, style, stone, colour) {
    const t = tone(blend(stone.front, '#e2c78e', 0.5));
    solid(c, 9, -5, 17, 24, 15, t);
    for (let i = 2; i < 24; i += 5) rect(c, dark, 9 + i, -5 - i / 2 - 12, 1.6, 4);
    const tower = (x: number, y: number) => {
      poly(c, t.side, x, y, x + 7, y - 3.5, x + 6, y - 32.5, x - 1, y - 30);
      poly(c, t.front, x, y, x - 12, y - 6, x - 10.5, y - 35, x - 1, y - 30);
      poly(c, t.top, x - 1, y - 30, x - 10.5, y - 35, x - 3, y - 38, x + 6, y - 32.5);
      line(c, colour, 1.6, x - 11, y - 31, x - 1, y - 26);
      for (let k = 0; k < 3; k++) rect(c, k % 2 ? colour : '#8e5a3a', x - 9 + k * 3, y - 19 + k * 1.5, 1.8, 7);
      line(c, wood, 1, x - 6, y - 4, x - 6, y - 44);
      poly(c, style.second, x - 6, y - 44, x + 1, y - 42, x - 6, y - 39);
    };
    tower(-11, -4.5);
    poly(c, dark, -2.5, 2.5, -11, -1.8, -11, -20, -2.5, -15.5);
    poly(c, t.front, -2.5, -13.5, -11, -18, -11, -22.5, -2.5, -18);
    oval(c, gold, -6.8, -18, 2.6, 1.5);
    tower(9, 8);
  },
  // A house of columns; a low roof comes with the tile.
  columns(c, style, stone, colour) {
    solid(c, 0, 4, 26, 24, 4, stone);
    solid(c, 0, 0, 22, 20, 15, tone(blend(stone.front, '#6a5a48', 0.3)));
    for (let i = 1; i < 23; i += 4.2) block(c, -i, -i / 2 + 1.5, 2, 2, 15, '#f4eedb', '#c0b69e', '#fffaea');
    for (let i = 4; i < 22; i += 4.2) block(c, i, -i / 2 + 1.5, 2, 2, 15, '#e6dec6', '#b2a890', '#fffaea');
    block(c, 0, -14, 24, 22, 3, stone.front, stone.side, stone.top);
    line(c, colour, 1.4, -24, -27.5, 0, -15.5, 22, -26.5);
    if (!since(style, 'iron')) return;
    at(c, 0, -3, () => {
      gable(c, 23, 21, 14, 9, style.crown, stone.top);
      oval(c, colour, -11.5, -23, 2.6, 2.6);
    });
  },
  // A broad stone hall with a steep roof, and a lantern over the middle of it.
  lantern(c, style, stone, colour) {
    const board = style.walls === 'board' || style.walls === 'log';
    const wall = board ? style.wall : stone;
    solid(c, 0, 4, 22, 27, 14, wall);
    at(c, 0, 4, () => {
      openings(c, 22, 27, 13, colour, wall.side, 'tall');
      if (!board) for (let i = 3; i < 27; i += 6) block(c, i + 0.8, -i / 2 + 0.6, 1.6, 1.6, 11, wall.front, wall.side, wall.top);
      hip(c, 22, 27, 14, 17, style.crown, 2.5);
    });
    at(c, 2, -24, () => {
      solid(c, 0, 0, 8, 8, 13, wall);
      openings(c, 8, 8, 12, '#ffe2a0', wall.side, 'tall', false);
      hip(c, 8, 8, 13, 7, style.crown, 2);
      oval(c, colour, 0, -26, 2, 2);
    });
  },
  // A long hall of timber: carved posts, a deep roof of thatch, shields along the side.
  timberhall(c, style, _stone, colour) {
    const t = tone(style.walls === 'log' ? style.wall.front : '#94704a');
    solid(c, 2, 5, 16, 30, 9, t);
    at(c, 2, 5, () => {
      for (let i = 2; i < 16; i += 2.6) line(c, t.side, 0.7, -i, -i / 2, -i, -i / 2 - 9);
      for (let i = 3; i < 30; i += 4.5) oval(c, i % 2 ? colour : style.second, i, -i / 2 - 5, 1.8, 2);
      poly(c, dark, -5.8, -2.9, -10.2, -5.1, -10.2, -11.5, -5.8, -9.3);
      gable(c, 16, 30, 9, 21, style.roof, t.front);
      // The bargeboards cross above the ridge.
      line(c, wood, 1.6, -18, -18, -6, -37);
      line(c, wood, 1.6, 2, -8, -10, -37);
      oval(c, colour, -8, -19, 2.2, 2.8);
    });
    for (const [x, y] of [[-19, 3], [-6, 10]]) {
      solid(c, x, y, 2, 2, 17, tone(wood));
      rect(c, colour, x - 2, y - 17, 4, 3);
    }
  },
  // Roof above roof of split pine, each smaller than the one below.
  staves(c, style, _stone, colour) {
    const t = tone(blend(style.wall.front, '#6a4a30', 0.4));
    let y = 4;
    for (const [s, h, rise] of [[25, 8, 11], [16, 8, 10], [8, 8, 12]]) {
      at(c, 0, y - (25 - s) / 2, () => {
        solid(c, 0, 0, s, s, h, t);
        openings(c, s, s, h, '#2c2620', colour, 'tall', s === 25);
        hip(c, s, s, h, rise, style.crown, 3);
      });
      y -= h + 4;
    }
    oval(c, colour, 0, -47, 1.8, 2.4);
  },
  // A hall on a terrace of beaten earth.
  terrace(c, style, _stone, colour) {
    const rise = steps(c, 28, 2, 5, 5, tone(blend(style.wall.front, '#c8a878', 0.4)));
    at(c, 0, -rise - 1, () => {
      solid(c, 0, 0, 15, 19, 9, tone(blend(wood, colour, 0.25)));
      for (let i = 1; i < 15; i += 3.4) line(c, colour, 1.3, -i, -i / 2, -i, -i / 2 - 9);
      for (let i = 2; i < 19; i += 4) line(c, blend(colour, '#2c2a35', 0.25), 1.3, i, -i / 2, i, -i / 2 - 9);
      hip(c, 15, 19, 9, 15, style.roof, 4);
    });
  },
  pagoda(c, style, stone, colour) {
    solid(c, 0, 3, 24, 24, 3, stone);
    let y = 0;
    for (let t = 0; t < 5; t++) {
      const s = 15 - t * 2, h = 8;
      at(c, 0, -y - (24 - s) / 2, () => {
        solid(c, 0, 0, s, s, h, tone(blend(colour, '#a8402e', 0.75)));
        openings(c, s, s, h, '#3a2a20', gold, 'tall', t === 0);
        eaves(c, s, s, h, t === 4 ? 9 : 3, style.crown, 6);
      });
      y += h + 2;
    }
    line(c, gold, 1.5, 0, -y - 14, 0, -y - 24);
  },
  // A broad hall with a second roof above the first.
  doublehall(c, style, stone, colour) {
    solid(c, 0, 4, 28, 28, 4, stone);
    at(c, 0, -1, () => {
      const t = tone(blend(colour, '#a8402e', 0.75));
      solid(c, 0, 0, 22, 23, 10, t);
      openings(c, 22, 23, 10, '#3a2a20', gold, 'tall');
      eaves(c, 22, 23, 10, 4, style.crown, 5);
      at(c, 0, -10, () => {
        solid(c, 0, 0, 15, 16, 8, t);
        eaves(c, 15, 16, 8, 9, style.crown, 5);
      });
    });
  },
  // Steep roofs of thatch one over the other, on a low stone foot.
  tiers(c, style, stone, colour) {
    solid(c, 0, 4, 20, 20, 5, stone);
    solid(c, 0, -3, 12, 12, 9, tone(blend(wood, colour, 0.3)));
    poly(c, dark, -4, -5, -8, -7, -8, -12, -4, -10);
    let y = -9;
    for (let t = 0; t < 5; t++) {
      const s = 14 - t * 2.4;
      at(c, 0, y - (12 - s) / 2 + 3, () => hip(c, s, s, 0, 12, style.roof, 3.5));
      y -= 8.5;
    }
    line(c, gold, 1.2, 0, y - 4, 0, y - 11);
    for (const x of [-19, 18]) {
      line(c, '#6b5338', 1, x, 0, x, -24);
      poly(c, x < 0 ? colour : style.second, x, -24, x + 5, -22, x + 4, -11, x, -13);
    }
  },
  // A solid bell of brick under white lime, walked round and never entered.
  bell(c, style, _stone, colour) {
    const white = tone(blend('#f4ecda', style.wall.front, 0.15));
    solid(c, 0, 7, 28, 28, 4, white);
    cylinder(c, 0, -6, 20, 4, white);
    cylinder(c, 0, -10, 17, 4, white);
    for (let i = -3; i <= 3; i++) rect(c, colour, i * 4.6 - 1, -8 + (3 - Math.abs(i)) * 1.6, 2, 2.4);
    dome(c, 0, -14, 15, white, 1.25, true);
    solid(c, 0, -30, 5, 5, 4, white);
    for (let k = 0; k < 5; k++) oval(c, k % 2 ? colour : gold, 0, -36 - k * 3, 4.4 - k * 0.8, 1.6);
    line(c, gold, 1.2, 0, -48, 0, -53);
  },
  // A foot of brick with a sheltered fire on top.
  platform(c, style, _stone, colour) {
    const brick = tone(blend(style.wall.front, '#b8714e', 0.55));
    const rise = steps(c, 29, 2, 6, 7, brick);
    at(c, 0, -rise - 3, () => {
      for (const [x, y] of [[-13, -6.5], [0, -13], [13, -6.5]]) line(c, wood, 1.6, x, y, x, y - 12);
      oval(c, '#4a3b30', 0, -5, 4, 2);
      poly(c, '#d0702e', -2.4, -5, -0.4, -11, 2.4, -5);
      line(c, wood, 1.6, 0, 0, 0, -12);
      hip(c, 13, 13, 12, 14, style.roof, 3);
      oval(c, colour, 0, -33, 1.8, 2.2);
    });
  },
  // A tower that swells and closes over the god's room, with a porch before it.
  curvedtower(c, style, stone, colour) {
    const t = tone(blend(stone.front, style.walls === 'plaster' ? '#d9b98a' : '#c48a5c', 0.45));
    solid(c, 0, 6, 27, 27, 5, t);
    at(c, 5, -6, () => {
      solid(c, 0, 0, 14, 14, 13, t);
      // Each course a little narrower than the last, and faster towards the top.
      let y = -13;
      for (let k = 0; k < 9; k++) {
        const s = 14 * Math.sqrt(1 - (k / 9.6) ** 2);
        at(c, 0, y - (14 - s) / 2, () => {
          solid(c, 0, 0, s, s, 4, k % 2 ? t : tone(blend(t.front, '#f2e2c0', 0.25)));
          line(c, t.side, 0.6, -s / 2, -s / 4, -s / 2, -s / 4 - 4);
        });
        y -= 4;
      }
      oval(c, t.side, 0, y - 6, 5, 2.4);
      oval(c, gold, 0, y - 9, 2.2, 2.6);
      line(c, wood, 1, 0, y - 10, 0, y - 18);
      poly(c, colour, 0, y - 18, 7, y - 16, 0, y - 13);
    });
    at(c, -8, 1, () => {
      solid(c, 0, 0, 9, 9, 8, t);
      poly(c, dark, -2.6, -1.3, -6.4, -3.2, -6.4, -8, -2.6, -6.2);
      hip(c, 10, 10, 8, 7, t, 1.5);
    });
  },
  // Towers of mud with their scaffold poles left in.
  mudtower(c, style, _stone, colour) {
    solid(c, 0, 3, 22, 22, 17, style.wall);
    for (const [x, y, h] of [[-15, -6, 20], [0, 3, 30], [15, -6, 20]]) {
      poly(c, style.wall.front, x, y - 17, x - 6, y - 20, x - 1.6, y - 17 - h, x, y - 17 - h);
      poly(c, style.wall.side, x, y - 17, x + 6, y - 20, x + 1.6, y - 17 - h, x, y - 17 - h);
      for (let k = 6; k < h - 4; k += 7) line(c, style.trim, 1, x - 7 + k / 6, y - 20 - k, x + 7 - k / 6, y - 20 - k);
      oval(c, colour, x, y - 18 - h, 1.8, 1.8);
    }
  },
  roundhouse(c, style, _stone, colour, temple) {
    const t = style.wall;
    cylinder(c, 0, -2, 18, 13, t);
    for (let i = -2; i <= 2; i++) rect(c, colour, i * 7 - 1.5, -6 + (2 - Math.abs(i)) * 2, 3, 8);
    cone(c, 0, -15, 23, temple ? 26 : 18, style.roof);
    if (!temple) {
      cylinder(c, 0, -29, 7, 7, t);
      cone(c, 0, -36, 11, 16, style.roof);
    }
    line(c, '#5a4c3a', 1.4, 0, -40, 0, temple ? -50 : -60);
    oval(c, colour, 0, temple ? -50 : -60, 2.2, 2.2);
  },
  // A steep stair of stone to a small house with a high painted crest.
  steps(c, style, stone, colour) {
    const t = tone(blend(stone.front, '#e8dcc0', 0.3));
    const rise = steps(c, 31, 5, 8, 4.9, t, blend(t.side, colour, 0.5));
    at(c, 0, -rise - 6, () => {
      solid(c, 0, 0, 8.5, 8.5, 7, t);
      poly(c, dark, -2.8, -1.4, -5.8, -2.9, -5.8, -6.6, -2.8, -5.1);
      if (style.cover === 'thatch') hip(c, 8.5, 8.5, 7, 9, style.roof, 2);
      else {
        block(c, 0, -7, 9, 9, 2, colour, blend(colour, '#2c2a35', 0.3), t.top);
        at(c, 1, -10, () => block(c, 0, 0, 7, 2, 6, blend(colour, t.front, 0.45), t.side, t.top));
      }
    });
  },
  // An open hall for argument, roofed as its people roof what matters.
  pavilion(c, style, stone, colour) {
    if (style.way === 'south' || style.way === 'north') {
      oval(c, stone.side, 0, 2, 22, 11);
      oval(c, stone.top, 0, 0, 22, 11);
      for (let i = 0; i < 9; i++) {
        const a = i / 9 * Math.PI * 2 + 0.2;
        rect(c, i % 2 ? stone.front : '#f2ecda', Math.cos(a) * 17 - 1.5, Math.sin(a) * 8.5 - 20, 3, 20);
      }
      cylinder(c, 0, -20, 19, 4, stone);
      cone(c, 0, -24, 18, 13, style.crown);
      oval(c, colour, 0, -39, 3, 3);
      return;
    }
    solid(c, 0, 6, 27, 27, 4, stone);
    at(c, 0, 0, () => {
      const post = style.walls === 'mud' || style.walls === 'stone' ? stone.front : blend(wood, colour, 0.4);
      for (const [x, y] of [[0, -24], [-24, -12], [24, -12], [-12, -18], [12, -18], [-12, -6], [12, -6], [0, 0]]) line(c, x > 0 ? blend(post, '#2c2a35', 0.2) : post, 2, x, y + 1, x, y - 14);
      at(c, 0, 1, () => (style.family === 'dome' || style.family === 'flat'
        ? (block(c, 0, -13, 25, 25, 3, stone.front, stone.side, stone.top), dome(c, 0, -29, 10, style.crown, 0.8, true))
        : crown(c, style, 24, 24, 13, 13)));
      oval(c, colour, 0, -44, 2.4, 2.4);
    });
  },
};

export function sacred(c: Brush, style: Style, faith: FaithInfo | null, prop: Prop['kind']) {
  const colour = faith ? hue(faith.hue, 0.42, 0.46) : style.accent;
  top(c, '#2e2a1c35', 10, 8, 20, 26);
  const kind = prop === 'shrine' ? 'ancestral' : faith?.kind ?? 'temple';
  PAINT[sanctuaryOf(style.way, style.craft, kind, style.nile)](c, style, stoneOf(style), colour, kind === 'temple');
}
