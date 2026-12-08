/** Reads the baked Earth. Runs in the page, in a worker and under Bun. */
import { CELLS, HEIGHT, WIDTH } from '../shared/grid.ts';
import type { Earth, Feature } from '../shared/earth.ts';

export interface EarthVectors {
  features: Feature[];
  coasts: number[][];
  lakes: number[][];
  rivers: { feature: number; size: number; points: number[] }[];
}

const TYPES = { Uint8Array, Int8Array, Uint16Array, Int16Array } as const;

/** `data` is the unpacked content of earth.hbin. */
export function decodeEarth(data: ArrayBuffer, vectors: EarthVectors): Earth {
  const head = new Uint8Array(data, 0, 4);
  if (head[0] !== 0x48 || head[1] !== 0x52 || head[2] !== 0x54 || head[3] !== 0x48) throw new Error('not an Earth file');
  const length = new DataView(data).getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 8, length))) as {
    width: number;
    height: number;
    layers: { name: string; type: keyof typeof TYPES; offset: number }[];
  };
  if (header.width !== WIDTH || header.height !== HEIGHT) throw new Error('Earth file does not match the grid');
  const start = Math.ceil((8 + length) / 8) * 8;
  const layers = Object.fromEntries(header.layers.map((l) => [l.name, new TYPES[l.type](data, start + l.offset, CELLS)]));
  return {
    ...(layers as unknown as Omit<Earth, 'features' | 'coasts' | 'lakes' | 'rivers'>),
    features: vectors.features,
    coasts: vectors.coasts.map((points) => Float32Array.from(points)),
    lakes: vectors.lakes.map((points) => Float32Array.from(points)),
    rivers: vectors.rivers.map((r) => ({ feature: r.feature, size: r.size, points: Float32Array.from(r.points) })),
  };
}
