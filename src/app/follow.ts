/**
 * Ties the one the viewer follows to the world on screen: what the strip shows, where its clicks
 * lead, whom a new world offers, and the years before the following began.
 */
import { BEASTS, BIOME_NAMES, CROPS, Flag } from '../shared/earth.ts';
import { cellLat, distanceKm } from '../shared/grid.ts';
import type { ChronicleEvent, EventKind, WorldSnapshot } from '../shared/world.ts';
import { standingOf, type Standing, type Who } from './following.ts';
import { count, list } from './format.ts';
import { Rooting } from './rooting.ts';
import type { Session } from './session.ts';
import { linkAt, type Link, type RootingData, type Tiding, type TidingKind } from './tale.ts';
import { speak } from './tidings.ts';

/** A short name for a place: its town, the nearest one, or the real river or region. */
export function shortName(session: Session, cell: number): string {
  if (cell < 0) return '';
  const here = session.live.cities.find((c) => c.cell === cell && !c.ruined);
  if (here) return here.name;
  let near: { name: string; km: number } | null = null;
  for (const city of session.live.cities) {
    if (city.ruined || Math.abs(cellLat(city.cell) - cellLat(cell)) > 1.4) continue;
    const km = distanceKm(city.cell, cell);
    if (km < 150 && (!near || km < near.km)) near = { name: city.name, km };
  }
  return near?.name ?? country(session, cell);
}

/** "the Nile", "Patagonia": the real river, island or region, in the way of a sentence. */
function country(session: Session, cell: number): string {
  const { features, riverName, region } = session.shell.earth;
  const river = features[riverName[cell]];
  if (river?.name && !river.name.includes('.')) return `the ${river.name.replace(/ \(.*\)$/, '')}`;
  return landName(features[region[cell]]);
}

function landName(feature: { name: string; kind: string } | undefined): string {
  if (!feature?.name || feature.name.includes('.')) return '';
  const name = feature.name.replace(/^horn/, 'Horn');
  const bare = feature.kind === 'island' ? !/(Islands|Archipelago|Chain)$/.test(name) : !name.includes(' ') && !name.endsWith('s');
  return bare || name.startsWith('the ') ? name : `the ${name}`;
}

export const rootingFor = (session: Session, saved: RootingData | undefined, changed: () => void, altered: () => void): Rooting =>
  new Rooting(
    {
      land: session.keyframes.land,
      events: () => session.history.events,
      nameOf: (cell) => shortName(session, cell),
      place: (cell) => session.history.place(cell),
      obituary: (id) => session.history.obituary?.(id) ?? Promise.resolve(null),
      changed,
      altered,
    },
    session.live,
    saved,
  );

/** Begins to follow a people, a state or a town, as the world stands now. */
export function follow(session: Session, who: Who): void {
  const known = session.rooting.tale;
  if (session.choices) session.endChoices();
  if (!session.rooting.follow(who)) return;
  session.ui.emit();
  if (session.rooting.tale !== known) void recall(session);
}

/** Fills in how they fared before they were followed, from the pictures kept of the past. */
async function recall(session: Session): Promise<void> {
  const { rooting, keyframes } = session;
  const { tale, who } = rooting;
  if (!tale || !who) return;
  const past: (Standing | null)[] = [];
  for (const frame of keyframes.frames.slice()) {
    if (frame.year < who.from - 1) continue;
    // The lists of a picture count states, towns and peoples. Those kept by older versions lack the peoples, and need the whole map.
    const lists = await keyframes.summary(frame);
    const world = who.kind !== 'culture' || lists.folk ? { ...lists, cells: session.live.cells, routes: [] } : await keyframes.decode(frame);
    if (rooting.tale !== tale) return;
    const then = standingOf(who, world, keyframes.land);
    // Where few people lived, such a map makes far too many of them: better nothing than that.
    const counted = who.kind !== 'culture' || lists.folk || (then?.table.reduce((sum, r) => sum + r.people, 0) ?? 0) < 1.15 * lists.stats.population;
    if (counted) past.push(then);
    await new Promise((done) => setTimeout(done, 0));
  }
  if (rooting.tale === tale) rooting.addPast(past, session.history.events);
}

