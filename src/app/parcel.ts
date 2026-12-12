/**
 * A world as one file, to keep outside the browser or give to someone: everything the vault has of
 * it, the timeline and the moments kept for going back included. The file starts with a mark and the
 * length of a header; the header (JSON) says what follows and how long each piece is.
 */
import type { Mode } from '../shared/world.ts';
import { SWATCHES, type ColourNotes } from '../atlas/colours.ts';
import { LAYERS, type Layer } from '../atlas/layers.ts';
import type { Keyframe } from './keyframes.ts';
import { isPicture } from './miniature.ts';
import type { SeriesData } from './series.ts';
import type { Codec } from './squeeze.ts';
import type { CheckpointRef, Parent, SavedWorld, Vault, WorldData, WorldMeta } from './storage.ts';
import { rootingOf } from './tale.ts';

const MARK = 'HEARTH\r\n';
const VERSION = 1;
export const FILE_ENDING = '.hearth';

interface Header {
  version: number;
  meta: WorldMeta;
  data: Omit<WorldData, 'history'>;
  /** Bytes of the packed engine save, which comes first. Then the frames, the routes and the checkpoints, as listed. */
  history: number;
  frames: (Omit<Keyframe, 'bytes'> & { size: number })[];
  routes: { key: string; size: number }[];
  checkpoints: Omit<CheckpointRef, 'bytes'>[];
}

