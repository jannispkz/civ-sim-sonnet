/** The worker's side of `workerCodec`: packs and unpacks bytes off the page's thread. */
import { squeeze, unsqueeze, type FromSqueezer, type ToSqueezer } from './squeeze.ts';

const scope = self as unknown as { postMessage(message: FromSqueezer, transfer?: Transferable[]): void; onmessage: ((event: MessageEvent<ToSqueezer>) => void) | null };

scope.onmessage = async ({ data }) => {
  try {
    const done = await (data.unpack ? unsqueeze(data.bytes) : squeeze(data.bytes, data.quick));
    // Unpacking may hand back a view into the bytes that came in; only a whole buffer can be sent on.
    const bytes = done.byteOffset === 0 && done.byteLength === done.buffer.byteLength ? done : done.slice();
    scope.postMessage({ id: data.id, bytes }, [bytes.buffer as ArrayBuffer]);
  } catch {
    scope.postMessage({ id: data.id, bytes: null });
  }
};
