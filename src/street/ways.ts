/**
 * What people build, and why. A house follows from the land it stands on (its heat, rain and winters,
 * and the clay, stone, reeds or timber at hand) and from how far its builders' craft has come. Where two
 * ends of the Earth have the same weather their peoples still found different answers, so the part of
 * the world counts too. The people who live there give it its colours (see style.ts).
 */
import { Biome, type Earth, resourceBit } from '../shared/earth.ts';
import { cellLat, cellLon } from '../shared/grid.ts';
import type { FaithKind, Technique } from '../shared/world.ts';

export type Family = 'gable' | 'eaves' | 'dome' | 'flat' | 'round' | 'vault' | 'hip' | 'step';
export const FAMILIES: readonly Family[] = ['gable', 'eaves', 'dome', 'flat', 'round', 'vault', 'hip', 'step'];
export type Climate = 'desert' | 'rainforest' | 'snow' | 'sunny' | 'mild';

/** The kinds of country that have taught people to build in a way of their own. */
export const WAYS = ['north', 'pine', 'south', 'dry', 'steppe', 'east', 'monsoon', 'ganges', 'sahel', 'savanna', 'maize', 'andes', 'bark', 'river'] as const;
/**
 * `north`: the mild, wet woods of Europe and lands like them. `pine`: the cold forests. `south`: dry
 * summers by the inner seas. `dry`: deserts and the rivers through them. `steppe`: cold grass. `east`:
 * the humid far east. `monsoon`: the hot, wet south east and its islands. `ganges`: the plains and
 * plateau of India. `sahel` and `savanna`: Africa with little rain and with more. `maize`: the middle of
 * the Americas. `andes`: high valleys. `bark`: the woods of North America. `river`: rainforest rivers.
 */
export type Way = (typeof WAYS)[number];

/** How far the craft of building has come. */
export const CRAFTS = ['first', 'bronze', 'iron', 'middle', 'late'] as const;
export type Craft = (typeof CRAFTS)[number];

export type Walls = 'reed' | 'wattle' | 'mud' | 'brick' | 'stone' | 'timber' | 'plaster' | 'log' | 'felt' | 'board';
export type Cover = 'reed' | 'thatch' | 'earth' | 'felt' | 'bark' | 'shingle' | 'tile' | 'grey' | 'slate';

/** The shape of a house and what it is made of. */
export interface Make {
  family: Family;
  walls: Walls;
  cover: Cover;
}
export interface Manner extends Make {
  /** What some of the houses are instead, and how many of them. */
  other: Make | null;
  share: number;
  /** Dark beams that show between plastered panels. */
  frame: boolean;
  chimney: boolean;
  stilts: boolean;
  /** Houses turned inwards round a yard. */
  courtyard: boolean;
  pitch: number;
}

export function climateOf(earth: Earth, cell: number): Climate {
  const biome = earth.biome[cell];
  if (biome === Biome.Desert || (biome === Biome.Steppe && earth.tempMean[cell] > 15)) return 'desert';
  if (biome === Biome.Jungle || (earth.rain[cell] > 1700 && earth.tempCold[cell] > 18)) return 'rainforest';
  if (earth.tempCold[cell] < -8 || biome === Biome.Tundra || biome === Biome.Taiga || biome === Biome.Alpine) return 'snow';
  if (biome === Biome.Mediterranean || biome === Biome.Savanna || biome === Biome.Steppe) return 'sunny';
  return 'mild';
}

