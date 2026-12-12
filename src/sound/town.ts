/**
 * What one town sounds like, and where in it each sound comes from. Only what is really there is
 * heard: the people who are out and what they are doing, the buildings that stand, the animals kept,
 * what its age can make, and what is happening to it.
 */
import type { Walker } from '../street/day.ts';
import { tender } from '../street/goods.ts';
import { boats, herds, rigs } from '../street/moving.ts';
import type { Building, Ground, Point } from '../street/place.ts';
import type { Stage } from '../street/stage.ts';
import type { Technique } from '../shared/world.ts';
import type { SoundName } from './bank.ts';
import { clamp01, smooth } from './dsp.ts';
import { ordealSources } from './ordeal.ts';
import { feastSources } from './feast.ts';
import { revoltSources } from './revolt.ts';
import { fighting, storyTime, warSources } from './war.ts';

/** Art pixels from the town's anchor, and how much of the sound is there. */
export type Place = readonly [x: number, y: number, weight: number];

export interface Source {
  sound: SoundName;
  at: Place[];
  level: number;
  /** Mean seconds between plays; a source without it goes on without a break. */
  every?: number;
  /** How much further than ordinary things it carries. */
  carry?: number;
}

export interface Clock {
  minute: number;
  /** Time stands still. */
  paused: boolean;
  /** Years are racing by. */
  lapse: boolean;
  /** Seconds on the clock the town's war is drawn by. */
  warTime?: number;
}

/** What stands in a town that can be heard, found once for each time it is built. */
interface Standing {
  props: Map<Building, Place[]>;
  charred: Place[];
  centre: Place;
  water: Place[];
  workshops: Place[];
  streets: Place[];
}

const standing = new WeakMap<Ground, Standing>();

const HEARD: ReadonlySet<Building> = new Set(['market', 'kiln', 'factory', 'pen', 'well', 'fountain', 'fire', 'temple', 'shrine', 'dock', 'boat', 'ship', 'steamer', 'container', 'station', 'school', 'mine', 'pad', 'maglev', 'ruin']);

function survey(ground: Ground): Standing {
  let found = standing.get(ground);
  if (found) return found;
  const spot = (p: Point): Place => {
    const at = ground.project(p.u, p.v);
    return [at.x, at.y, 1];
  };
  const props = new Map<Building, Place[]>();
  const charred: Place[] = [];
  for (const prop of ground.props) {
    if (prop.drowned || !HEARD.has(prop.kind)) continue;
    const list = props.get(prop.kind);
    if (list) list.push(spot(prop));
    else props.set(prop.kind, [spot(prop)]);
    if (prop.charred) charred.push(spot(prop));
  }
  const some = (points: readonly Point[] | undefined, most: number) => {
    const list = points ?? [];
    const every = Math.max(1, Math.floor(list.length / most));
    return list.filter((_, i) => i % every === 0).slice(0, most).map(spot);
  };
  found = {
    props,
    charred,
    centre: spot({ u: 0, v: 0 }),
    water: some(ground.sites.get('water') ?? ground.sites.get('dock'), 6),
    workshops: some(ground.sites.get('workshop'), 4),
    streets: some([...(ground.sites.get('market') ?? []), ...(ground.sites.get('square') ?? []), ...(ground.sites.get('home') ?? [])], 16),
  };
  standing.set(ground, found);
  return found;
}

/** Evenly chosen from a long list. */
const few = (list: Place[] | undefined, most: number): Place[] => {
  if (!list) return [];
  if (list.length <= most) return list;
  return Array.from({ length: most }, (_, i) => list[Math.floor((i * list.length) / most)]);
};

/** What a person at work can be heard doing, from outside. */
const AT_WORK: Partial<Record<string, SoundName[]>> = {
  Builder: ['hammer', 'saw'],
  Weaver: ['loom'],
  Miner: ['pick'],
  Farmer: ['hoe'],
  Forager: ['rustle'],
  Fisher: ['splash'],
  Porter: ['thud'],
  Merchant: ['coins'],
  Potter: ['squish'],
  Soldier: ['clink'],
  Pupil: ['childTalk'],
  Child: ['childTalk', 'laugh'],
};

