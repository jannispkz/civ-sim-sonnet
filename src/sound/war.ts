/**
 * What war sounds like, from the same layout the picture is drawn from (`street/siege.ts` and
 * `street/field.ts`): every volley is heard from where it is seen and when, the horns and cheers as
 * the story turns, the alarm from the middle of a town, the columns where they have marched to, and a
 * front that is only near as a dull thudding beyond it.
 */
import { mix } from '../shared/rng.ts';
import type { Battlefield, Call, Shot } from '../street/battle.ts';
import type { Field } from '../street/field.ts';
import type { Siege } from '../street/siege.ts';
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

/** The second of its story a battle, sickness or famine has got to by the war's clock. */
export const storyTime = (story: { since: number }, clock: Clock): number => (clock.warTime ?? 0) - story.since;

export const fighting = (battle: Battlefield | null | undefined, clock: Clock): boolean => Boolean(battle?.fighting(storyTime(battle, clock)));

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

/** What is heard as the story turns. */
function calls(battle: Battlefield, call: Call): [sound: SoundName, late: number, level: number][] {
  const arms = battle.war.arms;
  const horn: SoundName = ANCIENT.has(arms) ? 'warHorn' : arms === 'powder' || arms === 'rifle' ? 'marchDrum' : 'shipHorn';
  switch (call.kind) {
    case 'advance':
      return [[horn, 0, 0.9]];
    case 'charge':
      return [[horn, 0, 1], ['cheer', 0.7, 1]];
    case 'breach':
      return [['ramHit', 0, 1], ['rubble', 0.1, 1], ['stoneHit', 0.35, 0.9], ['cheer', 1.1, 0.9]];
    case 'yield':
      return [[horn, 0, 0.6]];
    case 'cheer':
      return [['cheer', 0, 0.9], ['cheer', 1.4, 0.6]];
    case 'retreat':
      return [[horn, 0, 0.7], ['shout', 0.8, 0.6]];
    case 'crunch':
      return [['crunch', 0, 1], ['splash', 0.2, 0.8]];
    case 'sink':
      return [['sinking', 0, 0.9]];
  }
}

/** The volleys and calls to be heard in the next moment. Nothing while time stands still. */
export function warShots(battle: Battlefield, clock: Clock): Timed[] {
  if (clock.warTime === undefined || clock.paused || !battle.plot) return [];
  const time = storyTime(battle, clock);
  const found: Timed[] = [];
  const add = (key: number, sound: SoundName, [x, y]: [number, number], at: number, level: number, carry: number) => {
    const wait = at - time;
    // A little late is better than not at all: a frame may have been slow.
    if (wait < -0.12 || wait > AHEAD) return;
    found.push({ key, sound, at: [x, y, 1], in: Math.max(0, wait), level, carry });
  };
  for (const shot of battle.shots(time - LONGEST, time + AHEAD)) {
    for (const [i, [sound, at, late, level]] of voices(shot).entries()) add(mix(battle.war.key, shot.key, i), sound, at, shot.at + late, level, 2.6);
  }
  for (const [n, call] of battle.calls.entries()) {
    // Nothing more is blown or cheered once harm has come down.
    if (battle.blow && call.at >= battle.blow.at) continue;
    for (const [i, [sound, late, level]] of calls(battle, call).entries()) add(mix(battle.war.key, n, i, 7), sound, [call.x, call.y], call.at + late, level, 3);
  }
  return found;
}

/** Gathers the sounds that go on, and those that recur. Only the first are heard while time stands still. */
function gather(moving: boolean) {
  const found: Source[] = [];
  const loop = (sound: SoundName, at: Place[], level: number, carry = 2) => {
    if (at.length && level > 0.01) found.push({ sound, at, level: Math.min(1, level), carry });
  };
  const now = (sound: SoundName, at: Place[], every: number, level = 1, carry = 2) => {
    if (moving && at.length && level > 0.01) found.push({ sound, at, every, level: Math.min(1, level), carry });
  };
  return { found, loop, now };
}

const spots = (at: readonly { x: number; y: number }[], most: number): Place[] => at.slice(0, most).map((p) => [p.x, p.y, 1]);

/** Seconds after harm comes down for which there are still cries to be heard. */
const PANIC = 9;