/** The country's way of building. It belongs to the land alone, so it never changes. */
export function wayOf(earth: Earth, cell: number): Way {
  const lon = cellLon(cell), lat = cellLat(cell);
  const biome = earth.biome[cell], climate = climateOf(earth, cell), cold = earth.tempCold[cell], rain = earth.rain[cell];
  const arid = climate === 'desert' || (biome === Biome.Steppe && rain < 500);
  const freezing = climate === 'snow';
  if (lat < -60) return 'pine';
  if (lon < -30) {
    // The Americas, and the islands of the eastern Pacific.
    if (lon < -130 && lat < 30) return 'monsoon';
    if (lat > 28) return arid && cold > -6 ? 'dry' : freezing && lat > 48 ? 'pine' : 'bark';
    if (lat > 7) return 'maize';
    const high = earth.elevation[cell] > 1500 || (earth.rugged[cell] > 90 && lon < -62);
    if (high) return 'andes';
    if (arid || biome === Biome.Mediterranean) return lat < -38 ? 'north' : 'dry';
    return lat > -23 ? 'river' : 'south';
  }
  if (lon > 112 && lat < -22 && lon < 180) return arid ? 'dry' : 'north';
  if (lon >= 92 && lat < 22.5) return 'monsoon';
  if (lon >= 66 && lat < 32 && lat > 4 && !(lon > 78 && lat > 29 && earth.elevation[cell] > 2500)) return arid && rain < 450 ? 'dry' : lon >= 98 ? 'east' : 'ganges';
  if (lon > 66 && lon < 103 && lat > 27 && lat < 42 && earth.elevation[cell] > 3000) return 'steppe';
  if (lon >= 98 && lat < 54 && !(freezing && biome === Biome.Taiga) && rain > 380) return 'east';
  if (lat < 17 && lon < 60) return lat > 7 && (arid || biome === Biome.Desert || (rain < 800 && climate === 'sunny')) ? (lon > 38 && arid ? 'dry' : 'sahel') : 'savanna';
  // The dry corners of Europe have stone, tiles and neighbours who use them.
  if (lon < 45 && lat > 44 && arid) return 'north';
  if (lon < 30 && lat > 36.5 && arid) return 'south';
  if (lat > 62 || (lat > 57.5 && cold < -1 && biome === Biome.Forest)) return 'pine';
  if (freezing && biome !== Biome.Steppe && biome !== Biome.Desert) return lon > 60 && rain < 380 ? 'steppe' : 'pine';
  if (arid || biome === Biome.Desert) return cold < -4 ? 'steppe' : 'dry';
  if (lon > 45 && rain < 450) return cold < -4 ? 'steppe' : 'dry';
  if (biome === Biome.Mediterranean || lat < 44) return 'south';
  return lon > 60 ? 'steppe' : 'north';
}

export function craftOf(techniques: readonly Technique[]): Craft {
  const has = (t: Technique) => techniques.includes(t);
  if (!has('masonry')) return 'first';
  if (!has('iron')) return 'bronze';
  if (has('printing')) return 'late';
  return has('gunpowder') || has('watermill') ? 'middle' : 'iron';
}
export const atLeast = (craft: Craft, least: Craft) => CRAFTS.indexOf(craft) >= CRAFTS.indexOf(least);

/** The house people build in one place with the craft they have. */
export function mannerOf(earth: Earth, cell: number, craft: Craft): Manner {
  const manner = usual(earth, cell, craft);
  if (earth.rain[cell] < 2000) return manner;
  // Nobody keeps a flat roof of earth where it rains like that.
  if (manner.other?.family === 'flat') return { ...manner, other: null, share: 0 };
  return manner.family === 'flat' ? { ...manner, family: 'hip', cover: 'thatch', other: null, share: 0, pitch: 1.4 } : manner;
}

