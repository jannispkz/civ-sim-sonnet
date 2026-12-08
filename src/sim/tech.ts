import { A, type Activity } from './activities.ts';

export type Need =
  | 'clay'
  | 'cereal'
  | 'copper'
  | 'tin'
  | 'iron'
  | 'coal'
  | 'river'
  | 'water'
  | 'coast'
  | 'herd'
  | 'wolf'
  | 'stone'
  | 'pop60'
  | 'pop150'
  | 'pop300'
  | 'fields';

export interface Tech {
  id: number;
  key: string;
  name: string;
  era: number;
  pre: number[];
  /** Activities during which someone can have the idea. */
  from: Activity[];
  /** Typical years before a world of a thousand people finds it, once it is within reach. */
  years: number;
  needs: Need[];
  /** Narrative of the discovery, completing "Name of Place ...". */
  insight: string;
  /** What it does for people who know it. */
  benefit: string;
}

export const ERAS = [
  'Old Stone Age',
  'Middle Stone Age',
  'New Stone Age',
  'Bronze Age',
  'Iron Age',
  'Classical Age',
  'Middle Ages',
  'Renaissance',
  'Industrial Age',
  'Modern Age',
];

/** An age begins when any of its defining techniques is alive in the world. */
const ERA_MARKERS = [
  [],
  ['basketry', 'bow', 'nets', 'preserving'],
  ['agriculture'],
  ['copper', 'writing'],
  ['iron'],
  ['engineering', 'medicine'],
  ['steel', 'watermill', 'rotation'],
  ['printing', 'science'],
  ['steam'],
  ['electricity'],
];

type Spec = [
  key: string,
  name: string,
  era: number,
  pre: string[],
  from: Activity[],
  years: number,
  needs: Need[],
  insight: string,
  benefit: string,
];

