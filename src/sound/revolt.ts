/**
 * What a rising sounds like, following the story as it is drawn (see `street/revolt.ts`): the crowd
 * taking up its words, drums or a siren, barricades going up, shots over their heads, a door giving
 * way and the cheer when something new is proclaimed.
 */
import type { Revolt } from '../street/revolt.ts';
import { startOf } from '../street/story.ts';
import type { Place, Source } from './town.ts';

export interface Hearing {
  centre: Place;
  temples: Place[];
  metal: boolean;
}

export function revoltSources(revolt: Revolt, t: number, here: Hearing): Source[] {
  const found: Source[] = [];
  const loop = (sound: Source['sound'], at: Place[], level: number, carry?: number) => {
    if (at.length && level > 0.01) found.push({ sound, at, level: Math.min(1, level), carry });
  };
  const now = (sound: Source['sound'], at: Place[], every: number, level = 1, carry?: number) => {
    if (at.length && level > 0.01) found.push({ sound, at, every, level: Math.min(1, level), carry });
  };
  const chapter = revolt.chapter(t);
  const uproar = revolt.uproar(t);
  const { manner, overthrow } = revolt;
  const wired = manner === 'modern' || manner === 'future';
  const risen = revolt.figures(t).filter((f) => f.kind !== 'guard' && f.kind !== 'official' && f.kind !== 'cart');
  const crowd: Place[] = risen.filter((_, i) => i % 7 === 0).slice(0, 8).map((f) => [f.x, f.y, 1]);
  const front: Place[] = [[revolt.pole[0], revolt.pole[1], 1]];
  const burning: Place[] = revolt.works.filter((w) => w.kind !== 'barricade' && t >= w.at).map((w) => [w.x, w.y, 1]);
  const rising: Place[] = revolt.works.filter((w) => w.kind === 'barricade' && t >= w.at - 1 && t < w.at + 4).map((w) => [w.x, w.y, 1]);
  const fought = chapter === 'barricades' || chapter === 'storm' || chapter === 'expel';
  const won = chapter === 'proclaim';

  loop('unrest', crowd.slice(0, 2), uproar * (fought ? 1 : 0.55), 1.6);
  loop('murmur', crowd.slice(0, 3), 0.35 + 0.4 * uproar);
  if (chapter === 'march') loop('marching', crowd.slice(0, 2), 0.8);
  if (chapter === 'march' || fought) {
    now('rally', crowd, fought ? 4.2 : 5.5, 1, 1.8);
    now('shout', crowd, fought ? 0.9 : 2.6, 0.9);
  }
  if (chapter === 'gather' || chapter === 'march' || fought) {
    if (wired) now('siren', [here.centre], 15, overthrow ? 0.8 : 0.4, 2.4);
    else {
      now(manner === 'powder' ? 'marchDrum' : 'warDrum', crowd, 3.1, 0.75, 1.6);
      if (chapter === 'gather' && here.metal) now('alarmBell', here.temples.length ? here.temples : [here.centre], 6, 0.9, 2.4);
    }
  }
  now('rubble', rising, 1.3, 0.9);
  now('thud', rising, 0.9, 1);
  if (overthrow && fought) {
    // Over their heads: nobody dies of this one.
    if (manner === 'powder') now('musket', front, 5, 0.8, 2);
    else if (manner === 'modern') now('rifleShot', front, 6, 0.8, 2);
  }
  if (chapter === 'storm' || chapter === 'expel') now('crunch', front, 5.5, overthrow ? 0.9 : 0.5);
  if (chapter === 'expel') now(manner === 'modern' ? 'oldCar' : 'handcart', front, 4, 0.8);
  if (manner === 'future') now('drone', front, 2.2, uproar);
  loop('fire', burning.slice(0, 3), 0.9);
  // The old flag comes down to a roar and the new goes up to a greater one.
  const flags = revolt.flags(t);
  if (flags.old < 1 && flags.old > 0) now('cheer', front, 1.6, 1, 1.8);
  if (won) {
    now('cheer', crowd.concat(front), 2.1, 1, 2);
    if (manner === 'spears') now('warHorn', front, 6, 0.8, 2);
    else if (here.metal && !wired) now('bell', here.temples.length ? here.temples : [here.centre], 4, 0.9, 2.4);
  }
  if (t >= startOf(revolt.plot, 'after')) now('cheer', crowd, 11, 0.5);
  return found;
}
