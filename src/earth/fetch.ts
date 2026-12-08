/** Loads the baked Earth in the page or in a worker. */
import type { Earth } from '../shared/earth.ts';
import { decodeEarth, type EarthVectors } from './decode.ts';

async function get(url: string): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`could not load ${url} (${response.status})`);
  return response;
}

export async function fetchEarth(base: string = `${import.meta.env.BASE_URL}data/`): Promise<Earth> {
  const [packed, vectors] = await Promise.all([get(`${base}earth.hbin`).then((r) => r.arrayBuffer()), get(`${base}earth.json`).then((r) => r.json() as Promise<EarthVectors>)]);
  const magic = new Uint8Array(packed, 0, 2);
  // Some servers unpack the file on the way; only unpack it if it still is packed.
  const data = magic[0] === 0x1f && magic[1] === 0x8b ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : packed;
  return decodeEarth(data, vectors);
}