interface Bustle {
  /** People out of doors, near enough. */
  out: number;
  /** Where they are gathered: a few knots of people. */
  knots: { x: number; y: number; n: number; children: number }[];
  working: Map<SoundName, Place[]>;
}

/** Looks over the people of a town. A great city is sampled, not counted. */
function bustle(walkers: readonly Walker[], money: SoundName): Bustle {
  const stride = Math.max(1, Math.floor(walkers.length / 500));
  const cells = new Map<number, { x: number; y: number; n: number; children: number }>();
  const working = new Map<SoundName, Place[]>();
  let out = 0;
  for (let i = 0; i < walkers.length; i += stride) {
    const w = walkers[i];
    const hour = w.plan[w.index];
    if (!hour || hour.kind === 'sleep') continue;
    if (hour.kind === 'work') {
      for (const at of AT_WORK[w.work.title] ?? []) {
        const sound = at === 'coins' ? money : at;
        const list = working.get(sound);
        if (!list) working.set(sound, [[w.x, w.y, stride]]);
        else if (list.length < 12) list.push([w.x, w.y, stride]);
      }
    }
    if (w.indoors || w.ride) continue;
    out += stride;
    const key = Math.floor(w.x / 220) * 4099 + Math.floor(w.y / 160);
    const cell = cells.get(key) ?? { x: 0, y: 0, n: 0, children: 0 };
    cell.x += w.x * stride;
    cell.y += w.y * stride;
    cell.n += stride;
    if (w.work.title === 'Child' || w.work.title === 'Pupil') cell.children += stride;
    cells.set(key, cell);
  }
  const knots = [...cells.values()].sort((a, b) => b.n - a.n).slice(0, 7).map((c) => ({ x: c.x / c.n, y: c.y / c.n, n: c.n, children: c.children }));
  return { out, knots, working };
}

