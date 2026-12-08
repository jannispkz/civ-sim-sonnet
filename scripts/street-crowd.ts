import { fetchEarth } from '../src/earth/fetch.ts';
import { roll } from '../src/shared/rng.ts';
import type { Hour } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { StreetRegister } from '../src/street/register.ts';
import { View } from '../src/street/renderer.ts';
import { Stage } from '../src/street/stage.ts';

/** A visibility stress test in addition to the live neighbourhood benchmark. Every sprite walks outdoors at detail zoom. */
export async function crowdFrames(count: number) {
  const earth = await fetchEarth(), place = { ...examplePlace(5), population: count };
  const stage = new Stage(place, earth, new StreetRegister(place.seed));
  const view = new View(stage.ground, stage.weather);
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 800;
  c.style.cssText = 'position:fixed;inset:0;width:1280px;height:800px';
  document.body.append(c);
  const ctx = c.getContext('2d', { alpha: false })!;
  view.zoom = view.targetZoom = 1.6;
  view.x =
    view.y =
    view.targetX =
    view.targetY =
      0;
  for (const w of stage.walkers) {
    const corner = (salt: number) => ({ u: Math.floor(roll(w.p.key, salt, 1) * 18) - 9, v: Math.floor(roll(w.p.key, salt, 2) * 18) - 9 });
    const from: Hour = { start: 0, kind: 'rest', at: corner(0), title: 'At home', thought: '', why: '' };
    w.plan = [from, { ...from, start: 1, kind: 'travel', at: corner(1), title: 'Walking' }, { ...from, start: 1439 }];
    w.index = 1;
  }
  const stamps: number[] = [], draws: number[] = [];
  let previous = performance.now();
  try {
    await new Promise<void>((done) => {
      let n = 0;
      const frame = (now: number) => {
        const minute = 450 + now / 500, dt = Math.max(0, (now - previous) / 1000);
        previous = now;
        const begin = performance.now();
        view.framePeople(stage.walkers, minute);
        view.draw(ctx, c.width, c.height, stage.walkers, minute, undefined, dt);
        if (n++ >= 45) {
          stamps.push(now);
          draws.push(performance.now() - begin);
        }
        if (stamps.length < 181) requestAnimationFrame(frame);
        else done();
      };
      requestAnimationFrame(frame);
    });
    const deltas = stamps.slice(1).map((t, i) => t - stamps[i]).sort((a, b) => a - b);
    draws.sort((a, b) => a - b);
    return {
      people: count,
      onScreen: view.inView,
      drawn: view.drawn,
      frames: deltas.length,
      fps: Math.round(10000 * deltas.length / (stamps.at(-1)! - stamps[0])) / 10,
      p95FrameMs: +deltas[Math.floor(deltas.length * .95)].toFixed(1),
      p95DrawMs: +draws[Math.floor(draws.length * .95)].toFixed(1),
    };
  } finally {
    c.remove();
  }
}
