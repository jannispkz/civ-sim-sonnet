/**
 * An engine save laid out so that it deflates smaller, and back again to the very same bytes. A
 * save (see `src/history/save.ts`) is a head of JSON and then the world's arrays. Here the lists in
 * the JSON are turned into columns, arrays of decimals that look like noise have their first bytes
 * put together, then their second bytes and so on, and an array that largely repeats another is
 * kept as what differs from it. What was done is written down with the result, so unpacking does
 * not depend on the lists below.
 */
import { fromColumns, toColumns } from './columns.ts';

/** Arrays of four byte numbers worth taking apart byte by byte. */
const SHUFFLE = ['pop', 'crowd'];
/** Arrays kept against another: what the land feeds now is mostly what it would feed all farmed. */
const AGAINST: [string, string][] = [['K', 'farmK']];

interface Note {
  head: unknown;
  shuffled: string[];
  against: [string, string][];
}

interface Head {
  arrays: [string, number][];
}

const text = new TextEncoder();
const untext = new TextDecoder();
const pad = (n: number): number => Math.ceil(n / 8) * 8;
const MAGIC = [0x48, 0x53, 0x54, 0x32];
const VERSION = 1;

/** Four byte numbers taken apart: all the first bytes, then all the second, and so on. */
function shuffle(from: Uint8Array, to: Uint8Array, back: boolean): void {
  const n = from.length >> 2;
  for (let k = 0; k < 4; k++) {
    const run = k * n;
    if (back) for (let i = 0; i < n; i++) to[i * 4 + k] = from[run + i];
    else for (let i = 0; i < n; i++) to[run + i] = from[i * 4 + k];
  }
}

function xor(into: Uint8Array, other: Uint8Array): void {
  for (let i = 0; i < into.length; i++) into[i] ^= other[i];
}

/** The save laid out for packing, or null for bytes that are not an engine save of the known kind. */
export function splitSave(save: Uint8Array): Uint8Array | null {
  if (save.length < 12 || MAGIC.some((byte, i) => save[i] !== byte)) return null;
  const view = new DataView(save.buffer, save.byteOffset, save.byteLength);
  if (view.getUint32(4, true) !== VERSION) return null;
  const length = view.getUint32(8, true);
  const head = JSON.parse(untext.decode(save.subarray(12, 12 + length))) as Head;
  const arrays = new Map<string, Uint8Array>();
  let at = 12 + pad(length);
  let total = 0;
  for (const [name, bytes] of head.arrays) {
    arrays.set(name, save.subarray(at, at + bytes));
    at += pad(bytes);
    total += bytes;
  }
  if (at !== save.length) return null;
  const alike = ([a, b]: [string, string]): boolean => arrays.get(a)?.length === arrays.get(b)?.length && arrays.has(a);
  const note: Note = { head: toColumns(head), shuffled: SHUFFLE.filter((name) => (arrays.get(name)?.length ?? 1) % 4 === 0), against: AGAINST.filter(alike) };
  const written = text.encode(JSON.stringify(note));
  const out = new Uint8Array(4 + written.length + total);
  new DataView(out.buffer).setUint32(0, written.length, true);
  out.set(written, 4);
  const shuffled = new Set(note.shuffled);
  const against = new Map(note.against);
  let to = 4 + written.length;
  for (const [name, source] of arrays) {
    const target = out.subarray(to, to + source.length);
    if (shuffled.has(name)) shuffle(source, target, false);
    else target.set(source);
    const other = against.get(name);
    if (other !== undefined) xor(target, arrays.get(other)!);
    to += source.length;
  }
  return out;
}

/** The engine save that `splitSave` was given. */
export function joinSave(split: Uint8Array): Uint8Array {
  const length = new DataView(split.buffer, split.byteOffset, split.byteLength).getUint32(0, true);
  const note = JSON.parse(untext.decode(split.subarray(4, 4 + length))) as Note;
  const head = fromColumns(note.head) as Head;
  const written = text.encode(JSON.stringify(head));
  let size = 12 + pad(written.length);
  for (const [, bytes] of head.arrays) size += pad(bytes);
  const out = new Uint8Array(size);
  out.set(MAGIC);
  const view = new DataView(out.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, written.length, true);
  out.set(written, 12);
  const shuffled = new Set(note.shuffled);
  const arrays = new Map<string, Uint8Array>();
  let from = 4 + length;
  let at = 12 + pad(written.length);
  for (const [name, bytes] of head.arrays) {
    const source = split.subarray(from, from + bytes);
    const target = out.subarray(at, at + bytes);
    arrays.set(name, target);
    // One kept against another is still as it was laid out, until that other is whole again.
    if (shuffled.has(name)) shuffle(source, target, true);
    else target.set(source);
    from += bytes;
    at += pad(bytes);
  }
  for (const [name, other] of note.against) xor(arrays.get(name)!, arrays.get(other)!);
  return out;
}
