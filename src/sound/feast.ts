/**
 * What a feast sounds like, following what is drawn (see `street/festivalArt.ts`): the music at the
 * head of the procession and then on the square, voices and cheers, the great fire and the rockets.
 */
import type { Ground } from '../street/place.ts';
import { ARRIVES, FEASTED, festivalRite, LEAVES } from '../street/civic.ts';
import { along, processionOf } from '../street/day.ts';
import type { Feast, Music } from '../street/feasts.ts';
import { groundsOf, LATE, NIGHTFALL } from '../street/festivalArt.ts';
import type { Place, Source } from './town.ts';

const TUNE = { drums: 'feastDrums', pipes: 'feastPipes', strings: 'feastStrings', brass: 'feastBrass', singing: 'feastSong' } as const satisfies Record<Music, Source['sound']>;

export function feastSources(ground: Ground, feast: Feast, minute: number): Source[] {
  if (minute < LEAVES - 40 || minute >= LATE) return [];
  const rite = festivalRite(ground, feast);
  const found: Source[] = [];
  const where = (u: number, v: number): Place => {
    const q = ground.project(u, v);
    return [q.x, q.y, 1];
  };
  const { square } = groundsOf(ground);
  const middle = where(square.u, square.v);
  const moving = minute >= LEAVES && minute < ARRIVES;
  const head = along(processionOf(ground, rite), Math.max(0, Math.min(1, (minute - LEAVES) / (ARRIVES - LEAVES))));
  const music = minute < FEASTED ? where(head.u, head.v) : middle;
  const night = minute >= NIGHTFALL;
  // Quieter while they sit at the tables.
  const playing = minute < LEAVES ? 0.35 : moving || night ? 1 : minute < ARRIVES + 60 ? 0.8 : 0.45;
  found.push({ sound: TUNE[feast.music], at: [music], level: playing, carry: 1.8 });
  found.push({ sound: 'murmur', at: [moving ? music : middle], level: 0.7 });
  found.push({ sound: 'cheer', at: [moving ? music : middle], every: moving ? 6 : 14, level: moving ? 0.8 : 0.45 });
  found.push({ sound: 'laugh', at: [middle], every: 7, level: 0.6 });
  if (feast.night === 'bonfire' && minute >= 1090) found.push({ sound: 'fire', at: [middle], level: 0.9 });
  if (feast.night === 'fireworks' && minute >= NIGHTFALL + 30) found.push({ sound: 'firework', at: [middle], every: 1.3, level: 1, carry: 3 });
  return found;
}
