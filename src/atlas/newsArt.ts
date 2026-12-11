/**
 * The faces of the news, drawn in the same three inks as the pictures of war: red is the colour of
 * the kind, green is pale, black is ink. Each must tell its kind by its shape alone.
 */
import { INK, PALE, TEAM, circle, drawPictures, line, shape, type Part } from './warArt.ts';
import { NEWS, type NewsKind } from './news.ts';

const ray = (cx: number, cy: number, angle: number, from: number, to: number, color = TEAM): Part => {
  const a = (angle * Math.PI) / 180;
  return line(color, 4, [cx + Math.sin(a) * from, cy - Math.cos(a) * from], [cx + Math.sin(a) * to, cy - Math.cos(a) * to]);
};

const star = (cx: number, cy: number, r: number): [number, number][] =>
  Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5;
    const d = i % 2 === 0 ? r : r * 0.44;
    return [cx + Math.sin(a) * d, cy - Math.cos(a) * d];
  });

const FACES: Record<NewsKind, Part[]> = {
  // A flame, the oldest of them.
  invention: [shape(TEAM, [32, 4], [42, 18], [50, 32], [49, 46], [41, 57], [23, 57], [15, 46], [15, 34], [22, 24], [26, 30], [30, 18]), shape(PALE, [33, 30], [41, 42], [39, 52], [33, 56], [26, 52], [24, 43])],
  sowing: [line(INK, 4, [32, 60], [32, 16]), ...[14, 26, 38].flatMap((y): Part[] => [shape(TEAM, [31, y + 12], [18, y + 3], [16, y - 7], [29, y]), shape(TEAM, [33, y + 12], [46, y + 3], [48, y - 7], [35, y])]), shape(TEAM, [32, 2], [38, 11], [32, 20], [26, 11])],
  founding: [shape(PALE, [8, 32], [30, 32], [30, 56], [8, 56]), shape(TEAM, [3, 34], [19, 18], [35, 34]), shape(PALE, [32, 22], [56, 22], [56, 56], [32, 56]), shape(TEAM, [28, 24], [44, 6], [60, 24]), shape(INK, [40, 40], [49, 40], [49, 57], [40, 57])],
  state: [line(INK, 5, [16, 60], [16, 5]), shape(TEAM, [18, 7], [56, 7], [47, 20], [56, 34], [18, 34]), circle(PALE, 32, 20, 6)],
  crown: [shape(TEAM, [7, 48], [5, 18], [20, 32], [32, 10], [44, 32], [59, 18], [57, 48]), shape(PALE, [8, 48], [56, 48], [56, 56], [8, 56]), circle(PALE, 5, 16, 4), circle(PALE, 32, 9, 4), circle(PALE, 59, 16, 4)],
  // A column broken off, its top on the ground.
  fall: [shape(PALE, [13, 52], [15, 22], [22, 28], [27, 18], [32, 26], [33, 52]), line(INK, 2, [20, 32], [19, 50]), line(INK, 2, [27, 30], [27, 50]), shape(TEAM, [7, 52], [39, 52], [39, 60], [7, 60]), shape(TEAM, [40, 40], [56, 33], [62, 45], [46, 53])],
  war: [line(PALE, 6, [16, 48], [48, 12]), line(PALE, 6, [48, 48], [16, 12]), shape(PALE, [43, 12], [54, 5], [50, 18]), shape(PALE, [21, 12], [10, 5], [14, 18]), line(TEAM, 6, [11, 38], [27, 52]), line(TEAM, 6, [53, 38], [37, 52]), circle(TEAM, 13, 53, 5), circle(TEAM, 51, 53, 5)],
  // A sealed scroll.
  treaty: [shape(PALE, [14, 8], [50, 8], [50, 52], [14, 52]), line(PALE, 8, [12, 8], [52, 8]), line(PALE, 8, [12, 52], [52, 52]), line(INK, 3, [21, 19], [43, 19]), line(INK, 3, [21, 28], [43, 28]), circle(TEAM, 40, 43, 9)],
  plague: [circle(PALE, 32, 25, 20), shape(PALE, [20, 38], [44, 38], [43, 56], [21, 56]), circle(INK, 24, 27, 6), circle(INK, 40, 27, 6), shape(INK, [32, 33], [36, 41], [28, 41]), line(INK, 3, [28, 47], [28, 56]), line(INK, 3, [36, 47], [36, 56])],
  // An empty bowl.
  famine: [shape(TEAM, [5, 28], [59, 28], [52, 46], [40, 55], [24, 55], [12, 46]), shape(INK, [10, 28], [54, 28], [48, 33], [16, 33]), shape(PALE, [23, 55], [41, 55], [43, 61], [21, 61]), line(INK, 3, [46, 24], [58, 8])],
  // A domed shrine with light over it.
  faith: [shape(TEAM, [14, 40], [18, 30], [26, 24], [32, 20], [38, 24], [46, 30], [50, 40]), shape(PALE, [14, 40], [50, 40], [50, 58], [14, 58]), shape(INK, [27, 58], [27, 49], [32, 44], [37, 49], [37, 58]), line(INK, 3, [32, 21], [32, 14]), ray(32, 13, 0, 4, 11), ray(32, 13, 60, 5, 12), ray(32, 13, -60, 5, 12)],
  voyage: [line(INK, 4, [32, 6], [32, 42]), shape(PALE, [35, 8], [54, 24], [56, 37], [35, 37]), shape(PALE, [29, 16], [13, 37], [29, 37]), shape(TEAM, [4, 42], [60, 42], [50, 56], [14, 56])],
  // A torch held up.
  free: [shape(TEAM, [32, 2], [42, 14], [40, 25], [24, 25], [21, 15]), shape(PALE, [30, 11], [36, 20], [32, 25], [27, 20]), shape(INK, [20, 26], [44, 26], [40, 33], [24, 33]), shape(PALE, [27, 33], [37, 33], [34, 60], [30, 60])],
  disaster: [shape(PALE, [3, 58], [24, 26], [40, 26], [61, 58]), shape(TEAM, [24, 26], [40, 26], [46, 37], [39, 34], [35, 43], [29, 34], [20, 37]), circle(INK, 26, 15, 7), circle(INK, 37, 11, 8), circle(INK, 44, 18, 5)],
  record: [shape(TEAM, ...star(32, 33, 30)), shape(PALE, ...star(32, 33, 14))],
  launch: [shape(PALE, [32, 2], [41, 16], [42, 42], [22, 42], [23, 16]), shape(TEAM, [22, 28], [12, 46], [22, 44]), shape(TEAM, [42, 28], [52, 46], [42, 44]), circle(INK, 32, 21, 4), shape(TEAM, [26, 45], [38, 45], [32, 62])],
  milestone: [shape(PALE, [18, 56], [18, 20], [24, 10], [32, 6], [40, 10], [46, 20], [46, 56]), line(INK, 3, [26, 24], [38, 24]), line(INK, 3, [26, 34], [38, 34]), shape(TEAM, [8, 56], [56, 56], [56, 61], [8, 61])],
};

/** The faces in the order of `NEWS`. */
export const drawNewsAtlas = (canvas: HTMLCanvasElement): HTMLCanvasElement => drawPictures(canvas, NEWS.map((kind) => FACES[kind]), 5);
