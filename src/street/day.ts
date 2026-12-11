import { FATES, SICK_SHARE } from '../shared/acts.ts';
import { mix, roll } from '../shared/rng.ts';
import { feasting, rising } from './civic.ts';
import { Clan, household, seatAt } from './family.ts';
import { ageAt, type Families, type Life } from './lives.ts';
import { dryLine } from './layout.ts';
import { door, doorstep, occasions, type Rite } from './occasions.ts';
import { type Ground, type Point, type Weather, yearDays } from './place.ts';
import type { CultureInfo } from '../shared/world.ts';
import { occupation, type Work } from './work.ts';

/** Where the bed stands in the opened room. */
const BED = { x: -12, y: -14 };
export const clock = (minute: number) => String(Math.floor(minute / 60) % 24).padStart(2, '0') + ':' + String(Math.floor(minute % 60)).padStart(2, '0');
export type Action = 'sleep' | 'meal' | 'travel' | 'work' | 'social' | 'rest';
export interface Hour {
  start: number;
  title: string;
  why: string;
  thought: string;
  kind: Action;
  at: Point;
  ride?: 'rail' | 'car';
  /** Too ill, or too far into labour, to be anywhere but in bed. */
  abed?: boolean;
  /** The procession or ceremony this hour is part of. */
  rite?: Rite;
  /** The new grave this hour is spent beside. */
  grave?: Point;
}
export interface Walker {
  p: Life;
  work: Work;
  home: Point;
  job: Point;
  plan: Hour[];
  index: number;
  phase: number;
  x: number;
  y: number;
  u: number;
  v: number;
  depth: number;
  indoors: boolean;
  /** Facing the left of the screen: the way they last walked. */
  left?: boolean;
  ride?: 'rail' | 'car';
  /** The home they share with the rest of their household, and their family. */
  house: number;
  clan: Clan;
  /** Their place at the table while their household is the one on show. */
  seat?: number;
  /** What they have put on for the day, and whether age or sickness has them stooped over a stick. */
  dress?: 'mourning' | 'bride' | 'groom' | 'guest' | 'festive';
  frail?: boolean;
  /** Dead by the date on show, and so no longer in the streets. */
  gone?: boolean;
  /** The street route of the journey under way: points and the distance walked to reach each. */
  path?: { of: Hour; ground: Ground; points: number[] };
}

export function resident(p: Life, families: Families, ground: Ground, weather: Weather, culture: CultureInfo = ground.place.culture): Walker {
  const work = occupation(p, ground.place);
  const house = families.homeKey(p, ground.place.year);
  const home = door(ground, house);
  const yard = ground.site(work.site, mix(p.key, 99));
  const open = ['field', 'wild', 'square', 'water', 'dock', 'market', 'pen'].includes(work.site);
  const job = work.site === 'home' ? home : doorstep(ground, yard, p.key, open ? (work.site === 'dock' ? 1.5 : 2.6) : .95);
  const walker = { p, work, home, job, house, clan: new Clan(families, culture), plan: [], index: 0, phase: roll(p.key, 33) * 6.28, x: 0, y: 0, u: 0, v: 0, depth: 0, indoors: false, left: roll(p.key, 35) < 0.5 };
  planDay(walker, ground, weather);
  return walker;
}

