/**
 * Where each good comes from, what it takes to get or make it, who wants it and how hard it is to
 * carry. Nothing here says where a good is traded: that follows from the markets, the ways between
 * them and these few facts about the things themselves (see trade.ts).
 *
 * Ores and fuels lie where the Earth has them (scripts/earth/deposits.ts). The other places are
 * patches of longitude, latitude, half width and half height, rough as such things must be.
 * Read for them in December 2026:
 *
 * - obsidian: Renfrew, Dixon and Cann, "Obsidian and Early Cultural Contact in the Near East", Proc.
 *   Prehistoric Society 32, 1966 (Göllü Dağ, Nemrut Dağ, Melos, Lipari); en.wikipedia.org/wiki/Obsidian
 *   (Pachuca, Yellowstone, Kenya, Japan, Papua New Guinea, Iceland, the Andes)
 * - amber: en.wikipedia.org/wiki/Baltic_amber (nine tenths of it from the Sambian coast), /wiki/Amber (Burma)
 * - furs: en.wikipedia.org/wiki/Fur_trade (Novgorod's north, Siberia, the beaver country of North America):
 *   here, cold forest anywhere
 * - horses: the herds history itself keeps (src/history/field.ts), on open grass
 * - ivory: en.wikipedia.org/wiki/Ivory_trade (Africa south of the Sahara, India and Southeast Asia)
 * - incense: worldhistory.org/article/1800 and en.wikipedia.org/wiki/Frankincense (Dhofar, Somalia)
 * - silk: cambridge.org, "Mapping Byzantine sericulture in the global transfer of technology", 2023, and
 *   en.wikipedia.org/wiki/Smuggling_of_silkworm_eggs_into_the_Roman_Empire (China; Khotan, India, Byzantium later)
 * - spices: worldhistory.org/article/1872 (cloves of Maluku, nutmeg of Banda, cinnamon of Ceylon),
 *   en.wikipedia.org/wiki/Black_pepper (Malabar)
 * - cotton: en.wikipedia.org/wiki/History_of_cotton and par.nsf.gov/servlets/purl/10484543 (the Indus, the
 *   middle Nile, Yucatan, the coast of Peru)
 * - sugar: worldhistory.org/article/1784 (New Guinea, pressed into sugar first in India; Madeira, Brazil, the Caribbean later)
 * - tea: en.wikipedia.org/wiki/History_of_tea, pmc.ncbi.nlm.nih.gov/articles/PMC8377202 (Sichuan, Yunnan, upper Burma)
 * - coffee: britannica.com/topic/history-of-coffee (the Kaffa plateau; Yemen, Java, Martinique and Brazil later)
 * - porcelain: en.wikipedia.org/wiki/Jingdezhen_porcelain, britannica.com "European influence and the export
 *   trade" (China; kaolin later found in Saxony, Limoges and Cornwall)
 * - rubber: en.wikipedia.org/wiki/Henry_Wickham_(explorer) (the Amazon, then Ceylon and Malaya)
 *
 * Machines and chips come from wherever industry has grown.
 */
import { BEASTS, Biome, RESOURCES, type Resource } from '../shared/earth.ts';
import { G, GOODS, GOOD_COUNT, type Good } from '../shared/goods.ts';
import type { Geo } from './geo.ts';
import { ramp } from './math.ts';
import { T } from './techs.ts';
import type { World } from './world.ts';

type Patch = readonly [number, number, number, number];

export interface GoodDef {
  good: Good;
  /** The arts it takes to get or make it. */
  get: number[];
  /** The art without which nobody has a use for it, -1 if everyone has. */
  want: number;
  /** The art that takes its place where it is used, -1 if none does. */
  until: number;
  /** What 100 km of bad road on people's backs adds to its price, against its price at the pit or the field. */
  bulk: number;
  /** Share of what people have over, after bread and a roof, that goes on it where it costs no more than at home. */
  share: number;
  /** Dollars a year that go on it per person before people begin to have enough. Nobody spends more than twice that. Absent for what they never have enough of. */
  enough?: number;
  /** The ore it is dug from. */
  ore?: Resource;
  /** Where it grows wild, or where its craft was first worked out. */
  home?: Patch[];
  /**
   * Crops and crafts can be carried to land that suits them: the mean number of years before the
   * people of one such province take it up, once they know it and it is dear.
   */
  carried?: number;
}