function usual(earth: Earth, cell: number, craft: Craft): Manner {
  const way = wayOf(earth, cell);
  const has = (what: 'stone' | 'clay') => Boolean(earth.resources[cell] & resourceBit(what));
  const rain = earth.rain[cell], early = craft === 'first';
  // A steep roof sheds rain and snow; where hardly any falls a flat one is a room more.
  const steep = Math.max(0.5, Math.min(1.9, 0.75 + rain / 2600 + Math.max(0, -earth.tempCold[cell]) / 22));
  const some = (family: Family, walls: Walls, cover: Cover): Make => ({ family, walls, cover });
  const built = (family: Family, walls: Walls, cover: Cover, more: Partial<Manner> = {}): Manner => ({
    family,
    walls,
    cover,
    other: null,
    share: 0,
    frame: false,
    chimney: false,
    stilts: false,
    courtyard: false,
    pitch: cover === 'thatch' || cover === 'reed' ? Math.max(1.15, steep * 1.2) : steep,
    ...more,
  });
  switch (way) {
    case 'north': {
      // Round houses on the Atlantic side, long ones inland; then beams and plaster; then brick.
      const ocean = cellLon(cell) > -12 && cellLon(cell) < -0.5 && cellLat(cell) > 49;
      if (early) return ocean ? built('round', 'wattle', 'thatch') : built('gable', 'wattle', 'thatch');
      if (craft === 'bronze') return ocean ? built('round', 'wattle', 'thatch', { other: some('gable', 'wattle', 'thatch'), share: 0.2 }) : built('gable', 'wattle', 'thatch');
      if (craft === 'iron') return built('gable', 'wattle', 'thatch', ocean ? { other: some('round', 'wattle', 'thatch'), share: 0.5 } : {});
      if (cellLat(cell) < -22) return built('gable', 'board', 'shingle', { chimney: true, pitch: 0.8 });
      if (craft === 'middle') return built('gable', 'plaster', 'thatch', { frame: true });
      const brick = has('clay') && !has('stone') && earth.rugged[cell] < 14;
      return built('gable', brick ? 'brick' : 'plaster', 'tile', { frame: !brick, chimney: true, other: brick ? some('step', 'brick', 'tile') : null, share: 0.35 });
    }
    case 'pine':
      return built('gable', early && earth.biome[cell] === Biome.Tundra ? 'wattle' : 'log', early ? 'bark' : 'shingle', { chimney: craft === 'late', pitch: Math.max(1.35, steep) });
    case 'south':
      if (early) return built('round', has('stone') ? 'stone' : 'wattle', 'thatch', { other: some('gable', 'wattle', 'thatch'), share: 0.35 });
      if (craft === 'bronze') return built('flat', 'plaster', 'earth', { pitch: 0.7 });
      return built('hip', craft === 'iron' ? 'plaster' : has('stone') && !has('clay') ? 'stone' : 'plaster', 'tile', { other: craft === 'iron' ? some('flat', 'plaster', 'earth') : some('gable', 'plaster', 'tile'), share: 0.35, chimney: craft === 'late', pitch: 0.7 });
    case 'dry': {
      const marsh = early && earth.river[cell] >= 2;
      const old = cellLon(cell) > -20 && cellLon(cell) < 100;
      const walls: Walls = has('stone') && !has('clay') ? 'stone' : 'mud';
      if (marsh) return built('vault', 'reed', 'reed', { other: some('flat', 'mud', 'earth'), share: 0.45, pitch: 0.8 });
      // With no timber for beams, a room is closed with a dome of brick.
      const domed = old && atLeast(craft, 'iron') && cellLon(cell) > 34 && cellLat(cell) > 27;
      return built('flat', walls, 'earth', { other: domed ? some('dome', walls, 'earth') : null, share: atLeast(craft, 'middle') ? 0.34 : 0.18, courtyard: !early, pitch: 0.5 });
    }
    case 'steppe':
      if (early) return built('round', 'felt', 'felt', { pitch: 0.55 });
      return built('flat', 'mud', 'earth', { other: some('round', 'felt', 'felt'), share: craft === 'bronze' ? 0.5 : atLeast(craft, 'middle') ? 0.16 : 0.32, chimney: craft === 'late', pitch: 0.55 });
    case 'east':
      if (early) return built('round', 'wattle', 'thatch', { other: some('hip', 'wattle', 'thatch'), share: 0.4, pitch: 1.3 });
      if (craft === 'bronze') return built('hip', rain < 800 ? 'mud' : 'timber', 'thatch', { other: some('gable', 'wattle', 'thatch'), share: 0.4 });
      return built('eaves', rain < 800 ? 'brick' : 'plaster', 'grey', { other: rain < 1400 ? some('gable', 'brick', 'grey') : some('hip', 'timber', 'thatch'), share: 0.42, pitch: rain < 1400 ? 0.85 : 1.15 });
    case 'monsoon':
      if (early || craft === 'bronze') return built('hip', 'reed', 'thatch', { other: some('gable', 'reed', 'thatch'), share: 0.45, stilts: true, pitch: 1.7 });
      return built('gable', 'timber', craft === 'iron' ? 'thatch' : 'tile', { other: some('hip', 'timber', 'thatch'), share: 0.4, stilts: true, pitch: 1.6 });
    case 'ganges': {
      const wet = rain > 1150;
      if (early) return built('hip', 'wattle', 'thatch', wet ? {} : { other: some('round', 'wattle', 'thatch'), share: 0.4 });
      if (rain < 750) return built('flat', has('clay') && craft !== 'bronze' ? 'plaster' : 'mud', 'earth', { other: some('hip', 'mud', 'thatch'), share: 0.25, pitch: 0.9 });
      return built('hip', craft === 'bronze' ? 'mud' : atLeast(craft, 'middle') ? 'plaster' : 'brick', atLeast(craft, 'middle') ? 'tile' : 'thatch', { other: some('flat', craft === 'bronze' ? 'mud' : 'brick', 'earth'), share: wet ? 0.28 : 0.45, pitch: atLeast(craft, 'middle') ? 1 : 1.35 });
    }
    case 'sahel':
      if (early) return built('round', 'mud', 'thatch', { pitch: 1.2 });
      return built('flat', 'mud', 'earth', { other: some('round', 'mud', 'thatch'), share: craft === 'bronze' ? 0.45 : 0.25, pitch: 1.1 });
    case 'savanna': {
      const forest = earth.biome[cell] === Biome.Jungle || rain > 1600;
      if (forest) return built('hip', early ? 'wattle' : 'mud', 'thatch', { other: some('gable', 'wattle', 'thatch'), share: 0.4, pitch: 1.5 });
      const stony = has('stone') && !has('clay');
      return built('round', stony ? 'stone' : early ? 'wattle' : 'mud', 'thatch', { other: some('hip', 'mud', 'thatch'), share: craft === 'late' ? 0.45 : atLeast(craft, 'middle') ? 0.2 : 0, pitch: 1.35 });
    }
    case 'maize': {
      const highland = rain < 900 || climateOf(earth, cell) === 'desert';
      if (early) return highland ? built('gable', 'wattle', 'thatch') : built('hip', 'wattle', 'thatch', { pitch: 1.5 });
      if (atLeast(craft, 'late')) return built(highland ? 'flat' : 'hip', 'plaster', highland ? 'earth' : 'tile', { other: highland ? some('hip', 'plaster', 'tile') : some('flat', 'plaster', 'earth'), share: 0.35, pitch: 0.75 });
      return highland ? built('flat', 'mud', 'earth', { pitch: 0.6 }) : built('hip', 'plaster', 'thatch', { other: some('flat', 'stone', 'earth'), share: 0.22, pitch: 1.5 });
    }
    case 'andes':
      return built('gable', early && !has('stone') ? 'wattle' : atLeast(craft, 'late') ? 'mud' : 'stone', atLeast(craft, 'late') ? 'tile' : 'thatch', { pitch: atLeast(craft, 'late') ? 0.85 : 1.35 });
    case 'bark':
      if (early) return built('vault', 'timber', 'bark', { pitch: 1 });
      if (craft === 'bronze') return built('vault', 'timber', 'bark', { other: some('gable', 'timber', 'bark'), share: 0.35, pitch: 1 });
      return built('gable', craft === 'iron' ? 'log' : 'board', 'shingle', { chimney: atLeast(craft, 'middle'), pitch: Math.max(1, steep) });
    case 'river':
      if (atLeast(craft, 'late')) return built('hip', 'plaster', 'tile', { pitch: 0.9 });
      return built('round', 'reed', 'thatch', { other: some('hip', 'reed', 'thatch'), share: 0.5, pitch: 1.45 });
  }
}

