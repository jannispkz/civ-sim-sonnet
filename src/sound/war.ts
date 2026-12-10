/**
 * What a town at war sounds like, from the same layout the picture is drawn from (`street/siege.ts`):
 * every volley is heard from where it is seen and when, the alarm from the middle of the town, the
 * columns where they have marched to, and a front that is only near as a dull thudding beyond it.
 */
import { mix } from '../shared/rng.ts';
import type { Shot, Siege } from '../street/siege.ts';
import type { SoundName } from './bank.ts';
import { clamp01 } from './dsp.ts';
import type { Clock, Place, Source } from './town.ts';

/** One sound at one moment: where, and how many seconds from now. */
export interface Timed {
  /** The same every time it is asked about, so that it is played once. */
  key: number;
  sound: SoundName;
  at: Place;
  in: number;
  level: number;
  carry: number;
}

/** How far ahead of the clock volleys are looked for. */
const AHEAD = 0.3;
/** The longest a sound waits behind the volley it belongs to, as a stone does behind its engine. */
const LONGEST = 2.4;

const ANCIENT = new Set(['bronze', 'iron']);

export const fighting = (siege: Siege | null | undefined): boolean => siege?.war.mode === 'storm' || siege?.war.mode === 'breached';

/** What a volley sounds like: where, how long after it is loosed, and how loud. */
function voices(s: Shot): [sound: SoundName, at: [number, number], late: number, level: number][] {
  /** Where there are too many to hear apart, only one in so many speaks. */
  const one = (of: number) => s.key % of === 0;
  switch (s.kind) {
    case 'arrows':
      // One flight in the air at a time is plenty for the ear.
      return one(2) ? [['arrows', s.from, 0, s.side === 'foe' ? 1 : 0.8]] : [];
    case 'stone':
      return [['catapult', s.from, 0, 0.9], ['stoneHit', s.to, s.flight, 1]];
    case 'ram':
      return [['ramHit', s.to, 0, 1]];
    case 'clash':
      return one(2) ? [['clash', s.to, 0, 0.8]] : [];
    case 'musket':
      return s.side === 'foe' || one(2) ? [['volley', s.from, 0, s.side === 'foe' ? 1 : 0.75]] : [];
    case 'cannon':
      return [['cannon', s.from, 0, 1], ['blast', s.to, s.flight, 0.6]];
    case 'rifle':
      return one(11) ? [['gunfire', s.from, 0, 0.9]] : one(3) ? [['rifleShot', s.from, 0, 0.9]] : [];
    case 'shell':
      // The whistle is nine tenths of a second before the burst.
      return [['cannon', s.from, 0, 0.45], ['shellFall', s.to, s.flight - 0.9, 0.9]];
    case 'tankgun':
      return [['tankShot', s.from, 0, 0.9], ['blast', s.to, s.flight, 0.7]];
    case 'bolt':
      return one(2) ? [['zap', s.from, 0, 0.8]] : [];
  }
}

/** The volleys to be heard in the next moment. Nothing while time stands still. */
export function warShots(siege: Siege, clock: Clock): Timed[] {
  const time = clock.warTime;
  if (time === undefined || clock.paused || !fighting(siege)) return [];
  const found: Timed[] = [];
  for (const shot of siege.shots(time - LONGEST, time + AHEAD)) {
    for (const [i, [sound, [x, y], late, level]] of voices(shot).entries()) {
      const wait = shot.at + late - time;
      // A little late is better than not at all: a frame may have been slow.
      if (wait < -0.12 || wait > AHEAD) continue;
      found.push({ key: mix(siege.war.key, shot.key, i), sound, at: [x, y, 1], in: Math.max(0, wait), level, carry: 2.6 });
    }
  }
  return found;
}

