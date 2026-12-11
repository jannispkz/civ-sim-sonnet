/** Markets, the goods that are traded through them, and the money they are paid in. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { network } from '../src/history/network.ts';

const earth = readEarth();

describe('the reach of markets', () => {
  test('every province passes on the pull of its market, and all its trade gets there', () => {
    const engine = createEngine(earth, 'hearth');
    const w = engine.world;
    const geo = w.geo;
    // A peopled world with ships, so that markets reach far.
    for (let p = 0; p < geo.P; p++) {
      w.useLo[p] = 0xffffffff;
      w.urb[p] = 0.02 + 0.2 * w.fixed(1, p);
    }
    network(w, 0);
    let late = 0;
    for (let p = 0; p < geo.P; p++) {
      if (w.access[p] <= 0) continue;
      for (let e = geo.edgeStart[p]; e < geo.edgeStart[p + 1]; e++) {
        const x = w.edgeDays[e] / 25;
        if (w.edgeDays[e] < 1e8 && w.access[p] / (1 + x + 0.5 * x * x) > w.access[geo.edgeTo[e]] * 1.000001) late++;
      }
    }
    expect(late).toBe(0);
    // What reaches the markets is what everyone sends.
    let sent = 0;
    let arrived = 0;
    for (let p = 0; p < geo.P; p++) {
      if (w.pPop[p] >= 1) sent += (w.urb[p] + 0.01) * w.pPop[p];
      if (w.parent[p] < 0) arrived += w.flow[p];
    }
    expect(arrived / sent).toBeCloseTo(1, 3);
  });
});
