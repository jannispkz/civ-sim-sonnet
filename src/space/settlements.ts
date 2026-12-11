/**
 * Where people live on the Moon and on Mars, worked out from what the history says: how many there
 * are, when they came and what Earth can still send. It is a picture of those numbers and never
 * changes them, so it is right at any year the timeline is taken to, and the same world always
 * shows the same places.
 *
 * The sites are chosen for the reasons real ones would be. On the Moon: sunlight on the rims of the
 * polar craters, water ice in their shadowed floors, shelter in lava tubes. On Mars: ice under mild
 * middle latitudes, low ground with more air overhead, and caves.
 */
import { hashString, roll } from '../shared/rng.ts';
import type { Body, BodyHistory, FutureInfo } from '../shared/world.ts';

export type SiteKind =
  /** A crater rim near a pole, sunlit almost always, beside shadow with ice in it. */
  | 'rim'
  /** A collapsed roof into a lava tube. */
  | 'tube'
  /** Open ground. */
  | 'plain'
  /** Dug for ice or ore. */
  | 'mine'
  /** The far side of the Moon, out of sight and hearing of Earth. */
  | 'farside'
  | 'canyon';

export interface Site {
  id: string;
  /** The real feature it stands at. */
  place: string;
  kind: SiteKind;
  lat: number;
  lon: number;
  names: readonly string[];
  /** People on that world before anyone settles here. */
  from: number;
  /** The most it holds: an observatory or a mine never becomes a city. */
  most?: number;
  /** Worth it only where fusion has made the fuel under it wanted. */
  fusion?: boolean;
  /** Water ice lies close by. */
  ice?: boolean;
}

export type Stage = 'landing' | 'ruin' | 'outpost' | 'base' | 'town' | 'city';

export interface Settlement {
  id: string;
  body: Body;
  name: string;
  site: Site;
  population: number;
  stage: Stage;
  /** The one the history named, where people first stayed. */
  first: boolean;
}

const site = (id: string, place: string, kind: SiteKind, lat: number, lon: number, from: number, names: string[], more: Partial<Site> = {}): Site => ({ id, place, kind, lat, lon, from, names, ...more });

/** Where the first stay may be made: one of these in each world. */
const FIRST: Record<Body, Site[]> = {
  moon: [
    site('shackleton', 'the rim of Shackleton', 'rim', -89.6, 125, 0, ['Shackleton Rim'], { ice: true }),
    site('ridge', 'the ridge between Shackleton and de Gerlache', 'rim', -89.2, -137, 0, ['Connecting Ridge'], { ice: true }),
    site('gerlache', 'the rim of de Gerlache', 'rim', -88.3, -64, 0, ['de Gerlache Rim'], { ice: true }),
    site('malapert', 'the summit of Malapert Mountain', 'rim', -86, 3, 0, ['Malapert Summit'], { ice: true }),
  ],
  mars: [
    site('arcadia', 'Arcadia Planitia', 'plain', 39.8, -163, 0, ['Arcadia', 'New Arcadia'], { ice: true }),
    site('utopia', 'Utopia Planitia', 'plain', 45, 112, 0, ['Utopia', 'Utopia Fields'], { ice: true }),
    site('deuteronilus', 'Deuteronilus Mensae', 'plain', 43.5, 24, 0, ['Deuteronilus', 'The Mensae'], { ice: true }),
    site('phlegra', 'the foot of Phlegra Montes', 'plain', 39, 164, 0, ['Phlegra', 'Phlegra Foot'], { ice: true }),
  ],
};