const INFANT: Record<Action, string> = {
  sleep: 'Warm and still.',
  rest: 'A familiar voice is close by.',
  meal: 'That tastes good.',
  travel: 'Somebody is carrying me.',
  work: 'A familiar voice is close by.',
  social: 'All the faces I know are here.',
};
export function planDay(w: Walker, ground: Ground, weather: Weather) {
  const { p, work, clan } = w;
  const place = ground.place;
  const date = weather.when;
  const salt = mix(p.key, weather.day);
  // Marrying takes them to another door.
  const house = clan.families.homeKey(p, date);
  if (house !== w.house) {
    const moved = door(ground, house);
    if (w.job === w.home) w.job = moved;
    w.home = moved;
    w.house = house;
  }
  const { home, job } = w;
  // Those under one roof rise, eat and lie down together.
  const hearth = mix(house, weather.day);
  const mates = household(clan.families, p, clan.around(p, date), date);
  const dawn = Math.max(270, Math.min(500, weather.dawn));
  const industrial = ground.industrial || ground.modern;
  const shift = Math.round((roll(house, 54) - 0.44) * (industrial ? 200 : 106) + (roll(hearth, 2) - .5) * 22);
  const wake = Math.round((industrial ? 370 : dawn) + shift);
  let start = wake + 96;
  const lunch = Math.max(start + 100, 715 + shift);
  const finish = Math.max(lunch + 130, Math.round((industrial ? 985 : Math.min(weather.dusk - 110, 985)) + shift));
  const weekly = place.techniques.includes('writing');
  const restDay = weekly && weather.weekday === 0 && !['Nurse', 'Driver', 'Herder', 'Innkeeper', 'Care worker'].includes(work.title);
  const age = ageAt(p, place.year);
  const plague = boutOn(p, weather.day);
  const sick = !!plague || (illYear(p, place.year) && roll(p.key, weather.day, 6) < (place.strife.plague ? 0.78 : 0.28));
  const young = age < 5;
  const little = age < 13;
  const sheltered = sick || young;
  const playing = work.title === 'Child', pupil = work.title === 'Pupil';
  // Elders who stay in, and healers, have nowhere to go of a morning.
  const stays = work.site === 'home';
  const familyTime = restDay || (place.strife.war && roll(hearth, 32) < 0.23);
  const alone = !mates.length;
  const market = doorstep(ground, ground.site('market', salt), salt, 1.5);
  const prayer = place.faith && place.faith.kind !== 'secular' && (restDay || roll(salt, 31) < 0.18);
  const gathering = doorstep(ground, ground.site(prayer ? 'shrine' : 'square', salt), salt, 1.6);
  const drives = place.has.car > roll(p.key, 48) && place.transport.road;
  const travel = sheltered || familyTime
    ? (alone ? 'Stepping out' : 'Walking with family')
    : stays
    ? 'Seeing to the house'
    : playing
    ? 'Going out to play'
    : place.transport.rail && (p.key % 3 === 0 || work.title === 'Nurse')
    ? 'Taking the train'
    : drives
    ? (pupil ? 'Riding to school' : 'Riding to work')
    : place.transport.port && work.title === 'Porter'
    ? 'Walking to the quay'
    : pupil
    ? 'Walking to school'
    : 'Walking to work';
  // Whether the morning is spent indoors at home rather than on the way somewhere.
  const staying = sheltered || (stays && !familyTime);
  const weatherThought = weather.sky === 'Rain'
    ? 'The rain is working through my clothes.'
    : weather.sky === 'Snow'
    ? 'I can see the path by the footprints.'
    : 'There is time before the day gets busy.';
  const wetWork = weather.sky !== 'Clear' && weather.sky !== 'Cloudy' && ['wild', 'field', 'water'].includes(work.site) && roll(salt, 62) < .58;
  const destination = sheltered || wetWork ? home : familyTime ? gathering : job;
  const meal = place.grows[0] ?? (ground.water ? 'fish' : 'gathered roots');
  const add = (start: number, title: string, why: string, thought: string, kind: Action, at: Point, ride?: Hour['ride']) =>
    w.plan.push({ start, title, why, thought, kind, at, ride });
  w.plan = [];
  add(0, 'Sleeping', alone ? 'A night alone under their own roof.' : 'The household is resting through the night.', 'The house is quiet.', 'sleep', home);
  add(wake, 'Washing and waking', alone ? 'The day begins when they do.' : 'The household is stirring for the day.', alone ? 'Nobody else will fetch the water for me.' : 'I heard somebody else get up first.', 'rest', home);
  add(wake + 24, alone ? 'Eating breakfast' : 'Sharing breakfast', alone ? 'A bite to eat before the day.' : 'There is a little time to eat together.', 'Save a little for later.', 'meal', home);
  const stops = ground.stops;
  const commute = travel === 'Taking the train' && stops.length > 1;
  if (commute) {
    const stop = (p: Point) => {
      const at = ground.railAt(p);
      return stops.reduce((best, s) => Math.abs(s - at) < Math.abs(best - at) ? s : best);
    };
    let from = stop(home);
    const to = stop(job);
    if (from === to) from = stops[stops.indexOf(to) ? stops.indexOf(to) - 1 : 1];
    const sign = Math.sign(to - from), phase = sign * (from + 16) * 1.5;
    const depart = Math.ceil((wake + 57 - phase) / 24) * 24 + phase;
    const arrive = depart + Math.abs(to - from) * 1.5;
    add(wake + 45, 'Walking to the station', 'There is a train before ' + (pupil ? 'lessons begin.' : 'the shift begins.'), weatherThought, 'travel', ground.rail(from));
    add(
      depart,
      'Taking the train',
      'The railway connects the neighbourhood with the ' + (pupil ? 'school.' : 'workplace.'),
      'I should get my things together before my stop.',
      'travel',
      ground.rail(to),
      'rail',
    );
    add(arrive, 'Walking from the station', 'The rest of the journey is on foot.', weatherThought, 'travel', destination);
    start = Math.max(start, arrive + 14);
  } else {
    // A town with one station or none has no train to take.
    const way = travel === 'Taking the train' ? (pupil ? 'Walking to school' : 'Walking to work') : travel;
    add(
      wake + 48,
      sheltered ? 'Resting at home' : way,
      sheltered ? 'The household is providing care.' : staying ? 'The day’s work is here at home.' : 'The morning journey begins after breakfast.',
      sheltered ? 'I would rather stay close to home today.' : staying ? 'There is time before the day gets busy.' : weatherThought,
      staying ? 'rest' : 'travel',
      destination,
      way.startsWith('Riding') ? 'car' : undefined,
    );
  }
  const activity = plague
    ? 'Lying ill at home'
    : sick
    ? 'Recovering at home'
    : familyTime
    ? (alone ? 'Taking the day off' : 'Visiting with family')
    : wetWork
    ? 'Mending equipment under cover'
    : work.title === 'Farmer'
    ? ({ Winter: 'Checking the stored', Spring: 'Sowing', Summer: 'Weeding', Autumn: 'Gathering' }[weather.season] ?? 'Tending') + ' ' + meal
    : work.title === 'Herder'
    ? 'Watering the ' + (place.keeps[0] ?? 'herd')
    : work.activity;
  const reason = plague
    ? 'They have caught ' + plague.name + '.'
    : sick
    ? 'Illness has interrupted the usual routine.'
    : familyTime
    ? (alone ? 'A day with no work in it.' : 'The household has set aside the day together.')
    : wetWork
    ? 'The weather has interrupted work outdoors.'
    : work.why;
  const thought = plague
    ? (little ? 'I want somebody to sit with me.' : 'Do not let the little ones near me.')
    : sick
    ? 'A drink of water would help.'
    : familyTime
    ? (alone ? 'A slow morning suits me.' : little ? 'I like it when everyone is home.' : 'It has been a while since we sat together.')
    : wetWork
    ? 'At least it is dry in here.'
    : work.thought;
  add(start, activity, reason, thought, familyTime ? 'social' : sick ? 'rest' : 'work', destination);
  // Nobody slips out of a lesson.
  if (!sheltered && !familyTime && !wetWork && !pupil && start + 95 < lunch && roll(salt, 34) < .70) {
    const round = start + 22 + Math.floor(roll(salt, 35) * (lunch - start - 85));
    const visit = work.title === 'Potter'
      ? ground.site('water', p.key)
      : work.title === 'Porter'
      ? ground.site('market', p.key)
      : ground.site(age < 16 ? 'square' : 'market', p.key);
    const stop = doorstep(ground, visit, salt, 1.3);
    add(
      round,
      work.title === 'Potter' ? 'Fetching water for the clay' : work.title === 'Porter' ? 'Carrying cargo to the store' : 'Running a morning errand',
      playing ? 'Someone at home asked for a hand.' : 'A short trip supplies the next part of the day’s work.',
      weatherThought,
      'travel',
      stop,
    );
    add(
      round + 22,
      playing ? 'Going back to play' : stays ? 'Heading back home' : 'Returning to work',
      playing ? 'The others are waiting.' : stays ? 'There is more to do at home.' : 'The morning work can continue.',
      work.thought,
      'travel',
      destination,
    );
    add(round + 44, activity, reason, thought, 'work', destination);
  }
  add(
    lunch,
    'Eating the midday meal',
    place.strife.famine ? 'The household is sharing a smaller ration.' : 'A break for food and water.',
    place.strife.famine ? (little ? 'I am still hungry.' : 'There must be enough left for tonight.') : 'It feels good to sit down.',
    'meal',
    destination,
  );
  add(lunch + 42, activity, reason, thought, familyTime ? 'social' : sick ? 'rest' : 'work', destination);
  const errand = sheltered ? home : place.strife.war || place.strife.famine ? market : prayer ? gathering : age < 16 ? gathering : market;
  add(
    finish,
    sheltered ? 'Resting' : 'On the way',
    sheltered ? reason : playing || pupil ? 'The afternoon is winding down.' : 'The work of the day is winding down.',
    weatherThought,
    sheltered ? 'rest' : 'travel',
    errand,
  );
  add(
    finish + 38,
    sheltered
      ? 'Taking a quiet moment'
      : place.strife.famine
      ? 'Collecting a food ration'
      : place.strife.war
      ? 'Checking on neighbours'
      : prayer
      ? 'Joining the observance'
      : age < 16
      ? 'Playing with friends'
      : ground.market
      ? 'At the market'
      : 'Sharing the gathering',
    prayer ? 'The community gathers for ' + place.faith!.name + '.' : 'Neighbours meet before returning home.',
    'I know that voice in the crowd.',
    'social',
    errand,
  );
  add(
    finish + 82,
    sheltered ? 'Waiting for supper' : 'Returning home',
    alone ? 'Supper waits to be made.' : 'The household will eat together this evening.',
    alone ? 'It will be good to shut the door.' : 'I wonder who got home first.',
    sheltered ? 'rest' : 'travel',
    home,
  );
  add(
    finish + 126,
    alone ? 'Eating supper' : 'Sharing supper',
    alone ? 'A meal of ' + meal + ', eaten alone.' : 'Tonight the household shares a meal of ' + meal + '.',
    alone ? 'It is quiet with only me to eat it.' : 'This tastes better after a long day.',
    'meal',
    home,
  );
  add(
    finish + 180,
    alone ? 'Sitting up a while' : age < 16 ? 'Listening to a story' : 'Talking with family',
    alone ? 'The evening is their own.' : 'The evening belongs to the household.',
    alone ? 'I could call on a neighbour tomorrow.' : age < 16 ? 'I want to hear how it ends.' : 'I remember hearing that story as a child.',
    alone ? 'rest' : 'social',
    home,
  );
  add(Math.min(1415, finish + (industrial ? 300 : 250)), 'Sleeping', 'Rest restores energy for tomorrow.', 'The house is quiet.', 'sleep', home);
  rising(w, ground, date, sheltered);
  // What befalls their own family comes before what befalls the town, and before any holiday.
  const usual = w.plan;
  occasions(w, ground, date);
  if (w.plan === usual) feasting(w, ground, Math.round((date - place.year) * yearDays(place.year)), sheltered);
  // The smallest have no thoughts of chores, trains or old stories.
  if (young) for (const h of w.plan) h.thought = sick && h.kind !== 'sleep' ? 'I want to be held.' : INFANT[h.kind];
  w.index = 0;
}
/** The plague someone lies ill of on a day, counted from 1970 as the weather counts it. */
export function boutOn(p: Life, day: number) {
  const date = 1970 + (day + 0.5) / 365.2425;
  return p.bouts?.find((b) => date >= b.from && date < b.until);
}
export function illYear(p: Life, year: number) {
  const day = Math.floor(year);
  // The blessing and the curse in force that year (a later one of a side lifts the earlier); of those, the later one about health decides.
  const begun = p.fates?.filter((m) => day > m.year) ?? [];
  const bless = begun.findLast((m) => FATES[m.fate].side === 'bless');
  const curse = begun.findLast((m) => FATES[m.fate].side === 'curse');
  const health = begun.findLast((m) => (m === bless && m.fate === 'good-health') || (m === curse && m.fate === 'sickness'));
  if (health?.fate === 'good-health') return false;
  return roll(p.key, day, 91) < (health ? SICK_SHARE : 0.11);
}

