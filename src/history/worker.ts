/** The history engine as a web worker: loads the Earth and hands every message to the host. */
import { fetchEarth } from '../earth/fetch.ts';
import { createHost } from './host.ts';
import type { Reply, Request } from './protocol.ts';

/** The worker's own scope, typed by hand: the page's type library does not describe it. */
const scope = self as unknown as {
  postMessage(message: Reply, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<Request>) => void) | null;
};

const host = createHost(
  () => fetchEarth(),
  (reply, transfer) => scope.postMessage(reply, transfer),
);
scope.onmessage = (event) => host.handle(event.data);