const def = (good: Good, get: number[], want: number, bulk: number, share: number, rest: Partial<GoodDef> = {}): GoodDef => ({ good, get, want, until: -1, bulk, share, ...rest });

export const GOOD_DEFS: GoodDef[] = [
  def('salt', [], T.farming, 0.3, 0.02, { enough: 8, ore: 'salt' }),
  def('obsidian', [], -1, 0.09, 0.02, { until: T.bronze, home: [[34.6, 38.3, 1.2, 0.8], [42.3, 38.6, 1.4, 0.9], [24.4, 36.7, 0.6, 0.4], [14.95, 38.5, 0.6, 0.4], [8.7, 39.8, 0.6, 0.5], [21.5, 48.3, 0.8, 0.5], [-98.6, 20.1, 0.9, 0.7], [-90.2, 14.8, 1, 0.6], [-110.6, 44.8, 1, 0.8], [-121.3, 43.7, 1, 0.8], [36.2, -0.8, 1, 1], [138.3, 36.1, 0.8, 0.6], [143.3, 43.8, 1, 0.7], [150.1, -5.4, 1, 0.6], [-72.3, -15.4, 1.2, 0.8], [-19, 64, 1.5, 0.8]] }),
  def('copper', [T.copper], T.copper, 0.1, 0.02, { enough: 40, ore: 'copper' }),
  // Cassiterite is worth digging only to those who smelt.
  def('tin', [T.copper], T.copper, 0.05, 0.012, { enough: 8, ore: 'tin' }),
  def('iron', [T.iron], T.iron, 0.25, 0.025, { enough: 50, ore: 'iron' }),
  def('silver', [T.copper, T.masonry], T.masonry, 0.02, 0.025, { enough: 14, ore: 'silver' }),
  def('gold', [T.copper], T.copper, 0.015, 0.018, { enough: 16, ore: 'gold' }),
  def('amber', [], T.pottery, 0.03, 0.005, { enough: 3, home: [[20.5, 54.9, 1.8, 0.8], [96.7, 26.3, 1, 0.8]] }),
  def('furs', [], T.weaving, 0.04, 0.012, { enough: 8 }),
  def('horses', [T.riding], T.riding, 0.06, 0.02, { enough: 25, until: T.automobile }),
  def('ivory', [], T.masonry, 0.05, 0.006, { enough: 3, home: [[15, 0, 20, 13], [32, -5, 10, 20], [77, 12, 4, 5], [101, 15, 6, 6]] }),
  def('incense', [], T.masonry, 0.05, 0.009, { enough: 5, home: [[54, 17.3, 2, 0.9], [48.5, 15.3, 2.5, 1.2], [47.5, 10.2, 3.5, 1.4]] }),
  def('silk', [T.weaving, T.bronze], T.iron, 0.035, 0.03, { enough: 14, home: [[114, 33.5, 5, 4], [119.5, 31, 2.5, 3], [105, 30.3, 2.5, 1.8]], carried: 5000 }),
  def('spices', [T.farming, T.boats], T.mathematics, 0.05, 0.026, { enough: 12, home: [[76, 11, 1.8, 3], [80.6, 7, 1.2, 1.4], [127.7, -0.8, 1.6, 2], [129.5, -4, 2.2, 1.2], [102, -1, 4, 4]], carried: 40000 }),
  def('cotton', [T.weaving], T.weaving, 0.08, 0.03, { enough: 40, home: [[69.5, 28, 3.5, 4], [34, 16, 2.5, 2.5], [-89.5, 20.3, 1.6, 1.2], [-79.5, -7, 1.8, 4]], carried: 1500 }),
  def('sugar', [T.farming, T.iron, T.coinage], T.iron, 0.12, 0.024, { enough: 25, home: [[83, 26, 6, 2]], carried: 1800 }),
  def('tea', [T.farming, T.iron], T.paper, 0.05, 0.014, { enough: 10, home: [[102.5, 26, 3, 5], [105, 30, 2.5, 1.5], [96.5, 25.5, 1.5, 1.5]], carried: 5000 }),
  def('coffee', [T.farming, T.iron, T.paper], T.printing, 0.06, 0.016, { enough: 14, home: [[36.3, 7.4, 1.6, 1.4], [44, 14.6, 0.9, 1.3]], carried: 3500 }),
  def('porcelain', [T.pottery, T.iron, T.paper], T.iron, 0.12, 0.014, { enough: 10, home: [[117.2, 29.4, 1.8, 1.4], [114.5, 35.5, 1.8, 1.5], [118.3, 25.5, 1.2, 1.2]], carried: 4500 }),
  def('coal', [T.iron], T.steam, 0.6, 0.05, { enough: 180, ore: 'coal' }),
  def('oil', [T.oil], T.oil, 0.4, 0.09, { ore: 'oil' }),
  def('rubber', [T.science], T.factories, 0.08, 0.012, { enough: 25, home: [[-61, -4, 8, 5]], carried: 700 }),
  def('machines', [T.factories], T.steam, 0.05, 0.16),
  def('chips', [T.computing], T.computing, 0.004, 0.05),
];
GOOD_DEFS.forEach((d, i) => {
  if (GOODS[i] !== d.good) throw new Error(`goods out of order at ${d.good}`);
});

