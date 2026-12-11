/**
 * Saving. The whole state is the world's typed arrays and one JSON object, so a save is just
 * those laid end to end: a few megabytes, written in a few milliseconds.
 *
 * Layout: "HST2", a version, the JSON length, the JSON (padded to 8 bytes), then each array's
 * bytes (each padded to 8), in the order the JSON lists them.
 */
import type { ActRecord } from '../shared/world.ts';
import { deathYear } from './people.ts';
import type { Named, World } from './world.ts';

const VERSION = 1;

export function save(w: World): Uint8Array {
  const arrays = w.arrays();
  const head = new TextEncoder().encode(JSON.stringify({ state: w.s, arrays: arrays.map(([name, a]) => [name, a.byteLength]) }));
  const pad = (n: number) => Math.ceil(n / 8) * 8;
  let size = 12 + pad(head.length);
  for (const [, a] of arrays) size += pad(a.byteLength);
  const out = new Uint8Array(size);
  out.set([0x48, 0x53, 0x54, 0x32]);
  const view = new DataView(out.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, head.length, true);
  out.set(head, 12);
  let at = 12 + pad(head.length);
  for (const [, a] of arrays) {
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    at += pad(a.byteLength);
  }
  return out;
}

/** Loads a save into a world. Says whether the map of travel has changed since it was written, and so must be worked out again. */
export function load(w: World, data: Uint8Array): boolean {
  if (data[0] !== 0x48 || data[1] !== 0x53 || data[2] !== 0x54 || data[3] !== 0x32) throw new Error('not a saved history');
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(4, true) !== VERSION) throw new Error('this save is from another version of the engine');
  const length = view.getUint32(8, true);
  const head = JSON.parse(new TextDecoder().decode(data.subarray(12, 12 + length))) as { state: Named; arrays: [string, number][] };
  if (head.state.seed !== w.s.seed) throw new Error(`this save belongs to the world "${head.state.seed}", not "${w.s.seed}"`);
  const pad = (n: number) => Math.ceil(n / 8) * 8;
  const mine = new Map(w.arrays());
  let at = 12 + pad(length);
  let relaned = false;
  for (const [name, bytes] of head.arrays) {
    const target = mine.get(name);
    // An older engine knew fewer sea lanes. What it wrote about each link is worked out afresh.
    if (target && target.byteLength !== bytes && (name === 'edgeDays' || name === 'contact')) {
      relaned = true;
      at += pad(bytes);
      continue;
    }
    if (!target || target.byteLength !== bytes) throw new Error('this save does not fit this Earth');
    new Uint8Array(target.buffer, target.byteOffset, bytes).set(data.subarray(at, at + bytes));
    at += pad(bytes);
  }
  // A save from before there were more techniques has shorter lists of them.
  const state = head.state;
  const fresh = w.s;
  for (const key of ['techFirst', 'techReady', 'techRipe'] as const) {
    const list: (number | null)[] = state[key];
    while (list.length < fresh[key].length) list.push(fresh[key][list.length]);
  }
  // An older engine wrote a death in 2 BCE as -1, which is what the living carry.
  const living = new Set<number>(state.living);
  for (const n of state.notables) if (n.died === -1 && !living.has(n.id)) n.died = deathYear(n.dies);
  w.s = state;
  return relaned;
}

/** What a save says without loading it into a world: where it stands and which techniques its world has worked out. */
export function peek(data: Uint8Array): { year: number; step: number; techFirst: (number | null)[]; acts: ActRecord[] } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data[0] !== 0x48 || data[1] !== 0x53 || data[2] !== 0x54 || data[3] !== 0x32) throw new Error('not a saved history');
  const head = JSON.parse(new TextDecoder().decode(data.subarray(12, 12 + view.getUint32(8, true)))) as { state: Named };
  const { year, step, techFirst, acts } = head.state;
  return { year, step, techFirst, acts: acts ?? [] };
}
