/**
 * What is heard from above the streets: over the countryside, over a whole region and out where the
 * Earth is a planet. It is put together from a summary of what lies under the camera (`survey.ts`),
 * and changes with the height. Everything here is soft and seldom: it is for long listening.
 */
import type { SoundName } from './bank.ts';
import { clamp01, smooth } from './dsp.ts';
import type { Spot } from './scape.ts';

/**
 * What lies under the camera, weighted towards its middle. Shares are 0 to 1 of everything in view
 * that is Earth and not space, and a `Pan` is the side it lies to. All are numbers, so that one view
 * can be eased into the next.
 */
export const NOTHING = {
  water: 0, waterPan: 0,
  shore: 0, shorePan: 0,
  river: 0, riverPan: 0,
  /** Forest still standing, and country where little stands in the wind's way. */
  forest: 0, bare: 0,
  /** How much the wild birds have to say, by the biome and the season: of woods and fields, and of rainforest. */
  songbirds: 0, jungleBirds: 0,
  jungle: 0,
  /** Grassland and steppe, and dry sunny country. */
  grass: 0, sunny: 0,
  farmed: 0,
  rain: 0, rainPan: 0,
  snow: 0, cloudy: 0,
  /** How much of the year's cold is in the wind. */
  chill: 0,
  /** 1 by day, 0 by night, and the chorus at daybreak. */
  day: 1, chorus: 0,
  /** Warm enough for crickets, and hot enough for cicadas. */
  warm: 0, hot: 0,
  /** How thickly peopled, and how brightly lit: electricity and the means to use it. */
  settled: 0, settledPan: 0,
  lit: 0, litPan: 0,
  /** The nearest town worth hearing a bell from. */
  town: 0, townPan: 0,
  war: 0,
  /** Fighting heard far off: with drums, or with guns. */
  drums: 0, drumsPan: 0,
  guns: 0, gunsPan: 0,
  plague: 0, plaguePan: 0,
  famine: 0, faminePan: 0,
  /** Lines of travel passing near. */
  rail: 0, railPan: 0,
  air: 0, airPan: 0,
  seaway: 0, seawayPan: 0,
  maglev: 0, maglevPan: 0,
  space: 0, spacePan: 0,
  /** 1 where people round about build roads, so ring metal bells; 1 once the world's ships and trains have engines. */
  roads: 0, engines: 0,
};

export type Aloft = Record<keyof typeof NOTHING, number>;

/** How much of each height is in a camera scale: over the countryside, over a region, out over the globe. */
export function heights(px: number): { country: number; region: number; globe: number } {
  const above = 1 - smooth(2400, 8000, px);
  const low = smooth(150, 1100, px);
  const far = 1 - smooth(8, 60, px);
  return { country: above * low, region: above * (1 - low) * (1 - far), globe: above * far };
}

/** How strongly a trouble over a share of the view makes itself felt: even a small corner of it is noticed. */
export const felt = (share: number) => clamp01(Math.sqrt(share) * 1.4);