export function townSources(stage: Stage, clock: Clock): Source[] {
  const ground = stage.ground;
  const place = stage.place;
  const weather = stage.weather;
  if (ground.radius <= 0 || (!place.population && !ground.ruined)) return [];
  const here = survey(ground);
  const has = (t: Technique) => place.techniques.includes(t);
  const m = clock.minute;
  const day = clock.lapse ? 1 : smooth(weather.dawn - 40, weather.dawn + 40, m) * (1 - smooth(weather.dusk - 20, weather.dusk + 80, m));
  const hours = clock.lapse ? 1 : smooth(390, 480, m) * (1 - smooth(1020, 1150, m));
  const evening = clock.lapse ? 0 : smooth(1000, 1100, m) * (1 - smooth(1280, 1380, m));
  const night = 1 - day;
  const dawn = clock.lapse ? 0 : smooth(weather.dawn - 60, weather.dawn - 10, m) * (1 - smooth(weather.dawn + 60, weather.dawn + 160, m));
  const { plague, famine, war } = place.strife;
  // The war as it is drawn, if it is: and whether it is being fought here and now.
  const siege = stage.war;
  const told = siege ? storyTime(siege, clock) : 0;
  // A battle that harm has broken off leaves no more room for trade than one still raging.
  const broken = Boolean(siege?.blow && told >= siege.blow.at);
  const battle = broken || fighting(siege, clock);
  // A sickness or famine as it is drawn, if one is, and how far its story has got.
  const ordeal = stage.ordeal;
  const lived = ordeal ? storyTime(ordeal, clock) : 0;
  // A rising as it is drawn, and how far it has got.
  const revolt = stage.revolt;
  const risen = revolt ? storyTime(revolt, clock) : 0;
  const uproar = revolt ? revolt.uproar(risen) : 0;
  const trade = (ordeal ? ordeal.trade(lived) : 1) * (revolt ? revolt.trade(risen) : 1);
  /** The share of the town's ordinary stir still to be heard. */
  const astir = (ordeal ? 1 - 0.8 * ordeal.emptied(lived) : 1) * (1 - 0.6 * uproar);
  const ruined = ground.ruined;
  const alive = !ruined && place.population > 0;
  const metal = has('copper') || has('bronze') || has('iron');
  const electric = place.has.electricity > 0.5;
  const found: Source[] = [];
  const loop = (sound: SoundName, at: Place[], level: number, carry?: number) => {
    if (at.length && level > 0.01) found.push({ sound, at, level: Math.min(1, level), carry });
  };
  const now = (sound: SoundName, at: Place[], every: number, level = 1, carry?: number) => {
    if (at.length && level > 0.01 && Number.isFinite(every)) found.push({ sound, at, every, level: Math.min(1, level), carry });
  };
  /** Work and traffic stop with the clock. */
  const moving = !clock.paused;
  const props = here.props;

  // People: as many voices as there are people about.
  // Those who have taken shelter, or keep indoors, are not heard in the street.
  const abroad = battle && !broken ? stage.walkers.filter((w) => !siege!.shelters(w.p.key, w.u, w.v, told)) : stage.walkers;
  const people = bustle(abroad.filter((w) => !ordeal?.keepsIn(w.p.key, lived) && !revolt?.keepsIn(w.p.key, risen)), tender(place));
  const spirit = (ordeal || revolt ? 0.35 + 0.65 * trade : plague || famine ? 0.55 : 1) * (ruined ? 0.2 : 1) * (clock.paused ? 0.35 : 1) * (weather.sky === 'Rain' || weather.sky === 'Snow' ? 0.65 : 1);
  if (people.out > 0) {
    for (const knot of people.knots) {
      if (knot.n >= 4) loop('murmur', [[knot.x, knot.y, 1]], Math.sqrt(knot.n / 120) * spirit);
    }
    const spots: Place[] = people.knots.map((k) => [k.x, k.y, k.n]);
    const every = Math.max(0.55, 11 / Math.sqrt(people.out));
    if (moving) {
      now('talk', spots, every / spirit, ruined ? 0.4 : 1);
      now('laugh', spots, (every * 12) / spirit, alive && !war && !siege && !plague && !famine && uproar < 0.3 ? 0.8 : 0);
      const young = people.knots.filter((k) => k.children > 0).map((k) => [k.x, k.y, k.children] as Place);
      now('childTalk', young, every * 4, 0.9);
      // Feet on the street, from those passing near.
      now(ground.paved || ground.modern ? 'stepStone' : 'stepEarth', spots, Math.max(0.22, 5 / Math.sqrt(people.out)), 0.45);
    }
  }
  if (moving && !battle) {
    for (const [sound, at] of people.working) {
      // Nobody is heard laughing, and there is less work done.
      if (ordeal && sound === 'laugh') continue;
      const n = at.reduce((sum, p) => sum + p[2], 0);
      now(sound, at, Math.max(1.4, 12 / Math.sqrt(n)) / astir ** 2, 0.8 * hours);
    }
  }

  // Buildings and works.
  loop('fire', few(props.get('fire'), 3), 0.75 + 0.25 * night);
  if (alive) {
    const markets = few(props.get('market'), 3);
    // In a sickness or a famine the stalls fall quiet as they shut.
    const stalls = hours * spirit * trade * clamp01(0.35 + Math.sqrt(people.out / 150));
    // Where there are motors the stalls are only one noise among many.
    loop('market', markets, battle ? 0 : ground.modern ? stalls * 0.65 : stalls);
    if (moving && !battle) {
      now('vendor', markets, 7, trade < 0.55 ? 0 : war || plague ? 0.2 : stalls);
      now(tender(place), markets, 6, stalls * 0.8);
    }
    loop('kiln', few(props.get('kiln'), 3), 0.3 + 0.6 * hours);
    const works = few(props.get('factory'), 5);
    loop(electric ? 'machines' : 'steamWorks', works, (0.25 + 0.65 * hours) * (clock.paused ? 0 : 1));
    // The smith, where there is metal and no factory has taken the work.
    if (moving && !battle && metal && !ground.industrial && !ground.camp) now('anvil', here.workshops.slice(0, 2), 4.5, hours);
    if (has('watermill') && ground.water && !ground.industrial && moving) loop('watermill', here.water.slice(0, 1), 0.85);
    if (moving && !battle) {
      now('well', few(props.get('well'), 2), 13, 0.9 * day + 0.1);
      now('childTalk', few(props.get('school'), 3), 6, hours);
      now('pick', few(props.get('mine'), 3), 2.6, hours);
    }
    loop('fountain', few(props.get('fountain'), 2), 0.7);
  }

  // Temples and shrines.
  const temples = few(props.get('temple'), 2);
  const shrines = few(props.get('shrine'), 2);
  if (alive && moving && !battle) {
    // Morning, noon and evening are rung; between them now and then.
    const hour = clock.lapse ? 60 : Math.min(Math.abs(m - weather.dawn - 30), Math.abs(m - 720), Math.abs(m - weather.dusk));
    const rung = hour < 40 ? 12 : 42;
    // Once the sickness or the hunger has hold, the bell is only tolled.
    // The bells of a rising are rung as an alarm instead.
    if (trade >= 0.6) now(metal ? 'bell' : 'templeDrum', temples, rung, 0.25 + 0.75 * day, 2.4);
    now('chime', shrines, 14, 0.8);
    now('prayer', [...temples, ...shrines], 26, evening + dawn * 0.5);
  }

  // The animals that are kept, where they are now: in the pens, out at pasture and round the doors.
  const pens = few(props.get('pen'), 5);
  const beasts = new Map<string, Place[]>();
  let kept = 0, gone = 0;
  for (const a of herds(ground, weather, m)) {
    if (ordeal && !ordeal.beast(a.key, lived)) {
      gone++;
      continue;
    }
    kept++;
    const list = beasts.get(a.kind);
    if (list) list.push([a.x, a.y, 1]);
    else beasts.set(a.kind, [[a.x, a.y, 1]]);
  }
  if (!ruined && (pens.length || beasts.size)) {
    const sleepy = 1 + night * 5;
    // Where hunger has eaten most of the beasts, the rest are seldom heard.
    const rest = (clock.paused ? 3 : 1) * (gone ? 1 + (3 * gone) / (gone + kept) : 1);
    const often: Record<string, number> = { sheep: 6, cattle: 9, pig: 7, horse: 10, camel: 13, llama: 14, chicken: 4, donkey: 19 };
    for (const beast of place.keeps) {
      if (!(beast in often)) continue;
      now(beast as SoundName, few(beasts.get(beast), 8).concat(beasts.has(beast) ? [] : pens), often[beast] * sleepy * rest, beast === 'chicken' ? day : 1 - 0.45 * night);
    }
    if (place.keeps.includes('chicken')) now('rooster', pens.length ? pens : (beasts.get('chicken') ?? []), 9, dawn);
  }

  // On the roads: hooves and wheels until there are motors, each heard from where it has got to.
  // Nobody drives or rows through a battle.
  if (alive && moving && !battle) {
    const out = new Map<SoundName, Place[]>();
    for (const rig of rigs(ground, weather, m)) {
      const sound: SoundName = rig.kind !== 'cart' ? rig.kind : rig.beast === 'horse' || rig.beast === 'donkey' ? 'cartHorse' : 'cartOx';
      const list = out.get(sound);
      if (list) list.push([rig.x, rig.y, 1]);
      else out.set(sound, [[rig.x, rig.y, 1]]);
    }
    const size = clamp01(ground.radius / 18) + 0.25;
    for (const [sound, at] of out) now(sound, at, (sound === 'rider' ? 21 : sound === 'handcart' ? 13 : 11) / size, day);
  }

  // Motors, only where they exist.
  if (alive && !battle && place.has.car > 0 && place.transport.road) {
    const cars = place.has.car;
    const busy = (0.3 + 0.7 * day) * (clock.paused ? 0 : 1) * astir;
    loop('traffic', here.streets.slice(0, 6), Math.min(1, cars * 1.3) * busy);
    if (moving) {
      const quiet = ground.future.has('robotics');
      const car: SoundName = quiet ? 'electricCar' : has('computing') ? 'carPass' : 'oldCar';
      now(car, here.streets, Math.max(1.6, 2.5 / Math.max(0.08, cars)) / (0.4 + 0.6 * day) / astir, 0.9);
      if (!quiet && cars > 0.15 && !ordeal) now('carHorn', here.streets, 26, day);
    }
  }
  if (alive && !battle && place.transport.rail && moving) {
    const steam = !electric;
    const sound: SoundName = steam ? 'railSteam' : 'railElectric';
    // The trains drawn on the map, heard where they are.
    if (!clock.lapse) {
      const trains: Place[] = [];
      for (const sign of [-1, 1]) {
        for (let n = 0; n < 3; n++) {
          const t = ((((m * sign) / 1.5 + 16 * n) % 48) + 48) % 48 - 16;
          if (t > 20) continue;
          const at = ground.project(ground.rail(t).u, ground.rail(t).v);
          trains.push([at.x, at.y, 1]);
        }
      }
      for (const train of trains) loop(sound, [train], 0.75);
    }
    const station = few(props.get('station'), 1);
    now(steam ? 'whistle' : 'stationChime', station.length ? station : [here.centre], 24, 0.8, 2);
  }
  if (alive && moving && !battle) {
    if (place.transport.airport && has('flight')) now('plane', [here.centre], 26, 0.8, 3);
    const robots = ground.future.has('robotics');
    if (robots || has('ai')) now('drone', here.streets, robots ? 4 : 16, 0.9);
    if (props.has('maglev')) now('maglev', few(props.get('maglev'), 6), 7, 1, 1.5);
    now('rocket', few(props.get('pad'), 2), 28, 1, 3);
  }

  // The waterside.
  const docks = few(props.get('dock'), 4);
  if (!ruined) loop('harbour', docks, 0.8);
  if (alive && moving && !battle) {
    // Those moored by the docks, and those under way.
    const under = boats(ground, weather, m);
    const where = (...kinds: string[]): Place[] => under.filter((b) => kinds.includes(b.craft) && b.alpha > 0.5).map((b) => [b.x, b.y, 1]);
    now('creak', few([...(props.get('ship') ?? []), ...(props.get('boat') ?? [])], 4).concat(where('sail', 'ship')), 7, 0.8);
    now('splash', where('canoe', 'launch'), 6, 0.55);
    now('shipHorn', few([...(props.get('steamer') ?? []), ...(props.get('container') ?? [])], 3).concat(where('steamer', 'container')), 38, 1, 3);
  }
  if (ground.layout.coasts.length > 0 || ground.layout.island > 0) {
    const shore = docks.length ? docks : here.water;
    now('gull', shore, docks.length ? 4 : 9, day * (ruined ? 0.5 : 1), 1.4);
  }

  // A feast, where nothing has driven it from the streets.
  const feast = alive && moving && !clock.lapse && !revolt && !battle ? stage.feasts().today : null;
  if (feast) found.push(...feastSources(ground, feast, m));

  // Trouble.
  if (revolt && alive && moving) found.push(...revoltSources(revolt, risen, { centre: here.centre, temples, metal }));
  if (siege && alive) found.push(...warSources(siege, clock, { centre: here.centre, temples, electric: place.has.electricity > 0.1, metal, day }));
  if (ordeal && alive && moving) found.push(...ordealSources(ordeal, lived, { centre: here.centre, temples, streets: here.streets, metal, day }));
  // A sickness that is not being played out, as while a battle has the stage, is still heard.
  else if (plague && alive && moving) {
    now('cough', here.streets, 3.2, 1);
    if (metal) now('toll', temples.length ? temples : [here.centre], 17, 0.8, 2.4);
  }
  if (ground.scorch > 0.5) {
    const burnt = few(here.charred, 5);
    const shells = burnt.length ? burnt : [here.centre];
    loop('embers', shells, ruined ? 0.7 : 0.55);
    // While it is raw the fire is still at work.
    const since = place.wild?.burnt ?? -1;
    if (since >= 0 && since < 3) loop('fire', shells, 0.8);
    if (moving) now('rubble', shells, 14, 0.8);
  }
  if (ruined) {
    const shells = few(props.get('ruin'), 8);
    const any = shells.length ? shells : [here.centre];
    loop('hollow', [here.centre], 0.85);
    now('creak', any, 8, 0.9);
    now('drip', any, 5, 0.8);
    now('rubble', any, 21, 0.6);
    now('crow', any, 13, day);
    now('owl', any, 18, night);
  }
  return found;
}