/** Metals that coins are struck from. */
export const COIN_METALS = (1 << G.silver) | (1 << G.gold) | (1 << G.copper);
export const CARRIED = GOOD_DEFS.reduce((mask, d, i) => (d.carried ? mask | (1 << i) : mask), 0);

/** For each ore of the Earth, the good it is. Only those that arts depend on (see `TechDef.ores`). */
export const ORE_GOODS: readonly (readonly [bit: number, good: number])[] = (['copper', 'tin', 'iron', 'silver', 'gold', 'coal', 'oil'] as const).map((ore) => [1 << RESOURCES.indexOf(ore), G[ore]]);

const HORSE = 1 << BEASTS.indexOf('horse');

/** What the land of every province offers whatever people know: the goods found there, and those that would grow or could be made. */
export interface Lodes {
  found: Uint32Array;
  suits: Uint32Array;
}

const lodes = new WeakMap<Geo, Lodes>();

export function lodesOf(w: World): Lodes {
  const geo = w.geo;
  const known = lodes.get(geo);
  if (known) return known;
  const { P } = geo;
  const found = new Uint32Array(P);
  const suits = new Uint32Array(P);
  const { earth } = w;
  for (let p = 0; p < P; p++) {
    const size = geo.provStart[p + 1] - geo.provStart[p];
    let rain = 0;
    let cold = 0;
    let warm = 0;
    let high = 0;
    for (let i = geo.provStart[p]; i < geo.provStart[p + 1]; i++) {
      const c = geo.cellOf[geo.provCells[i]];
      rain += earth.rain[c] / size;
      cold += earth.tempCold[c] / size;
      warm += earth.tempWarm[c] / size;
      high += earth.elevation[c] / size;
    }
    const wet = geo.pRiver[p] >= 2;
    const fertile = geo.pFert[p] > 0.12;
    GOOD_DEFS.forEach((d, g) => {
      const bit = 1 << g;
      if (d.ore && geo.pRes[p] & (1 << RESOURCES.indexOf(d.ore))) found[p] |= bit;
      // A patch smaller than a province still marks the one it lies in.
      if (d.home?.some(([lon, lat, dx, dy]) => Math.abs(geo.pLon[p] - lon) <= Math.max(dx, 0.8) && Math.abs(geo.pLat[p] - lat) <= Math.max(dy, 0.8))) found[p] |= bit;
    });
    if (geo.pBiome[p] === Biome.Taiga || (geo.pBiome[p] === Biome.Tundra && geo.pTemp[p] < 0)) found[p] |= 1 << G.furs;
    if (geo.pBiome[p] === Biome.Grassland || geo.pBiome[p] === Biome.Steppe) suits[p] |= 1 << G.horses;
    const grows = (good: Good, yes: boolean) => {
      if (yes) suits[p] |= 1 << G[good];
    };
    grows('silk', fertile && warm > 21 && cold > -4 && cold < 18 && (rain > 600 || wet));
    grows('spices', cold > 20 && rain > 1500);
    grows('cotton', fertile && warm > 23 && cold > 0 && (rain > 450 || wet) && rain < 1800);
    grows('sugar', cold > 13 && (rain > 1100 || (wet && fertile)));
    grows('tea', cold > 3 && cold < 22 && warm > 18 && rain > 1100 && (geo.pRugged[p] > 0.1 || high > 250));
    grows('coffee', cold > 12 && cold < 24 && rain > 900 && high > 350);
    grows('porcelain', fertile && geo.pRugged[p] > 0.06 && w.fixed(SALT_CLAY, p) < 0.12);
    grows('rubber', cold > 21 && rain > 1800);
  }
  const made = { found, suits };
  lodes.set(geo, made);
  return made;
}