/** The followed as they are, or as they were in the year on show. */
export interface OnShow {
  link: Link;
  standing: Standing | null;
  /** The year on show is before there was anyone to follow. */
  before: boolean;
}

const past = new WeakMap<WorldSnapshot, { who: string; standing: Standing | null }>();

export function onShow(session: Session): OnShow | null {
  const { tale, who } = session.rooting;
  if (!tale || !who) return null;
  if (!session.replay) return { link: who, standing: session.rooting.standing, before: false };
  const link = linkAt(tale, session.replay.year);
  const key = `${link.kind}:${link.id}`;
  let kept = past.get(session.shown);
  if (!kept || kept.who !== key) past.set(session.shown, (kept = { who: key, standing: standingOf(link, session.shown, session.keyframes.land) }));
  return { link, standing: kept.standing, before: session.replay.year < link.from - 1 };
}

/** Flies to the followed. */
export function goToFollowed(session: Session): void {
  const at = onShow(session);
  if (!at?.standing) return;
  const { link } = at;
  if (link.kind === 'town') {
    const city = session.city(link.id);
    if (city) session.selectCity(city);
  } else session.showOnMap(link.kind, link.id);
}

const KINDS: Record<TidingKind, EventKind> = { war: 'war', turn: 'war', peace: 'peace', town: 'war', ruler: 'person', rule: 'state', state: 'state', fall: 'collapse', kin: 'milestone', people: 'milestone', rank: 'milestone', art: 'invention', plague: 'plague', famine: 'famine', faith: 'faith', peril: 'revolution', tie: 'treaty', other: 'milestone' };

/** Opens the story of something that happened to them: the chronicle's own, if it has one. */
export function openTiding(session: Session, tiding: Tiding): void {
  const told = tiding.event === undefined ? undefined : session.history.events.find((e) => e.id === tiding.event);
  session.sheet = null;
  session.visit(told ?? entryOf(tiding));
}

/** A tiding as an entry of the chronicle. Its id is below nought, as the chronicle has none for it. */
export const entryOf = (tiding: Tiding): ChronicleEvent => ({ id: -1 - Math.round(Math.abs(tiding.year) * 8) * 8 - tiding.weight, year: tiding.year, kind: KINDS[tiding.kind], text: speak(tiding.text), cell: tiding.cell, importance: tiding.weight >= 4 ? 2 : 1 });

/**
 * How much an event concerns whoever the viewer follows: 2 if it is about them by name, 1 if it
 * happened where they live, 0 if it is about strangers or nobody is followed.
 */
export const concernOf = (session: Session, event: Pick<ChronicleEvent, 'text' | 'cell'>): 0 | 1 | 2 => session.rooting.concern(event);

// ---------------------------------------------------------------- the choice a new world begins with

export interface Choice extends Who {
  name: string;
  hue: number;
  /** Where and how they live. */
  line: string;
}

/** How people live off each kind of country, before anyone farms. */
const LIVING: Record<string, string> = {
  ice: 'at the edge of the ice, following seals and reindeer',
  tundra: 'hunters of reindeer on the open tundra',
  'northern forest': 'hunters and trappers in the dark northern forest',
  forest: 'hunters of deer in the deep woods',
  grassland: 'following the herds over the grass',
  'dry-summer scrub': 'gathering nuts and wild grain under dry hills',
  steppe: 'following the herds over the open steppe',
  desert: 'moving from well to well through the desert',
  savanna: 'hunting on the wide savanna',
  rainforest: 'fishing and gathering under the rainforest',
  'high mountains': 'high in the mountains, where few others can live',
};

