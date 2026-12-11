/** The Watch pace: how fast time goes by what has just happened, and that how fast it goes never changes what happens. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { createHost } from '../src/history/host.ts';
import type { Reply, Request } from '../src/history/protocol.ts';
import { Attention } from '../src/shared/interest.ts';
import { START_YEAR, stepLength, TODAY, watchYearsPerSecond } from '../src/shared/time.ts';
import type { ChronicleEvent, EventKind, Pace } from '../src/shared/world.ts';

const event = (kind: EventKind, importance: 1 | 2 | 3, more: Partial<ChronicleEvent> = {}): ChronicleEvent => ({ id: 1, year: 100, kind, importance, cell: 7, text: kind, ...more }) as ChronicleEvent;

/** Attention that has seen the beginnings, so that nothing but what it is told is new. */
const grown = () => new Attention((['farming', 'city', 'state', 'war', 'faith', 'invention', 'plague', 'empire', 'peace'] as const).map((k) => event(k, 3)));

/** Lets so many seconds go by, and says how fast time went at the end. */
const wait = (a: Attention, seconds: number, average = 3): number => {
  let rate = 0;
  for (let t = 0; t < seconds; t += 1 / 60) rate = a.rate(average, 1 / 60);
  return rate;
};

describe('the pace of watching', () => {
  test('slows for news within half a second, and picks up again by degrees', () => {
    const a = grown();
    const before = wait(a, 10);
    expect(a.hear([event('war', 3)])).not.toBeNull();
    const during = wait(a, 1);
    expect(during).toBeLessThan(before / 3);
    wait(a, 5);
    // After that it never jumps from one frame to the next.
    let last = a.rate(3, 1 / 60);
    const first = last;
    for (let i = 0; i < 60 * 12; i++) {
      const rate = a.rate(3, 1 / 60);
      expect(rate / last).toBeLessThan(1.03);
      last = rate;
    }
    expect(last).toBeGreaterThan(first * 3);
  });

  test('goes faster the longer nothing has happened, up to a limit', () => {
    const a = grown();
    const soon = wait(a, 4);
    const later = wait(a, 16);
    expect(later).toBeGreaterThan(soon * 1.5);
    expect(wait(new Attention(), 300, 70)).toBeLessThanOrEqual(170);
  });

  test('takes the same news over and over for less, and the first of anything for the most', () => {
    const a = grown();
    expect(a.hear([event('city', 2)])).not.toBeNull();
    wait(a, 8);
    expect(a.hear([event('city', 2)])).toBeNull();
    wait(a, 40);
    expect(a.hear([event('city', 2)])).not.toBeNull();
    expect(new Attention().hear([event('farming', 2)])).not.toBeNull();
    // What the user did is always worth it.
    wait(a, 1);
    expect(a.hear([event('city', 1, { act: true })])).not.toBeNull();
  });

  test('looks at small things only when there has been nothing better for a while', () => {
    const a = grown();
    a.hear([event('war', 3)]);
    wait(a, 8);
    expect(a.hear([event('collapse', 1)])).toBeNull();
    wait(a, 20);
    expect(a.hear([event('collapse', 1)])).not.toBeNull();
  });

  test('does not take for new what happened at another pace', () => {
    const a = new Attention();
    a.pass([event('faith', 2)]);
    a.hear([event('war', 3)]);
    const b = new Attention();
    b.hear([event('war', 3)]);
    for (const x of [a, b]) wait(x, 1);
    // To the one it is the first faith of all, worth as much as any war; to the other one more.
    const slow = (x: Attention) => (x.hear([event('faith', 2)]), wait(x, 6));
    expect(slow(a)).toBeGreaterThan(slow(b));
  });

  test('makes up for time spent looking at something', () => {
    const [kept, late] = [grown(), grown()];
    late.lost(60);
    expect(wait(late, 3)).toBeGreaterThan(wait(kept, 3) * 1.5);
  });

  test('gets to today in about forty minutes, however much or little there is to see', () => {
    for (const every of [4, 12, 30]) {
      const a = new Attention();
      let [year, seconds, owed, next] = [START_YEAR, 0, 0, 5];
      const kinds: EventKind[] = ['city', 'state', 'war', 'faith', 'invention', 'plague', 'empire', 'peace'];
      for (let n = 0; year < TODAY; seconds += 1 / 30) {
        owed += a.rate(watchYearsPerSecond(year), 1 / 30) / 30;
        while (owed >= stepLength(year)) {
          owed -= stepLength(year);
          year += stepLength(year);
        }
        if (seconds < next) continue;
        next = seconds + every;
        a.hear([event(kinds[n % kinds.length], n++ % 3 ? 2 : 3)]);
      }
      expect(seconds / 60).toBeGreaterThan(28);
      expect(seconds / 60).toBeLessThan(50);
    }
  });
});

describe('a history at any pace', () => {
  const earth = readEarth();

  /** Runs a history in a host at a pace for a while, with the camera's requests as they come, then flat out to a year. */
  async function run(mode: 'real' | 'wild', pace: Pace, to: number, linger = false): Promise<{ hash: number; watched: number; news: number }> {
    const waiting = new Map<number, (reply: Extract<Reply, { type: 'answer' }>) => void>();
    const news = new Set<number>();
    let watched = START_YEAR;
    const host = createHost(
      () => earth,
      (reply) => {
        if (reply.type === 'update' && reply.status.news !== undefined) news.add(reply.status.news);
        if (reply.type === 'update') watched = reply.status.year;
        if (reply.type === 'answer') waiting.get(reply.id)?.(reply);
        if (reply.type === 'failed') throw new Error(reply.message);
      },
    );
    const ask = (request: Request & { id: number }) => new Promise<Extract<Reply, { type: 'answer' }>>((resolve) => (waiting.set(request.id, resolve), host.handle(request)));
    host.handle({ type: 'start', seed: 'pace', mode });
    host.handle({ type: 'pace', pace });
    for (let i = 0; i < 6; i++) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (linger) host.handle({ type: 'pace', pace, linger: 0.1 * i, away: i * 20 });
    }
    host.handle({ type: 'pace', pace: 'paused' });
    const reached = watched;
    await ask({ type: 'advance', id: 1, year: to });
    const { value } = await ask({ type: 'fingerprint', id: 2 });
    return { hash: (value as { hash: number }).hash, watched: reached, news: news.size };
  }

  for (const mode of ['real', 'wild'] as const) {
    test(`is the same history (${mode})`, async () => {
      const to = -8500;
      const engine = createEngine(earth, 'pace', undefined, mode);
      while (engine.year < to) engine.step();
      const paces = [await run(mode, 'watch', to), await run(mode, 'watch', to, true), await run(mode, 'fast', to)];
      for (const { hash, watched } of paces) {
        expect(hash).toBe(engine.hash());
        expect(watched).toBeGreaterThan(START_YEAR);
        expect(watched).toBeLessThan(to);
      }
    }, 60_000);
  }
});
