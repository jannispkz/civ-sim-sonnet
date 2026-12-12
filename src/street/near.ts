/**
 * The close view: houses and people standing on the map itself. It has no screen and no camera of
 * its own. As the map's camera comes down it paints the country and the towns in view, a little each
 * frame, into one picture the map lays over itself, and it keeps the clock by which people live.
 */
import type { Camera } from '../atlas/camera.ts';
import { wrapLon } from '../atlas/camera.ts';
import { landAt, snowOver } from '../atlas/ground.ts';
import type { Layer } from '../atlas/layers.ts';
import type { Place } from '../atlas/route.ts';
import { townReach } from '../atlas/scene.ts';
import { armyStops } from '../atlas/war.ts';
import { reachKm } from '../shared/acts.ts';
import { BIOME_NAMES, type Earth } from '../shared/earth.ts';
import { ART_PER_DEGREE, fromArt, type Geography, geographyOf, type Spot, squash } from '../shared/geography.ts';
import { cellAt, cellIndex, cellX, cellY, distanceKm } from '../shared/grid.ts';
import { mix, roll } from '../shared/rng.ts';
import type { Register } from '../shared/street.ts';
import type { Act, ActRecord, Battle, ActResult, CityInfo, FateKind, HistoryClient, PlaceContext, WorldSnapshot, Uprising } from '../shared/world.ts';
import { Countryside, type Sprawl } from './countryside.ts';
import { position, type Walker } from './day.ts';
import { Disasters, type Doom, isDoom, lands, Waters } from './disaster.ts';
import { Field } from './field.ts';
import { PLAN_NAMES } from './layout.ts';
import { today } from './family.ts';
import { ageAt, deadAt, Families, type Life, livesAt, roadOf, serving, whereAt } from './lives.ts';
import { buried, funeralRite, type Rite } from './occasions.ts';
import { bierAt, riteVeil, showProcession } from './riteArt.ts';
import { festivalRite, LEAVES } from './civic.ts';
import type { Feast } from './feasts.ts';
import { festivalVeil, groundsOf } from './festivalArt.ts';
import type { Brush } from './draw.ts';
import type { Service } from './muster.ts';
import { enrol, fellIn, ordain, sideOf } from './ranks.ts';
import type { Battlefield } from './battle.ts';
import type { SideName } from './casualties.ts';
import { LANDMARK_NAMES } from './monuments.ts';
import { atSea, fieldSpot, meetings } from './meetings.ts';
import { conditions, pastOf, townLine, type Weather, yearDays } from './place.ts';
import type { StreetRegister } from './register.ts';
import { daylight as lightAt } from './moving.ts';
import { skyLight } from './lights.ts';
import { Siege } from './siege.ts';
import { SiegeArt } from './siegeArt.ts';
import { markSoldier, TownArt, type Veil } from './renderer.ts';
import { Stories, type Story } from './stories.ts';
import { type Chapter, chapterAt, type Plot, startOf } from './story.ts';
import { Stage } from './stage.ts';
import { type Notice, Tidings } from './tidings.ts';
import { canvas } from './terrain.ts';
import { fieldAt, fieldLine, warAt, warLine } from './warfare.ts';
import { nextTarget, SPEEDS, stepAt, yearsPerSecond } from './time.ts';
import { Ordeal, type OrdealAt, ordealLine, ordealsAt } from './ordeal.ts';
import { OrdealArt } from './ordealArt.ts';
import { Revolt, revoltLine } from './revolt.ts';
import { risen } from './wear.ts';
import { RevoltArt } from './revoltArt.ts';

/** Camera scales (screen pixels per degree): towns are got ready, begin to show, and have fully come. */
const PREPARE = 1600;
export const APPEAR = 2400;
const SOLID = 5600;
/** From here people can be told apart and the time controls appear; and where they go again. */
export const CLOSE = 7600;
const AWAY = 6200;
/** Where "follow someone" comes down to. */
export const FOLLOW_SCALE = 48000;
/** The most towns kept painted. */
const KEPT = 26;
/** Milliseconds a frame may spend painting towns and country. */
const BUDGET = 6;
/** The rows a picture is painted in, from the back of it to the front. */
const ROWS = 191;
/** Frames given to an army to come into view. */
const PATIENCE = 600;

export interface NearHost {
  readonly earth: Earth;
  readonly camera: Camera;
  readonly history: HistoryClient;
  readonly register: Register;
  /** The world on show, which is the past while the timeline is dragged back. */
  shown(): WorldSnapshot;
  layer(): Layer;
  past(): boolean;
  cityAt(cell: number): CityInfo | undefined;
  /** The view came down among the people, or went up again. */
  closeChanged(close: boolean): void;
  /** Something the panels show has changed. */
  changed(): void;
}

export interface Picture {
  image: HTMLCanvasElement;
  /** How strongly it lies over the map, 0 to 1. */
  alpha: number;
  /** Nothing of the map under it can be seen. */
  opaque: boolean;
}

interface Town {
  cell: number;
  spot: Spot;
  stage: Stage | null;
  art: TownArt | null;
  /** When it first showed, for fading in. */
  born: number;
  /** What history said of the place when this was built. */
  said: string;
  /** The change of the world it was last checked against, and when it was last asked about. */
  seen: number;
  asked: number;
  waiting: boolean;
  job: Generator<void, void> | null;
  /** The frame it was last in view. */
  used: number;
  /** Its war, and what was last read to find it. */
  war: SiegeArt<Siege> | null;
  read: string;
  /** The sickness or famine it is living through. */
  ordeal: OrdealArt | null;
  revolt: RevoltArt | null;
}

/** A battle being fought in the open: its picture and where it stands. */
interface Afield {
  key: string;
  spot: Spot;
  art: SiegeArt<Field>;
}

/** A battle, sickness or famine with a story, where it is and in which cell. */
interface Watched {
  key: string;
  cell: number;
  spot: Spot;
  /** Its chapters, if it has any. */
  plot?: Plot | null;
}

const storyOf = (cell: number, siege: Siege) => `${cell}:${siege.war.key}`;
const ordealOf = (cell: number, of: OrdealAt) => `${cell}:${of.kind}:${of.year}:${of.outbreak}`;
const revoltOf = (cell: number, of: Uprising) => `${cell}:revolt:${of.year}:${of.polity}`;

export type { Notice };

export interface Caption {
  title: string;
  line: string;
  weather: string;
  sky: string;
  trouble: string;
  /** What the town keeps today, if anything. */
  feast: string;
  /** Someone lives here to be followed. */
  peopled: boolean;
}

interface Target {
  cell: number;
  follow?: string;
  meet: boolean;
  /** Where the view is bound, if not for the town itself. */
  at?: Spot;
  soldier?: Soldier;
}

/** Someone picked out of the ranks: of which battle, which side, and which of them (none for the commander). */
export interface Soldier {
  story: string;
  /** Where that battle is. */
  base: Spot;
  side: SideName;
  index?: number;
}

/** The one followed, as they are to be seen in a battle. */
export interface Front {
  /** Where on the map, and in the art pixels of the battle at `base`. */
  spot: Spot;
  base: Spot;
  x: number;
  y: number;
  down: boolean;
  /** What is happening there. */
  line: string;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Whether two spots are so near that one town may as well stand on either. */
const beside = (a: Spot, b: Spot) => Math.abs(wrapLon(a.lon - b.lon)) + Math.abs(a.lat - b.lat) < 0.006;

/** Open country with people in it has no town to name its spot by. */
const hamlet = (cell: number) => 1_000_000 + cell;
/** For this many years after coming home from a war, going to someone still shows the way back. */
const JUST_HOME = 2;

/** What of a place changes how it looks or who lives there. */
function said(place: PlaceContext, acts: number): string {
  const s = place.settlement;
  const about = (n: number) => Math.round(Math.log(Math.max(1, n)) * 40);
  return JSON.stringify([
    Math.floor(place.year),
    acts,
    about(place.population),
    s && [s.id, s.name, about(s.population), s.kind, s.ruined, s.walled, s.port, s.capital, s.seawall, s.afloat, s.arcology, s.spaceport, s.scorched],
    place.techniques.length,
    place.strife,
    place.scourges,
    place.uprising,
    place.wild,
    place.future?.flooded.toFixed(2),
    place.faith?.id,
    place.culture.id,
    place.polity?.id,
    place.transport,
    place.notables.map((n) => n.id),
  ]);
}

export class NearView {
  /** Down among the people: history holds still but for the time controls. */
  close = false;
  /** Which of `SPEEDS` time passes at, while close. */
  pace = 1;
  private resume = 1;
  /** Minute of the day, and the date on show in years. */
  minute = 8 * 60 + 32;
  date: number;
  failure = '';
  notices: Notice[] = [];
  /** The date when the view last came down among the people. */
  arrived = 0;
  private readonly listeners = new Set<() => void>();
  /** Whom the view is following, with the town they were found in. */
  following: { cell: number; stage: Stage; p: Life; soldier?: Soldier } | null = null;
  /** The place in the ranks given to each person in each battle. */
  private readonly enrolled = new WeakMap<Battlefield, Map<string, number | null>>();
  /** Up to which frame to look for the army of one just followed, to track them once it is on show. */
  private awaiting = 0;
  /** The view stays on them as they move. */
  tracking = false;
  /** On the way somewhere to meet someone. */
  private target: Target | null = null;
  /** A battle flown to, to be taken in whole once it is laid out: where the view was sent, and how close. */
  private framing: { spot: Spot; scale: number; until: number } | null = null;