/** What a people raise for their faith. None of them carries the sign of a faith that really is. */
export const SANCTUARIES = [
  'stones', 'altar', 'spirithouse', 'lodge', 'mound', 'ziggurat', 'court', 'domed', 'pylon', 'columns', 'lantern', 'timberhall', 'staves',
  'terrace', 'pagoda', 'doublehall', 'tiers', 'bell', 'platform', 'curvedtower', 'mudtower', 'roundhouse', 'steps', 'pavilion',
] as const;
export type Sanctuary = (typeof SANCTUARIES)[number];

/** The sacred building follows from the land, the age and the kind of faith. `nile`: the old kingdoms' gates. */
export function sanctuaryOf(way: Way, craft: Craft, kind: FaithKind, nile = false): Sanctuary {
  if (kind === 'ancestral') return way === 'dry' || way === 'andes' || way === 'maize' || way === 'sahel' ? 'altar' : way === 'east' || way === 'monsoon' || way === 'ganges' || way === 'river' ? 'spirithouse' : 'stones';
  if (craft === 'first') return way === 'maize' || way === 'bark' || way === 'river' ? 'mound' : 'lodge';
  if (kind === 'philosophical') return 'pavilion';
  const temple = kind === 'temple', middle = atLeast(craft, 'middle'), iron = atLeast(craft, 'iron');
  switch (way) {
    case 'north':
      return middle ? 'lantern' : 'timberhall';
    case 'pine':
      return middle ? 'staves' : 'timberhall';
    case 'south':
      return temple || !middle ? 'columns' : 'domed';
    case 'dry':
      if (nile && !(middle && !temple)) return 'pylon';
      return temple ? 'ziggurat' : middle ? 'domed' : 'court';
    case 'steppe':
      return !iron ? 'stones' : middle ? 'domed' : 'court';
    case 'east':
      return !iron ? 'terrace' : temple ? 'pagoda' : 'doublehall';
    case 'monsoon':
      return !iron ? 'lodge' : temple ? 'tiers' : 'bell';
    case 'ganges':
      return !iron ? 'platform' : temple || middle ? 'curvedtower' : 'bell';
    case 'sahel':
      return 'mudtower';
    case 'savanna':
      return 'roundhouse';
    case 'maize':
    case 'andes':
      return atLeast(craft, 'late') && !temple ? 'domed' : 'steps';
    case 'bark':
      return iron ? 'lantern' : 'mound';
    case 'river':
      return atLeast(craft, 'late') ? 'domed' : 'lodge';
  }
}