const SALT_CLAY = 601;
/** Opening, and the good sense to know when: how long a vein of silver or gold lasts. */
const SALT_VEIN = 602;

/** Years a mine of precious metal is worth working by hand, and again once engines can pump it dry. */
export const veinLife = (w: World, p: number, good: number): number => 130 + 420 * w.fixed(SALT_VEIN, p, good);

/** How many hands of a province are at a good, with the help of engines: 1 for a country of twenty thousand people. */
export function yieldOf(w: World, p: number, good: number): number {
  const x = Math.sqrt(w.pPop[p] / 20000);
  const hands = Math.min(8, x * Math.sqrt(x));
  const ind = w.ind[p];
  if (good === G.machines) return 4 * hands * ind * ind;
  if (good === G.chips) return 6 * hands * ramp(ind, 0.55, 0.95);
  // A few people of the desert tap all the trees there are.
  if (good === G.incense) return 25 * hands;
  return hands * (1 + 3 * ind);
}

/** The first computing machines run on glass valves: this many years go by before there are chips to sell. */
const VALVES = 25;

/**
 * What industry makes for others. Every industrial country builds some machines, but the ones that
 * sell are those ahead of the world; and a few places have the plant and the skill for chips.
 */
export function industryOf(w: World, p: number): number {
  const ind = w.ind[p];
  if (ind <= 0.3) return 0;
  const ahead = w.income[p] / w.s.stats.income;
  return (ahead > 1.5 ? 1 << G.machines : 0) | (ind > 0.55 && ahead > 1.8 && w.s.year >= (w.s.techFirst[T.computing] ?? Infinity) + VALVES && w.fixed(SALT_CLAY, p, 7) < 0.2 ? 1 << G.chips : 0);
}

/** Whether a province keeps horses to sell: it has the herds and the open grass. */
export const breedsHorses = (w: World, p: number, suits: number): boolean => ((suits >>> G.horses) & 1) === 1 && (w.beasts[p] & HORSE) !== 0;

const bits = (techs: number[], high: boolean): number => techs.reduce((mask, t) => (t >= 32 === high ? mask | (1 << (high ? t - 32 : t)) : mask), 0);
const GET_LO = Int32Array.from(GOOD_DEFS, (d) => bits(d.get, false));
const GET_HI = Int32Array.from(GOOD_DEFS, (d) => bits(d.get, true));
const WANT_LO = Int32Array.from(GOOD_DEFS, (d) => bits(d.want < 0 ? [] : [d.want], false));
const WANT_HI = Int32Array.from(GOOD_DEFS, (d) => bits(d.want < 0 ? [] : [d.want], true));
const UNTIL_LO = Int32Array.from(GOOD_DEFS, (d) => bits(d.until < 0 ? [] : [d.until], false));
const UNTIL_HI = Int32Array.from(GOOD_DEFS, (d) => bits(d.until < 0 ? [] : [d.until], true));

/** Of the goods asked about, those whose arts a province has. */
export function ableTo(w: World, p: number, asked: number): number {
  const lo = w.useLo[p];
  const hi = w.useHi[p];
  let mask = 0;
  for (let g = 0; g < GOOD_COUNT; g++) if ((asked >>> g) & 1 && (lo & GET_LO[g]) === GET_LO[g] && (hi & GET_HI[g]) === GET_HI[g]) mask |= 1 << g;
  return mask;
}

/** Every good that people who know these arts have a use for. */
export function wantedBy(lo: number, hi: number): number {
  let mask = 0;
  for (let g = 0; g < GOOD_COUNT; g++) if ((lo & WANT_LO[g]) === WANT_LO[g] && (hi & WANT_HI[g]) === WANT_HI[g] && !(lo & UNTIL_LO[g]) && !(hi & UNTIL_HI[g])) mask |= 1 << g;
  return mask;
}