const LATER: Record<Body, Site[]> = {
  moon: [
    site('haworth', 'the floor of Haworth', 'mine', -87.4, -5, 150, ['Haworth Ice Works', 'Haworth Deep'], { ice: true, most: 600 }),
    site('peary', 'the rim of Peary', 'rim', 88.9, 118, 700, ['Peary Station', 'Northlight'], { ice: true }),
    site('daedalus', 'Daedalus, on the far side', 'farside', -5.9, 179.4, 1200, ['Daedalus Array', 'Daedalus Listening Post'], { most: 300 }),
    site('marius', 'the Marius Hills', 'tube', 14.1, -56.8, 2500, ['Marius Hollow', 'Marius Hills']),
    site('tranquillity', 'a pit in Mare Tranquillitatis', 'tube', 8.3, 33.2, 4500, ['Tranquillity', 'Quiet Deep']),
    site('aristarchus', 'the Aristarchus plateau', 'mine', 25.2, -50.5, 9000, ['Aristarchus Works', 'Brightwell']),
    site('procellarum', 'Oceanus Procellarum', 'plain', 10, -45, 16000, ['Procellarum Fields', 'Storm Harvest'], { fusion: true }),
    site('ingenii', 'a pit in Mare Ingenii', 'tube', -35.9, 166, 40000, ['Ingenii', 'Hidden Sea']),
    site('iridum', 'Sinus Iridum', 'plain', 45, -31, 120000, ['Iridum', 'Rainbow Bay']),
    site('copernicus', 'the floor of Copernicus', 'plain', 9.7, -20, 400000, ['Copernicus City', 'Great Copernicus']),
  ],
  mars: [
    site('jezero', 'Jezero crater', 'plain', 18.4, 77.5, 200, ['Jezero Station', 'Delta Camp'], { most: 800 }),
    site('melas', 'Melas Chasma, in Valles Marineris', 'canyon', -10.5, -72.5, 1200, ['Melas', 'Deepvale']),
    site('arsia', 'a skylight on Arsia Mons', 'tube', -5.8, -119, 3500, ['Arsia Hollow', 'Skylight']),
    site('hellas', 'the floor of Hellas', 'plain', -39, 68, 9000, ['Hellas Low', 'Thickair']),
    site('korolev', 'the ice of Korolev', 'mine', 72.6, 163, 25000, ['Korolev Ice Works', 'White Crater'], { ice: true, most: 6000 }),
    site('meridiani', 'Meridiani Planum', 'plain', -0.5, -3, 60000, ['Meridian', 'Zero Town']),
    site('elysium', 'caves of Elysium', 'tube', 3, 150, 150000, ['Elysium', 'Elysium Deep']),
    site('chryse', 'Chryse Planitia', 'plain', 22, -40, 400000, ['Chryse', 'Goldplain']),
    site('noctis', 'Noctis Labyrinthus', 'canyon', -7, -101, 900000, ['Noctis', 'Labyrinth City']),
  ],
};

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function stageOf(people: number): Stage {
  return people < 150 ? 'outpost' : people < 2000 ? 'base' : people < 50000 ? 'town' : 'city';
}

export function peopleOn(body: Body, future: FutureInfo | undefined): number {
  return future?.[body] ?? 0;
}

function history(body: Body, future: FutureInfo | undefined): BodyHistory | undefined {
  return future?.space?.[body];
}

/** The site this world's first people chose. */
function firstSite(body: Body, seed: string): Site {
  const list = FIRST[body];
  return list[Math.floor(roll(hashString(seed), 0x517e, body === 'moon' ? 1 : 2) * list.length)];
}

/** The settlements of a world as the history stands, the first one first. */
export function settlements(body: Body, seed: string, future: FutureInfo | undefined): Settlement[] {
  const people = peopleOn(body, future);
  const known = history(body, future);
  const first = firstSite(body, seed);
  const key = hashString(seed);
  const named = (s: Site): string => s.names[Math.floor(roll(key, 0x4a3e, hashString(s.id)) * s.names.length)];
  const home = (population: number, stage: Stage, name: string): Settlement => ({ id: `${body}:${first.id}`, body, name, site: first, population, stage, first: true });
  if (people < 1) {
    // Gone, or only ever visited.
    if (known?.since !== undefined) return [home(0, 'ruin', 'The empty station')];
    if (known?.landed !== undefined) return [home(0, 'landing', 'First landing')];
    return [];
  }
  // Which places are taken up, and in what order, differs from world to world.
  const spare = FIRST[body].filter((s) => body === 'mars' && s !== first).map((s, i) => ({ ...s, from: 15000 * 2.6 ** i }));
  const open = [...LATER[body], ...spare]
    .map((s) => ({ site: s, from: s.from * 2 ** (roll(key, 0x0bde, hashString(s.id)) * 2 - 1) }))
    .filter((s) => people >= s.from && (!s.site.fusion || (future?.space?.fusion ?? 0) > 0.05))
    .sort((a, b) => a.from - b.from);
  let others = 0;
  const shares = open.map((s, rank) => {
    // A new place starts small and grows into its share.
    const grown = clamp(Math.log(people / s.from) / Math.log(8), 0, 1);
    const weight = (0.8 / (rank + 1.3)) * (0.08 + 0.92 * grown);
    others += weight;
    return weight;
  });
  const total = 1 + others;
  let left = people;
  const out: Settlement[] = [];
  open.forEach((s, i) => {
    const population = Math.min(Math.round((people * shares[i]) / total), s.site.most ?? Infinity);
    if (population < 8) return;
    left -= population;
    out.push({ id: `${body}:${s.site.id}`, body, name: named(s.site), site: s.site, population, stage: stageOf(population), first: false });
  });
  return [home(left, stageOf(left), known?.name || named(first)), ...out];
}

// ---------------------------------------------------------------- ships and supplies

/** Years between the times Mars can be set out for, when it and Earth stand right. */
export const WINDOW_YEARS = 2.1354;
/** A year a real window opened: late 2026. */
const WINDOW_AT = 2026.88;
/** Seven months on the way. */
export const TRANSIT_YEARS = 0.59;
const OPEN_YEARS = 0.1;

export interface LaunchWindow {
  /** Ships are leaving, are on the way, or the next chance is being waited for. */
  state: 'open' | 'transit' | 'waiting';
  /** Whole months until the fleet lands, or until the window opens. */
  months: number;
}