/** A name for the file that says which world it is, in letters every system takes. */
export const fileName = (title: string, year: string): string => `Hearth, ${title}, ${year}`.replace(/[^\p{L}\p{N} ,'()-]+/gu, ' ').replace(/ +/g, ' ').trim() + FILE_ENDING;

/** Writes a saved world as a file. The checkpoints are read from the vault one at a time. */
export async function toFile(world: SavedWorld, vault: Pick<Vault, 'blob'>, codec: Codec): Promise<Blob> {
  const { history, ...data } = world.data;
  const packed = await codec.squeeze(history);
  const routes = [...world.routes];
  const checkpoints: Header['checkpoints'] = [];
  const moments: Uint8Array[] = [];
  for (const ref of world.checkpoints ?? []) {
    const bytes = ref.bytes ?? (await vault.blob(ref.blob));
    // A moment that has been let go meanwhile is left out: the world is whole without it.
    if (!bytes) continue;
    checkpoints.push({ blob: ref.blob, year: ref.year, step: ref.step, size: bytes.length });
    moments.push(bytes);
  }
  const { discarded: _, ...meta } = world.meta;
  const header: Header = {
    version: VERSION,
    meta,
    data,
    history: packed.length,
    frames: world.frames.map(({ bytes, ...frame }) => ({ ...frame, size: bytes.length })),
    routes: routes.map(([key, bytes]) => ({ key, size: bytes.length })),
    checkpoints,
  };
  const head = new TextEncoder().encode(JSON.stringify(header));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, head.length, true);
  return new Blob([MARK, length, head, packed, ...world.frames.map((f) => f.bytes), ...routes.map(([, bytes]) => bytes), ...moments] as BlobPart[], { type: 'application/octet-stream' });
}

const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const words = (v: unknown, most: number): string | undefined => (typeof v === 'string' && v.trim() ? v.slice(0, most) : undefined);

function parentOf(v: unknown): Parent | undefined {
  const parent = v as Parent | undefined;
  if (!parent || typeof parent.id !== 'string' || !number(parent.year)) return undefined;
  return { id: parent.id, year: parent.year, ...(Array.isArray(parent.line) && parent.line.every(number) ? { line: parent.line } : null) };
}

/** What the list says of the world, taken field by field: a file can hold anything. */
function metaOf(v: WorldMeta): WorldMeta | null {
  const seed = words(v?.seed, 200);
  if (!seed || typeof v.id !== 'string' || !number(v.year) || !number(v.population) || !number(v.states)) return null;
  const mode: Mode | undefined = v.mode === 'wild' || v.mode === 'real' ? v.mode : undefined;
  const parent = parentOf(v.parent);
  const name = words(v.name, 80);
  const age = words(v.age, 80);
  const largest = words(v.largest, 80);
  return {
    id: v.id,
    seed,
    ...(mode ? { mode } : null),
    year: v.year,
    population: v.population,
    states: v.states,
    finished: v.finished === true,
    savedAt: 0,
    ...(parent ? { parent } : null),
    ...(name ? { name } : null),
    ...(age ? { age } : null),
    ...(largest ? { largest } : null),
    ...(isPicture(v.picture) ? { picture: v.picture } : null),
  };
}

/** The colours everything had, if they are all there: a world without them is given new ones. */
function coloursOf(v: unknown): ColourNotes | undefined {
  const notes = v as ColourNotes | undefined;
  const whole = (list: unknown): boolean =>
    Array.isArray(list) &&
    list.every((entry) => Array.isArray(entry) && number(entry[0]) && Array.isArray(entry[1]) && entry[1].length > 0 && entry[1].every((s) => number(s?.from) && number(s.since) && Number.isInteger(s.slot) && s.slot >= 0 && s.slot < SWATCHES.length));
  return notes && whole(notes.political) && whole(notes.faith) && whole(notes.culture) ? { political: notes.political, faith: notes.faith, culture: notes.culture } : undefined;
}

const notOne = new Error('That file does not hold a world.');

/** Reads a file back into a world, with the bytes of its checkpoints. Says in plain words why it cannot. */
export async function fromFile(file: Blob, codec: Codec): Promise<SavedWorld & { checkpoints: CheckpointRef[] }> {
  try {
    return await read(file, codec);
  } catch (error) {
    // Something in the header was not what it should be.
    throw error instanceof TypeError ? notOne : error;
  }
}

async function read(file: Blob, codec: Codec): Promise<SavedWorld & { checkpoints: CheckpointRef[] }> {
  const start = new Uint8Array(await file.slice(0, MARK.length + 4).arrayBuffer());
  if (start.length < MARK.length + 4 || new TextDecoder().decode(start.subarray(0, MARK.length)) !== MARK) throw notOne;
  const length = new DataView(start.buffer).getUint32(MARK.length, true);
  let at = MARK.length + 4;
  let header: Header;
  try {
    header = JSON.parse(await file.slice(at, at + length).text()) as Header;
  } catch {
    throw file.size < at + length ? new Error('That file is cut short: part of the world is missing.') : notOne;
  }
  if (header.version > VERSION) throw new Error('That file was written by a newer version of Hearth.');
  const meta = metaOf(header.meta);
  const { data, frames, routes, checkpoints } = header;
  if (!meta || !data || typeof data.register !== 'string' || !Array.isArray(data.series?.years) || !data.series.values || !Array.isArray(frames) || !Array.isArray(routes) || !Array.isArray(checkpoints)) throw notOne;
  at += length;
  const sizes = [header.history, ...frames.map((f) => f.size), ...routes.map((r) => r.size), ...checkpoints.map((c) => c.size)];
  if (!sizes.every((size) => number(size) && size >= 0)) throw notOne;
  if (file.size < at + sizes.reduce((a, b) => a + b, 0)) throw new Error('That file is cut short: part of the world is missing.');
  const take = async (size: number): Promise<Uint8Array> => new Uint8Array(await file.slice(at, (at += size)).arrayBuffer());
  const history = await codec.unsqueeze(await take(header.history)).catch(() => {
    throw new Error('That file is damaged: the world in it cannot be read.');
  });
  const kept: Keyframe[] = [];
  for (const { year, routes: key, from, size } of frames) kept.push({ year, bytes: await take(size), routes: key, ...(from === undefined ? null : { from }) });
  const ways = new Map<string, Uint8Array>();
  for (const { key, size } of routes) ways.set(key, await take(size));
  const moments: CheckpointRef[] = [];
  for (const { blob, year, step, size } of checkpoints) moments.push({ blob, year, step, size, bytes: await take(size) });
  // A statistic that was not a number in some year is written as nothing.
  const values = Object.fromEntries(Object.entries(data.series.values).map(([key, list]) => [key, list.map((v) => v ?? NaN)])) as SeriesData['values'];
  const view = number(data.view?.lon) && number(data.view.lat) && number(data.view.scale) ? data.view : { lon: 10, lat: 20, scale: 0 };
  const layer: Layer = LAYERS.includes(data.layer) ? data.layer : 'natural';
  const colours = coloursOf(data.colours);
  const rooting = rootingOf(data.rooting);
  return {
    meta,
    data: { id: meta.id, history, register: data.register, series: { years: data.series.years, values }, view, layer, sawToday: data.sawToday === true, ...(colours ? { colours } : null), ...(rooting ? { rooting } : null) },
    frames: kept,
    routes: ways,
    checkpoints: moments,
  };
}

/** Hands a file to the user, as a download. */
export function download(file: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  // The browser needs the address until it has begun to write.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
