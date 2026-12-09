/**
 * What each technique needs before it can be thought of, what it needs to be of any use, and
 * when the real world first had it. The real dates are only used by the pace keeper and to size
 * the waiting times; nothing says where a technique appears.
 */
import { BEASTS, RESOURCES, type Beast, type Resource } from '../shared/earth.ts';
import { TECHNIQUES, type Technique } from '../shared/world.ts';

export const T = Object.fromEntries(TECHNIQUES.map((name, i) => [name, i])) as Record<Technique, number>;
export const TECH_COUNT = TECHNIQUES.length;
/** The first technique of the future. It and everything after it waits until history has reached today. */
export const FUTURE_TECH = T.robotics;

const beasts = (...list: Beast[]) => list.reduce((mask, b) => mask | (1 << BEASTS.indexOf(b)), 0);
const ores = (...list: Resource[]) => list.reduce((mask, r) => mask | (1 << RESOURCES.indexOf(r)), 0);

export const DRAFT_BEASTS = beasts('cattle', 'horse', 'donkey', 'camel');
export const MOUNTS = beasts('horse', 'camel');
export const HERD_BEASTS = beasts('sheep', 'cattle', 'horse', 'camel', 'llama');
/** Animals whose close company breeds crowd diseases. */
export const PLAGUE_BEASTS = beasts('cattle', 'pig', 'chicken', 'sheep', 'horse');
export const COAL = ores('coal');
export const OIL = ores('oil');

export interface TechDef {
  index: number;
  name: Technique;
  /** Year the real world first had it. */
  ref: number;
  needs: number[];
  /** Mean years from "could be thought of" to "is", with the usual number of minds at work. */
  wait: number;
  /** Useless without all of these animals or ores in reach (any one of each mask). */
  beasts: number;
  ores: number;
  /** Only useful on a coast (1) or a river (2). */
  water: 0 | 1 | 2;
  /** Income a head below which people cannot afford to use it. Only the future's techniques ask. */
  income: number;
  /** Size of town it takes to think of it. */
  town: number;
  /** How readily it passes between neighbours. */
  spread: number;
  importance: 1 | 2 | 3;
  /** Chronicle wording: "<people> of <place> <did>". */
  did: string;
}

function def(name: Technique, ref: number, needs: Technique[], did: string, extra: Partial<TechDef> = {}): TechDef {
  return { index: T[name], name, ref, needs: needs.map((n) => T[n]), wait: 0, beasts: 0, ores: 0, water: 0, income: 0, town: 0, spread: 1, importance: 2, did, ...extra };
}

