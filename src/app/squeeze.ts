/**
 * Packing bytes smaller. Deflating a keyframe of a few megabytes takes the better part of a tenth
 * of a second, so the page hands it to a worker of its own; tests and old browsers do it in place.
 */
import { joinSave, splitSave } from './enginepack.ts';

export interface Codec {
  /** `quick` leaves out the laying out anew of an engine save: a fifth larger, in half the time. */
  squeeze(bytes: Uint8Array, quick?: boolean): Promise<Uint8Array>;
  unsqueeze(packed: Uint8Array): Promise<Uint8Array>;
}

async function through(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const piped = new Blob([bytes as BlobPart]).stream().pipeThrough(stream as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

/**
 * The first byte says what was done to the rest: nothing (runtimes without compression streams),
 * deflated, or an engine save laid out anew (see `enginepack.ts`) and then deflated.
 */
const AS_IS = 0;
const DEFLATED = 1;
const ENGINE = 2;

export async function squeeze(bytes: Uint8Array, quick = false): Promise<Uint8Array> {
  let kind = AS_IS;
  let out = bytes;
  if (typeof CompressionStream === 'function') {
    const split = quick ? null : splitSave(bytes);
    kind = split ? ENGINE : DEFLATED;
    out = await through(split ?? bytes, new CompressionStream('deflate-raw'));
  }
  const packed = new Uint8Array(out.length + 1);
  packed[0] = kind;
  packed.set(out, 1);
  return packed;
}

export async function unsqueeze(packed: Uint8Array): Promise<Uint8Array> {
  const body = packed.subarray(1);
  if (packed[0] === AS_IS) return body;
  const out = await through(body, new DecompressionStream('deflate-raw'));
  return packed[0] === ENGINE ? joinSave(out) : out;
}

export const inPlace: Codec = { squeeze, unsqueeze };

export type ToSqueezer = { id: number; unpack: boolean; quick: boolean; bytes: Uint8Array };
export type FromSqueezer = { id: number; bytes: Uint8Array | null };

/** A codec that works in a worker. If the worker fails, the work is done in place instead. */
export function workerCodec(): Codec {
  let worker: Worker | null;
  const waiting = new Map<number, (bytes: Uint8Array | null) => void>();
  let calls = 0;
  const giveUp = (): void => {
    worker = null;
    for (const resolve of waiting.values()) resolve(null);
    waiting.clear();
  };
  try {
    worker = new Worker(new URL('./squeeze.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<FromSqueezer>) => {
      waiting.get(data.id)?.(data.bytes);
      waiting.delete(data.id);
    };
    worker.onerror = giveUp;
  } catch {
    worker = null;
  }
  const ask = (unpack: boolean, bytes: Uint8Array, quick = false): Promise<Uint8Array> => {
    const local = (): Promise<Uint8Array> => (unpack ? unsqueeze(bytes) : squeeze(bytes, quick));
    if (!worker) return local();
    // The worker gets its own copy, so that the caller's bytes are still there if it fails.
    const copy = bytes.slice();
    return new Promise<Uint8Array | null>((resolve) => {
      const id = ++calls;
      waiting.set(id, resolve);
      worker!.postMessage({ id, unpack, quick, bytes: copy } satisfies ToSqueezer, [copy.buffer]);
    }).then((done) => done ?? local());
  };
  return { squeeze: (bytes, quick) => ask(false, bytes, quick), unsqueeze: (packed) => ask(true, packed) };
}
