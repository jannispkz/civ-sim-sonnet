/**
 * The world grid: 0.25 degree cells, row 0 at the North Pole, column 0 at 180 degrees west.
 * It wraps east to west and stops at the poles.
 */
export const WIDTH = 1440;
export const HEIGHT = 720;
export const CELLS = WIDTH * HEIGHT;
export const CELL_DEGREES = 0.25;

export const cellX = (cell: number): number => cell % WIDTH;
export const cellY = (cell: number): number => (cell / WIDTH) | 0;
export const cellLon = (cell: number): number => -180 + (cellX(cell) + 0.5) * CELL_DEGREES;
export const cellLat = (cell: number): number => 90 - (cellY(cell) + 0.5) * CELL_DEGREES;

/** The cell at a column and row; the column wraps, a row off the map gives -1. */
export function cellIndex(x: number, y: number): number {
  if (y < 0 || y >= HEIGHT) return -1;
  return y * WIDTH + (((x % WIDTH) + WIDTH) % WIDTH);
}

export function cellAt(lon: number, lat: number): number {
  const x = Math.floor((lon + 180) / CELL_DEGREES);
  const y = Math.min(HEIGHT - 1, Math.max(0, Math.floor((90 - lat) / CELL_DEGREES)));
  return cellIndex(x, y);
}

/** The eight surrounding offsets, orthogonal ones first. */
export const AROUND: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];

/** Area of a cell in square kilometres; cells shrink towards the poles. */
export function cellAreaKm2(cell: number): number {
  const side = CELL_DEGREES * 111.32;
  return side * side * Math.cos((cellLat(cell) * Math.PI) / 180);
}

export function distanceKm(a: number, b: number): number {
  const rad = Math.PI / 180;
  const la = cellLat(a) * rad;
  const lb = cellLat(b) * rad;
  const dLat = lb - la;
  const dLon = (cellLon(b) - cellLon(a)) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la) * Math.cos(lb) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