/** The way along the streets, as flat triples of u, v and distance so far. */
export function streetPath(from: Point, to: Point, ground: Ground, drift: number) {
  const paths = ground.paths;
  const points = [from.u, from.v, 0];
  const push = (u: number, v: number) => {
    const n = points.length;
    points.push(u, v, points[n - 1] + Math.hypot(u - points[n - 3], v - points[n - 2]));
  };
  // Each keeps to their own line across the width of the street.
  const side = Math.sin(drift * 3) * 0.28, along = Math.cos(drift * 5) * 0.28;
  const straight = dryLine((u, v) => ground.depth(u, v), from, to);
  const route = !straight || Math.hypot(to.u - from.u, to.v - from.v) > 2 ? paths.route(from, to) : [];
  // With no dry way at all they are simply there: nobody walks on water.
  if (!straight && !route.length) return [to.u, to.v, 0, to.u, to.v, 0];
  for (const id of route) {
    // On a bridge they keep to the middle of the deck.
    const room = paths.over(id) ? 0.4 : 1;
    push(paths.nodes[id].u + side * room, paths.nodes[id].v + along * room);
  }
  push(to.u, to.v);
  return points;
}

/** Where one is, a share of the way along such a way. */
export function along(points: readonly number[], share: number): Point {
  const s = share * points[points.length - 1];
  let n = 3;
  while (n < points.length - 3 && points[n + 2] < s) n += 3;
  const span = points[n + 2] - points[n - 1];
  const f = span > 0 ? Math.max(0, Math.min(1, (s - points[n - 1]) / span)) : 1;
  return { u: points[n - 3] + (points[n] - points[n - 3]) * f, v: points[n - 2] + (points[n + 1] - points[n - 2]) * f };
}

