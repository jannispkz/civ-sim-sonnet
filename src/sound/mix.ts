/**
 * Puts the whole of what is heard together from what the view shows: each town's sounds placed by
 * where they are on screen and how close the view is, the country and the weather round them, and
 * the person followed.
 */
import type { Weather } from '../street/place.ts';
import type { Stage } from '../street/stage.ts';
import { Biome } from '../shared/earth.ts';
import { type Aloft, aloftSounds } from './aloft.ts';
import { recipe, type SoundName } from './bank.ts';
import { clamp01, smooth } from './dsp.ts';
import { type Followed, personSounds } from './person.ts';
import type { Bed, Due, Emitter, Scape, Spot } from './scape.ts';
import { type Clock, type Source, townSources } from './town.ts';
import { fieldSources, storyTime, warShots } from './war.ts';
import type { Battlefield } from '../street/battle.ts';
import type { Field } from '../street/field.ts';

/** A battle fought in the open, where its middle is on screen. */
export interface FieldInSight {
  battle: Field;
  x: number;
  y: number;
  z: number;
}

export interface TownInSight {
  stage: Stage;
  /** Where the town's anchor is on screen, and screen pixels to an art pixel. */
  x: number;
  y: number;
  z: number;
}

/** The land under the middle of the view. */
export interface Land {
  biome: number;
  /** 0 to 1. */
  forest: number;
  farmed: number;
  river: Spot | null;
  shore: (Spot & { lake: boolean }) | null;
  /** Open water with no shore in sight. */
  open: boolean;
}

export interface View extends Clock {
  width: number;
  height: number;
  /** The middle of what the panels leave free. */
  focus: readonly [number, number];
  /** Camera scale, screen pixels to a degree. */
  px: number;
  towns: TownInSight[];
  fields?: FieldInSight[];
  weather: Weather | null;
  land: Land | null;
  /** What lies under the camera while it is above the streets. */
  aloft?: Aloft | null;
  follow: Followed | null;
}

/** What the world is turned up by above the streets, so that coming down into a town is no shock, and in the thick of a fight. */
const ABOVE = 2.2;
const FIGHT = 1.7;

const MOST_BEDS = 18;
const MOST_EMITTERS = 26;
const MOST_SHOTS = 10;

/** How much the wild birds of each biome have to say. */
export const BIRDS: Partial<Record<number, number>> = {
  [Biome.Forest]: 1, [Biome.Jungle]: 1, [Biome.Taiga]: 0.6, [Biome.Grassland]: 0.55, [Biome.Mediterranean]: 0.75, [Biome.Savanna]: 0.8, [Biome.Steppe]: 0.35, [Biome.Desert]: 0.08, [Biome.Tundra]: 0.2, [Biome.Alpine]: 0.2,
};

/** How much of the ground can be heard from this height. */
export const nearness = (px: number) => smooth(2400, 7600, px) * (0.62 + 0.38 * clamp01(Math.log(Math.max(1, px) / 7600) / Math.log(48000 / 7600)));

/** How loud and where something at a screen point is heard. */
export function heard(view: Pick<View, 'width' | 'height' | 'focus'>, x: number, y: number, carry = 1): Spot {
  const reach = Math.max(view.width, view.height) * 0.26 * carry;
  const d = Math.hypot(x - view.focus[0], (y - view.focus[1]) * 1.25) / reach;
  const gain = 1 / (1 + d * d * d);
  const pan = Math.max(-1, Math.min(1, (x - view.focus[0]) / (view.width * 0.46))) * 0.85;
  return { pan, gain: gain < 0.03 ? 0 : gain };
}

interface Gathered {
  power: number;
  pan: number;
}