const SPECS: Spec[] = [
  ['fire', 'Control of fire', 0, [], [], 0, [], '', 'Warmth, light and safety at night'],
  ['knapping', 'Stone knapping', 0, [], [], 0, [], '', 'Sharp tools from flint and stone'],
  ['cordage', 'Cordage', 0, [], [], 0, [], '', 'Twisted fibre rope and string'],
  ['shelter', 'Shelters', 0, [], [], 0, [], '', 'Tents and lean-tos against the weather'],
  ['spear', 'Hunting spears', 0, [], [], 0, [], '', 'Hunting large animals'],
  ['cooking', 'Cooking', 0, ['fire'], [], 0, [], '', 'More strength from every meal'],
  ['hides', 'Hide clothing', 0, ['knapping'], [A.Hunt, A.Toolmaking, A.Tailor], 6, [], 'scraped a hide soft and sewed it into a cloak', 'Warm clothing from animal skins'],
  ['herbs', 'Herbal medicine', 0, [], [A.Gather, A.Heal, A.Herbs], 14, [], 'noticed that chewing a certain bark eased a fever', 'Healers can treat sickness and wounds'],
  ['ornaments', 'Ornaments and art', 0, [], [A.Story, A.Rest, A.Toolmaking], 18, [], 'painted a herd of deer on a rock wall with ochre', 'Beauty, status and shared identity'],
  ['burial', 'Burial rites', 0, [], [A.Mourn], 4, [], 'laid flowers and tools beside the dead and covered them with earth', 'Honouring the dead eases grief'],
  ['bow', 'Bow and arrow', 0, ['cordage', 'spear'], [A.Hunt, A.Toolmaking], 40, [], 'bent a green branch with sinew and loosed the first arrow', 'Safer, more successful hunting'],

  ['dogs', 'Dog companions', 1, ['cooking'], [A.Hunt, A.Cook], 60, ['wolf'], 'raised a wolf pup that stayed by the fire and warned of danger', 'Dogs help hunt and guard the camp'],
  ['basketry', 'Basketry', 1, ['cordage'], [A.Gather], 16, [], 'wove reeds into a basket that carried twice the harvest', 'Gather and store more'],
  ['nets', 'Fishing nets', 1, ['cordage'], [A.Fish, A.Toolmaking], 22, ['water'], 'knotted cord into a net and dragged it through the shallows', 'Far larger catches'],
  ['preserving', 'Smoking and drying', 1, ['fire'], [A.Cook, A.Hunt, A.Fish], 22, [], 'hung strips of meat in the smoke and found them good weeks later', 'Food that lasts through lean seasons'],
  ['canoe', 'Dugout canoes', 1, ['knapping', 'fire'], [A.Fish, A.Chop], 40, ['water'], 'hollowed a fallen log with fire and paddled it out', 'Reach deep water and distant shores'],
  ['ritual', 'Shrines and ritual', 1, ['burial'], [A.Story, A.Mourn, A.Worship], 20, [], 'raised a standing stone where the people gather to remember', 'Shrines bind a community together'],

  ['agriculture', 'Agriculture', 2, ['basketry'], [A.Gather], 20, ['cereal'], 'saw spilled seed sprout beside the camp and planted more on purpose', 'Sow fields and harvest grain'],
  ['pottery', 'Pottery', 2, ['fire'], [A.Cook, A.Mine, A.Gather], 30, ['clay'], 'noticed a clay-lined pit had baked hard as stone', 'Pots for cooking and keeping grain dry'],
  ['husbandry', 'Animal husbandry', 2, ['spear', 'agriculture'], [A.Hunt, A.Gather, A.Farm], 30, ['herd'], 'penned young goats instead of killing them', 'Herds give milk, meat and hides'],
  ['groundaxe', 'Ground stone axes', 2, ['knapping'], [A.Chop, A.Toolmaking], 30, [], 'ground a stone axe smooth against sandstone until it would not shatter', 'Clear forest and shape timber'],
  ['weaving', 'Weaving', 2, ['cordage', 'basketry'], [A.Tailor, A.Gather, A.Herd], 40, [], 'stretched threads on a frame and wove the first cloth', 'Clothes from flax and wool'],
  ['mudbrick', 'Mud brick houses', 2, ['shelter'], [A.Build], 25, ['clay'], 'dried blocks of mud and straw in the sun and stacked them into a wall', 'Solid, warm houses'],
  ['granary', 'Granaries', 2, ['agriculture'], [A.Farm, A.Build], 15, ['fields'], 'built a raised store that kept the mice from the grain', 'Grain keeps for years'],
  ['well', 'Wells', 2, ['groundaxe'], [A.Build, A.Mine, A.Water], 30, [], 'dug until water rose at the bottom of the pit', 'Clean water close to home'],
  ['irrigation', 'Irrigation', 2, ['agriculture'], [A.Farm], 55, ['river', 'fields'], 'cut a channel from the river to water thirsty fields', 'Bigger harvests and drought protection'],
  ['brewing', 'Brewing', 2, ['agriculture', 'pottery'], [A.Cook], 40, [], 'tasted grain mash that had bubbled in a forgotten jar', 'Cheer at gatherings and safer drink'],
  ['calendar', 'Calendar', 2, ['agriculture'], [A.Story, A.Worship, A.Farm], 35, ['fields'], 'marked where the sun rose each season and foretold the floods', 'Sow at the right time'],

  ['copper', 'Copper smelting', 3, ['pottery'], [A.Mine, A.Pottery], 45, ['copper'], 'saw green stones run as bright metal inside a kiln', 'Metal from stone'],
  ['wheel', 'The wheel', 3, ['pottery', 'groundaxe'], [A.Build, A.Pottery, A.Toolmaking], 80, [], 'turned the potter’s wheel on its side and rolled a cart', 'Carts and faster hauling'],
  ['plow', 'The ox plow', 3, ['agriculture', 'husbandry'], [A.Farm, A.Herd], 55, ['fields', 'herd'], 'yoked an ox to a forked branch and turned the soil', 'Far larger fields per farmer'],
  ['bronze', 'Bronze', 3, ['copper'], [A.Smith], 40, ['tin'], 'mixed tin into copper and cast a blade that held its edge', 'Strong bronze tools and weapons'],
  ['writing', 'Writing', 3, ['calendar', 'pottery'], [A.Trade, A.Govern, A.Worship, A.Farm], 50, ['pop150'], 'pressed marks into clay to remember who owed grain', 'Knowledge outlives those who hold it'],
  ['mathematics', 'Mathematics', 3, ['writing'], [A.Govern, A.Trade, A.Study], 70, [], 'worked out the area of a field from its sides', 'Planning, building and trade'],
  ['sail', 'Sailing ships', 3, ['canoe', 'weaving'], [A.Fish, A.Trade], 80, ['coast'], 'raised a cloth to the wind and let it drive the boat', 'Long journeys by water'],
  ['masonry', 'Masonry', 3, ['groundaxe'], [A.Build, A.Mine], 60, ['stone'], 'dressed stones to fit so tightly no mortar was needed', 'Stone houses, temples and walls'],
  ['law', 'Codes of law', 3, ['writing'], [A.Govern], 45, ['pop150'], 'carved the rules of the town on a stone for all to see', 'Larger towns stay peaceful'],

  ['iron', 'Iron smelting', 4, ['copper'], [A.Smith, A.Mine], 90, ['iron'], 'kept the furnace roaring until iron bloomed from the rust-red ore', 'Cheap, hard tools and weapons'],
  ['currency', 'Coinage', 4, ['writing', 'copper'], [A.Trade], 50, [], 'stamped small discs of metal that traders agreed to accept', 'Trade becomes easy'],
  ['philosophy', 'Philosophy', 4, ['writing'], [A.Study, A.Story, A.Teach], 80, ['pop150'], 'asked what the world is made of and wrote down an answer', 'Curiosity becomes a tradition'],
  ['roads', 'Paved roads', 4, ['masonry', 'wheel'], [A.Build, A.Trade], 60, [], 'laid flat stones so carts could cross the mud', 'Faster travel and trade'],

  ['aqueduct', 'Aqueducts', 5, ['masonry', 'mathematics'], [A.Build], 70, ['pop300'], 'carried water across a valley on arches of stone', 'Clean water for crowded towns'],
  ['engineering', 'Engineering', 5, ['mathematics', 'masonry', 'iron'], [A.Build, A.Study], 110, [], 'drew a crane with pulleys that lifted what ten could not', 'Great works'],
  ['medicine', 'Medicine', 5, ['herbs', 'writing', 'philosophy'], [A.Heal, A.Study], 100, [], 'kept careful records of the sick and what helped them', 'Many more survive illness and birth'],
  ['paper', 'Paper', 5, ['writing', 'weaving'], [A.Study, A.Tailor], 80, [], 'pressed mashed fibres into thin sheets that took ink', 'Cheap books spread ideas'],

  ['watermill', 'Water mills', 6, ['engineering'], [A.Farm, A.Build], 80, ['river'], 'set a wheel in the stream to grind the grain', 'Water does the heaviest work'],
  ['rotation', 'Crop rotation', 6, ['plow', 'calendar', 'writing'], [A.Farm], 100, ['fields'], 'rested a third of the land and planted beans on another', 'Soil stays fertile'],
  ['steel', 'Steel', 6, ['iron', 'engineering'], [A.Smith], 100, ['iron'], 'folded charcoal into iron until the blade sang', 'The finest tools'],

  ['printing', 'Printing press', 7, ['paper', 'engineering'], [A.Study, A.Toolmaking], 110, [], 'carved movable letters and printed a hundred pages in a day', 'Knowledge spreads like fire'],
  ['optics', 'Lenses and optics', 7, ['mathematics', 'engineering'], [A.Study], 90, [], 'ground a glass lens and saw the moons of distant worlds', 'See the very small and very far'],
  ['science', 'Scientific method', 7, ['philosophy', 'mathematics', 'printing'], [A.Study, A.Experiment], 150, [], 'insisted that every claim be tested by experiment', 'Discovery accelerates'],
  ['gunpowder', 'Gunpowder', 7, ['engineering'], [A.Study, A.Experiment, A.Smith], 120, [], 'mixed saltpetre, sulphur and charcoal and heard it roar', 'Terrible new weapons'],

  ['vaccination', 'Vaccination', 8, ['medicine', 'science'], [A.Heal, A.Study], 80, [], 'noticed that milkmaids who caught cowpox were spared the pox', 'The great plagues can be stopped'],
  ['germ', 'Germ theory', 8, ['optics', 'science', 'medicine'], [A.Heal, A.Study], 100, [], 'found tiny living things in foul water and traced the sickness to them', 'Clean hands save lives'],
  ['steam', 'Steam engine', 8, ['science', 'steel'], [A.Study, A.Smith, A.Experiment], 130, ['coal'], 'made steam push a piston and turn a wheel', 'Machines that never tire'],
  ['fertilizer', 'Artificial fertiliser', 8, ['science', 'steam'], [A.Study, A.Farm], 90, [], 'drew nourishment for the soil out of thin air', 'Harvests multiply'],

  ['electricity', 'Electricity', 9, ['science', 'steam'], [A.Study, A.Experiment], 130, [], 'lit a glass bulb with current from a spinning coil', 'Light and power everywhere'],
  ['antibiotics', 'Antibiotics', 9, ['germ', 'electricity'], [A.Heal, A.Study], 90, [], 'saw that mould on a dish killed the germs around it', 'Infection loses its terror'],
  ['computing', 'Computers', 9, ['electricity', 'mathematics'], [A.Study, A.Experiment], 200, [], 'built a machine that could follow any set of instructions', 'Thinking machines'],
];

