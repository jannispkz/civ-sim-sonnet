/**
 * Finding a town, a state, a people or a real place by name, and reading a year as people type it. Plain
 * functions of what the map shows, so that they can be tested without a page.
 */
import type { Earth, Feature, FeatureKind } from '../shared/earth.ts';
import { START_YEAR, TODAY, formatYear } from '../shared/time.ts';
import type { WorldSnapshot } from '../shared/world.ts';
import { capital, count } from './format.ts';

/** The furthest year that can be asked for: running there from today takes a minute or so. */
export const LAST_YEAR = Math.floor(TODAY) + 1000;

export type Hit =
  | { kind: 'year'; year: number; name: string; detail: string }
  | { kind: 'town'; id: number; name: string; detail: string }
  | { kind: 'state'; id: number; name: string; detail: string }
  | { kind: 'culture'; id: number; name: string; detail: string }
  | { kind: 'region'; feature: Feature; name: string; detail: string };

/**
 * A year as typed: "1500", "AD 79", "500 BCE", "3,000 bc", or "-500" for 500 BCE. Null where the
 * words are not a year, or one before history begins or too far ahead to run to.
 */
export function parseYear(text: string): number | null {
  const match = /^\s*(?:(?:in|the year|year)\s+)?(ad\s+|ce\s+|-)?(\d{1,3}(?:[,\s]\d{3})+|\d+)\s*(bce|bc|ce|ad)?\s*$/i.exec(text);
  if (!match) return null;
  const [, before, digits, after] = match;
  const number = Number(digits.replace(/[,\s]/g, ''));
  const bce = before === '-' || /^b/i.test(after ?? '');
  // A minus and "CE", or "AD" and "BC", say two things at once.
  if ((before === '-' && after) || (before && before !== '-' && bce)) return null;
  if (number === 0) return null;
  const year = bce ? 1 - number : number;
  return year >= START_YEAR && year <= LAST_YEAR ? year : null;
}

/** Lower case without accents, so that "hokkaido" finds Hokkaidō. */
export const plain = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** How well a name answers what was typed: the whole name, its start, the start of a word in it, or anywhere. 0 is not at all. */
function score(name: string, wanted: string): number {
  const n = plain(name);
  if (n === wanted) return 4;
  if (n.startsWith(wanted)) return 3;
  if (n.includes(` ${wanted}`) || n.includes(`-${wanted}`)) return 2;
  return wanted.length > 1 && n.includes(wanted) ? 1 : 0;
}

const FEATURE_NAMES: Record<FeatureKind, string> = { ocean: 'Ocean', sea: 'Sea', river: 'River', lake: 'Lake', mountains: 'Mountains', desert: 'Desert', plain: 'Plain', plateau: 'Plateau', peninsula: 'Peninsula', island: 'Island', region: 'Region' };

/** The named places of the real Earth, each once. */
const places = new WeakMap<Earth, Feature[]>();
function placesOf(earth: Earth): Feature[] {
  let list = places.get(earth);
  if (!list) {
    const seen = new Map<string, Feature>();
    for (const feature of earth.features) {
      // A few names are short forms ("Gr. Barrier Reef"), which read as nothing.
      if (!feature.name || feature.name.includes('.')) continue;
      const key = `${feature.kind}:${feature.name}`;
      const other = seen.get(key);
      if (!other || feature.rank < other.rank) seen.set(key, feature);
    }
    places.set(earth, (list = [...seen.values()]));
  }
  return list;
}

/** What answers the words typed, the best first. */
export function search(world: WorldSnapshot, earth: Earth, text: string, most = 9): Hit[] {
  const wanted = plain(text).replace(/^the\s+/, '');
  const year = parseYear(text);
  const found: { hit: Hit; score: number; weight: number }[] = [];
  const add = (hit: Hit, name: string, weight: number): void => {
    const good = score(name, wanted);
    if (good) found.push({ hit, score: good, weight });
  };
  if (wanted) {
    const states = new Map(world.polities.map((p) => [p.id, p]));
    // States are fewer and larger than towns, so of two names as good as each other the state comes first.
    for (const state of world.polities) add({ kind: 'state', id: state.id, name: state.name, detail: `${capital(state.government)}, ${count(state.population)} people` }, state.name, 2e10 + state.population);
    for (const city of world.cities) {
      const ruler = states.get(city.polity);
      const what = city.ruined ? 'In ruins' : `${capital(city.kind === 'metropolis' ? 'great city' : city.kind)}${ruler ? ` of ${ruler.name}` : ''}, ${count(city.population)} people`;
      add({ kind: 'town', id: city.id, name: city.name, detail: what }, city.name, city.ruined ? 0 : 1e10 + city.population);
    }
    for (const culture of world.cultures) add({ kind: 'culture', id: culture.id, name: culture.name, detail: 'People' }, culture.name, 1.5e10);
    for (const feature of placesOf(earth)) {
      const name = feature.name.replace(/^horn/, 'Horn');
      add({ kind: 'region', feature, name, detail: FEATURE_NAMES[feature.kind] }, name, 9 - feature.rank);
    }
  }
  found.sort((a, b) => b.score - a.score || b.weight - a.weight);
  const hits = found.slice(0, most).map((f) => f.hit);
  if (year !== null) hits.unshift({ kind: 'year', year, name: formatYear(year), detail: 'Go to that year' });
  return hits;
}