const processions = new WeakMap<Rite, number[]>();
/** The one way a procession takes, from the house to where it is bound. */
export function processionOf(ground: Ground, rite: Rite) {
  let found = processions.get(rite);
  if (!found) processions.set(rite, found = streetPath(rite.from, rite.at, ground, 0));
  return found;
}
/** Turns a walker the way across the screen that leads from one point to the next, if either way does. */
function face(w: Walker, from: Point, to: Point) {
  const across = to.u - from.u - (to.v - from.v);
  // Straight towards the viewer or away, they stay as they were.
  if (Math.abs(across) > 0.005) w.left = across < 0;
}

/**
 * Where one walks in a procession: behind the bier, or behind the couple, a little to one side. They
 * fall into line as they leave the house and break ranks as they arrive.
 */
function inProcession(w: Walker, ground: Ground, hour: Hour, from: Point, share: number): Point {
  const points = processionOf(ground, hour.rite!), long = points[points.length - 1] || 1;
  // A new ruler rides at the head of their own procession.
  const crowned = hour.rite!.kind === 'festival' && hour.rite!.of.includes(w.p.notable?.name ?? '');
  const leads = crowned || w.dress === 'bride' || w.dress === 'groom';
  // A festival's procession is the whole town's, and long.
  const back = leads ? 0 : hour.rite!.kind === 'festival' ? 1 + roll(w.p.key, 331) * 5 : 0.5 + roll(w.p.key, 331) * 2.2;
  const side = leads ? (crowned ? 0 : w.dress === 'bride' ? 0.18 : -0.18) : (roll(w.p.key, 332) - 0.5) * 0.5;
  const line = along(points, Math.max(0, share * long - back * Math.min(1, (1 - share) * 5)) / long);
  const joining = Math.max(0, 1 - share / 0.08), leaving = Math.max(0, (share - 0.9) / 0.1);
  const mix = (a: number, b: number, c: number) => a + (b - a) * joining + (c - a) * leaving;
  return { u: mix(line.u + side, from.u, hour.at.u), v: mix(line.v - side, from.v, hour.at.v) };
}

