import { fetchEarth } from '../src/earth/fetch.ts';
import { roll } from '../src/shared/rng.ts';
import { type Hour, position } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { StreetRegister } from '../src/street/register.ts';
import { TownArt } from '../src/street/renderer.ts';
import { Stage } from '../src/street/stage.ts';

/** A visibility stress test in addition to the live neighbourhood benchmark. Every sprite walks outdoors at detail zoom. */
export async function crowdFrames(count: number) {
  const earth = await fetchEarth(), place = { ...examplePlace(5), population: count };
  const stage = new Stage(place, earth, new StreetRegister(place.seed));
  const art = new TownArt(stage.ground, stage.weather);
  for (const _ of art.build()) continue;
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 800;
  c.style.cssText = 'position:fixed;inset:0;width:1280px;height:800px';
  document.body.append(c);
  const ctx = c.getContext('2d', { alpha: false })!;
  const z = 1.6;
  const seen = { x0: -c.width / 2 / z, y0: -c.height / 2 / z, x1: c.width / 2 / z, y1: c.height / 2 / z, z };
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
        for (const w of stage.walkers) position(w, minute, stage.ground);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#6f8a5c';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.setTransform(z, 0, 0, z, c.width / 2, c.height / 2);
        art.drawGround(ctx);
        art.draw(ctx, seen, stage.walkers, minute, undefined, dt);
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
      onScreen: art.inView,
      drawn: art.drawn,
      frames: deltas.length,
      fps: Math.round(10000 * deltas.length / (stamps.at(-1)! - stamps[0])) / 10,
      p95FrameMs: +deltas[Math.floor(deltas.length * .95)].toFixed(1),
      p95DrawMs: +draws[Math.floor(draws.length * .95)].toFixed(1),
    };
  } finally {
    c.remove();
  }
}
