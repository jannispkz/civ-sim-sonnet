/**
 * The little pictures of war: soldiers, riders, guns, tanks and so on, drawn once into a strip of
 * canvas. Each is painted in three inks the shader reads apart: red is the army's own colour, green
 * is pale, and black is the outline. All of them face right.
 */
import { SPRITES, type Sprite } from './war.ts';

export const SPRITE_PIXELS = 64;
export const SPRITE_COLUMNS = 8;

export const INK = '#000000';
export const TEAM = '#ff0000';
export const PALE = '#00ff00';
/** The width of the dark edge round everything, in picture pixels. */
const EDGE = 7;

export type Part =
  | { shape: [number, number][]; color: string }
  | { circle: [number, number, number]; color: string }
  | { line: [number, number][]; width: number; color: string };

export const shape = (color: string, ...points: [number, number][]): Part => ({ shape: points, color });
export const circle = (color: string, x: number, y: number, r: number): Part => ({ circle: [x, y, r], color });
export const line = (color: string, width: number, ...points: [number, number][]): Part => ({ line: points, width, color });

/** A person on foot with the feet at y = 56. */
const man = (x: number): Part[] => [
  line(INK, 6, [x - 2, 40], [x - 8, 55]),
  line(INK, 6, [x + 2, 40], [x + 8, 55]),
  shape(TEAM, [x - 8, 24], [x + 8, 24], [x + 10, 43], [x - 10, 43]),
  circle(PALE, x, 16, 8),
];

const PICTURES: Record<Sprite, Part[]> = {
  spearman: [line(PALE, 4, [40, 54], [45, 4]), shape(PALE, [41, 9], [46, -1], [50, 10]), ...man(28), circle(TEAM, 37, 35, 10), circle(PALE, 37, 35, 3)],
  standard: [...man(24), line(PALE, 4, [38, 54], [38, 6]), shape(TEAM, [39, 7], [60, 9], [55, 17], [60, 26], [39, 26]), circle(PALE, 38, 6, 4)],
  flag: [...man(24), line(INK, 3, [37, 52], [37, 6]), shape(TEAM, [37, 5], [48, 9], [61, 6], [61, 26], [48, 29], [37, 25]), line(PALE, 4, [39, 16], [59, 16])],
  rider: [
    line(PALE, 3, [22, 40], [60, 10]),
    line(INK, 5, [18, 40], [14, 56]),
    line(INK, 5, [24, 40], [28, 55]),
    line(INK, 5, [40, 40], [38, 55]),
    line(INK, 5, [45, 40], [52, 54]),
    shape(PALE, [12, 32], [20, 28], [40, 29], [48, 17], [56, 20], [60, 29], [54, 31], [49, 28], [46, 42], [16, 43]),
    line(INK, 4, [13, 32], [5, 46]),
    shape(TEAM, [22, 14], [34, 14], [36, 31], [24, 32]),
    circle(PALE, 29, 9, 7),
  ],
  musketeer: [...man(26), shape(TEAM, [16, 10], [36, 10], [32, 4], [20, 4]), line(PALE, 4, [22, 40], [54, 17]), line(INK, 3, [54, 17], [60, 13])],
  rifleman: [...man(26), shape(TEAM, [17, 14], [35, 14], [32, 7], [20, 7]), line(INK, 5, [24, 33], [56, 31]), line(PALE, 3, [34, 29], [60, 28])],
  cannon: [shape(PALE, [12, 30], [56, 20], [59, 29], [15, 43]), line(TEAM, 6, [20, 40], [6, 54]), circle(TEAM, 26, 44, 13), circle(PALE, 26, 44, 4)],
  fieldgun: [line(PALE, 8, [22, 36], [60, 22]), line(TEAM, 6, [20, 42], [4, 54]), shape(TEAM, [24, 20], [36, 18], [38, 42], [24, 44]), circle(INK, 28, 46, 11), circle(PALE, 28, 46, 4)],
  tank: [
    line(PALE, 6, [34, 24], [62, 22]),
    shape(TEAM, [18, 18], [36, 16], [44, 31], [16, 31]),
    shape(TEAM, [6, 31], [52, 30], [62, 42], [4, 42]),
    shape(INK, [4, 42], [60, 42], [52, 55], [12, 55]),
    circle(PALE, 17, 48, 4),
    circle(PALE, 32, 48, 4),
    circle(PALE, 47, 48, 4),
  ],
  hovertank: [line(PALE, 6, [34, 25], [62, 20]), shape(TEAM, [20, 18], [38, 17], [48, 30], [16, 31]), shape(TEAM, [4, 33], [48, 29], [62, 40], [50, 46], [8, 46]), line(PALE, 4, [10, 53], [24, 53]), line(PALE, 4, [34, 53], [50, 53])],
  plane: [shape(TEAM, [38, 29], [20, 6], [29, 6], [50, 29]), shape(TEAM, [6, 27], [50, 27], [62, 33], [50, 38], [6, 36]), shape(TEAM, [32, 34], [16, 54], [26, 54], [48, 36]), shape(TEAM, [6, 28], [3, 16], [11, 16], [17, 28]), circle(PALE, 47, 31, 3)],
  drone: [line(INK, 4, [32, 32], [12, 20]), line(INK, 4, [32, 32], [52, 20]), line(PALE, 4, [3, 18], [21, 18]), line(PALE, 4, [43, 18], [61, 18]), shape(TEAM, [20, 28], [44, 28], [52, 36], [32, 44], [12, 36]), circle(PALE, 40, 36, 4)],
  ship: [line(INK, 4, [32, 8], [32, 42]), shape(TEAM, [34, 8], [50, 20], [54, 36], [34, 38]), shape(PALE, [30, 14], [16, 30], [14, 38], [30, 38]), shape(TEAM, [4, 42], [60, 40], [50, 55], [14, 55])],
  shield: [shape(PALE, [10, 8], [54, 8], [52, 32], [44, 47], [32, 58], [20, 47], [12, 32]), line(INK, 6, [32, 13], [32, 51]), line(INK, 6, [15, 24], [49, 24])],
  walker: [
    line(INK, 5, [30, 40], [22, 55]),
    line(INK, 5, [34, 40], [42, 55]),
    shape(TEAM, [24, 24], [39, 22], [42, 44], [24, 44]),
    circle(PALE, 14, 25, 11),
    line(INK, 3, [14, 16], [30, 24]),
    circle(PALE, 36, 14, 8),
    line(PALE, 3, [46, 20], [50, 55]),
  ],
  cart: [line(INK, 4, [44, 38], [62, 30]), shape(TEAM, [4, 32], [46, 32], [42, 44], [8, 44]), circle(PALE, 15, 24, 9), circle(PALE, 31, 22, 11), circle(INK, 25, 48, 10), circle(PALE, 25, 48, 3)],
  swords: [
    line(PALE, 6, [17, 47], [49, 13]),
    line(PALE, 6, [47, 47], [15, 13]),
    shape(PALE, [44, 12], [55, 7], [50, 18]),
    shape(PALE, [20, 12], [9, 7], [14, 18]),
    line(PALE, 5, [14, 38], [26, 50]),
    line(PALE, 5, [50, 38], [38, 50]),
    circle(PALE, 15, 50, 4),
    circle(PALE, 49, 50, 4),
  ],
};