export const TECHS: TechDef[] = [
  def('farming', -9500, [], 'sow the first fields', { importance: 3 }),
  def('herding', -8500, ['farming'], 'pen wild animals and breed them', { beasts: beasts(...BEASTS) }),
  def('pottery', -7000, ['farming'], 'fire clay pots', { ores: ores('clay'), spread: 1.3 }),
  def('weaving', -6500, ['farming', 'pottery'], 'weave cloth on looms', { spread: 1.3 }),
  def('boats', -7500, [], 'build boats', { water: 1, spread: 1.4 }),
  def('irrigation', -6000, ['farming', 'pottery'], 'dig canals to water their fields', { water: 2 }),
  def('plough', -4500, ['farming', 'herding', 'copper'], 'yoke animals to the plough', { beasts: DRAFT_BEASTS }),
  def('wheel', -3500, ['pottery', 'herding', 'copper'], 'build wheeled carts', { beasts: DRAFT_BEASTS }),
  def('copper', -5000, ['pottery'], 'smelt copper', { ores: ores('copper'), town: 300 }),
  def('bronze', -3300, ['copper', 'masonry'], 'alloy copper and tin into bronze', { ores: ores('tin'), town: 1500 }),
  def('writing', -3300, ['pottery', 'masonry'], 'keep records in writing', { town: 6000, importance: 3, spread: 0.8 }),
  def('masonry', -4000, ['pottery', 'copper'], 'raise walls of dressed stone', { ores: ores('stone', 'clay'), town: 1500 }),
  def('sail', -3500, ['boats', 'weaving', 'copper'], 'hoist sails', { water: 1, spread: 1.4 }),
  def('riding', -3000, ['herding', 'wheel'], 'ride into battle on horseback', { beasts: MOUNTS, spread: 1.5 }),
  def('iron', -1200, ['copper', 'masonry', 'bronze'], 'smelt iron', { ores: ores('iron'), town: 2500 }),
  def('coinage', -650, ['writing', 'copper', 'iron'], 'strike coins', { ores: ores('gold', 'silver', 'copper'), town: 12000 }),
  def('roads', -500, ['masonry', 'wheel', 'iron'], 'pave roads between their towns', { town: 15000 }),
  def('mathematics', -1800, ['writing'], 'work out geometry and number', { town: 12000, spread: 0.8 }),
  def('aqueducts', -400, ['masonry', 'mathematics', 'iron'], 'bring water to the city on aqueducts', { town: 40000 }),
  def('paper', 100, ['writing', 'weaving', 'coinage'], 'make paper', { town: 20000 }),
  def('watermill', -100, ['wheel', 'masonry', 'iron'], 'grind grain with water wheels', { water: 2 }),
  def('compass', 1050, ['iron', 'sail', 'mathematics', 'paper'], 'steer by the compass', { water: 1, town: 20000 }),
  def('gunpowder', 900, ['iron', 'paper', 'mathematics'], 'mix gunpowder', { town: 30000, spread: 1.3 }),
  def('printing', 1400, ['paper', 'iron'], 'print books with movable type', { town: 30000, importance: 3 }),
  def('ocean-navigation', 1450, ['compass', 'sail', 'mathematics'], 'learn to cross the open ocean', { water: 1, town: 20000 }),
  def('science', 1600, ['printing', 'mathematics'], 'test nature by experiment', { town: 50000, importance: 3 }),
  def('banking', 1550, ['coinage', 'printing', 'mathematics'], 'found banks that lend against paper', { town: 50000 }),
  def('steam', 1740, ['science', 'iron', 'watermill'], 'drive engines with steam', { ores: COAL, town: 30000, importance: 3 }),
  def('factories', 1780, ['steam', 'banking'], 'gather machines and hands into factories', { ores: COAL, town: 50000, importance: 3 }),
  def('railways', 1825, ['steam', 'factories'], 'lay the first railway', { ores: COAL }),
  def('telegraph', 1840, ['science', 'steam'], 'send messages down a wire', { ores: ores('copper'), spread: 2 }),
  def('germ-theory', 1865, ['science', 'printing'], 'show that germs cause disease', { town: 100000, spread: 2 }),
  def('electricity', 1880, ['factories', 'telegraph'], 'light a city with electricity', { town: 100000, importance: 3 }),
  def('oil', 1865, ['factories'], 'drill for oil', { ores: OIL }),
  def('telephone', 1878, ['telegraph', 'electricity'], 'speak down a wire', { spread: 2 }),
  def('automobile', 1890, ['oil', 'electricity'], 'build motor cars', { ores: OIL }),
  def('flight', 1903, ['automobile'], 'fly a powered machine', { importance: 3, spread: 2 }),
  def('radio', 1900, ['electricity', 'telegraph'], 'send voices through the air', { spread: 2.5 }),
  def('fertiliser', 1912, ['electricity', 'science', 'factories'], 'make fertiliser from the air', { spread: 2 }),
  def('antibiotics', 1935, ['germ-theory', 'factories', 'electricity'], 'cure infections with antibiotics', { importance: 3, spread: 3 }),
  def('television', 1932, ['radio'], 'broadcast moving pictures', { spread: 2.5 }),
  def('nuclear', 1945, ['electricity', 'radio', 'science'], 'split the atom', { ores: ores('uranium'), importance: 3, spread: 0.6 }),
  def('computing', 1946, ['radio', 'mathematics', 'electricity'], 'build computing machines', { spread: 2 }),
  def('satellites', 1957, ['flight', 'computing'], 'put a satellite in orbit', { importance: 3 }),
  def('containers', 1956, ['automobile', 'railways', 'ocean-navigation'], 'ship goods in standard boxes', { water: 1, spread: 3 }),
  def('internet', 1985, ['computing', 'telephone'], 'link computers into one network', { importance: 3, spread: 4 }),
  def('mobile-phones', 1987, ['computing', 'telephone', 'radio'], 'carry telephones in their pockets', { spread: 4 }),
  def('renewables', 2000, ['computing', 'electricity'], 'draw cheap power from sun and wind', { spread: 3 }),
  def('ai', 2014, ['internet'], 'teach machines to write and reason', { importance: 3, spread: 4 }),
  // The future. The years are guesses that only size the waits; every world stretches them its own way.
  def('robotics', 2036, ['ai', 'computing'], 'put tireless machines to work in place of human hands', { town: 200000, importance: 3, spread: 2, income: 8000 }),
  def('gene-medicine', 2042, ['ai', 'antibiotics'], 'cure inherited disease by rewriting the body\'s own code', { town: 200000, importance: 3, spread: 2, income: 9000 }),
  def('maglev', 2040, ['railways', 'renewables'], 'run trains that float on magnets faster than the old aircraft', { town: 400000, spread: 1.5, income: 10000 }),
  def('rockets', 2034, ['satellites', 'ai'], 'fly a rocket to orbit and land it to fly again', { town: 200000, importance: 3, spread: 1, income: 7000 }),
  def('vertical-farming', 2056, ['renewables', 'robotics'], 'raise harvests in towers under lamps, with no field at all', { town: 400000, spread: 2, income: 10000 }),
  def('fusion', 2062, ['nuclear', 'ai'], 'light a city with the fire of the sun, made on Earth', { town: 300000, importance: 3, spread: 1.2, income: 11000 }),
  def('climate-engineering', 2055, ['satellites', 'ai'], 'set about cooling the whole planet on purpose', { town: 400000, importance: 3, spread: 1, income: 9000 }),
  def('arcologies', 2085, ['robotics', 'vertical-farming'], 'raise a whole town inside one building', { town: 1000000, spread: 1.5, income: 18000 }),
  def('sea-cities', 2074, ['robotics', 'containers'], 'build towns that float on the open sea', { town: 200000, water: 1, spread: 1.5, income: 13000 }),
  def('neural-links', 2075, ['gene-medicine', 'mobile-phones'], 'join a human mind straight to the network', { town: 500000, importance: 3, spread: 2, income: 15000 }),
  def('space-colonies', 2092, ['rockets', 'robotics', 'fusion'], 'build homes beyond the Earth where children can be born', { town: 500000, importance: 3, spread: 0.8, income: 17000 }),
];

