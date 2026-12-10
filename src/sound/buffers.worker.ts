/** Makes sounds off the page's own thread. */
import { render } from './bank.ts';
import type { Delivery, Order } from './buffers.ts';

const scope = self as unknown as { onmessage: (event: MessageEvent<Order>) => void; postMessage(message: Delivery, transfer: ArrayBuffer[]): void };

scope.onmessage = ({ data }) => {
  const channels = render(data.name, data.take).map((c) => c.slice());
  scope.postMessage({ ...data, channels }, channels.map((c) => c.buffer as ArrayBuffer));
};