function trace(c: CanvasRenderingContext2D, points: [number, number][]): void {
  c.beginPath();
  c.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) c.lineTo(points[i][0], points[i][1]);
}

function paint(c: CanvasRenderingContext2D, part: Part, edge: number): void {
  c.fillStyle = c.strokeStyle = edge ? INK : part.color;
  c.lineJoin = c.lineCap = 'round';
  if ('line' in part) {
    trace(c, part.line);
    c.lineWidth = part.width + edge;
    c.stroke();
    return;
  }
  if ('circle' in part) {
    c.beginPath();
    c.arc(part.circle[0], part.circle[1], part.circle[2], 0, Math.PI * 2);
  } else {
    trace(c, part.shape);
    c.closePath();
  }
  c.fill();
  if (edge) {
    c.lineWidth = edge;
    c.stroke();
  }
}

/** A strip of pictures, `SPRITE_COLUMNS` across, with a dark edge round each. */
export function drawPictures(canvas: HTMLCanvasElement, pictures: readonly Part[][], edge = EDGE): HTMLCanvasElement {
  canvas.width = SPRITE_COLUMNS * SPRITE_PIXELS;
  canvas.height = Math.ceil(pictures.length / SPRITE_COLUMNS) * SPRITE_PIXELS;
  const c = canvas.getContext('2d')!;
  pictures.forEach((parts, i) => {
    c.save();
    c.translate((i % SPRITE_COLUMNS) * SPRITE_PIXELS, Math.floor(i / SPRITE_COLUMNS) * SPRITE_PIXELS);
    // Room for the edge all round.
    c.translate(4, 4);
    c.scale(56 / 64, 56 / 64);
    // The dark edge of the whole figure goes down first, so that its parts do not cut each other up.
    for (const part of parts) paint(c, part, edge);
    for (const part of parts) paint(c, part, 0);
    c.restore();
  });
  return canvas;
}

/** The pictures of war, in the order of `SPRITES`. */
export const drawWarAtlas = (canvas: HTMLCanvasElement): HTMLCanvasElement => drawPictures(canvas, SPRITES.map((name) => PICTURES[name]));