// Each doorway connects to a street. Trips follow those streets in order, even at fast speed.
export function position(w: Walker, minute: number, ground: Ground) {
  const plan = w.plan;
  let i = w.index;
  if (plan[i].start > minute) i = 0;
  while (i + 1 < plan.length && plan[i + 1].start <= minute) i++;
  w.index = i;
  const current = plan[i];
  const to = current.at;
  let u = to.u, v = to.v;
  w.ride = current.ride;
  w.indoors = current.kind !== 'travel' && (current.at === w.home || (current.at === w.job &&
    ['home', 'office', 'school', 'hospital', 'mill', 'hall', 'workshop', 'mine'].includes(w.work.site)));
  if (w.indoors) {
    u -= .45;
    v -= .45;
  }
  if (current.ride === 'rail' && i > 0) {
    const from = ground.railAt(plan[i - 1].at);
    const at = (f: number) => ground.rail(from + (ground.railAt(to) - from) * f);
    const f = (minute - current.start) / ((plan[i + 1]?.start ?? 1440) - current.start);
    ({ u, v } = at(f));
    face(w, at(f - 0.02), at(f + 0.02));
  } else if (current.kind === 'travel' && i > 0) {
    if (w.path?.of !== current || w.path.ground !== ground) w.path = { of: current, ground, points: streetPath(plan[i - 1].at, to, ground, w.phase) };
    const path = w.path.points;
    const at = (share: number) => current.rite ? inProcession(w, ground, current, plan[i - 1].at, share) : along(path, share);
    const share = (minute - current.start) / ((plan[i + 1]?.start ?? 1440) - current.start);
    ({ u, v } = at(share));
    // A third of a street width either side of here, so that a jink at a corner does not turn them about.
    const step = Math.min(0.05, 0.3 / (path[path.length - 1] || 1));
    const here = Math.max(step, Math.min(1 - step, share));
    face(w, at(here - step), at(here + step));
  } else if (current.kind !== 'sleep') {
    const phase = minute * 0.07 + w.phase;
    const spread = current.kind === 'work' ? 0.31 : 0.13;
    u += Math.sin(phase) * spread;
    v += Math.cos(phase * 0.73) * spread;
  }
  // The household on show has its places round the table in the opened room.
  const room = w.seat !== undefined && w.indoors && current.at === w.home ? ground.houseAt(w.home) : null;
  if (room) ({ u, v } = room);
  const pos = ground.project(u, v);
  if (current.kind === 'sleep' || current.abed) w.left = false;
  if (room) {
    const seat = current.abed ? BED : seatAt(w.seat!);
    // Those round a table face one another across it.
    if (!current.abed && current.kind !== 'sleep') w.left = seat.x > seatAt(0).x;
    pos.x += seat.x;
    pos.y += seat.y;
  }
  w.u = u;
  w.v = v;
  w.x = pos.x;
  w.y = pos.y;
  w.depth = u + v;
}
export function needs(w: Walker, minute: number) {
  const current = w.plan[w.index];
  const last = w.plan.slice(0, w.index + 1).findLast((h) => h.kind === 'meal');
  const meal = last ? Math.min(minute, last.start + 24) : -215;
  const wake = w.plan[1].start;
  return {
    Food: Math.max(10, Math.round(99 - (minute - meal) * 0.17)),
    Energy: current.abed
      ? 12
      : w.frail
      ? Math.max(12, Math.round(52 - (minute - wake) / 20))
      : current.kind === 'sleep'
      ? Math.min(99, 40 + Math.round((minute - w.plan.at(-1)!.start + 1440) % 1440 * .14))
      : Math.max(12, Math.round(97 - (minute - wake) / 14)),
    Company: current.kind === 'social' || current.kind === 'meal' ? 96 : 56 + w.p.key % 28,
  };
}
