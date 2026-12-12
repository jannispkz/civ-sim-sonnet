/**
 * The days a town keeps. Each people has its seasonal feasts and each faith its holy days, and they
 * fall on the same day every year: which days and in what manner follows from the world's seed and
 * from who they are, fitted to where they live, what they grow or herd and what their age can make.
 * A ruler newly crowned is celebrated too, where history has just crowned one.
 */
import { cellLat } from '../shared/grid.ts';
import { hashString, mix, roll } from '../shared/rng.ts';
import type { PlaceContext, Technique } from '../shared/world.ts';
import { yearDays } from './place.ts';
import type { Wearer } from './wear.ts';

export type FeastKind =
  | 'harvest'
  | 'sowing'
  | 'midwinter'
  | 'midsummer'
  | 'rains'
  | 'gathering'
  | 'herds'
  | 'ancestors'
  | 'deity'
  | 'founder'
  | 'teaching'
  | 'newyear'
  | 'crowning';

export type Deco = 'garlands' | 'bunting' | 'lanterns' | 'banners';
export type Music = 'drums' | 'pipes' | 'strings' | 'brass' | 'singing';
export type Night = 'bonfire' | 'dancing' | 'lanterns' | 'fireworks';

export interface Feast {
  kind: FeastKind;
  /** Whose it is: the whole people's, a faith's, or the crown's. */
  of: 'people' | 'faith' | 'crown';
  /** The same each year, for telling one from another. */
  key: number;
  /** Day of the year it falls on, 0 for the first of January. A crowning has none. */
  day: number;
  /** As it is spoken of, such as "the Millet Harvest". */
  name: string;
  /** Why they keep it, as a card says it. */
  why: string;
  /** The manner of it: the colours hung out, the music and how the night is spent. */
  hues: [number, number];
  /** The state whose own colour takes the place of the first of those, on a day of the crown. */
  state?: Wearer;
  deco: Deco;
  music: Music;
  night: Night;
}

/** Day numbers as the weather counts them, from 1970, of the date `offset` days after a year. */
export function dayNumber(year: number, offset: number): number {
  const whole = Math.floor(year);
  const d = new Date(0);
  d.setUTCFullYear(whole, 0, 1 + Math.floor((year - whole) * yearDays(whole)) + offset);
  return Math.floor(d.getTime() / 86400000);
}

/** The day of its year a day number is, from 0. */
export function dayOfYear(day: number): number {
  const d = new Date(day * 86400000);
  const first = new Date(0);
  first.setUTCFullYear(d.getUTCFullYear(), 0, 1);
  return Math.round((d.getTime() - first.getTime()) / 86400000);
}

type Place = Pick<PlaceContext, 'seed' | 'cell' | 'culture' | 'faith' | 'grows' | 'keeps' | 'techniques'>;

/** The manner of a people's or a faith's feasts, which is theirs wherever and whenever they are. */
function manner(key: number, hue: number, has: (t: Technique) => boolean): Pick<Feast, 'hues' | 'deco' | 'music' | 'night'> {
  const pick = <T>(list: readonly T[], salt: number): T => list[mix(key, salt) % list.length];
  const later = has('factories');
  const night = pick<Night>(['bonfire', 'dancing', 'lanterns'], 3);
  return {
    hues: [hue, (hue + 70 + Math.floor(roll(key, 4) * 220)) % 360],
    deco: pick<Deco>(later ? ['bunting', 'lanterns', 'banners', 'garlands'] : has('weaving') ? ['garlands', 'banners', 'lanterns'] : ['garlands'], 1),
    music: pick<Music>(later ? ['brass', 'strings', 'drums', 'singing'] : has('writing') ? ['drums', 'pipes', 'strings', 'singing'] : ['drums', 'pipes', 'singing'], 2),
    // Powder, once they have it, is let off over most of their great nights.
    night: has('gunpowder') && roll(key, 5) < 0.6 ? 'fireworks' : night,
  };
}

const title = (word: string) => word[0].toUpperCase() + word.slice(1);
const first = (name: string) => name.split(' ')[0];

/** The feasts of a people where they live now: one for their living and one for the turn of the year. */
function peoples(place: Place, has: (t: Technique) => boolean): Feast[] {
  const lat = cellLat(place.cell);
  const south = lat < 0;
  const key = mix(hashString(place.seed), place.culture.id, 601);
  const ways = manner(key, place.culture.hue, has);
  const folk = place.culture.name;
  /** A day of the northern year, moved half a year south of the line, and a few days either way by custom. */
  const season = (northern: number, salt: number) => (northern + (south ? 182 : 0) + Math.floor(roll(key, salt) * 15) - 7 + 365) % 365;
  const feast = (kind: FeastKind, day: number, name: string, why: string): Feast => ({ kind, of: 'people', key: mix(key, hashString(kind)), day, name, why, ...ways });
  const tropics = Math.abs(lat) < 23.5;
  const crop = place.grows[0];
  const beast = place.keeps.find((k) => k !== 'chicken');
  const found: Feast[] = [];
  if (crop) {
    found.push(feast('harvest', season(tropics ? 300 : 262, 11), `the ${title(crop)} Harvest`, `The ${folk} bring in the ${crop} and give thanks for it.`));
  } else if (beast) {
    const young = beast === 'sheep' ? 'Lambing' : beast === 'cattle' ? 'Calving' : beast === 'horse' || beast === 'donkey' ? 'Foaling' : 'Birthing';
    found.push(feast('herds', season(tropics ? 160 : 112, 12), `the Feast of the ${young}`, `The herds of the ${folk} have their young.`));
  } else {
    found.push(feast('gathering', season(225, 13), 'the Great Gathering', `The bands of the ${folk} come together, trade and find husbands and wives.`));
  }
  if (tropics) {
    found.push(feast('rains', season(155, 14), 'the Coming of the Rains', `The ${folk} welcome the first heavy rain of the year.`));
  } else if (Math.abs(lat) > 36 && roll(key, 15) < 0.65) {
    found.push(feast('midwinter', season(355, 16), 'Midwinter', `The ${folk} light fires against the longest night.`));
  } else if (crop && roll(key, 17) < 0.6) {
    found.push(feast('sowing', season(85, 18), 'the Sowing Feast', `The ${folk} bless the seed before it goes into the ground.`));
  } else {
    found.push(feast('midsummer', season(173, 19), 'Midsummer', `The ${folk} sit out through the shortest night.`));
  }
  return found;
}