/** The din that is not a single volley: alarm, shouting, drums, boots, engines and the far front. */
export function warSources(siege: Siege, clock: Clock, town: { centre: Place; temples: Place[]; electric: boolean; metal: boolean; day: number }): Source[] {
  const { war } = siege;
  const arms = war.arms;
  const ancient = ANCIENT.has(arms);
  const old = ancient || arms === 'powder';
  const moving = !clock.paused;
  // A town with no story to tell goes by the war's own clock.
  const time = storyTime(siege, clock);
  const chapter = siege.chapter(time);
  const { found, loop, now } = gather(moving);
  const camp: Place = [siege.camp[0], siege.camp[1], 1];
  const front: Place = [siege.front[0], siege.front[1], 1];
  const square: Place = [siege.square[0], siege.square[1], 1];
  // Heads of columns and armour, where they have got to.
  const units = siege.units(time, town.day);
  const heads = (side: 'own' | 'foe'): Place[] => spots(units.filter((u) => u.kind === 'bearer' && u.side === side && u.alpha > 0.5 && u.frame < 2), 4);
  const armour = spots(units.filter((u) => u.kind === 'tank' || u.kind === 'walker'), 3);
  const blazes = siege.fires(time);
  const fire = () => loop('fire', blazes.filter((b) => !b.cold).slice(0, 5).map((b) => [b.x, b.y - b.high / 2, 1]), 0.8, 1.4);
  const alarm = (level: number) => {
    // The town cries out: a siren once there is current to wind one, the bell where there is metal.
    if (town.electric) now('siren', [town.centre], 9, level, 4.5);
    else if (town.metal) now('alarmBell', town.temples.length ? town.temples : [town.centre], 6, level * 0.9, 2.6);
    else now('templeDrum', [town.centre], 5, level * 0.9, 2.6);
  };
  const drum = (level: number) => {
    if (ancient) now('warHorn', [camp], 15, level, 3);
    if (old) now(arms === 'powder' ? 'marchDrum' : 'warDrum', [camp], arms === 'powder' ? 7 : 6, level * 0.95, 3);
  };

  if (siege.blow && time >= siege.blow.at) {
    // Broken off: cries and running for a little, and then only what burns.
    if (time < siege.blow.at + PANIC) now('shout', [front, square, camp], 1.4, 0.9);
    fire();
    return found;
  }
  switch (chapter) {
    case 'march':
    case 'camp':
      if (time > 3) alarm(chapter === 'march' ? 1 : 0.6);
      drum(0.9);
      if (moving) loop('marching', heads('foe'), chapter === 'march' ? 0.85 : 0.4);
      if (armour.length && moving) loop('tracks', armour, 0.8);
      if (chapter === 'camp') now('hammer', [camp], 1.6, 0.4);
      if (arms === 'drone') loop('swarm', [camp], 0.6, 2.4);
      break;
    case 'bombard':
    case 'assault':
    case 'breach': {
      const melee: Place[] = siege.melee.map(([x, y]) => [x, y, 1]);
      const line: Place[] = melee.length ? [front, ...melee] : [front];
      const hard = chapter === 'bombard' ? 0.5 : 1;
      alarm(1);
      loop('unrest', [front, melee[0] ?? square], (old ? 0.8 : 0.4) * hard);
      now('shout', line, 2.2 / hard, 0.85 * hard);
      fire();
      now('rubble', blazes.slice(0, 6).map((b) => [b.x, b.y, 1]), 8, 0.7);
      drum(0.9);
      if (armour.length && moving) loop('tracks', armour, 0.8);
      if (arms === 'drone') loop('swarm', [front, camp], 0.8, 2.4);
      if (chapter === 'breach' && moving) loop('marching', heads('foe').slice(0, 2), 0.7);
      break;
    }
    case 'surrender':
    case 'repulse':
    case 'withdraw':
      fire();
      if (moving) loop('marching', heads('foe').slice(0, 3), 0.6);
      if (chapter === 'surrender') now('shout', [square], 5, 0.4);
      else now('cheer', [front, square], 4, 0.7);
      break;
    case 'after':
      loop('embers', blazes.slice(0, 4).map((b) => [b.x, b.y, 1]), 0.45);
      fire();
      if (siege.falls) {
        if (moving) loop('marching', heads('foe').slice(0, 3), 0.5);
        now('shout', [square], 17, 0.4);
      } else now('cheer', [square], 13, 0.4);
      break;
    default:
      if (war.mode === 'held') {
        if (moving) loop('marching', heads('foe').slice(0, 3), 0.65);
        now('shout', [square], 19, 0.5);
        loop('embers', blazes.slice(0, 4).map((b) => [b.x, b.y, 1]), 0.4);
        break;
      }
      // A country at war: drill in the square, columns on the road, the watch calling.
      {
        const drilling = war.mode === 'muster' && town.day > 0.3;
        now('marchDrum', [square], 6.5, drilling ? 0.8 : 0, 2);
        now('shout', [square], 7, drilling ? 0.55 : 0);
        if (war.mode === 'guard') now('shout', [front], 13, 0.4);
        if (moving) loop('marching', heads('own'), 0.75);
        if (armour.length && moving) loop('tracks', armour, 0.5);
        now(ancient ? 'warHorn' : 'marchDrum', heads('own'), ancient ? 24 : 15, 0.6, 2.4);
        if (war.mode === 'muster' && war.frontKm !== null && war.bearing !== null) {
          // Beyond the town, the way the front lies, and fainter the further off it is.
          const near = 1 - clamp01((war.frontKm - 40) / 180);
          const beyond: Place = [siege.front[0] * 1.8, siege.front[1] * 1.8, 1];
          now(ancient ? 'farDrums' : 'farGuns', [beyond], 4 + 6 * (1 - near), 0.45 + 0.45 * near, 6);
        }
      }
  }
  return found;
}