  private readonly towns = new Map<number, Town>();
  /** Seconds that armies have been on the move: their own clock, which stops when time does. */
  warClock = 0;
  /** The story of each battle being watched. */
  readonly stories = new Stories();
  private readonly fields = new Map<string, Afield>();
  private afield: Afield[] = [];
  /** The battles in the open, by their cell, as of this frame. */
  private fought: ReturnType<typeof meetings> = new Map();
  /** Harm the user has done that is still on its way down on whatever is being fought. */
  private coming: { kind: Doom; weight: number; cell: number; spot: Spot } | null = null;
  private reach = 0;
  /** The harm the user has just done, while it is being watched, and water that lies where it came. */
  readonly disasters = new Disasters();
  private readonly waters = new Waters();
  private families: Families;
  private readonly geography: Geography;
  private country: Countryside | null = null;
  private image: HTMLCanvasElement | null = null;
  /** The lights of the towns, painted apart from them. */
  private glows: HTMLCanvasElement | null = null;
  private visible: Town[] = [];
  private changes = 0;
  private frames = 0;
  private last = 0;
  private spoke = 0;
  private advancing = false;
  private read: number;
  /** News of the people followed (see `tidings.ts`). */
  private readonly tidings = new Tidings((cell) => this.host.cityAt(cell)?.name ?? '');
  private serial = 0;
  private alive = true;
  private z = 0;

  constructor(private readonly host: NearHost) {
    this.geography = geographyOf(host.earth);
    this.families = new Families(host.history.seed, host.earth);
    this.date = host.history.status.year;
    this.read = host.history.events.length;
  }

  /** The people of this world, as the street level knows them. */
  private get register(): StreetRegister {
    return this.host.register as StreetRegister;
  }

  /** The towns on show and where each stands on screen, for whatever else wants to know of them: the sound. */
  sight(): { stage: Stage; x: number; y: number; z: number }[] {
    const z = this.z;
    return this.visible.flatMap((town) => {
      if (!town.stage || z <= 0) return [];
      const [x, y] = this.at(town.spot);
      return [{ stage: town.stage, x, y, z }];
    });
  }

  /** The battles in the open on show, and where each stands on screen, for the sound. */
  fieldsInSight(): { battle: Field; x: number; y: number; z: number }[] {
    const z = this.z;
    if (z <= 0) return [];
    return this.afield.map((f) => {
      const [x, y] = this.at(f.spot);
      return { battle: f.art.battle, x, y, z };
    });
  }

  /** Tells of changes to what the panels over the map show. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private emit(): void {
    if (!this.alive) return;
    this.host.changed();
    for (const listener of [...this.listeners]) listener();
  }

  /** Whether people are being sought: the flight there, and the painting of the town. */
  get busy(): boolean {
    return this.target !== null;
  }

  /** On the way to someone, who will be followed there. */
  get meeting(): boolean {
    return Boolean(this.target && (this.target.follow || this.target.meet));
  }

  get speed() {
    return SPEEDS[this.pace];
  }

  /** The followed person's town, as last painted. */
  get followed(): Stage | null {
    const following = this.following;
    return following && (this.townOf(following.cell)?.stage ?? following.stage);
  }

  /** The nearest town to the middle of the view, however far off: the sky overhead is its sky. */
  get focus(): { cell: number; stage: Stage } | null {
    return this.nearest(() => true);
  }

  /** The town the view is over or beside, and none once it has been left behind. */
  get here(): { cell: number; stage: Stage } | null {
    const camera = this.host.camera;
    const spare = Math.min(camera.width, camera.height) * 0.2;
    const year = this.host.shown().year;
    return this.nearest((town, dx, dy) => {
      // Its own streets and fields, and for a great city the houses that go on beyond them.
      const across = town.stage!.ground.apron * Math.SQRT2 * this.z;
      if (Math.hypot(dx / (across * 16 + spare), dy / (across * 8 + spare)) <= 1) return true;
      const city = this.host.cityAt(town.cell);
      return Boolean(city && !city.ruined && !city.scorched) && Math.hypot(dx, dy) <= townReach(city!.population, year) * camera.px + spare;
    });
  }

  private nearest(fits: (town: Town, dx: number, dy: number) => boolean): { cell: number; stage: Stage } | null {
    const [fx, fy] = this.host.camera.focus;
    let best: Town | null = null;
    let near = Infinity;
    for (const town of this.visible) {
      if (!town.stage) continue;
      const [x, y] = this.at(town.spot);
      const d = Math.hypot(x - fx, y - fy);
      if (d < near && fits(town, x - fx, y - fy)) {
        near = d;
        best = town;
      }
    }
    return best ? { cell: best.cell, stage: best.stage! } : null;
  }

  caption(): Caption | null {
    const here = this.here;
    const field = this.fieldHere(here ? this.away(this.spotOf(here.cell)) : Infinity);
    if (field) return this.fieldCaption(field);
    if (!here) return this.openCountry();
    const { stage } = here;
    const place = stage.place, ground = stage.ground, weather = stage.weather, earth = stage.earth;
    const area = earth.features[earth.region[place.cell]]?.name;
    const river = earth.features[earth.riverName[place.cell]]?.name;
    const known = ground.camp || ground.ruined || ground.radius <= 0 ? [] : [PLAN_NAMES[ground.layout.kind], ...(ground.famous ? ['known for ' + LANDMARK_NAMES[ground.landmark]] : [])];
    const siege = stage.war;
    const war = siege?.war;
    const t = siege ? this.warClock - siege.since : 0;
    const chapter = siege?.chapter(t) ?? null;
    const broken = Boolean(siege?.blow && t >= siege.blow.at);
    // History hands a town over in one step; until it is seen to give up, it is its defenders'.
    const given = !broken && siege?.falls && (chapter === 'surrender' || chapter === 'after');
    const holds = war?.mode === 'storm' && war.own.name && place.polity?.id === war.foe.id && !given ? war.own.name : place.polity?.name;
    const revolt = stage.revolt;
    // The sickness or famine being played out is told in full; whatever else there is, by name.
    const ordeal = stage.ordeal;
    const telling = ordeal && ordealLine(ordeal.of, ordeal.chapter(this.warClock - ordeal.since));
    const besides = (kind: 'famine' | 'plague', name: string) => (place.strife[kind] && ordeal?.of.kind !== kind ? name : '');
    return {
      title: place.settlement?.name || area || 'Open country',
      line: [...townLine(place, ground), holds || place.culture.name, ...known].filter(Boolean).join(' · '),
      weather: `${weather.season} · ${weather.temperature}°C`,
      sky: [weather.sky, river || BIOME_NAMES[ground.biome]].join(' · '),
      feast: !revolt && !siege?.plot ? (stage.feasts().today?.name ?? '') : '',
      trouble: [war ? warLine(war, { chapter, walled: siege!.walled, broken }) : place.strife.war ? 'War' : '', revolt && revoltLine(revolt, revolt.chapter(this.warClock - revolt.since)), telling, besides('famine', 'Food shortage'), besides('plague', 'Epidemic')].filter(Boolean).join(' · '),
      peopled: stage.walkers.length > 0,
    };
  }

  /** How far a spot is from the middle of the view, on screen. */
  private away(spot: Spot): number {
    const [x, y] = this.at(spot);
    const [fx, fy] = this.host.camera.focus;
    return Math.hypot(x - fx, y - fy);
  }

  /** The battle in the open that the view is over, if it is nearer than `than`. */
  private fieldHere(than: number): Afield | null {
    const camera = this.host.camera;
    let near = Math.min(than, 450 * this.z + Math.min(camera.width, camera.height) * 0.2);
    let found: Afield | null = null;
    for (const field of this.afield) {
      const d = this.away(field.spot);
      if (d < near) {
        near = d;
        found = field;
      }
    }
    return found;
  }

  /** The sky over a cell where there is no town to have one. */
  private skyAt(cell: number): Weather {
    return conditions({ cell, year: this.date, seed: this.host.history.seed } as PlaceContext, this.host.earth);
  }

  private fieldCaption({ art }: Afield): Caption {
    const battle = art.battle;
    const { war } = battle;
    const { earth } = this.host;
    const t = this.warClock - battle.since;
    const weather = this.skyAt(war.met);
    const area = earth.features[earth.region[war.met]]?.name;
    const sea = war.kind === 'sea';
    return {
      title: area || (sea ? 'Open sea' : 'Open country'),
      line: sea ? 'A battle at sea' : 'A battle in the field',
      weather: `${weather.season} · ${weather.temperature}°C`,
      sky: sea ? weather.sky : [weather.sky, BIOME_NAMES[earth.biome[war.met]]].join(' · '),
      trouble: fieldLine(war, { chapter: battle.chapter(t), broken: Boolean(battle.blow && t >= battle.blow.at) }),
      feast: '',
      peopled: false,
    };
  }

  /**
   * The battle with a story nearest the middle of the view, if one is on screen; failing that, the
   * rising of a town, and failing that its sickness or famine.
   */
  private watched(): Watched | null {
    const camera = this.host.camera;
    let near = Math.max(camera.width, camera.height) * 0.6;
    let found: Watched | null = null;
    const consider = (battle: Watched) => {
      const d = this.away(battle.spot);
      if (d < near) {
        near = d;
        found = battle;
      }
    };
    for (const town of this.visible) if (town.stage?.war?.plot) consider({ key: storyOf(town.cell, town.stage.war), cell: town.cell, spot: town.spot, plot: town.stage.war.plot });
    for (const f of this.afield) consider({ key: f.key, cell: f.art.battle.war.met, spot: f.spot, plot: f.art.battle.plot });
    if (found) return found;
    for (const town of this.visible) if (town.stage?.revolt) consider({ key: revoltOf(town.cell, town.stage.revolt.of), cell: town.cell, spot: town.spot, plot: town.stage.revolt.plot });
    if (found) return found;
    for (const town of this.visible) if (town.stage?.ordeal) consider({ key: ordealOf(town.cell, town.stage.ordeal.of), cell: town.cell, spot: town.spot, plot: town.stage.ordeal.plot });
    return found;
  }

  /** The view is on its way to watch the battle at a spot. */
  watch(spot: Spot, scale: number): void {
    this.framing = { spot, scale, until: this.frames + PATIENCE };
  }