/** The holy day of a faith, on the day it has kept since it began. */
function faiths(place: Place, has: (t: Technique) => boolean): Feast | null {
  const faith = place.faith;
  const key = mix(hashString(place.seed), faith?.id ?? 0, 602);
  if (!faith || faith.kind === 'secular') {
    if (!has('writing')) return null;
    return { kind: 'newyear', of: 'people', key: mix(key, 1), day: 0, name: 'New Year', why: 'The year turns.', ...manner(key, place.culture.hue, has) };
  }
  // Away from the turn of the year, and from one another.
  const day = 20 + Math.floor(roll(key, 603) * 320);
  const holy = (kind: FeastKind, name: string, why: string): Feast => ({ kind, of: 'faith', key, day, name, why, ...manner(key, faith.hue, has) });
  switch (faith.kind) {
    case 'ancestral':
      return { ...holy('ancestors', 'the Night of the Ancestors', `Followers of the ${faith.name.replace(/^the /i, '')} feed and remember their dead.`), night: 'lanterns', deco: 'lanterns' };
    case 'temple':
      return holy('deity', `the Procession of ${faith.deity || 'the God'}`, `${faith.deity || 'The god'} is carried out of the temple to see the town.`);
    case 'prophetic':
      return holy('founder', `${first(faith.founder) || 'the Founder'}’s Day`, `The faithful mark the day ${first(faith.founder) || 'their founder'} first spoke.`);
    default:
      return holy('teaching', `the Day of ${first(faith.founder) || 'Teaching'}`, `Pupils of ${first(faith.founder) || 'the school'} read and argue in the open.`);
  }
}

/** The recurring days of a town, a holy day first where two fall together. */
export function calendarOf(place: Place): Feast[] {
  const has = (t: Technique) => place.techniques.includes(t);
  const holy = faiths(place, has);
  const own = peoples(place, has);
  return holy ? [holy, ...own.filter((f) => f.day !== holy.day)] : own;
}

type Town = Place & Pick<PlaceContext, 'year' | 'population' | 'settlement' | 'strife' | 'uprising' | 'crowning' | 'polity'>;

/** Nobody keeps a feast while people are dying of hunger or sickness, or while the town is rising. */
const mourning = (place: Town) => place.strife.plague || place.strife.famine || Boolean(place.uprising) || !(place.population > 0) || Boolean(place.settlement?.ruined);

/** The celebration of a new ruler, on the day the town is first seen after the crowning. */
export function crowningOf(place: Town): Feast | null {
  const crowning = place.crowning;
  if (!crowning || mourning(place)) return null;
  const has = (t: Technique) => place.techniques.includes(t);
  const key = mix(hashString(place.seed), place.polity?.id ?? 0, Math.round(crowning.year * 4), 604);
  const ways = manner(key, place.polity?.hue ?? place.culture.hue, has);
  return {
    ...ways,
    kind: 'crowning',
    of: 'crown',
    ...(place.polity ? { state: { id: place.polity.id, name: place.polity.name, hue: place.polity.hue } } : null),
    key,
    day: -1,
    name: `the Crowning of ${first(crowning.ruler)}`,
    why: `${place.polity?.name ?? 'The land'} has a new ruler.`,
    deco: 'banners',
    music: has('factories') ? 'brass' : 'drums',
    night: has('gunpowder') ? 'fireworks' : 'bonfire',
  };
}

/** What is kept on the day `offset` days after the town's own date, if anything. */
export function feastOn(place: Town, offset: number): Feast | null {
  if (mourning(place)) return null;
  if (offset === 0) {
    const crowned = crowningOf(place);
    if (crowned) return crowned;
  }
  // An army at the gates leaves no room for a holiday.
  if (place.strife.war) return null;
  const today = dayOfYear(dayNumber(place.year, offset));
  return calendarOf(place).find((f) => f.day === today) ?? null;
}

/** The next day to be kept from `offset` days on, and how many days after the town's own date it is. */
export function nextFeast(place: Town, offset: number): { feast: Feast; offset: number } | null {
  if (mourning(place) || (place.strife.war && !place.crowning)) return null;
  for (let ahead = 0; ahead <= 366; ahead++) {
    const feast = feastOn(place, offset + ahead);
    if (feast) return { feast, offset: offset + ahead };
  }
  return null;
}