export const LANDMARKS = ['belltower', 'needle', 'colossus', 'greattree', 'rotunda', 'citadel', 'arch', 'pyramid', 'theatre', 'twins', 'lighthouse'] as const;
export type Landmark = (typeof LANDMARKS)[number];

/** Foragers of warm, green country sleep under leaves and grass; elsewhere they carry hides. */
export const leafy = (way: Way, climate: Climate, craft: Craft) =>
  craft === 'first' && climate !== 'desert' && climate !== 'snow' && (climate === 'rainforest' || ['monsoon', 'ganges', 'savanna', 'river'].includes(way));

/** The craft it takes to raise each of them; the tree needs none. */
export const FAMED_FROM: Record<Landmark, Craft> = {
  greattree: 'first', pyramid: 'bronze', needle: 'bronze', colossus: 'bronze', lighthouse: 'bronze',
  citadel: 'iron', rotunda: 'iron', arch: 'iron', theatre: 'iron', belltower: 'middle', twins: 'middle',
};

/** What a town in each kind of country may be known for, whatever its age. */
export const FAMED: Record<Way, readonly Landmark[]> = {
  north: ['belltower', 'greattree', 'citadel', 'twins'],
  pine: ['belltower', 'greattree', 'citadel', 'twins'],
  south: ['belltower', 'needle', 'colossus', 'rotunda', 'citadel', 'arch', 'theatre'],
  dry: ['needle', 'colossus', 'citadel', 'arch', 'pyramid', 'belltower'],
  steppe: ['belltower', 'citadel', 'colossus'],
  east: ['belltower', 'colossus', 'greattree', 'citadel', 'rotunda'],
  monsoon: ['colossus', 'greattree', 'pyramid', 'rotunda'],
  ganges: ['belltower', 'needle', 'colossus', 'greattree', 'citadel'],
  sahel: ['belltower', 'greattree', 'citadel'],
  savanna: ['greattree', 'citadel', 'needle', 'rotunda'],
  maize: ['pyramid', 'needle', 'colossus', 'greattree', 'theatre'],
  andes: ['citadel', 'pyramid', 'colossus', 'theatre'],
  bark: ['greattree', 'belltower', 'twins'],
  river: ['greattree', 'colossus', 'rotunda'],
};