/** The din that is not a single volley: alarm, shouting, drums, boots, engines and the far front. */
export function warSources(siege: Siege, clock: Clock, town: { centre: Place; temples: Place[]; electric: boolean; metal: boolean; day: number }): Source[] {
  const { war } = siege;
  const arms = war.arms;
  const ancient = ANCIENT.has(arms);
  const old = ancient || arms === 'powder';
  const moving = !clock.paused;
  const time = clock.warTime ?? 0;
  const found: Source[] = [];
  const loop = (sound: SoundName, at: Place[], level: number, carry = 2) => {
    if (at.length && level > 0.01) found.push({ sound, at, level: Math.min(1, level), carry });
  };
  const now = (sound: SoundName, at: Place[], every: number, level = 1, carry = 2) => {
    if (moving && at.length && level > 0.01) found.push({ sound, at, every, level: Math.min(1, level), carry });
  };
  const camp: Place = [siege.camp[0], siege.camp[1], 1];
  const front: Place = [siege.front[0], siege.front[1], 1];
  const square: Place = [siege.square[0], siege.square[1], 1];
  // Heads of columns and armour, where they have got to.
  const units = siege.units(time, town.day);
  const heads = (side: 'own' | 'foe'): Place[] => units.filter((u) => u.kind === 'bearer' && u.side === side && u.alpha > 0.5).slice(0, 4).map((u) => [u.x, u.y, 1]);
  const armour: Place[] = units.filter((u) => u.kind === 'tank' || u.kind === 'walker').slice(0, 3).map((u) => [u.x, u.y, 1]);

  if (fighting(siege)) {
    const melee: Place[] = siege.melee.map(([x, y]) => [x, y, 1]);
    const line: Place[] = melee.length ? [front, ...melee] : [front];
    // The town cries out: a siren once there is current to wind one, the bell where there is metal.
    if (town.electric) now('siren', [town.centre], 9, 1, 4.5);
    else if (town.metal) now('alarmBell', town.temples.length ? town.temples : [town.centre], 6, war.mode === 'storm' ? 0.9 : 0.5, 2.6);
    else now('templeDrum', [town.centre], 5, 0.9, 2.6);
    loop('unrest', [front, melee[0] ?? square], old ? 0.8 : 0.4);
    now('shout', line, 2.2, 0.85);
    loop('fire', siege.blazes.filter((b) => !b.cold).slice(0, 5).map((b) => [b.x, b.y - b.high / 2, 1]), 0.8, 1.4);
    now('rubble', siege.blazes.slice(0, 6).map((b) => [b.x, b.y, 1]), 8, 0.7);
    if (ancient) now('warHorn', [camp], 15, 0.9, 3);
    if (old) now(arms === 'powder' ? 'marchDrum' : 'warDrum', [camp], arms === 'powder' ? 7 : 6, 0.85, 3);
    if (armour.length && moving) loop('tracks', armour, 0.8);
    if (arms === 'drone') loop('swarm', [front, camp], 0.8, 2.4);
    if (war.mode === 'breached' && moving) loop('marching', heads('foe').slice(0, 2), 0.7);
  } else if (war.mode === 'held') {
    if (moving) loop('marching', heads('foe').slice(0, 3), 0.65);
    now('shout', [square], 19, 0.5);
    loop('embers', siege.blazes.slice(0, 4).map((b) => [b.x, b.y, 1]), 0.4);
  } else {
    // A country at war: drill in the square, columns on the road, the watch calling.
    const drilling = town.day > 0.3;
    now('marchDrum', [square], 6.5, drilling ? 0.8 : 0, 2);
    now('shout', [square], 7, drilling ? 0.55 : 0);
    if (moving) loop('marching', heads('own'), 0.75);
    if (armour.length && moving) loop('tracks', armour, 0.5);
    now(ancient ? 'warHorn' : 'marchDrum', heads('own'), ancient ? 24 : 15, 0.6, 2.4);
    if (war.frontKm !== null && war.bearing !== null) {
      // Beyond the town, the way the front lies, and fainter the further off it is.
      const near = 1 - clamp01((war.frontKm - 40) / 180);
      const beyond: Place = [siege.front[0] * 1.8, siege.front[1] * 1.8, 1];
      now(ancient ? 'farDrums' : 'farGuns', [beyond], 4 + 6 * (1 - near), 0.45 + 0.45 * near, 6);
    }
  }
  return found;
}