export function soundscape(view: View): Scape {
  const ground = smooth(2400, 8000, view.px);
  const loud = nearness(view.px);
  const beds = new Map<string, Gathered & { sound: SoundName }>();
  const emitters = new Map<SoundName, Emitter>();
  const bed = (sound: SoundName, gain: number, pan = 0, id: string = sound) => {
    if (gain <= 0.004) return;
    const old = beds.get(id) ?? { sound, power: 0, pan: 0 };
    const power = gain * gain;
    old.pan = (old.pan * old.power + pan * power) / (old.power + power);
    old.power += power;
    beds.set(id, old);
  };
  const emit = (sound: SoundName, every: number, spots: Spot[], steady?: boolean) => {
    const real = spots.filter((s) => s.gain > 0.012);
    if (!real.length) return;
    const old = emitters.get(sound);
    if (!old) emitters.set(sound, { id: sound, sound, every, spots: real, steady });
    else {
      old.every = Math.min(old.every, every);
      old.spots.push(...real);
    }
  };

  // The towns in view, and whatever is being fought in the open between them.
  const shots: Due[] = [];
  let fight = 0;
  const volleys = (battle: Battlefield, at: { x: number; y: number; z: number }) => {
    if (battle.plot && view.warTime !== undefined && !view.paused && battle.fighting(storyTime(battle, view))) fight = Math.max(fight, heard(view, at.x, at.y, 1.5).gain * loud);
    for (const shot of warShots(battle, view)) {
      const from = heard(view, at.x + shot.at[0] * at.z, at.y + shot.at[1] * at.z, shot.carry);
      const gain = from.gain * loud * shot.level;
      if (gain > 0.012) shots.push({ key: shot.key, sound: shot.sound, in: shot.in, pan: from.pan, gain });
    }
  };
  /** Sets out what goes on and what recurs round something on screen. */
  const play = (sources: Source[], origin: { x: number; y: number; z: number }) => {
    for (const source of sources) {
      const spots: Spot[] = [];
      for (const [ax, ay, weight] of source.at) {
        const at = heard(view, origin.x + ax * origin.z, origin.y + ay * origin.z, source.carry);
        const gain = at.gain * loud * source.level;
        if (gain > 0.004) spots.push({ pan: at.pan, gain: source.every === undefined ? gain : gain * Math.min(1, 0.5 + weight / 4) });
      }
      if (source.every !== undefined) emit(source.sound, source.every, spots);
      else {
        for (const spot of spots) {
          // Voices keep their sides, so that a crowd can be heard to the left and another to the right.
          const side = source.sound === 'murmur' ? `murmur:${spot.pan < -0.28 ? 'left' : spot.pan > 0.28 ? 'right' : 'middle'}` : source.sound;
          bed(source.sound, spot.gain, spot.pan, side);
        }
      }
    }
  };
  let built = 0;
  let ruin = 0;
  if (loud > 0.001) {
    for (const town of view.towns) {
      const middle = heard(view, town.x, town.y, 1 + (town.stage.ground.radius * 20 * town.z) / Math.max(view.width, view.height));
      const size = clamp01(town.stage.ground.radius / 20);
      if (town.stage.ground.ruined) ruin = Math.max(ruin, middle.gain);
      else if (town.stage.place.population > 0) built = Math.max(built, middle.gain * size * (town.stage.ground.modern ? 1 : town.stage.ground.industrial ? 0.8 : 0.55));
      // A town far off the screen is not worth looking through.
      const span = town.stage.ground.apron * 32 * town.z;
      if (town.x + span < -view.width * 0.3 || town.x - span > view.width * 1.3 || town.y + span < -view.height * 0.3 || town.y - span > view.height * 1.3) continue;
      if (town.stage.war) volleys(town.stage.war, town);
      play(townSources(town.stage, view), town);
    }
    for (const field of view.fields ?? []) {
      volleys(field.battle, field);
      play(fieldSources(field.battle, view), field);
    }
  }

  // The air. From high up, with nothing known of what is below, there is no more than a breath of it.
  const weather = view.weather;
  const land = view.land;
  const biome = land?.biome ?? Biome.Grassland;
  const bare = biome === Biome.Desert || biome === Biome.Steppe || biome === Biome.Tundra || biome === Biome.Ice || biome === Biome.Alpine || biome === Biome.Ocean;
  const sky = weather?.sky ?? 'Clear';
  const season = weather?.season ?? 'Summer';
  const blow = 0.2 + (bare ? 0.24 : 0) + (season === 'Winter' ? 0.1 : season === 'Autumn' ? 0.07 : 0) + (sky === 'Rain' || sky === 'Snow' ? 0.08 : 0) + (sky === 'Cloudy' ? 0.04 : 0);
  const aloft = view.aloft;
  bed('wind', (aloft ? 0 : 0.13 * (1 - ground)) + blow * ground * (1 - 0.55 * built));

  let hush = aloft ? aloftSounds(aloft, view.px, view.lapse, bed, emit) : 0;
  if (weather && land && ground > 0.001) {
    const m = view.minute;
    const day = view.lapse ? 1 : smooth(weather.dawn - 40, weather.dawn + 30, m) * (1 - smooth(weather.dusk - 10, weather.dusk + 60, m));
    const night = 1 - day;
    const chorus = view.lapse ? 0 : smooth(weather.dawn - 50, weather.dawn, m) * (1 - smooth(weather.dawn + 80, weather.dawn + 190, m));
    // The country's own voices give way to a town's.
    const open = ground * (1 - 0.8 * built) * (1 - 0.7 * ruin);
    const water = land.open || biome === Biome.Ocean || biome === Biome.Lake;
    const forest = water ? 0 : land.forest;
    const temperature = weather.temperature;
    const falling = sky === 'Rain' || sky === 'Snow';
    const about = [-0.8, -0.35, 0.3, 0.75].map((pan, i) => ({ pan, gain: open * [0.9, 0.55, 0.7, 0.4][i] }));
    const many = (sound: SoundName, every: number, strength: number) => emit(sound, every, about.map((s) => ({ pan: s.pan, gain: s.gain * strength })));

    bed('leaves', open * forest * (0.5 + blow) * 0.9);
    if (!water) {
      const birds = BIRDS[biome] ?? 0;
      const year = season === 'Spring' ? 1.25 : season === 'Summer' ? 1 : season === 'Autumn' ? 0.6 : biome === Biome.Jungle || biome === Biome.Savanna ? 0.8 : 0.22;
      const singing = Math.min(1.8, (birds + forest * 0.4) * year * (falling ? 0.25 : 1)) * day * (1 + 1.4 * chorus);
      if (singing > 0.05) {
        many(biome === Biome.Jungle ? 'jungleBird' : 'songbird', 2.6 / singing, 1);
        if (biome === Biome.Grassland || biome === Biome.Steppe) many('lark', 9 / singing, 0.8);
        if (land.farmed > 0.2) many('crow', 17 / singing, 0.7);
      }
      const warm = clamp01((temperature - 9) / 9);
      const dry = falling ? 0 : 1;
      bed('crickets', open * night * warm * dry * 0.9);
      if (biome === Biome.Jungle) bed('frogs', open * night * 0.5);
      if (biome === Biome.Mediterranean || biome === Biome.Savanna) bed('cicadas', open * day * clamp01((temperature - 22) / 6) * dry);
      if (forest > 0.2 || biome === Biome.Forest || biome === Biome.Taiga) many('owl', 15, night * (falling ? 0.3 : 1));
      if (land.river) bed('frogs', open * night * warm * land.river.gain * 0.7, land.river.pan);
    }
    if (land.river) bed('river', ground * land.river.gain, land.river.pan);
    if (land.shore) {
      bed(land.shore.lake ? 'harbour' : 'surf', ground * land.shore.gain * (land.shore.lake ? 0.6 : 1), land.shore.pan);
      if (!land.shore.lake) many('gull', 8, day * land.shore.gain * 1.2);
    }
    if (land.open) bed('sea', ground * 0.8);
    if (sky === 'Rain') {
      bed('rain', ground);
      if (temperature > 15) emit('thunder', 48, [{ pan: -0.5, gain: ground * 0.7 }, { pan: 0.6, gain: ground * 0.45 }]);
    }
    if (sky === 'Snow') hush = Math.max(hush, ground);
  }

  // The person followed.
  const person = view.follow && ground > 0.5 ? personSounds(view.follow) : null;

  const ranked = <T>(list: T[], strength: (item: T) => number, most: number) => list.sort((a, b) => strength(b) - strength(a)).slice(0, most);
  const bedList: Bed[] = [...beds].map(([id, g]) => ({ id, sound: g.sound, gain: Math.min(1, Math.sqrt(g.power)), pan: g.pan }));
  const emitterList = [...emitters.values()];
  for (const e of emitterList) e.spots = ranked(e.spots, (s) => s.gain, 8);
  return {
    beds: ranked(bedList, (b) => b.gain * recipe(b.sound).gain, MOST_BEDS),
    emitters: ranked(emitterList, (e) => e.spots[0].gain * recipe(e.sound).gain, MOST_EMITTERS),
    shots: ranked(shots, (s) => s.gain * recipe(s.sound).gain, MOST_SHOTS),
    person,
    under: person ? smooth(4200, 7600, view.px) : 0,
    hush,
    lift: (1 + (ABOVE - 1) * (1 - ground)) * (1 + (FIGHT - 1) * fight),
  };
}