// The wait is the real gap to the latest thing it builds on, so a world at the usual pace keeps
// the real calendar. What each one builds on is chosen to keep the waits short where it can be
// said honestly (looms after pots, riders after carts): a wait of thousands of years leaves
// thousands of years of room for chance. Techniques with nothing before them count from the start of history.
for (const tech of TECHS) {
  const base = tech.needs.reduce((latest, i) => Math.max(latest, TECHS[i].ref), tech.index === T.boats ? -10000 : -Infinity);
  tech.wait = base === -Infinity ? 500 : Math.max(8, tech.ref - base);
}

export const NEED_LO = new Uint32Array(TECH_COUNT);
export const NEED_HI = new Uint32Array(TECH_COUNT);
for (const tech of TECHS) {
  for (const i of tech.needs) {
    if (i < 32) NEED_LO[tech.index] |= 1 << i;
    else NEED_HI[tech.index] |= 1 << (i - 32);
  }
}

/** Yield of each crop against wheat, in `CROPS` order. */
export const CROP_YIELD = [0.92, 2, 0.7, 1.75, 0.7, 0.55, 0.45, 0.3];
/**
 * Years of gathering a wild plant, by settled foragers, before it is likely to be sown. Wheat
 * needs little change to become a crop; maize and the tropical roots need a great deal. Squash
 * and the seed plants of its woods were grown in garden plots beside the hunt for thousands
 * of years without ever feeding a village: as a staple it comes last, if at all.
 */
export const CROP_WAIT = [780, 1950, 1950, 3200, 3100, 4700, 3500, 12000];
