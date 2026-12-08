/** Loads the baked Earth from disk, for tests and scripts. Never import this from the page. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Earth } from '../shared/earth.ts';
import { decodeEarth, type EarthVectors } from './decode.ts';

let cached: Earth | undefined;

export function readEarth(): Earth {
  if (cached) return cached;
  const dir = join(import.meta.dirname, '../../public/data');
  const bytes = gunzipSync(readFileSync(join(dir, 'earth.hbin')));
  const vectors = JSON.parse(readFileSync(join(dir, 'earth.json'), 'utf8')) as EarthVectors;
  cached = decodeEarth(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, vectors);
  return cached;
}
