/**
 * What a sickness or a famine sounds like, following the story as it is drawn (see
 * `street/ordeal.ts`): coughing behind shut doors, a bell for the dead, the dead cart and the spade,
 * and in a famine a dry quiet. It is meant to be quieter than an ordinary day, not busier.
 */
import type { Ordeal, SorrowKind } from '../street/ordeal.ts';
import type { Place, Source } from './town.ts';

/** Chapter by chapter, the mean seconds between one and the next; absent where it is not heard. */
const COUGHS = { comes: 11, spreads: 6, worst: 3.4, leaving: 6, after: 16 } as const;
const TOLLS = { spreads: 30, worst: 14, leaving: 22, after: 40 } as const;

export interface Hearing {
  centre: Place;
  temples: Place[];
  streets: Place[];
  metal: boolean;
  /** 0 by night to 1 by day. */
  day: number;
}

export function ordealSources(ordeal: Ordeal, t: number, here: Hearing): Source[] {
  const found: Source[] = [];
  const now = (sound: Source['sound'], at: Place[], every: number | undefined, level = 1, carry?: number) => {
    if (at.length && every && level > 0.01) found.push({ sound, at, every, level: Math.min(1, level), carry });
  };
  const chapter = ordeal.chapter(t);
  const bad = ordeal.bad;
  const figures = ordeal.figures(t);
  const where = (...kinds: SorrowKind[]): Place[] => figures.filter((f) => kinds.includes(f.kind)).slice(0, 8).map((f) => [f.x, f.y, 1]);
  const graves: Place[] = ordeal.burial.map(([x, y]) => [x, y, 1]);
  const burying = ordeal.raised.some((r) => r.kind === 'grave' && r.at <= t);
  // A worse one is heard more often.
  const often = 1.5 - 0.8 * bad;
  const bell = TOLLS[chapter as keyof typeof TOLLS];

  if (ordeal.of.kind === 'plague') {
    const shut: Place[] = ordeal.doors(t).filter((_, i) => i % 3 === 0).slice(0, 8).map(([x, y]) => [x, y, 1]);
    const coughs = COUGHS[chapter as keyof typeof COUGHS];
    now('cough', [...shut, ...here.streets.slice(0, 8)], coughs && coughs * often, 0.9);
    if (burying) now(here.metal ? 'toll' : 'templeDrum', here.temples.length ? here.temples : [here.centre], bell && bell * often, 0.8, 2.4);
    now('ambulance', where('ambulance'), 17, 0.8, 2);
  } else {
    found.push({ sound: 'parched', at: [here.centre], level: Math.min(1, (0.25 + t / 40) * (0.55 + 0.45 * bad)) });
    const queue = where('queuing');
    if (queue.length > 2) found.push({ sound: 'murmur', at: queue.slice(0, 1), level: 0.2 });
    now('scoop', where('giving'), 11, 0.9);
    now('cough', queue, chapter === 'worst' || chapter === 'leaving' ? 13 : 0, 0.7);
    if (burying && here.metal) now('toll', here.temples, bell && bell * 2, 0.6, 2.4);
    now('creak', here.streets, 19, 0.7);
  }

  if (burying) {
    now('hoe', where('digger'), 4.5, 0.55 * here.day);
    now('lament', where('mourner'), chapter === 'worst' ? 14 * often : 26 * often, 0.85);
  }
  if (bad >= 0.25 && t >= 24) now('crow', graves, 15 * often, here.day);
  now('handcart', where('deadcart', 'handcart'), 5.5, 0.8);
  now('stepEarth', where('leaving'), 0.6, 0.4);
  now('oldCar', where('car'), 6, 0.6);
  return found;
}