  /**
   * Once there and the battle is laid out, draws back as far as it takes to see the army come up and
   * what it came for: before a great city its camp is well off the middle of the town.
   */
  private takeIn(): void {
    const framing = this.framing;
    if (!framing) return;
    const camera = this.host.camera;
    if (this.frames > framing.until || this.following || this.target) {
      this.framing = null;
      return;
    }
    if (camera.flying) return;
    // A drag or a wheel on the way or since means they are looking for themselves.
    if (this.away(framing.spot) > 40 || Math.abs(camera.scale / framing.scale - 1) > 0.02) {
      this.framing = null;
      return;
    }
    const shown = this.battles().sort((a, b) => this.away(a.spot) - this.away(b.spot))[0];
    if (!shown || this.away(shown.spot) > Math.max(camera.width, camera.height) * 0.6) {
      this.takeInRevolt(framing.spot);
      return;
    }
    this.framing = null;
    const { battle } = shown;
    // The army as it comes up, and again as it closes.
    const units = [0, 45].flatMap((t) => battle.units(t, 1).filter((u) => u.side === 'foe' || (battle instanceof Field && u.side === 'own')));
    if (!units.length) return;
    // And what it came for: the line it is to break and the middle of the town behind.
    const aim = battle instanceof Field ? [] : [battle.front, battle.square];
    // A stray rider or two do not decide the view.
    const spread = (values: number[]): [number, number] => {
      values.sort((a, b) => a - b);
      return [values[Math.floor(values.length * 0.03)], values[Math.ceil(values.length * 0.97) - 1]];
    };
    let [west, east] = spread(units.map((u) => u.x));
    let [north, south] = spread(units.map((u) => u.y));
    for (const [x, y] of aim) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, y), Math.max(south, y)];
    const wide = camera.width - camera.inset.left - camera.inset.right;
    const tall = camera.height - camera.inset.top - camera.inset.bottom;
    const z = Math.min((wide * 0.9) / Math.max(1, east - west), (tall * 0.85) / Math.max(1, south - north));
    const to = fromArt(shown.spot, (west + east) / 2, (north + south) / 2);
    camera.flyTo(to.lon, to.lat, Math.max(CLOSE * 1.1, Math.min(framing.scale, z * ART_PER_DEGREE)), 1.2);
  }

  /** A rising is small beside a battle: the view comes down closer, between the square and the seat. */
  private takeInRevolt(spot: Spot): void {
    const town = this.visible.find((t) => t.stage?.revolt && this.away(t.spot) < 60);
    const revolt = town?.stage!.revolt;
    if (!town || !revolt) return;
    this.framing = null;
    const { ground } = revolt;
    const points = [revolt.square, revolt.front].map((p) => ground.project(p.u, p.v)).concat({ x: revolt.pole[0], y: revolt.pole[1] - 50 });
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const west = Math.min(...xs) - 90, east = Math.max(...xs) + 90, north = Math.min(...ys) - 50, south = Math.max(...ys) + 60;
    const camera = this.host.camera;
    const wide = camera.width - camera.inset.left - camera.inset.right;
    const tall = camera.height - camera.inset.top - camera.inset.bottom;
    const z = Math.min(wide / (east - west), tall / (south - north));
    const to = fromArt(spot, (west + east) / 2, (north + south) / 2);
    camera.flyTo(to.lon, to.lat, Math.max(CLOSE * 1.5, Math.min(FOLLOW_SCALE, z * ART_PER_DEGREE)), 1.2);
  }

  /** How far the story in view has got: its chapter, and how many seconds that has been going on. Null if there is none. */
  get telling(): { chapter: Chapter; since: number } | null {
    const watched = this.watched();
    const story = watched?.plot && this.stories.get(watched.key);
    if (!watched?.plot || !story) return null;
    const chapter = chapterAt(watched.plot, story.t);
    return { chapter, since: story.t - startOf(watched.plot, chapter) };
  }

  /** Whether there is a story in view that has got far enough to be worth seeing again. */
  get replayable(): boolean {
    const battle = this.watched();
    const story = battle && this.stories.get(battle.key);
    // What a disaster broke off is not told again: the ground it was fought over is gone.
    return Boolean(story && !story.blow && story.t > 6);
  }

  /** Tells the story in view again from the beginning. */
  replay(): void {
    const battle = this.watched();
    if (!battle) return;
    this.stories.again(battle.key);
    if (!this.pace) this.setPace(this.resume);
    else this.emit();
  }

  /** The next day the town in view keeps, and how many days off it is. */
  get holiday(): { name: string; days: number } | null {
    const stage = this.here?.stage;
    const next = stage?.feasts().next;
    if (!stage || !next || this.speed.years || stage.revolt || stage.war?.plot) return null;
    return { name: next.feast.name, days: next.offset - stage.feasts().day };
  }

  /** Lets the days go by to the town's next feast, and shows where it begins. */
  toFeast(): void {
    const stage = this.here?.stage;
    const next = stage?.feasts().next;
    if (!stage || !next) return;
    this.date = Math.max(this.date, stage.place.year + next.offset / yearDays(stage.place.year));
    this.minute = LEAVES - 5;
    this.newDay(true);
    if (this.following) this.find();
    else this.takeInFeast(stage, next.feast);
    if (!this.pace) this.setPace(this.resume);
    else this.emit();
  }

  /** Comes down over the square and the beginning of the way there. */
  private takeInFeast(stage: Stage, feast: Feast): void {
    const town = this.visible.find((t) => t.stage === stage);
    if (!town) return;
    this.framing = null;
    const { ground } = stage;
    const rite = festivalRite(ground, feast);
    const points = [groundsOf(ground).square, rite.from].map((p) => ground.project(p.u, p.v));
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const west = Math.min(...xs) - 120, east = Math.max(...xs) + 120, north = Math.min(...ys) - 90, south = Math.max(...ys) + 80;
    const camera = this.host.camera;
    const wide = camera.width - camera.inset.left - camera.inset.right;
    const tall = camera.height - camera.inset.top - camera.inset.bottom;
    const z = Math.min(wide / (east - west), tall / (south - north));
    const to = fromArt(town.spot, (west + east) / 2, (north + south) / 2);
    camera.flyTo(to.lon, to.lat, Math.max(CLOSE * 1.3, Math.min(FOLLOW_SCALE, z * ART_PER_DEGREE)), 1.2);
  }

  /** Between towns: the country under the middle of the view, with no town's name on it. */
  private openCountry(): Caption | null {
    const weather = this.focus?.stage.weather;
    if (!weather) return null;
    const { camera, earth } = this.host;
    const cell = cellAt(...camera.toWorld(...camera.focus));
    const area = earth.features[earth.region[cell]]?.name;
    return {
      title: area || 'Open country',
      line: area ? 'Open country' : '',
      weather: `${weather.season} · ${weather.temperature}°C`,
      sky: [weather.sky, BIOME_NAMES[earth.biome[cell]]].join(' · '),
      trouble: '',
      feast: '',
      peopled: false,
    };
  }

  /** The history changed: the towns in view ask after themselves again, in turn. */
  worldChanged(): void {
    this.changes++;
    // Moved by something other than the clock down here, such as an act: the date goes with it.
    const year = this.host.history.status.year;
    if (this.close && !this.advancing && !this.speed.years && year > this.date + 0.01) {
      this.date = year;
      this.newDay(true);
    }
  }

  // ---------------------------------------------------------------- watching what is done

  /**
   * The user is about to do something to the world. If it is harm that can be seen from here, the
   * towns in view stay as they are until it is seen to happen. From higher up there is no show.
   * Says whether there will be anything to watch.
   */
  brace(act: Act, weight = 1): boolean {
    const camera = this.host.camera;
    const { history } = this.host;
    this.disasters.end();
    if (this.host.past() || camera.curl > 0 || camera.px < APPEAR) return false;
    const towns = this.visible.filter((t) => t.art && t.stage);
    const world = this.host.shown();
    this.disasters.brace(
      act,
      weight,
      'cell' in act ? this.spotOf(act.cell) : null,
      towns.map((t) => ({ cell: t.cell, spot: t.spot, art: t.art!, stage: t.stage! })),
      // In a town's art pixels, from its own spot to another.
      (from, to) => [
        (wrapLon(to.lon - from.lon) * camera.scaleX * ART_PER_DEGREE) / camera.px,
        (-(to.lat - from.lat) * camera.scale * ART_PER_DEGREE) / camera.px,
      ],
      (cell) => (world.cells.flood?.[cell] ?? 0) / 255,
      history.status.year,
      history.snapshot.acts?.length ?? 0,
      performance.now(),
    );
    // Whatever was being painted is about to be out of date.
    for (const town of towns) {
      town.job = null;
      town.asked = -1e9;
    }
    if (isDoom(act.kind) && 'cell' in act && this.disasters.watching) this.coming = { kind: act.kind, weight, cell: act.cell, spot: this.spotOf(act.cell) };
    this.reach = 'cell' in act ? reachKm(act) : 0;
    return this.disasters.watching !== null;
  }

  /** It is done. */
  strike(record: ActRecord): void {
    this.disasters.strike(record, performance.now());
  }

  /** It was not done after all, or the view has left the moment it was done in. */
  relent(): void {
    this.disasters.end();
    this.coming = null;
  }

  /** Once the harm has landed, whatever is being fought within its reach breaks off. */
  private fall(): void {
    const coming = this.coming;
    if (!coming) return;
    const show = this.disasters.watching;
    if (!show) {
      this.coming = null;
      return;
    }
    if (show.t < lands(coming.kind, coming.weight)) return;
    this.coming = null;
    const camera = this.host.camera;
    const hit = (key: string, cell: number, spot: Spot) => {
      const story = this.stories.get(key);
      if (!story || distanceKm(cell, coming.cell) > this.reach + 30) return;
      story.blow = {
        kind: coming.kind,
        at: story.t,
        x: (wrapLon(coming.spot.lon - spot.lon) * camera.scaleX * ART_PER_DEGREE) / camera.px,
        y: (-(coming.spot.lat - spot.lat) * camera.scale * ART_PER_DEGREE) / camera.px,
      };
    };
    for (const town of this.visible) if (town.war?.battle.plot) hit(storyOf(town.cell, town.war.battle), town.cell, town.spot);
    for (const f of this.afield) hit(f.key, f.art.battle.war.met, f.spot);
  }

  // ---------------------------------------------------------------- where things are

  private spotOf(cell: number): Spot {
    return this.geography.townSpot(cell, this.host.cityAt(cell)?.id ?? hamlet(cell));
  }

  /** Where a place is on screen. The flat map close up is a plain grid, so this is simple. */
  private at(spot: Spot): [number, number] {
    const c = this.host.camera;
    return [c.width / 2 + wrapLon(spot.lon - c.lon) * c.scaleX, c.height / 2 - (spot.lat - c.lat) * c.scale];
  }

  private townOf(cell: number): Town | undefined {
    return this.towns.get(cell);
  }

  /** The person under a point of the screen. */
  pick(x: number, y: number): { cell: number; p: Life } | null {
    const z = this.z;
    if (z < AWAY / ART_PER_DEGREE || this.host.past()) return null;
    let best: { cell: number; p: Life } | null = null;
    let near = Infinity;
    for (const town of this.visible) {
      if (!town.art || !town.stage) continue;
      const [sx, sy] = this.at(town.spot);
      const lx = (x - sx) / z, ly = (y - sy) / z;
      const siege = town.stage.war;
      // Those who have taken shelter from a war, or keep indoors, are not there to be clicked.
      const t = siege ? this.warClock - siege.since : 0;
      let walkers = siege && !(siege.blow && t >= siege.blow.at) ? town.stage.walkers.filter((w) => w.p.id === this.following?.p.id || !siege.shelters(w.p.key, w.u, w.v, t)) : town.stage.walkers;
      const ordeal = town.stage.ordeal;
      if (ordeal) walkers = walkers.filter((w) => w.p.id === this.following?.p.id || !ordeal.keepsIn(w.p.key, this.warClock - ordeal.since));
      const revolt = town.stage.revolt;
      if (revolt) walkers = walkers.filter((w) => w.p.id === this.following?.p.id || !revolt.keepsIn(w.p.key, this.warClock - revolt.since));
      const w = town.art.pick(walkers, lx, ly, z);
      if (!w) continue;
      const d = Math.hypot(lx - w.x, ly - w.y + 5);
      if (d < near) {
        near = d;
        best = { cell: town.cell, p: w.p };
      }
    }
    return best;
  }

  /** The cell of the town whose streets lie under a point, which may reach into the next cell. */
  townAt(x: number, y: number): number | null {
    const z = this.z;
    if (z <= APPEAR / ART_PER_DEGREE) return null;
    for (const town of this.visible) {
      if (!town.stage) continue;
      const [sx, sy] = this.at(town.spot);
      const lx = (x - sx) / z, ly = (y - sy) / z;
      if (Math.hypot(lx / 32 + ly / 16, ly / 16 - lx / 32) <= town.stage.ground.radius + 1) return town.cell;
    }
    return null;
  }

  // ---------------------------------------------------------------- following

  /** Flies down to a cell and follows someone there: a named person, or anyone worth watching. */
  go(cell: number, who: { follow?: string; meet?: boolean; at?: Spot; soldier?: Soldier } = {}): void {
    this.target = { cell, follow: who.follow, meet: who.meet ?? false, at: who.at, soldier: who.soldier };
    this.unfollow(false);
    const spot = who.at ?? this.spotOf(cell);
    const camera = this.host.camera;
    camera.flyTo(spot.lon, spot.lat, Math.max(FOLLOW_SCALE, camera.scale), 1.6);
    this.emit();
  }

  /** Goes to a followed person, wherever their life has taken them. */
  async seek(id: string): Promise<void> {
    const { history } = this.host;
    const register = this.register;
    const saved = register.get(id);
    if (!saved) return;
    if (saved.notable) {
      const record = await history.notable?.(saved.notable.id);
      if (!this.alive) return;
      if (record) register.updateNotable(record);
    }
    // Down among the people the date on show may be a little ahead of the history.
    const year = this.close ? Math.max(this.date, history.status.year) : history.status.year;
    this.visit(register.get(id) ?? saved, year);
  }

  /** Sets out for where someone is: their town, or the army they are with. */
  private visit(p: Life, year: number): void {
    const army = serving(p, year);
    // A fight on the way has no town: their own is got ready, and the view goes to the field.
    if (army?.repelled && army.met !== undefined) this.go(livesAt(p, year), { follow: p.id, at: this.fieldOf(army.met) });
    else this.go(whereAt(p, year), { follow: p.id });
  }

  choose(p: Life, cell = this.following?.cell ?? this.focus?.cell): void {
    if (cell === undefined) return;
    const town = this.townOf(cell);
    const year = this.date;
    if (!deadAt(p, year) && whereAt(p, year) !== cell) {
      if (town?.stage) this.register.remember(p, town.stage.families, town.stage.place);
      this.visit(p, year);
      return;
    }
    if (!town?.stage) return;
    this.take(town, p);
  }

  private take(town: Town, p: Life, soldier?: Soldier): void {
    const stage = town.stage!;
    // Only one person is followed at a time, in whichever town they are.
    for (const other of this.towns.values()) if (other.stage && other !== town) other.stage.selected = undefined;
    stage.select(p);
    this.following = { cell: town.cell, stage, p: stage.selected!, soldier };
    this.target = null;
    // On screen now, so an offer to carry on with them has been taken up.
    this.notices = this.notices.filter((n) => !n.heirs?.some((h) => h.id === p.id));
    const w = stage.people.get(p.id);
    if (w) position(w, this.minute, stage.ground);
    this.tracking = true;
    const spot = this.whereabouts(town);
    if (spot) this.host.camera.track(spot.lon, spot.lat, 0);
    else this.tracking = false;
    this.awaiting = !spot && (soldier || serving(p, this.date)) ? this.frames + PATIENCE : 0;
    this.emit();
  }

  /** Someone in the town in view who is worth watching. */
  meet(): void {
    const here = this.here;
    const someone = here?.stage.interesting();
    if (here && someone) this.choose(someone, here.cell);
  }

  /** Someone whose day the view goes along with, without their being followed: nobody remembers it. */
  private escort: { town: Town; w: Walker } | null = null;
  private strolls = 0;

  /** Goes along with someone who is up and about in the town in view. Says who it is, or null if there is nobody. */
  stroll(): { name: string; age: number; work: string; doing: string } | null {
    const here = this.here;
    const town = here && this.townOf(here.cell);
    // Every other time someone other than the usual: one history remembers, if there is one here.
    if (this.strolls++ % 2) here?.stage.interesting();
    const p = here?.stage.interesting();
    const w = p && here!.stage.people.get(p.id);
    if (!town || !p || !w || this.following) return null;
    position(w, this.minute, here.stage.ground);
    this.escort = { town, w };
    const spot = fromArt(town.spot, w.x, w.y - 9);
    this.host.camera.track(spot.lon, spot.lat, 0);
    return { name: p.name, age: ageAt(p, this.date), work: w.work.title, doing: w.plan[w.index].title };
  }

  unfollow(tell = true): void {
    if (this.escort) {
      this.escort = null;
      this.host.camera.tracked = null;
    }
    if (!this.following) return;
    for (const town of this.towns.values()) if (town.stage) town.stage.selected = undefined;
    this.following.stage.selected = undefined;
    this.following = null;
    this.tracking = false;
    this.host.camera.tracked = null;
    if (tell) this.emit();
  }

  /** Comes back to the followed person after the view has wandered off. */
  find(): void {
    const following = this.following;
    if (!following) return;
    const front = this.front();
    const town = this.townOf(following.cell);
    if (!front && following.soldier) {
      // Back to the battle they were picked out of.
      this.awaiting = this.frames + PATIENCE;
      return this.host.camera.flyTo(following.soldier.base.lon, following.soldier.base.lat, FOLLOW_SCALE);
    }
    if (!front && serving(following.p, this.date)) return this.visit(following.p, this.date);
    if (!front && !town?.stage) return this.go(following.cell, { follow: following.p.id });
    const spot = front?.spot ?? this.whereabouts(town!);
    if (!spot) return;
    const camera = this.host.camera;
    if (camera.scale < CLOSE * 1.5) camera.flyTo(spot.lon, spot.lat, FOLLOW_SCALE);
    this.tracking = true;
    camera.track(spot.lon, spot.lat, 0);
    this.emit();
  }

  private burying?: { id: string; stage: Stage; rite: Rite };

  /** The burial of the followed one, on the day they are carried out. */
  private burialIn(stage: Stage): Rite | null {
    const p = this.following?.p;
    if (!p || p.death === null || !today(p.death, stage.weather.when) || !buried(p) || livesAt(p, p.death) !== stage.place.cell) return null;
    if (this.burying?.id !== p.id || this.burying.stage !== stage) this.burying = { id: p.id, stage, rite: funeralRite(stage.families, stage.ground, p) };
    return this.burying.rite;
  }

  /** Where the followed person, or their grave, is on the map. */
  private whereabouts(town: Town): Spot | null {
    const stage = town.stage, p = this.following?.p;
    if (!stage || !p) return null;
    const front = this.front();
    if (front) return front.spot;
    if (deadAt(p, this.date)) {
      const rite = this.burialIn(stage);
      const bier = rite && this.minute < rite.ends ? bierAt(stage.ground, rite, this.minute) : null;
      const at = bier ? stage.ground.project(bier.u, bier.v) : town.art?.burial(p);
      return at ? fromArt(town.spot, at.x, at.y - 6) : town.spot;
    }
    const w = stage.people.get(p.id);
    return w ? fromArt(town.spot, w.x, w.y - 9) : null;
  }

  /** Blesses or curses a person: an act of the history, after which their life is what the acts say. */
  async lay(p: Life, fate: FateKind): Promise<ActResult> {
    const { history } = this.host;
    const register = this.register;
    const cell = livesAt(p, history.status.year);
    const stage = this.following?.stage;
    const { origin, line, generation, member } = p;
    const result = await history.act({
      kind: 'fate',
      cell,
      person: { origin, line, generation, member },
      fate,
      name: p.name,
      place: stage && cell === stage.place.cell ? (stage.place.settlement?.name ?? '') : '',
      ...(p.notable ? { notable: p.notable.id } : {}),
    });
    if (!result.ok) return result;
    this.families.use(history.snapshot.acts);
    register.reconcile(this.families);
    if (p.notable) {
      const record = await history.notable?.(p.notable.id);
      if (record) register.updateNotable(record);
    }
    if (this.following?.p.id === p.id) {
      this.following.p = register.get(p.id) ?? this.following.p;
      this.following.stage.selected = this.following.p;
    }
    this.emit();
    return result;
  }

  // ---------------------------------------------------------------- in the ranks

  /** The battles with a story that are on show. */
  private battles(): { story: string; cell: number; spot: Spot; battle: Siege | Field }[] {
    const found: { story: string; cell: number; spot: Spot; battle: Siege | Field }[] = [];
    for (const town of this.visible) if (town.war?.battle.plot) found.push({ story: storyOf(town.cell, town.war.battle), cell: town.cell, spot: town.spot, battle: town.war.battle });
    for (const f of this.afield) found.push({ story: f.key, cell: f.art.battle.war.met, spot: f.spot, battle: f.art.battle });
    return found;
  }

  /** What history wrote of a battle on show. A town that is only near the fighting has no record of its own. */
  private recordOf({ cell, battle }: { cell: number; battle: Siege | Field }): Battle | undefined {
    return this.host.shown().battles?.findLast((b) => b.year === battle.war.fought && (battle instanceof Field ? b.met : b.cell) === cell);
  }

  /** Where in a province the armies met that fought in the open there. */
  fieldOf(met: number): Spot {
    const city = this.host.cityAt(met);
    return fieldSpot(this.geography, this.host.earth, met, city?.id ?? hamlet(met), city?.population ?? 0);
  }

  /**
   * The places of someone's road to a war, or home from it, for showing on the map, or null. The road
   * is told from their house outward, in parts each walked as one: whoever marched with the attackers
   * goes to where the army set out from, and on by the army's own way.
   */
  roadOf(p: Life, s: Service, home: boolean): Place[][] | null {
    const cells = roadOf(p, s, home);
    if (!cells) return null;
    if (home) cells.reverse();
    const field = s.repelled ? s.met : undefined;
    const places = cells.map((cell): Place => {
      const { lon, lat } = cell === field ? this.fieldOf(cell) : this.spotOf(cell);
      return { cell, lon, lat };
    });
    const fought = s.attacking ? this.host.shown().battles?.find((b) => b.year === s.from && b.cell === s.cell && b.from === s.march) : undefined;
    if (!fought || fought.from === fought.cell) return [places];
    const army = armyStops(fought, (cell) => this.spotOf(cell));
    return places[0].cell === army[0].cell ? [army] : [[places[0], army[0]], army];
  }

  /** The road someone followed is on, if they are away at a war or have just come back from one. */
  newRoad(id: string): { p: Life; service: Service; home: boolean } | null {
    const p = this.register.get(id);
    const year = this.close ? Math.max(this.date, this.host.history.status.year) : this.host.history.status.year;
    const service = p?.served;
    if (!p || !service || year < service.from || deadAt(p, year)) return null;
    if (serving(p, year) === service) return { p, service, home: false };
    return year >= service.until && year < service.until + JUST_HOME ? { p, service, home: true } : null;
  }

  /** Lets go of someone while their journey is shown on the map, keeping hold of who they are. */
  leave(p: Life): void {
    const stage = this.followed;
    if (stage && this.following?.p.id === p.id) this.register.remember(p, stage.families, stage.place);
    this.unfollow();
  }

  /** The one followed, if they are to be seen in a battle on show: picked out of it, or serving in it. */
  front(): Front | null {
    const following = this.following;
    if (!following) return null;
    const { p, soldier } = following;
    const army = soldier ? null : serving(p, this.date);
    if (!soldier && !army) return null;
    for (const shown of this.battles()) {
      const { battle } = shown;
      let side: SideName, index: number | null | undefined;
      if (soldier) {
        if (shown.story !== soldier.story) continue;
        ({ side, index } = soldier);
      } else {
        const record = this.recordOf(shown);
        if (record?.year !== army!.from || record.cell !== army!.cell) continue;
        side = sideOf(army!);
        if (army === p.served) {
          let places = this.enrolled.get(battle);
          if (!places) this.enrolled.set(battle, (places = new Map()));
          index = places.get(p.id);
          if (index === undefined) places.set(p.id, (index = enrol(battle, side, p.key, fellIn(p, army!))));
          if (index === null) continue;
        }
      }
      const t = this.warClock - battle.since;
      // A ruler there in person commands; anyone else stands in the ranks.
      const at = index === undefined || index === null ? battle.units(t, 1).find((u) => u.kind === 'chief' && u.side === side) : battle.stand(side, index, t);
      if (!at) continue;
      const y = at.y - at.lift;
      const chapter = battle.chapter(t);
      const broken = Boolean(battle.blow && t >= battle.blow.at);
      return {
        spot: fromArt(shown.spot, at.x, y - 9),
        base: shown.spot,
        x: at.x,
        y,
        down: 'state' in at && at.state === 'down',
        line: battle instanceof Field ? fieldLine(battle.war, { chapter, broken }) : warLine(battle.war, { chapter, walled: battle.walled, broken }),
      };
    }
    return null;
  }

  /** The soldier under a point of the screen, in any battle on show. */
  pickSoldier(x: number, y: number): Soldier | null {
    const z = this.z;
    if (z < AWAY / ART_PER_DEGREE || this.host.past()) return null;
    let best: Soldier | null = null;
    let near = 8;
    for (const shown of this.battles()) {
      if (!this.recordOf(shown)) continue;
      const [sx, sy] = this.at(shown.spot);
      const lx = (x - sx) / z, ly = (y - sy) / z;
      for (const u of shown.battle.units(this.warClock - shown.battle.since, 1)) {
        if (u.side === 'none' || (u.index === undefined && u.kind !== 'chief')) continue;
        const d = Math.hypot(lx - u.x, ly - (u.y - u.lift - 5));
        if (d >= near) continue;
        near = d;
        best = { story: shown.story, base: shown.spot, side: u.side, index: u.index };
      }
    }
    return best;
  }

  /** Follows who a soldier in the picture is: a real person called to that battle, who fared as that one does. */
  async enlist(soldier: Soldier): Promise<void> {
    const shown = this.battles().find((b) => b.story === soldier.story);
    const record = shown && this.recordOf(shown);
    if (!shown || !record) return;
    const { history } = this.host;
    const { side, index } = soldier;
    const attacking = side === 'foe';
    const home = await history.place(attacking ? record.from : record.cell);
    const commander = attacking ? record.leader : record.lord;
    const named = index === undefined && commander !== undefined ? await history.notable?.(commander) : undefined;
    if (!this.alive) return;
    this.families.use(history.snapshot.acts);
    this.families.recall(history.events, history.snapshot.acts, history.snapshot.battles, history.snapshot);
    let p: Life | undefined;
    if (index === undefined) p = named ? this.families.notable(named, home.culture) : undefined;
    else {
      const falls = shown.battle.roll.fallsAt(side, index) < Infinity;
      const levy = this.families.levy(home, record.year, record.cell, attacking);
      const alike = levy.filter((m) => (m.struck === 'battle') === falls);
      const pool = alike.length ? alike : levy;
      p = pool[mix(record.cell, index) % pool.length];
      if (p) ordain(shown.battle, side, index, p.key, p.struck === 'battle');
    }
    if (!p) return;
    this.register.remember(p, this.families, home);
    // A field has no town of its own, so the person's home stands behind what is said of them.
    const base = this.towns.get(shown.battle instanceof Field ? home.cell : shown.cell);
    if (base?.stage) this.take(base, p, soldier);
    else this.go(home.cell, { follow: p.id, at: shown.spot, soldier });
  }

  // ---------------------------------------------------------------- time

  setPace(i: number): void {
    i = Math.max(0, Math.min(SPEEDS.length - 1, i));
    const next = SPEEDS[i];
    if (!next.years && this.speed.years) {
      // Back from the lapse: the date, the sky and everyone's day line up with the towns again.
      this.date = Math.max(this.date, this.host.history.status.year);
      this.newDay(true);
    }
    if (i) this.resume = i;
    this.pace = i;
    this.failure = '';
    this.emit();
  }

  togglePause(): void {
    this.setPace(this.pace ? 0 : this.resume);
  }

  /** Brings every town's sky, and if asked everyone's plans, up to the date on show. */
  private newDay(plans: boolean): void {
    for (const town of this.towns.values()) {
      const stage = town.stage;
      if (!stage) continue;
      stage.date = this.date;
      if (plans) stage.dawn();
      stage.look();
    }
  }

  private pass(dt: number): void {
    const { history } = this.host;
    if (!this.close) {
      // From higher up the history may be running: the towns keep its date, in daylight.
      this.date = history.status.year;
      this.minute += dt;
      if (this.minute > 17.5 * 60 || this.minute < 7.5 * 60) this.minute = 8 * 60;
      return;
    }
    if (this.target) return;
    const skip = this.following?.stage.skip;
    if (skip) {
      this.following!.stage.skip = undefined;
      this.date = Math.max(this.date, skip.date);
      this.minute = skip.minute;
      this.newDay(true);
      this.find();
    }
    const speed = this.speed;
    // Back from years racing by, people still have the plans of the day they were left on.
    if (!speed.years) {
      for (const town of this.towns.values()) {
        if (!town.stage) continue;
        town.stage.date = this.date;
        town.stage.dawn();
      }
    }
    if (speed.years) {
      const world = history.status.year;
      const before = this.date;
      this.date = Math.min(this.date + speed.years * dt, world + stepAt(world));
      // While years race, keep the towns in daylight with people about.
      this.minute += dt * 25;
      if (this.minute > 17.5 * 60 || this.minute < 7.5 * 60) this.minute = 7.5 * 60;
      if (speed.years < 1 && Math.floor(before * 365) !== Math.floor(this.date * 365)) this.newDay(false);
    } else if (speed.minutes) {
      this.minute += dt * speed.minutes;
      if (this.minute >= 1440) {
        const days = Math.floor(this.minute / 1440);
        this.minute %= 1440;
        this.date += days / yearDays(this.date);
        this.newDay(true);
      }
    }
    const target = this.advancing ? null : nextTarget(this.date, yearsPerSecond(speed), history.status.year);
    if (target !== null) void this.advance(target);
  }

  private async advance(target: number): Promise<void> {
    const { history } = this.host;
    const register = this.register;
    this.advancing = true;
    try {
      const before = history.status.year;
      await history.advanceTo(target);
      if (!this.alive) return;
      if (history.status.year <= before) {
        this.pace = 0;
        this.failure = 'History has not been written beyond this year.';
        this.emit();
        return;
      }
      const p = this.following?.p;
      if (p?.notable) {
        const record = await history.notable?.(p.notable.id);
        if (record) register.updateNotable(record);
      }
      this.changes++;
    } catch (error) {
      this.pace = 0;
      this.failure = error instanceof Error ? error.message : String(error);
      this.emit();
    } finally {
      this.advancing = false;
    }
  }

  private news(now: number): void {
    const { history } = this.host;
    const events = history.events;
    const cell = this.focus?.cell;
    const tell = (year: number, text: string) => {
      const followed = this.notices.filter((n) => n.person || n.others);
      const local = this.notices.filter((n) => !n.person && !n.others);
      this.notices = [...followed, ...local.slice(-2), { id: ++this.serial, year, text, until: now + 7000 }];
    };
    if (!this.close || cell === undefined) this.read = events.length;
    for (; this.read < events.length; this.read++) {
      const e = events[this.read];
      // What the user did has its own card.
      if (e.act) continue;
      const near = e.cell >= 0 ? distanceKm(cell!, e.cell) : Infinity;
      if (near < 150 || (e.importance >= 2 && near < 600) || (e.cell < 0 && e.importance === 3)) tell(e.year, e.text);
    }
    // The followed are heard of from anywhere, as time passes; looking back is not time passing.
    const before = this.notices;
    // Not while a blow is landing, which the lines would stand in front of.
    const show = this.disasters.watching;
    if (!this.host.past() && !(show && show.t < 8)) {
      this.families.use(history.snapshot.acts);
      this.families.recall(events, history.snapshot.acts, history.snapshot.battles, history.snapshot);
      const year = this.close ? this.date : history.status.year;
      this.notices = this.tidings.hear(this.notices, this.register, this.families, year, now, this.following?.p);
    }
    const heard = this.notices !== before;
    const standing = this.notices.filter((n) => n.until > now);
    const gone = standing.length < this.notices.length;
    this.notices = standing;
    // Close up the panels are told several times a second anyway; from higher up only here.
    if (heard || gone) this.emit();
  }

  /** Takes a line of news down. */
  dismiss(id: number): void {
    this.notices = this.notices.filter((n) => n.id !== id);
    this.emit();
  }

  /** Follows a child of someone followed, and goes to wherever they live. */
  carryOn(id: string): Promise<void> {
    this.register.follow(id);
    return this.seek(id);
  }

  // ---------------------------------------------------------------- the towns in view

  /** The cells whose towns could show on screen, nearest the middle first. */
  private inView(): { cell: number; spot: Spot; away: number }[] {
    const camera = this.host.camera;
    const world = this.host.shown();
    const [west, north] = camera.toWorld(0, 0);
    const [, south] = camera.toWorld(0, camera.height);
    const across = camera.width / camera.scaleX;
    // A town's streets reach this far from its spot, in degrees of latitude, and the outskirts of the
    // greatest cities much further.
    const streets = 0.07;
    const reach = 0.7;
    const wide = reach / squash(camera.lat);
    const [fx, fy] = camera.focus;
    const found: { cell: number; spot: Spot; away: number }[] = [];
    const top = cellAt(west - wide, Math.min(89.9, north + reach));
    const columns = Math.ceil((across + wide * 2) / 0.25) + 1;
    const rows = Math.ceil((north - south + reach * 2) / 0.25) + 1;
    for (let dy = 0; dy < rows; dy++) {
      for (let dx = 0; dx < columns; dx++) {
        const cell = cellIndex(cellX(top) + dx, cellY(top) + dy);
        if (cell < 0) continue;
        const city = this.host.cityAt(cell);
        if (!city && !(world.cells.population[cell] >= 1)) continue;
        // A village whose fields are being fought over is not to be seen, unless someone there is followed.
        if (!city && this.fought.has(cell) && this.following?.cell !== cell && this.target?.cell !== cell) continue;
        const spot = this.spotOf(cell);
        const [x, y] = this.at(spot);
        const margin = Math.max(streets, city ? townReach(city.population, world.year) * 1.3 : 0) * camera.px;
        if (x < -margin || x > camera.width + margin || y < -margin || y > camera.height + margin) continue;
        found.push({ cell, spot, away: Math.hypot(x - fx, y - fy) });
      }
    }
    return found.sort((a, b) => a.away - b.away);
  }

  private sprawl(town: Town, year: number): Sprawl {
    const city = this.host.cityAt(town.cell);
    const whole = city && !city.ruined && !city.scorched;
    return {
      id: town.cell,
      lon: town.spot.lon,
      lat: town.spot.lat,
      reach: whole ? townReach(city.population, year) : 0,
      seed: city ? roll(city.id, 5) : 0,
      ground: town.stage!.ground,
      weather: town.stage!.weather,
    };
  }

  private town(cell: number, spot: Spot): Town {
    let town = this.towns.get(cell);
    if (!town) {
      town = { cell, spot, stage: null, art: null, born: 0, said: '', seen: -1, asked: -1e9, waiting: false, job: null, used: 0, war: null, read: '', ordeal: null, revolt: null };
      this.towns.set(cell, town);
    }
    return town;
  }

  /** Reads what war a town is in whenever the world or the town has changed. */
  private war(town: Town, world: WorldSnapshot): SiegeArt<Siege> | null {
    const stage = town.stage!;
    const read = `${this.changes}:${world.year}:${world.acts?.length ?? 0}:${town.said}`;
    if (town.read === read && stage.war === (town.war?.battle ?? null)) return town.war;
    const had = town.war?.battle;
    // A battle that harm is coming down on, or has, is left as it is to be seen through.
    if (had && (this.coming || this.stories.get(storyOf(town.cell, had))?.blow)) {
      stage.war = had;
      return town.war;
    }
    town.read = read;
    const ground = stage.ground;
    const info = ground.radius > 0 && !ground.ruined && stage.place.population > 0 ? warAt(world, town.cell, world.year, stage.place.techniques) : null;
    if (!info) town.war = null;
    // The same war in the same streets is laid out the same way, so it need not be again.
    else if (!had || had.ground !== ground || JSON.stringify(had.war) !== JSON.stringify(info)) town.war = new SiegeArt(new Siege(info, ground));
    stage.war = town.war?.battle ?? null;
    return town.war;
  }

  /** The rising a town is to be seen going through, if it is `watched`. A fight for the town takes the stage from it. */
  private revolt(town: Town, watched: boolean, world: WorldSnapshot): RevoltArt | null {
    const stage = town.stage!;
    const ground = stage.ground;
    const of = watched && !stage.war?.plot && ground.radius > 0 && !ground.ruined && stage.place.population > 0 ? stage.place.uprising : undefined;
    if (!of) {
      stage.revolt = null;
      return null;
    }
    const had = town.revolt?.revolt;
    if (!had || had.ground !== ground || revoltOf(town.cell, had.of) !== revoltOf(town.cell, of)) town.revolt = new RevoltArt(new Revolt(of, ground), ground, risen(world, of));
    stage.revolt = town.revolt!.revolt;
    return town.revolt;
  }

  /**
   * What sickness or famine a town is to be seen living through, if it is `watched`: near enough to
   * see, with no harm of the user's being shown there. A fight for the town takes the stage from it.
   */
  private ordeal(town: Town, watched: boolean): OrdealArt | null {
    const stage = town.stage!;
    const ground = stage.ground;
    const open = watched && !stage.war?.plot && ground.radius > 0 && !ground.ruined && stage.place.population > 0;
    const of = open ? ordealsAt(stage.place)[0] : undefined;
    if (!of) {
      stage.ordeal = null;
      return null;
    }
    // The same one in the same streets is laid out the same way, so it need not be again.
    const had = town.ordeal?.ordeal;
    if (!had || had.ground !== ground || ordealOf(town.cell, had.of) !== ordealOf(town.cell, of) || had.of.dead !== of.dead) town.ordeal = new OrdealArt(new Ordeal(of, ground), ground);
    stage.ordeal = town.ordeal!.ordeal;
    return town.ordeal;
  }

  /** The battles in the open that are near enough to the screen to be seen. */
  private lookAfield(world: WorldSnapshot): void {
    const { camera, earth } = this.host;
    const z = this.z;
    this.afield = [];
    for (const battle of this.fought.values()) {
      const key = `field:${battle.met}:${battle.year}:${battle.winner}`;
      const margin = 1000 * z;
      const near = (spot: Spot, spare: number) => {
        const [x, y] = this.at(spot);
        return x > -spare && x < camera.width + spare && y > -spare && y < camera.height + spare;
      };
      let field = this.fields.get(key);
      if (!field) {
        // The spot is somewhere in the cell: only cells near the screen are worth searching.
        if (!near(this.spotOf(battle.met), margin + 4000 * z)) continue;
        const city = this.host.cityAt(battle.met);
        const spot = fieldSpot(this.geography, earth, battle.met, city?.id ?? hamlet(battle.met), city?.population ?? 0);
        const water = (x: number, y: number) => {
          const at = fromArt(spot, x, y);
          return !this.geography.onLand(at.lon, at.lat);
        };
        field = { key, spot, art: new SiegeArt(new Field(fieldAt(world, battle, atSea(earth, battle.met)), water)) };
        this.fields.set(key, field);
        if (this.fields.size > 12) this.fields.delete(this.fields.keys().next().value!);
      }
      if (near(field.spot, margin)) this.afield.push(field);
    }
  }

  /** Asks history about a town, and if what it says is new, starts painting it afresh. */
  private ask(town: Town, spot: Spot, now: number): void {
    const { history } = this.host;
    town.waiting = true;
    town.asked = now;
    const seen = this.changes;
    void history.place(town.cell).then(
      (place) => {
        town.waiting = false;
        if (!this.alive || this.towns.get(town.cell) !== town) return;
        const acts = history.snapshot.acts;
        if (this.disasters.early(town.cell, acts?.length ?? 0)) return;
        town.seen = seen;
        const text = said(place, acts?.length ?? 0) + spot.lon.toFixed(4);
        if (text === town.said) return;
        town.job = this.paint(town, spot, place, text);
      },
      () => {
        town.waiting = false;
      },
    );
  }

  private *paint(town: Town, spot: Spot, place: PlaceContext, text: string): Generator<void, void> {
    const { history, earth } = this.host;
    const register = this.register;
    const chosen = this.following?.cell === town.cell ? this.following.p.id : undefined;
    const stage = new Stage(place, earth, register, undefined, {
      past: pastOf(history.events, place.cell, place.year),
      families: this.families,
      acts: history.snapshot.acts ?? [],
      events: history.events,
      battles: history.snapshot.battles,
      world: history.snapshot,
      spot,
      unpeopled: true,
    });
    yield;
    yield* stage.populate();
    if (!town.stage) this.date = Math.max(this.date, history.status.year);
    stage.date = Math.max(place.year, this.date);
    stage.dawn();
    for (const w of stage.walkers) position(w, this.minute, stage.ground);
    yield;
    const land = landAt(earth, this.host.shown(), spot.lon, spot.lat);
    const art = new TownArt(stage.ground, stage.weather, snowOver(land.colour, earth, place.cell, stage.weather.season));
    const held = this.disasters.holds(town.cell);
    yield* art.build(town.art ?? undefined, held);
    const commit = () => {
      if (chosen && this.following?.p.id === chosen) {
        stage.select(register.get(chosen) ?? this.following.p);
        this.following = { cell: town.cell, stage, p: stage.selected!, soldier: this.following.soldier };
      }
      town.stage = stage;
      town.art = art;
      town.spot = spot;
      town.said = text;
      this.emit();
    };
    // A town that something is being done to keeps its old look until the blow lands.
    if (held) yield* this.disasters.take(town.cell, stage, (this.host.shown().cells.flood?.[town.cell] ?? 0) / 255, commit);
    else commit();
  }

  /** Gets towns ready for a few milliseconds: nearest first, one thing at a time. */
  private work(order: Town[], now: number): void {
    const until = performance.now() + (this.target || order.some((t) => this.disasters.holds(t.cell)) ? BUDGET * 2 : BUDGET);
    for (const town of order) {
      while (town.job) {
        const step = town.job.next();
        if (step.done) {
          town.job = null;
          if (!town.born) town.born = now;
        }
        if (performance.now() >= until) return;
      }
    }
  }

  private arrive(): void {
    const target = this.target;
    if (!target) return;
    const camera = this.host.camera;
    const town = this.towns.get(target.cell);
    // A wheel turned or a drag on the way there calls the visit off.
    if (!camera.flying) {
      const [x, y] = this.at(target.at ?? this.spotOf(target.cell));
      const [fx, fy] = camera.focus;
      if (camera.scale < CLOSE || Math.hypot(x - fx, y - fy) > 360) {
        this.target = null;
        this.emit();
        return;
      }
    }
    if (!town?.stage || town.job || camera.flying) return;
    const stage = town.stage;
    const p = target.follow ? (this.register.get(target.follow) ?? stage.people.get(target.follow)?.p) : target.meet ? stage.interesting() : undefined;
    this.target = null;
    if (p) this.take(town, p, target.soldier);
    else this.emit();
  }

  // ---------------------------------------------------------------- the frame

  /** One frame. Returns the picture to lay over the map, or null while the view is too high. */
  frame(now: number): Picture | null {
    const dt = this.last ? Math.max(0.001, Math.min(0.12, (now - this.last) / 1000)) : 0.016;
    this.last = now;
    this.frames++;
    const camera = this.host.camera;
    const px = camera.curl > 0 ? 0 : camera.px;
    const z = (this.z = px / ART_PER_DEGREE);
    const past = this.host.past();
    const close = !past && (this.target !== null || (this.close ? px > AWAY : px >= CLOSE));
    if (close !== this.close && !(this.target && !this.close && px < CLOSE)) {
      this.close = close;
      if (close) {
        this.date = this.arrived = this.host.history.status.year;
        this.read = this.host.history.events.length;
      } else this.notices = this.notices.filter((n) => n.person || n.others);
      this.host.closeChanged(close);
      this.emit();
    }
    // Far enough up there is nothing to see of anyone, so nobody is followed.
    if (px < APPEAR && this.following && !this.target) this.unfollow();
    if (this.target && past) this.target = null;
    // From high up, or looking back, there is nothing left to watch.
    if (past || px < APPEAR) this.disasters.end();
    else this.disasters.update(now, this.host.history.status.year, this.host.history.snapshot.acts);
    // Gone up and away: whatever was being watched is told afresh on coming back.
    if (px < APPEAR && !this.target) this.stories.clear();
    if (px < PREPARE && !this.target) {
      this.visible = [];
      this.afield = [];
      this.news(now);
      return null;
    }

    const order: Town[] = [];
    this.fought = meetings(this.host.shown().battles, this.host.shown().year);
    const wanted = this.inView();
    if (this.target && !wanted.some((t) => t.cell === this.target!.cell)) {
      wanted.push({ cell: this.target.cell, spot: this.spotOf(this.target.cell), away: 0 });
    }
    if (this.target) wanted.sort((a, b) => Number(b.cell === this.target!.cell) - Number(a.cell === this.target!.cell));
    // A town something is happening to stays where it was, even if history has moved its people away.
    for (const held of this.disasters.held()) {
      const found = wanted.find((t) => t.cell === held.cell);
      if (found) found.spot = held.spot;
      else wanted.unshift({ ...held, away: 0 });
    }
    let asking = 0;
    for (const town of this.towns.values()) if (town.waiting) asking++;
    this.visible = [];
    for (const { cell, spot: there } of wanted.slice(0, KEPT)) {
      const town = this.town(cell, there);
      // Streets already drawn do not shuffle a few steps when what stands there is called something else.
      const spot = beside(town.spot, there) ? town.spot : there;
      town.used = this.frames;
      order.push(town);
      this.visible.push(town);
      // The past is only a picture of numbers: towns keep their last look until the present returns.
      const stale = town.seen !== this.changes || town.spot !== spot;
      const patient = this.disasters.holds(cell) ? 120 : this.following?.cell === cell || order.length === 1 ? 450 : 1500;
      if (!past && stale && !town.waiting && !town.job && asking < 3 && now - town.asked > patient) {
        asking++;
        this.ask(town, spot, now);
      }
    }
    if (this.towns.size > KEPT) {
      for (const town of [...this.towns.values()].sort((a, b) => a.used - b.used)) {
        if (this.towns.size <= KEPT || town.used === this.frames) break;
        this.towns.delete(town.cell);
      }
    }
    this.work(order, now);
    this.arrive();
    this.pass(dt);
    this.news(now);
    if (now - this.spoke > 200 && (this.close || this.following)) {
      this.spoke = now;
      this.emit();
    }

    if (px < APPEAR) {
      this.afield = [];
      return null;
    }
    this.lookAfield(this.host.shown());
    const picture = this.draw(now, dt, z);
    this.takeIn();
    if (this.following && this.frames < this.awaiting && !camera.flying) {
      const front = this.front();
      if (front) {
        this.awaiting = 0;
        this.tracking = true;
        camera.track(front.spot.lon, front.spot.lat, 0);
        this.emit();
      }
    }
    const escort = this.escort;
    // Let go by a drag, a flight or the view going up.
    if (escort && (!camera.tracked || this.following || !this.close)) this.escort = null;
    else if (escort && !escort.w.gone) {
      const spot = fromArt(escort.town.spot, escort.w.x, escort.w.y - 9);
      camera.track(spot.lon, spot.lat, dt);
    }
    if (this.following && this.tracking) {
      // A drag or a pan lets go of them.
      if (!camera.tracked) {
        this.tracking = false;
        this.emit();
      } else if (!this.speed.years) {
        const town = this.towns.get(this.following.cell);
        const spot = this.front()?.spot ?? (town && this.whereabouts(town));
        if (spot) camera.track(spot.lon, spot.lat, dt);
      }
    }
    return picture;
  }

  private draw(now: number, dt: number, z: number): Picture | null {
    const camera = this.host.camera;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const image = (this.image ??= canvas(1, 1));
    const width = Math.round(camera.width * dpr), height = Math.round(camera.height * dpr);
    if (image.width !== width || image.height !== height) {
      image.width = width;
      image.height = height;
    }
    const c = image.getContext('2d');
    if (!c) return null;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, width, height);
    const world = this.host.shown();
    const calm = this.speed.years > 0 && this.close;
    const month = Math.floor((((this.date % 1) + 1) % 1) * 12) + 1;
    const country = (this.country ??= new Countryside(this.host.earth));
    const covered = country.draw(c, camera, world, month, now, dpr, 4);
    country.drawRoutes(c, camera, world.routes, dpr);

    // Night and weather fall over the whole country at once.
    const weather = this.focus?.stage.weather ?? (this.afield.length ? this.skyAt(this.afield[0].art.battle.war.met) : undefined);
    const lamps = this.host.layer() === 'night';
    const sky = weather && !calm && this.close ? skyLight(this.minute, weather) : { night: 0, warm: 0 };
    const night = lamps ? 0.58 : sky.night;
    // The night layer shows an evening's lights whatever the hour.
    const lampHour = lamps && weather ? Math.min(1439, weather.dusk + 60) : this.minute;
    // Lights are painted apart, a town at a time as the towns are, and laid over the dark.
    let shine: CanvasRenderingContext2D | null = null;
    if (night > 0.08) {
      const glows = (this.glows ??= canvas(1, 1));
      if (glows.width !== width || glows.height !== height) {
        glows.width = width;
        glows.height = height;
      }
      shine = glows.getContext('2d');
      shine?.setTransform(1, 0, 0, 1, 0, 0);
      shine?.clearRect(0, 0, width, height);
    }

    // North first, so that what stands further south stands in front.
    const towns = this.visible.filter((t) => t.art && t.stage).sort((a, b) => b.spot.lat - a.spot.lat);
    const place = (town: Town) => {
      const [x, y] = this.at(town.spot);
      c.setTransform(dpr * z, 0, 0, dpr * z, Math.round(x * dpr), Math.round(y * dpr));
      // Where history has since moved the people elsewhere, the old streets fade out rather than vanish.
      const empty = !this.host.cityAt(town.cell) && !(this.host.shown().cells.population[town.cell] >= 1);
      const gone = empty || !beside(this.spotOf(town.cell), town.spot) ? this.disasters.leaving(town.cell) : 1;
      c.globalAlpha = Math.min(1, Math.max(0, (now - town.born) / 260)) * gone;
      c.imageSmoothingEnabled = z * dpr < 1;
      return { x0: -x / z, y0: -y / z, x1: (camera.width - x) / z, y1: (camera.height - y) / z, z };
    };
    for (const town of towns) {
      place(town);
      town.art!.drawGround(c);
    }
    country.drawOutskirts(c, camera, towns.map((t) => this.sprawl(t, world.year)), now, dpr, 4);
    const moving = this.close ? this.speed.minutes > 0 || this.speed.years > 0 : true;
    if (moving) this.warClock += dt;
    this.fall();
    const told = { clock: this.warClock, dt, moving, arrived: !camera.flying && !this.target, now };
    const lit: { spot: Spot; art: { lights(c: Brush): void } }[] = [];
    // Battles in the open take their turn among the towns, north first.
    const open = [...this.afield].sort((a, b) => b.spot.lat - a.spot.lat);
    const drawField = ({ key, spot, art }: Afield) => {
      const [x, y] = this.at(spot);
      c.setTransform(dpr * z, 0, 0, dpr * z, Math.round(x * dpr), Math.round(y * dpr));
      c.globalAlpha = 1;
      c.imageSmoothingEnabled = z * dpr < 1;
      const battle = art.battle;
      const story: Story = this.stories.follow(key, battle, world.year - battle.war.fought, told);
      art.at(story.t, calm || !this.close ? 1 : lightAt(this.minute, this.skyAt(battle.war.met)));
      art.under(c);
      for (let row = 0; row < ROWS; row++) art.row(c, row);
      art.over(c);
      lit.push({ spot, art });
    };
    const following = this.following;
    // One who stands in the ranks is not also about the streets.
    const ranked = this.front() ? following?.p.id : undefined;
    for (const town of towns) {
      while (open.length && open[0].spot.lat > town.spot.lat) drawField(open.shift()!);
      const seen = place(town);
      const stage = town.stage!;
      // From high up a person is less than a dot.
      const walkers: Walker[] = z < 0.3 ? [] : ranked ? stage.walkers.filter((w) => w.p.id !== ranked) : stage.walkers;
      stage.minute = this.minute;
      stage.date = this.date;
      if (moving || following?.cell === town.cell) for (const w of walkers) position(w, this.minute, stage.ground);
      const selected = following && !ranked && following.cell === town.cell ? stage.people.get(following.p.id) : undefined;
      const harm = this.disasters.veil(town.cell);
      const other: Veil | null = harm ?? this.waters.veil(stage.ground, (world.cells.flood?.[town.cell] ?? 0) / 255, now / 1000);
      const veils: Veil[] = [];
      const war = this.war(town, world);
      const siege = war?.battle;
      if (siege?.plot) this.stories.follow(storyOf(town.cell, siege), siege, world.year - siege.war.fought!, told);
      const t = siege ? this.warClock - siege.since : 0;
      town.art!.breach(siege ? siege.breached(t) : []);
      const reach = (stage.ground.radius + 20) * 23;
      const near = z >= 0.2 && seen.x0 < reach && seen.x1 > -reach && seen.y0 < reach / 2 && seen.y1 > -reach / 2;
      const revolt = this.revolt(town, near && !harm, world);
      const ordeal = this.ordeal(town, near && !harm && !revolt);
      if (ordeal) {
        const { of } = ordeal.ordeal;
        const story = this.stories.follow(ordealOf(town.cell, of), ordeal.ordeal, world.year - of.year, told);
        ordeal.at(story.t, following?.cell === town.cell ? following.p.key : null);
        veils.push(ordeal);
      }
      if (revolt) {
        const { of } = revolt.revolt;
        const story = this.stories.follow(revoltOf(town.cell, of), revolt.revolt, world.year - of.year, told);
        revolt.at(story.t, following?.cell === town.cell ? following.p.key : null);
        veils.push(revolt);
        lit.push({ spot: town.spot, art: revolt });
      }
      // A battle goes under whatever else is happening to the town, so that both are seen.
      if (war && near) {
        war.keep = this.following?.p.id;
        war.at(t, calm || !this.close ? 1 : lightAt(this.minute, stage.weather));
        veils.push(war);
        lit.push({ spot: town.spot, art: war });
      }
      if (other) veils.push(other);
      let shining;
      if (shine && !harm) {
        shine.setTransform(c.getTransform());
        shine.globalAlpha = c.globalAlpha;
        shine.imageSmoothingEnabled = c.imageSmoothingEnabled;
        shining = { c: shine, minute: lampHour, weather: lamps ? weather! : stage.weather, residents: stage.walkers };
      }
      // What the town keeps today, unless something has driven it from the streets.
      const feast = near && !harm && !revolt && !siege?.plot && !this.speed.years ? stage.feasts().today : null;
      if (feast) {
        const dressed = festivalVeil(stage.ground, feast, this.minute, this.warClock);
        veils.push(dressed);
        lit.push({ spot: town.spot, art: dressed });
      }
      if (near && !harm) {
        // The day's weddings and burials, and the burial of the followed one whoever is there to walk in it.
        const { rites, graves } = stage.gatherings();
        const own = following?.cell === town.cell ? this.burialIn(stage) : null;
        const all = own ? [...rites.filter((r) => r.kind !== 'funeral' || r.key !== own.key), own] : rites;
        const gathered = riteVeil(stage.ground, all, graves, this.minute);
        if (gathered) veils.push(gathered);
      }
      town.art!.draw(c, seen, walkers, this.minute, selected, dt, calm, stage.weather, veils, shining);
    }
    for (const field of open) drawField(field);
    c.globalAlpha = 1;

    const wash = (colour: string) => {
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = colour;
      c.fillRect(0, 0, width, height);
      c.globalCompositeOperation = 'source-over';
    };
    // The low sun of morning and evening, then the dark.
    if (!lamps && sky.warm > 0.005) wash(`rgba(255, 128, 46, ${sky.warm})`);
    if (night > 0) {
      wash(`rgba(27, 39, 66, ${night})`);
      country.drawLamps(c, lampHour, smooth(0.08, 0.36, night));
      if (shine) {
        c.globalAlpha = smooth(0.08, 0.36, night);
        c.drawImage(shine.canvas, 0, 0);
        c.globalAlpha = 1;
      }
      for (const { spot, art } of lit) {
        const [x, y] = this.at(spot);
        c.setTransform(dpr * z, 0, 0, dpr * z, Math.round(x * dpr), Math.round(y * dpr));
        c.globalAlpha = 1;
        art.lights(c);
      }
      c.globalAlpha = 1;
    }
    if (!calm && this.close && weather && (weather.sky === 'Rain' || weather.sky === 'Snow')) {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = '#81959b24';
      c.fillRect(0, 0, camera.width, camera.height);
      const rain = weather.sky === 'Rain';
      c.fillStyle = rain ? '#d8dfdf80' : '#f2edde';
      const seconds = now / 1000;
      for (let i = 0; i < 160; i++) {
        const h = mix(i, 77);
        const x = (((h % 1531) + seconds * 10) % 1531) / 1531 * camera.width;
        const y = ((((h >>> 11) % 991) + seconds * (rain ? 250 : 32)) % 991) / 991 * camera.height;
        c.fillRect(x, y, rain ? 1.2 : 2.4, rain ? 11 : 2.4);
      }
    }
    this.disasters.sky(c, { width: camera.width, height: camera.height, dpr, z, at: (spot) => this.at(spot) });
    const front = this.front();
    if (front) {
      const [x, y] = this.at(front.base);
      c.setTransform(dpr * z, 0, 0, dpr * z, Math.round(x * dpr), Math.round(y * dpr));
      c.globalAlpha = 1;
      markSoldier(c, front, z);
    } else if (following) {
      const town = towns.find((t) => t.cell === following.cell);
      if (town) {
        place(town);
        c.globalAlpha = 1;
        const w = town.stage!.people.get(following.p.id);
        const dead = deadAt(following.p, this.date);
        const own = dead ? this.burialIn(town.stage!) : null;
        // A procession they walk in, or are carried in, is shown whole.
        const rite = dead ? (own && this.minute < own.ends ? own : null) : w?.plan[w.index].kind === 'travel' ? w.plan[w.index].rite : null;
        const others = town.stage!.walkers.filter((o) => o !== w);
        const bier = rite ? showProcession(c, town.stage!.ground, rite, this.minute, others, (o) => town.art!.drawOver(c, o, this.minute)) : null;
        if (dead && bier) town.art!.mark(c, bier);
        else if (dead) town.art!.drawGrave(c, following.p);
        else if (w) town.art!.drawChosen(c, w, this.minute, town.stage!.housemates(), night);
      }
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    const [jx, jy] = this.disasters.shake(z);
    if (jx || jy) c.drawImage(image, jx * dpr, jy * dpr);

    const layer = this.host.layer();
    // Over a layer of colour the houses let it show through.
    const strength = layer === 'natural' || layer === 'night' ? 1 : 0.74;
    const alpha = smooth(APPEAR, SOLID, camera.px) * strength;
    return { image, alpha, opaque: covered && alpha >= 1 };
  }

  /** What the frame last drew, for measuring and for tests. */
  get stats() {
    let people = 0, drawn = 0;
    for (const town of this.visible) {
      people += town.stage?.walkers.length ?? 0;
      drawn += town.art?.drawn ?? 0;
    }
    return { towns: this.visible.filter((t) => t.art).length, wanted: this.visible.length, people, drawn };
  }

  dispose(): void {
    this.alive = false;
    this.listeners.clear();
    this.towns.clear();
    this.fields.clear();
    this.stories.clear();
    this.visible = [];
    this.afield = [];
    this.following = null;
    this.target = null;
  }
}