const KEY_TO_ID = new Map<string, number>(SPECS.map((s, i) => [s[0], i]));

export const TECHS: Tech[] = SPECS.map((s, id) => ({
  id,
  key: s[0],
  name: s[1],
  era: s[2],
  pre: s[3].map((k) => {
    const dep = KEY_TO_ID.get(k);
    if (dep === undefined) throw new Error(`unknown prerequisite ${k}`);
    return dep;
  }),
  from: s[4],
  years: s[5],
  needs: s[6],
  insight: s[7],
  benefit: s[8],
}));

export const N_TECH = TECHS.length;

/** The most advanced age reached, given which techniques are alive. */
export function eraOf(alive: Uint8Array): number {
  for (let era = ERA_MARKERS.length - 1; era > 0; era--) {
    if (ERA_MARKERS[era].some((key) => alive[KEY_TO_ID.get(key)!])) return era;
  }
  return 0;
}

export function techId(key: string): number {
  const id = KEY_TO_ID.get(key);
  if (id === undefined) throw new Error(`unknown tech ${key}`);
  return id;
}

/** Technologies every founding adult already knows. */
export const STARTING_TECHS = ['fire', 'knapping', 'cordage', 'shelter', 'spear', 'cooking'].map(techId);

export const T = {
  fire: techId('fire'),
  knapping: techId('knapping'),
  cordage: techId('cordage'),
  shelter: techId('shelter'),
  spear: techId('spear'),
  cooking: techId('cooking'),
  hides: techId('hides'),
  herbs: techId('herbs'),
  ornaments: techId('ornaments'),
  burial: techId('burial'),
  bow: techId('bow'),
  dogs: techId('dogs'),
  basketry: techId('basketry'),
  nets: techId('nets'),
  preserving: techId('preserving'),
  canoe: techId('canoe'),
  ritual: techId('ritual'),
  agriculture: techId('agriculture'),
  pottery: techId('pottery'),
  husbandry: techId('husbandry'),
  groundaxe: techId('groundaxe'),
  weaving: techId('weaving'),
  mudbrick: techId('mudbrick'),
  granary: techId('granary'),
  well: techId('well'),
  irrigation: techId('irrigation'),
  brewing: techId('brewing'),
  calendar: techId('calendar'),
  copper: techId('copper'),
  wheel: techId('wheel'),
  plow: techId('plow'),
  bronze: techId('bronze'),
  writing: techId('writing'),
  mathematics: techId('mathematics'),
  sail: techId('sail'),
  masonry: techId('masonry'),
  law: techId('law'),
  iron: techId('iron'),
  currency: techId('currency'),
  philosophy: techId('philosophy'),
  roads: techId('roads'),
  aqueduct: techId('aqueduct'),
  engineering: techId('engineering'),
  medicine: techId('medicine'),
  paper: techId('paper'),
  watermill: techId('watermill'),
  rotation: techId('rotation'),
  steel: techId('steel'),
  printing: techId('printing'),
  optics: techId('optics'),
  science: techId('science'),
  gunpowder: techId('gunpowder'),
  vaccination: techId('vaccination'),
  germ: techId('germ'),
  steam: techId('steam'),
  fertilizer: techId('fertilizer'),
  electricity: techId('electricity'),
  antibiotics: techId('antibiotics'),
  computing: techId('computing'),
};