/** Sets out what is heard from above. Returns how much falling snow takes off the top of it. */
export function aloftSounds(
  a: Aloft,
  px: number,
  lapse: boolean,
  bed: (sound: SoundName, gain: number, pan?: number) => void,
  emit: (sound: SoundName, every: number, spots: Spot[]) => void,
): number {
  const { country: c, region: r, globe: g } = heights(px);
  if (c + r + g <= 0.001) return 0;
  const land = 1 - a.water;
  const day = lapse ? 1 : a.day;
  const night = 1 - day;
  const dry = 1 - a.rain;
  const mix = (country: number, region: number, globe = 0) => c * country + r * region + g * globe;
  /** One of something far off, from one side. */
  const far = (sound: SoundName, every: number, gain: number, pan: number) => emit(sound, every, [{ pan, gain }]);
  /** Many of something, all round. */
  const about = (sound: SoundName, every: number, gain: number) =>
    emit(sound, every, [-0.7, -0.25, 0.35, 0.65].map((pan, i) => ({ pan, gain: gain * [1, 0.7, 0.85, 0.6][i] })));

  // The air.
  const blow = 0.2 + a.bare * 0.25 + a.chill * 0.1 + a.rain * 0.08 + a.cloudy * 0.04;
  bed('wind', mix(0.08 + 0.38 * blow, 0.05 + 0.22 * blow, 0.04));
  bed('altitude', mix(0, 0.24, 0.42));

  // Water.
  bed('sea', a.water * mix(0.42, 0.5, 0.42), a.waterPan);
  bed('surf', a.shore * mix(0.42, 0.2), a.shorePan);
  bed('river', a.river * mix(0.4, 0.16), a.riverPan);
  if (a.shore * day * c > 0.05) far('gull', 11, a.shore * day * c * 0.5, a.shorePan);

  // The land itself.
  bed('leaves', a.forest * mix(0.5, 0.22));
  const birds = day * (1 - 0.75 * a.rain) * (1 + 1.2 * a.chorus) * (1 - 0.5 * a.war) * (1 - 0.6 * a.famine);
  const near = c + r * 0.2;
  if (a.songbirds * birds > 0.03) about('songbird', Math.max(1.8, 3.4 / (a.songbirds * birds)), near * 0.36);
  if (a.jungleBirds * birds > 0.03) about('jungleBird', Math.max(2.2, 3.4 / (a.jungleBirds * birds)), near * 0.36);
  if (a.grass * birds > 0.1) about('lark', Math.max(9, 13 / (a.grass * birds)), c * 0.34);
  if (a.farmed * birds > 0.1) about('crow', Math.max(14, 14 / (a.farmed * birds)), c * 0.28);
  bed('crickets', land * night * a.warm * dry * mix(0.5, 0.2));
  bed('frogs', a.jungle * night * mix(0.35, 0.12));
  bed('cicadas', a.sunny * day * a.hot * dry * mix(0.45, 0.15));
  if (a.forest * night * c > 0.05) about('owl', 19, a.forest * night * c * 0.5);

  // Weather: a hiss over everything under it, with the near drops only low down.
  bed('farRain', a.rain * mix(0.65, 0.55), a.rainPan);
  bed('rain', a.rain * mix(0.3, 0), a.rainPan);
  const storm = a.rain * a.warm * mix(0.4, 0.28);
  if (storm > 0.02) far('thunder', 55, storm, a.rainPan);

  // People: a faint stir of hamlets, or the hum of a lit country, thinned by whatever afflicts them.
  const vigour = (1 - 0.65 * a.plague) * (1 - 0.55 * a.famine) * (1 - 0.45 * a.war);
  const unlit = 1 - clamp01(a.lit * 2);
  bed('hamlets', a.settled * unlit * vigour * (0.4 + 0.6 * day) * mix(0.6, 0.38), a.settledPan);
  bed('cityHum', clamp01(a.lit * 1.3) * (1 - 0.5 * a.plague) * (0.75 + 0.25 * day) * mix(0.45, 0.45, 0.14), a.litPan);
  // A bell, or before there is metal a drum, from the nearest town.
  const peal = a.town * unlit * vigour * day * c;
  if (peal > 0.02) far(a.roads > 0.5 ? 'bell' : 'templeDrum', 32, peal * 0.28, a.townPan);

  // On the move.
  const going = c + r * 0.7;
  if (a.rail * unlit > 0.05) far('whistle', 40, a.rail * unlit * going * 0.24, a.railPan);
  if (a.air > 0.05) far('plane', 48, a.air * going * 0.36, a.airPan);
  if (a.seaway * a.water > 0.02) {
    if (a.engines > 0.5) far('shipHorn', 65, a.seaway * going * 0.2, a.seawayPan);
    else far('creak', 17, a.seaway * c * 0.34, a.seawayPan);
  }
  if (a.maglev > 0.05) far('maglev', 34, a.maglev * going * 0.28, a.maglevPan);
  if (a.space > 0.05) far('rocket', 75, a.space * going * 0.2, a.spacePan);

  // Trouble. Over the whole globe there is nearly always some war, so there it speaks more seldom.
  const seldom = 1 + (r * 0.4 + g * 1.4);
  if (a.drums > 0.03) far('farDrums', 9 * seldom, a.drums * mix(0.5, 0.4, 0.2), a.drumsPan);
  if (a.guns > 0.03) far('farGuns', 8 * seldom, a.guns * mix(0.5, 0.4, 0.2), a.gunsPan);
  const sick = felt(a.plague);
  if (sick > 0.03) far(a.roads > 0.5 ? 'toll' : 'templeDrum', 17 * seldom, sick * mix(0.34, 0.25, 0.14), a.plaguePan);
  const hungry = felt(a.famine);
  bed('parched', hungry * mix(0.55, 0.4, 0.15), a.faminePan);
  if (hungry * day * c > 0.03) far('crow', 13, hungry * day * c * 0.35, a.faminePan);

  return a.snow * mix(0.75, 0.4);
}