export function launchWindow(year: number): LaunchWindow {
  const since = (((year - WINDOW_AT) % WINDOW_YEARS) + WINDOW_YEARS) % WINDOW_YEARS;
  if (since < OPEN_YEARS || since > WINDOW_YEARS - OPEN_YEARS) return { state: 'open', months: 0 };
  if (since < TRANSIT_YEARS) return { state: 'transit', months: Math.max(1, Math.round((TRANSIT_YEARS - since) * 12)) };
  return { state: 'waiting', months: Math.max(1, Math.round((WINDOW_YEARS - OPEN_YEARS - since) * 12)) };
}

/** Whether Earth can send anything at all. */
export function supplied(future: FutureInfo | undefined): boolean {
  const space = future?.space;
  return !space || (!space.closed && space.ports > 0);
}

/** Share of what people eat that is grown where they are. */
export function homeGrown(people: number, future: FutureInfo | undefined): number {
  if (people >= 1e5) return 1;
  return clamp(0.06 + 0.17 * Math.log10(Math.max(1, people / 40)) + (future?.space?.colonies ? 0.25 : 0), 0.05, 0.95);
}

/** Share of tools, medicine and spare parts made there. The finest still come from Earth for a very long time. */
export function homeMade(people: number): number {
  return clamp(0.18 * Math.log10(Math.max(1, people / 200)), 0, 0.97);
}

export function dependence(people: number, future: FutureInfo | undefined): string {
  const food = homeGrown(people, future);
  const made = homeMade(people);
  if (made > 0.8) return 'Feeds and equips itself. Ships bring people, ideas and luxuries.';
  const grown = food >= 1 ? 'Grows all its own food' : `Grows ${Math.round(food * 100)} meals in 100`;
  const parts = made < 0.05 ? 'nearly every part and medicine comes from Earth' : `makes ${Math.round(made * 100)} parts in 100`;
  return `${grown}; ${parts}.${food < 0.9 && !supplied(future) ? ' No ship can come: the stores are being counted.' : ''}`;
}

export function ships(body: Body, year: number, future: FutureInfo | undefined): string {
  if (future?.space?.closed) return 'Nothing can get through the wreckage round the Earth.';
  if (!supplied(future)) return 'No spaceport on Earth is working: nothing is on the way.';
  if (body === 'moon') return 'Three days from Earth; cargo comes down most weeks.';
  const window = launchWindow(year);
  if (window.state === 'open') return 'The planets stand right: ships are leaving Earth now, seven months out.';
  if (window.state === 'transit') return `A fleet from Earth is on the way, ${window.months} ${window.months === 1 ? 'month' : 'months'} out.`;
  return `The next ships can leave Earth in ${window.months} ${window.months === 1 ? 'month' : 'months'}.`;
}

export type Power = 'sunlight' | 'fission' | 'fusion';

export function powerOf(s: Settlement, future: FutureInfo | undefined): Power {
  if ((future?.space?.fusion ?? 0) > 0.25 && s.population > 500) return 'fusion';
  // Only near the Moon's poles is there sun nearly all the time. Anywhere else the night, or the dust, is too long.
  return s.body === 'moon' && s.site.kind === 'rim' ? 'sunlight' : 'fission';
}

/** What a settlement's people live with, in plain lines. */
export function constraints(s: Settlement, year: number, future: FutureInfo | undefined): { label: string; text: string }[] {
  if (s.stage === 'landing') return [{ label: 'Here', text: 'A lander, a flag and footprints. Nobody has stayed yet.' }];
  if (s.stage === 'ruin') return [{ label: 'Here', text: 'Dark windows and parked rovers. Everyone has gone.' }];
  const moon = s.body === 'moon';
  const power = powerOf(s, future);
  const light = {
    sunlight: 'Panels on masts catch a sun that circles the horizon and rarely sets.',
    fission: moon ? 'A night lasts two weeks: a reactor behind a bank of soil carries them through.' : 'Dust storms can hide the sun for months, so a reactor does the heavy work.',
    fusion: 'A fusion plant gives more power than they can use.',
  }[power];
  const water = s.site.ice
    ? moon
      ? 'Ice dug from crater floors where the sun has not shone for two billion years.'
      : 'Ice melted from under a metre or two of dust.'
    : moon
      ? 'Hauled from the poles, and every drop used again and again.'
      : 'Wrung from salty ground and thin air, and used again and again.';
  const shelter =
    s.site.kind === 'tube'
      ? 'Homes inside a lava tube: rock overhead against radiation, and the same cool temperature always.'
      : s.stage === 'city'
        ? 'Great domes over parks, with the sleeping floors buried underneath.'
        : 'Habitats heaped over with three metres of soil against radiation.';
  return [
    { label: 'Power', text: light },
    { label: 'Water', text: water },
    { label: 'Shelter', text: shelter },
    { label: 'Earth', text: dependence(s.population, future) },
    { label: 'Ships', text: ships(s.body, year, future) },
  ];
}