/** The din of a battle in the open, on land or between fleets. */
export function fieldSources(field: Field, clock: Clock): Source[] {
  const { war } = field;
  const arms = war.arms;
  const ancient = ANCIENT.has(arms);
  const old = ancient || arms === 'powder';
  const moving = !clock.paused;
  const time = storyTime(field, clock);
  const chapter = field.chapter(time);
  const { found, loop, now } = gather(moving);
  const middle: Place = [field.front[0], field.front[1], 1];
  const sides: Place[] = [[field.camp[0] * 0.5, field.camp[1] * 0.5, 1], [-field.camp[0] * 0.5, -field.camp[1] * 0.5, 1]];
  const units = field.units(time, 1);
  const blazes = field.fires(time);
  loop('fire', blazes.filter((b) => !b.cold).slice(0, 5).map((b) => [b.x, b.y, 1]), 0.75, 1.6);

  if (field.blow && time >= field.blow.at) {
    if (time < field.blow.at + PANIC) now('shout', [middle, ...sides], 1.4, 0.9);
    return found;
  }
  if (war.kind === 'sea') {
    const ships = spots(units.filter((u) => u.kind === 'ship'), 6);
    if (ancient || arms === 'powder') now('creak', ships, 1.4, 0.7);
    now('splash', ships, ancient ? 2 : 5, 0.45);
    if (ancient && chapter !== 'after') now('warDrum', sides, 2.4, 0.55, 3);
    if (!old && (chapter === 'approach' || chapter === 'rout')) now('shipHorn', sides, 11, 0.7, 3);
    if (arms === 'drone' && chapter !== 'after') loop('swarm', [middle], 0.6, 2.4);
    if (chapter === 'close' && old) {
      loop('unrest', [middle], 0.6);
      now('shout', [middle], 2, 0.7);
    }
    return found;
  }
  const walking = spots(units.filter((u) => u.kind === 'bearer' && u.alpha > 0.5 && u.frame < 2), 5);
  const armour = spots(units.filter((u) => u.kind === 'tank' || u.kind === 'walker'), 3);
  if (armour.length && moving && chapter !== 'after') loop('tracks', armour, 0.8);
  if (arms === 'drone' && chapter !== 'after') loop('swarm', [middle], 0.8, 2.4);
  if (chapter === 'deploy' || chapter === 'rout') {
    if (moving) loop('marching', walking, 0.8);
    if (old) now(arms === 'powder' ? 'marchDrum' : 'warDrum', sides, 5, 0.8, 3);
    if (chapter === 'rout') now('shout', [middle], 2.4, 0.6);
  } else if (chapter === 'volleys' || chapter === 'charge') {
    const hard = chapter === 'charge';
    if (old) now(arms === 'powder' ? 'marchDrum' : 'warDrum', sides, 6, 0.7, 3);
    now('shout', [middle, ...sides], hard ? 1.4 : 4, hard ? 0.9 : 0.5);
    if (hard && old) loop('unrest', [middle], 0.85);
  } else if (time < 70) now('cheer', [middle], 6, 0.45);
  return found;
}