const BEASTS_TOLD: Record<string, string> = { sheep: 'wild sheep', cattle: 'wild cattle', pig: 'wild boar', horse: 'wild horses', camel: 'wild camels', llama: 'wild llamas', chicken: 'jungle fowl', donkey: 'wild asses' };

/** A few peoples far from each other, the same ones for the same world. */
export function choicesOf(session: Session, most = 4): Choice[] {
  const { live, shell, keyframes } = session;
  const { earth } = shell;
  const { cells } = live;
  const size = new Map<number, { people: number; heart: number; top: number; coast: number }>();
  for (let i = 0; i < keyframes.land.length; i++) {
    const c = keyframes.land[i];
    const id = cells.culture[c];
    if (id === 0) continue;
    const s = size.get(id) ?? { people: 0, heart: c, top: -1, coast: 0 };
    s.people += cells.population[c];
    if (earth.flags[c] & Flag.Coast) s.coast += cells.population[c];
    if (cells.population[c] > s.top) {
      s.top = cells.population[c];
      s.heart = c;
    }
    size.set(id, s);
  }
  const wild = (c: number): string[] => CROPS.filter((_, i) => (earth.crops[c] >> i) & 1);
  // Seeds shuffle them: the same seed always offers the same.
  let dice = [...session.seed].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const ranked = live.cultures
    .filter((c) => size.has(c.id))
    .map((culture) => {
      dice = (Math.imul(dice, 1664525) + 1013904223) >>> 0;
      const s = size.get(culture.id)!;
      // Larger peoples, and those with something to plant, have more of a future.
      return { culture, s, worth: Math.log10(s.people + 1) + (wild(s.heart).length ? 0.5 : 0) + dice / 2 ** 32 };
    })
    .sort((a, b) => b.worth - a.worth);
  const picked: typeof ranked = [];
  const ways = new Set<string>();
  for (const apart of [5000, 3000, 0])
    for (const one of ranked) {
      if (picked.length >= most) break;
      const way = BIOME_NAMES[earth.biome[one.s.heart]];
      if (picked.includes(one) || (apart > 0 && ways.has(way)) || picked.some((p) => distanceKm(p.s.heart, one.s.heart) < apart)) continue;
      ways.add(way);
      picked.push(one);
    }
  return picked.map(({ culture, s }) => {
    const c = s.heart;
    const where = country(session, c);
    const river = earth.features[earth.riverName[c]]?.name;
    const crops = wild(c);
    const beast = BEASTS.find((_, i) => (earth.beasts[c] >> i) & 1);
    const living = s.coast > 0.6 * s.people ? 'living off the sea and its shores' : (LIVING[BIOME_NAMES[earth.biome[c]]] ?? 'following the seasons');
    const region = landName(earth.features[earth.region[c]]);
    const at = where ? `${river && !river.includes('.') ? 'on' : 'in'} ${where}${river && region && region !== where ? ` in ${region}` : ''}` : '';
    const grows = crops.length ? ` Wild ${list(crops.slice(0, 2))} ${crops.length === 1 ? 'grows' : 'grow'} there.` : beast ? ` There are ${BEASTS_TOLD[beast]} there.` : '';
    return { kind: 'culture', id: culture.id, name: culture.name, hue: culture.hue, line: `${count(s.people)} people ${at ? `${at}, ` : ''}${living}.${grows}` };
  });
}

/** Someone nobody was shown, for those who like to be surprised. */
export function surprise(session: Session): Who | null {
  const shown = new Set(session.choices?.map((c) => c.id));
  const [any] = session.live.cultures;
  const others = ((any && standingOf({ kind: 'culture', id: any.id }, session.live, session.keyframes.land)?.table) ?? []).slice(0, 60).filter((r) => !shown.has(r.id));
  const one = others[Math.floor(Math.random() * others.length)];
  return one ? { kind: 'culture', id: one.id } : null;
}
