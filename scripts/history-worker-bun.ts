/**
 * The history worker for Bun: the same host as src/history/worker.ts, with the Earth read from
 * disk. Tests and scripts start it to drive the engine through the real client:
 * connect(new Worker(new URL('../scripts/history-worker-bun.ts', import.meta.url)), { seed })
 */
import { readEarth } from '../src/earth/node.ts';
import { createHost } from '../src/history/host.ts';
import type { Reply, Request } from '../src/history/protocol.ts';

const scope = self as unknown as {
  postMessage(message: Reply, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<Request>) => void) | null;
};

const host = createHost(readEarth, (reply, transfer) => scope.postMessage(reply, transfer));
scope.onmessage = (event) => host.handle(event.data);
