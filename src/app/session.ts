/**
 * What the interface knows and can do, apart from drawing it. The `Shell` lives as long as the
 * page; a `Session` is one world being watched. Components read these and call their methods.
 */
import type { AtlasMap } from '../atlas/map.ts';
import { ATLAS_SCALE, Camera, MAX_SCALE, wrapLon } from '../atlas/camera.ts';
import { mapColours } from '../atlas/colours.ts';
import type { Layer, Rgb } from '../atlas/layers.ts';
import type { Earth } from '../shared/earth.ts';
import { geographyOf } from '../shared/geography.ts';
import { cellLat, cellLon, distanceKm } from '../shared/grid.ts';
import { FATES, reachKm } from '../shared/acts.ts';
import { formatYear, stepLength, TODAY } from '../shared/time.ts';
import { FRESH_YEARS } from '../shared/war.ts';
import type { CreateRegister, Register } from '../shared/street.ts';
import type { ActPreview, ActRecord, ActResult, Body, ChronicleEvent, CityInfo, CreateHistoryClient, CultureInfo, EventKind, FaithInfo, FateKind, HistoryClient, HistoryStatus, HistoryUpdate, Mode, Obituary, Pace, PlaceContext, PolityInfo, TeachOption, WorldSnapshot } from '../shared/world.ts';
import { Sound } from '../sound/sound.ts';
import type { Focus, SpaceScene } from '../space/scene.ts';
import { Backdrop, prefersStill } from './backdrop.ts';
import { Checkpoints } from './checkpoints.ts';
import { Keyframes, type Keyframe } from './keyframes.ts';
import { factsOf, type WorldFacts } from './miniature.ts';
import { download, fileName, fromFile, toFile } from './parcel.ts';
import { CityRecord } from './records.ts';
import { GROUP_RGB, POWERS, freshPlan, groupOf, inRange, townAt, toAct, type BarKind, type Plan, type Range } from './powers.ts';
import { choicesOf, rootingFor, type Choice } from './follow.ts';
import type { Rooting } from './rooting.ts';
import type { Hit } from './search.ts';
import { Series } from './series.ts';
import type { Shared } from './share.ts';
import { inPlace, type Codec } from './squeeze.ts';
import { noRoom, type Parent, type SavedWorld, type Vault, type WorldMeta } from './storage.ts';
import { insets, PHONE } from './insets.ts';
import type { Journey } from './journey.ts';
import { SitBack } from './sitback.ts';
import { Store } from './store.ts';
import { APPEAR, CLOSE, NearView, alignRegister, askAfterNotables, createHistoryClient, createRegister, dateRegister } from './wiring.ts';

/** A greater rock sounds larger and lower. */
const METEOR_WEIGHT = { city: 0.88, country: 1, extinction: 1.22 };

export { Store };

export type CardKind = 'state' | 'faith' | 'culture';
export type Sheet = 'wars' | 'stats' | 'people' | 'help' | 'menu' | 'compare' | 'otherwise' | 'tale';
export type Importance = 1 | 2 | 3;

/** Gone from the Earth: which world, which settlement the view is down at, and what was pointed out there. */
export interface Away {
  body: Body;
  settlement: string | null;
  focus: Focus | null;
}

export interface Selection {
  cell: number;
  lon: number;
  lat: number;
  /** The full account of the place. It arrives a moment after the click, and not at all in the past. */
  place: PlaceContext | null;
}

/** The colour of the ripple an event sends over the map. */
const EVENT_COLORS: Partial<Record<EventKind, Rgb>> = {
  war: [226, 92, 72],
  collapse: [226, 92, 72],
  revolution: [226, 92, 72],
  plague: [176, 140, 220],
  famine: [214, 170, 96],
  disaster: [214, 170, 96],
  faith: [150, 200, 255],
  climate: [80, 220, 230],
  space: [196, 168, 255],
  act: GROUP_RGB.wrath,
  treaty: [132, 214, 150],
  trade: [240, 196, 110],
};
const GOLD: Rgb = [255, 214, 107];

/** Where a click on a battle comes down to: among the houses, with people to be told apart. */
const WATCH_SCALE = CLOSE * 2;

/** The least seconds between autosaves while history moves on, so that a reload loses little. */
const AUTOSAVE_SECONDS = 5;
/** A save stalls the page for a moment, so after one that took long the next waits this many times as long. */
const AUTOSAVE_REST = 40;
/** The longest wait between autosaves, and the wait for a change that leaves the date as it was. */
const AUTOSAVE_LONGEST = 40;
/** How long a deleted world can be had back. */
const UNDO_MS = 10_000;

export class Session {
  /** The date and the pace: changes many times a second. */
  readonly clock = new Store();
  /** The world on show changed. */
  readonly world = new Store();
  /** Panels, the chosen place, the layer and the like. */
  readonly ui = new Store();
  readonly chronicle = new Store();

  readonly id: string;
  readonly seed: string;
  readonly keyframes: Keyframes;
  readonly series: Series;
  /** Engine saves along the way, for going back (see `branch.ts`). */
  readonly checkpoints: Checkpoints;
  /** Set on a branch: the world it was made from, and the year. */
  readonly parent?: Parent;
  /** What the user calls this world, if they have named it. */
  name?: string;
  /** The banner of a branch just made is up. */
  fresh = false;
  /** The past is being run again to make checkpoints for a world saved without them (see `rebuild.ts`). */
  rebuilding: { year: number; target: number } | { error: string } | null = null;
  status: HistoryStatus;
  /** The present. */
  live: WorldSnapshot;
  /** What the map shows: the present, or a keyframe while the timeline is dragged back. */
  shown: WorldSnapshot;
  layer: Layer = 'natural';
  /** Whether the map of states paints them by the camp they are in. */
  camps = false;
  /** On the map of trade: the good shown alone, by its place in the list of goods, or all of them. */
  good: number | null = null;
  chronicleOpen = false;
  sheet: Sheet | null = null;
  /** The war the Wars sheet was opened to tell of, if one in particular. */
  warFocus: number | null = null;
  selection: Selection | null = null;
  card: { kind: CardKind; id: number } | null = null;
  /** The piece of news being followed up. */
  story: { event: ChronicleEvent; moment?: boolean } | null = null;
  /** Another world on screen, in place of the map. */
  away: Away | null = null;
  /** The picture of it, while there is one. */
  spaceView: SpaceScene | null = null;
  /** The Earth is far enough off to be a globe, from where one can set out. */
  outThere = false;
  /** Set while the past is on show. */
  replay: { year: number } | null = null;
  /** The houses and people that show as the map comes close. */
  readonly near: NearView;
  /** The app has the camera, or may be given it. */
  readonly sitback: SitBack;
  tour: number | null = null;
  today = false;
  sawToday = false;
  /** A turning point that just happened, shown for a few seconds. */
  herald: ChronicleEvent | null = null;
  /** The people, state or town the viewer roots for, and how it has fared (see `rooting.ts`). */
  readonly rooting: Rooting;
  /** News of them, and of the wagers made on wars. */
  readonly tidings = new Store();
  /** The peoples a new world offers to follow, until one is taken or the offer is let go. */
  choices: Choice[] | null = null;
  private crier: ReturnType<typeof setInterval> | undefined;
  /** The least importance the chronicle lists. */
  filter: Importance = 2;
  savedAt = 0;
  saving = false;
  readonly notable: ChronicleEvent[] = [];
  readonly turning: ChronicleEvent[] = [];
  /** The power bar is open. */
  powersOpen = false;
  /** A power chosen and waiting for a click on the map. */
  aim: BarKind | null = null;
  /** Why the last click did not do, while aiming. */
  aimNote: string | null = null;
  /** The first target of a power with two, once clicked: the second is still to come. */
  aimFirst: { cell: number; lon: number; lat: number } | null = null;
  /** An act aimed and waiting for the user to say yes. */
  plan: Plan | null = null;
  /** What the engine says about the planned act, once it has said it. */
  planPreview: ActPreview | null = null;
  /** What the people at the planned place could be taught, for a teach. */
  planOptions: TeachOption[] | null = null;
  private previewing = 0;
  /** Who stands within reach of the planned act, from the latest snapshot. */
  planRange: Range | null = null;
  /** An act is on its way to the history. */
  acting = false;
  /** The act the user asks about: what would have happened without it. */
  questioned: ActRecord | null = null;
  /** The box for finding a place or a year is open. */
  finding = false;
  /** History is running flat out to a year asked for, or to the next big moment, and can be stopped. */
  race: { to: number; moments: boolean } | null = null;

  private lastPace: Pace = 'watch';
  /** The pace history goes back to once the view is up from among the people. */
  private heldPace: Pace = 'paused';
  /** Time is already held for the people, on the way down to them or there. */
  private held = false;
  /** What the panels last knew of the close view. */
  private nearMark = '';
  /** On the way down to a battle: time is held for it. */
  private watching = false;
  private paceBeforeReplay: Pace = 'paused';
  private savedYear = NaN;
  /** Saves asked for outright, and how many of them the last write that went through began after. */
  private asked = 0;
  private answered = 0;
  /** Changes that leave the date as it was (people followed, checkpoints), and how many the last write took in. */
  private changes = 0;
  private written = 0;
  /** When the last write ended, and how many seconds it took, without those spent packing. */
  private wroteAt = performance.now();
  private wroteFor = 0;
  /** Milliseconds of the write under way spent waiting for packing, which does not hold up the page. */
  private packing = 0;
  private saveRun: Promise<boolean> | null = null;
  /** The latest year of the checkpoints handed over so far. */
  private handedUpTo = -Infinity;
  private placeAskedAt = 0;
  private readonly record = new CityRecord();
  private recalled = false;
  private replayWanted: Keyframe | null = null;
  private replayBusy = false;
  private heraldTimer: ReturnType<typeof setTimeout> | undefined;
  private autosave: ReturnType<typeof setInterval> | undefined;
  private salt = 0;
  private lookups: { of: WorldSnapshot | null; polities: Map<number, PolityInfo>; cities: Map<number, CityInfo>; faiths: Map<number, FaithInfo>; cultures: Map<number, CultureInfo> } = {
    of: null,
    polities: new Map(),
    cities: new Map(),
    faiths: new Map(),
    cultures: new Map(),
  };
  private readonly unsubscribe: () => void;
  private readonly unhand: () => void;
  private readonly uncount: (() => void) | undefined;
  private readonly unregister: () => void;
  private closed = false;

  constructor(
    readonly shell: Shell,
    readonly history: HistoryClient,
    readonly register: Register,
    saved: SavedWorld | null,
  ) {
    this.seed = history.seed;
    this.id = saved?.meta.id ?? `${history.seed}-${Date.now().toString(36)}`;
    this.status = { ...history.status };
    this.live = this.shown = history.snapshot;
    mapColours.open(saved?.data.colours);
    mapColours.write(this.live.year);
    this.keyframes = new Keyframes(shell.earth, shell.codec);
    this.series = new Series(saved?.data.series);
    this.series.cutAfter(history.status.year);
    this.uncount = history.samples?.((sample) => this.series.put(sample.year, sample.stats));
    this.parent = saved?.meta.parent;
    this.name = saved?.meta.name;
    // A checkpoint taken after the saved state belongs to a future that may not happen again.
    this.checkpoints = new Checkpoints(
      shell.codec,
      saved?.checkpoints?.filter((c) => c.year <= history.status.year),
      () => {
        this.changes++;
        this.ui.emit();
      },
    );
    // Those loaded with the world were handed over long ago, and a save must keep them.
    this.handedUpTo = this.checkpoints.list.at(-1)?.year ?? -Infinity;
    this.unhand = history.checkpoints((checkpoint) => {
      this.handedUpTo = Math.max(this.handedUpTo, checkpoint.year);
      this.checkpoints.add(checkpoint);
    });
    if (saved) {
      this.keyframes.frames = saved.frames.slice().sort((a, b) => a.year - b.year);
      for (const [key, bytes] of saved.routes) this.keyframes.routes.set(key, bytes);
      this.layer = saved.data.layer;
      this.sawToday = saved.data.sawToday;
      this.savedAt = saved.meta.savedAt;
      this.savedYear = history.status.year;
    }
    void this.recallRecord();
    this.near = new NearView({
      earth: shell.earth,
      camera: shell.camera,
      history,
      register,
      shown: () => this.shown,
      layer: () => this.layer,
      past: () => this.replay !== null,
      cityAt: (cell) => this.cityAt(cell),
      closeChanged: (close) => this.onClose(close),
      changed: () => this.onNear(),
    });
    this.rooting = rootingFor(this, saved?.data.rooting, () => this.tidings.emit(), () => this.changes++);
    this.crier = setInterval(() => !this.replay && !this.race && this.rooting.tick(this.status.pace === 'paused'), 250);
    this.sitback = new SitBack(this);
    this.absorb(history.events, false);
    this.ui.subscribe(() => this.markAim());
    // The followed lives this world was given (a branch gets its parent's) are what its acts make them.
    this.alignPeople();
    if (this.keyframes.due(this.live.year)) this.keepFrame();
    this.unsubscribe = history.subscribe((update) => this.onUpdate(update));
    this.unregister = register.subscribe(() => {
      this.changes++;
      this.ui.emit();
    });
    this.autosave = setInterval(() => this.autosaveIfDue(), 1000);
    const map = shell.map;
    if (map) {
      map.setLayer(this.layer);
      map.setCamps(this.camps);
      map.setGood(this.good);
      map.setWorld(this.shown);
    }
    if (saved) shell.camera.view = saved.data.view;
  }

  get map(): AtlasMap | null {
    return this.shell.map;
  }

  // ---------------------------------------------------------------- history

  /** What the world was begun as. */
  get mode(): Mode {
    // A world freed by the user's first act was begun as real history, and its pace stays calendar based.
    return this.live.wild && !this.live.wild.freed ? 'wild' : 'real';
  }

  /** How many acts the followed lives were last brought into line with. */
  private alignedActs = -1;

  /** Brings the followed people into line with this world: a fate changes a life, and war sends people from home. */
  private alignPeople(): void {
    this.alignedActs = this.live.acts?.length ?? 0;
    alignRegister(this.register, this.shell.earth, this.live.acts, this.history.events, this.live.battles, this.live);
  }

  /** Ages and deaths in the list of followed people go by the world's date, and a notable's by the engine's word. */
  private datePeople(): void {
    dateRegister(this.register, this.live.year);
    this.askAfter();
  }

  private askAfter(): void {
    askAfterNotables(this.register, this.history).catch((error: unknown) => {
      if (!this.closed) console.error(error);
    });
  }

  private onUpdate(update: HistoryUpdate): void {
    // A pause asked for here is already in the status, so this is the history stopping by itself, at today.
    const stopped = update.status.pace === 'paused' && this.status.pace !== 'paused';
    this.status = { ...update.status };
    if (update.snapshot) {
      this.live = update.snapshot;
      if ((this.live.acts?.length ?? 0) !== this.alignedActs) this.alignPeople();
      if (this.keyframes.due(this.live.year)) this.keepFrame();
      // A notable's death is news wherever the user is.
      if (this.sheet === 'people') this.datePeople();
      else this.askAfter();
      if (!this.replay) {
        // Years run through in a race are not watched: the map takes their outcome as it finds it.
        this.show(this.live, !this.race);
        this.newRecord();
        this.refreshPlace();
        this.near.worldChanged();
        this.askObituary();
      }
      this.world.emit();
    }
    // What is told as theirs need not be told again as the world's.
    const theirs = this.hearTidings(update);
    if (update.events?.length) {
      this.alignPeople();
      this.absorb(update.events, true, theirs);
      this.chronicle.emit();
    }
    this.headline(update.status.news);
    // The card about today does not stay up over a world that has moved on.
    if (this.today && this.status.year > TODAY + 1) {
      this.today = false;
      this.ui.emit();
    }
    this.reachToday();
    if (stopped) void this.save();
    this.clock.emit();
  }

  /** Chronicle entries that came without a snapshot to see them in. */
  private unheard: ChronicleEvent[] = [];

  private hearTidings(update: HistoryUpdate): Set<number> | undefined {
    if (update.events) this.unheard.push(...update.events);
    if (!update.snapshot) return;
    const { pace } = this.status;
    // A guess is asked for only of someone who is watching, with nothing else in front of them.
    const asks = (pace === 'watch' || pace === 'fast') && !this.race && !this.replay && !this.held && !this.sitback.on && !this.choices && this.tour === null && !this.sheet && !(this.card && this.shell.camera.width < 1100);
    const theirs = this.rooting.hear(update.snapshot, this.unheard, asks);
    this.unheard = [];
    this.tidings.emit();
    return theirs;
  }

  /** The first time history gets to today it is said so, once, and never over someone's day. */
  private reachToday(): void {
    if (!this.status.finished || this.sawToday || this.held) return;
    this.sawToday = true;
    // A world that got there and ran on while the view was among the people has left that day behind.
    this.today = this.status.year < TODAY + 1;
    this.ui.emit();
    void this.save();
  }

  /** Looks through the kept pictures of a saved world for the largest city it has had, so that no lesser one is called a record. */
  private async recallRecord(): Promise<void> {
    const frames = this.keyframes.frames.slice();
    const every = Math.max(1, Math.ceil(frames.length / 40));
    try {
      for (let i = 0; i < frames.length && !this.closed; i += every) this.record.recall((await this.keyframes.summary(frames[i])).cities);
    } catch (error) {
      console.error(error);
    }
    this.recalled = true;
  }

  /** Puts a mark on the map when a city has become the largest there has ever been. */
  private newRecord(): void {
    const news = this.recalled ? this.record.update(this.live) : null;
    if (!news || this.race) return;
    const at = this.spot(news.cell);
    this.map?.tell(news, at.lon, at.lat);
  }

  private absorb(events: readonly ChronicleEvent[], fresh: boolean, theirs?: ReadonlySet<number>): void {
    let herald: ChronicleEvent | null = null;
    for (const event of events) {
      if (event.importance >= 2) this.notable.push(event);
      if (event.importance >= 3) {
        this.turning.push(event);
        // A turn of the whole world is not pushed aside by a lesser one that came with it.
        // What the user did is never pushed aside by anything.
        if (!theirs?.has(event.id) && (event.act || (!herald?.act && (!herald?.fork || event.fork)))) herald = event;
      }
      if (fresh && !this.replay && event.act && event.cell >= 0) {
        const at = this.spot(event.cell);
        this.map?.ripple(at.lon, at.lat, GROUP_RGB[event.group ?? 'wrath'], true);
      } else if (fresh && !this.replay && !this.race && event.cell >= 0 && !event.body) {
        // The map gives each kind its own mark, and room to only a few at once.
        const at = this.spot(event.cell);
        this.map?.tell(event, at.lon, at.lat);
      }
    }
    if (fresh && herald) this.proclaim(herald);
  }

  /** When the news over the map was first said. */
  private heraldAt = 0;

  /** Says a piece of news over the map for a while, unless something greater is being said. A turn of the world stays up until it has been read, and longer if nothing follows. */
  private proclaim(event: ChronicleEvent): void {
    const unread = performance.now() - this.heraldAt < 9000;
    if (this.replay || (!event.act && (this.herald?.act || (this.herald?.fork && !event.fork && unread)))) return;
    this.herald = event;
    this.heraldAt = performance.now();
    clearTimeout(this.heraldTimer);
    this.heraldTimer = setTimeout(
      () => {
        this.herald = null;
        this.ui.emit();
      },
      event.fork ? 20000 : event.act ? 14000 : 9000,
    );
    this.ui.emit();
  }

  /** The event time last slowed down for. */
  private news: number | undefined;

  /** Time has slowed down for something at the Watch pace: it is said what, and where. */
  private headline(news: number | undefined): void {
    if (news === this.news) return;
    this.news = news;
    const event = this.history.events.findLast((e) => e.id === news);
    if (!event || event.act || event.id === this.herald?.id || this.replay) return;
    this.proclaim(event);
    // The notable have sent their ripple already.
    if (event.importance > 1 || event.cell < 0) return;
    const at = this.spot(event.cell);
    this.map?.ripple(at.lon, at.lat, EVENT_COLORS[event.kind] ?? GOLD);
  }

  /** The events the chronicle lists at a level of importance, oldest first. */
  events(least: Importance = this.filter): readonly ChronicleEvent[] {
    return least >= 3 ? this.turning : least >= 2 ? this.notable : this.history.events;
  }

  /** How many of a list of events had happened by the year on show. */
  eventsUntil(list: readonly ChronicleEvent[]): number {
    if (!this.replay) return list.length;
    const year = this.replay.year;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].year <= year) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** What the chronicle tells of a place and the country round it, the weightiest first. */
  eventsNear(cell: number, km = 140, most = 8): ChronicleEvent[] {
    const until = this.replay ? this.replay.year : Infinity;
    const found: ChronicleEvent[] = [];
    for (const event of this.history.events) {
      if (event.cell < 0 || event.year > until) continue;
      if (event.cell === cell || distanceKm(event.cell, cell) < km) found.push(event);
    }
    return found
      .sort((a, b) => b.importance - a.importance || b.year - a.year)
      .slice(0, most)
      .sort((a, b) => a.year - b.year);
  }

  /** The year the date shows. */
  get year(): number {
    return this.replay ? this.replay.year : this.status.year;
  }

  /** Where a cell is on the map: at its town, or close up where its few houses stand. */
  private spot(cell: number): { lon: number; lat: number } {
    const city = this.cityAt(cell);
    if (!city && this.shell.camera.px < APPEAR) return { lon: cellLon(cell), lat: cellLat(cell) };
    return this.townSpot(cell);
  }

  /** Where the town or hamlet of a cell stands in the streets, however far off the view is now. */
  private townSpot(cell: number): { lon: number; lat: number } {
    return geographyOf(this.shell.earth).townSpot(cell, this.cityAt(cell)?.id ?? cell + 1_000_000);
  }

  setPace(pace: Pace): void {
    this.stopRace();
    if (this.replay) this.leaveReplay(false);
    // Among the people, time is theirs. The pace asked for is taken up again on the way out.
    if (this.held) {
      this.heldPace = pace;
      return;
    }
    if (pace !== 'paused') {
      this.lastPace = pace;
      if (this.today) {
        this.today = false;
        this.ui.emit();
      }
    }
    const stopping = pace === 'paused' && this.status.pace !== 'paused';
    this.history.setPace(pace);
    this.status = { ...this.history.status };
    this.clock.emit();
    // Asked for after the pause, so that the history has stopped when it answers.
    if (stopping) void this.save(true);
  }

  togglePause(): void {
    if (this.race) return this.stopRace();
    if (this.replay) return this.leaveReplay(true);
    this.setPace(this.status.pace === 'paused' ? this.lastPace : 'paused');
  }

  /** One step slower or faster. */
  shiftPace(by: number): void {
    const paces: Pace[] = ['paused', 'watch', 'fast', 'max'];
    const next = paces[Math.min(3, Math.max(0, paces.indexOf(this.replay ? 'paused' : this.status.pace) + by))];
    this.setPace(next);
  }

  // ---------------------------------------------------------------- finding and running ahead

  toggleFind(open = !this.finding): void {
    this.finding = open;
    if (open) {
      this.sheet = null;
      this.today = false;
    }
    this.ui.emit();
  }

  /** Goes to what was found: flies there, or goes to the year. */
  go(hit: Hit): void {
    this.finding = false;
    this.sheet = null;
    this.endJourney(false);
    if (hit.kind !== 'year') this.comeHome();
    if (hit.kind === 'year') this.goToYear(hit.year);
    else if (hit.kind === 'town') {
      const city = this.city(hit.id);
      if (city) {
        this.selectCity(city, false);
        this.flyNear(this.selection!, 60);
      }
    } else if (hit.kind === 'state' || hit.kind === 'culture') {
      this.clearSelection();
      this.openCard(hit.kind, hit.id);
      this.showOnMap(hit.kind, hit.id);
    } else {
      this.near.unfollow();
      this.clearSelection();
      const { lon, lat, rank } = hit.feature;
      // The greater the thing, the further off it is seen from.
      this.shell.camera.flyTo(lon, lat, [9, 11, 15, 20, 27, 36, 48][rank] ?? 48);
      this.map?.ripple(lon, lat, GOLD, true);
      this.map?.setSelection({ lon, lat });
    }
    this.ui.emit();
  }

  /** Looks back to a year gone by, or runs history on to a year to come. */
  goToYear(year: number): void {
    if (year > this.status.year + 0.5) void this.runTo(year);
    else if (year < this.status.year - 0.5) {
      this.stopRace();
      this.scrub(year);
    } else this.leaveReplay(true);
  }

  /** Runs ahead to the next thing worth seeing, stops there and shows it. History halts at today as ever. */
  skip(): void {
    if (this.race) return this.stopRace();
    this.leaveReplay(false);
    void this.runTo(this.status.year < TODAY ? TODAY : Infinity, true);
  }

  /** Runs history flat out to a year to come, where it stays; or sooner to the next big moment. */
  async runTo(year: number, moments = false): Promise<void> {
    if (!this.history.seek) return;
    this.stopRace();
    this.leaveReplay(false);
    this.endJourney(false);
    this.clearPower();
    this.today = false;
    // Out from among the people: the years go by too fast to stay with anyone.
    this.near.unfollow();
    if (this.near.close) this.shell.camera.flyTo(this.shell.camera.lon, this.shell.camera.lat, ATLAS_SCALE / 4);
    this.heldPace = 'paused';
    this.history.setPace('paused');
    this.status = { ...this.history.status };
    const race = (this.race = { to: year, moments });
    if (moments) this.closeStory();
    this.clock.emit();
    this.ui.emit();
    let found: ChronicleEvent | null = null;
    try {
      found = await this.history.seek(year, moments);
    } catch (error) {
      if (!this.closed) console.error(error);
    }
    // Stopped, or another run begun, while this one was under way.
    if (this.race !== race || this.closed) return;
    this.race = null;
    this.status = { ...this.history.status };
    if (found) {
      // The card says it; the line over the map would only say it again.
      this.herald = null;
      this.sheet = null;
      this.visit(found);
      this.story = { event: found, moment: true };
    }
    this.clock.emit();
    this.ui.emit();
    void this.save(true);
  }

  stopRace(): void {
    if (!this.race) return;
    this.race = null;
    this.history.halt?.();
    this.clock.emit();
    this.ui.emit();
  }

  // ---------------------------------------------------------------- what the map shows

  private show(snapshot: WorldSnapshot, lived = false): void {
    this.shown = snapshot;
    if (!this.replay) mapColours.write(snapshot.year);
    this.map?.setWorld(snapshot, lived);
  }

  setLayer(layer: Layer): void {
    this.layer = layer;
    this.map?.setLayer(layer);
    this.ui.emit();
  }

  /** Paints the map of states by camp, or each state in its own colour again. */
  setCamps(camps: boolean): void {
    this.camps = camps;
    this.map?.setCamps(camps);
    this.ui.emit();
  }

  /** Shows one good alone on the map of trade, or all of them. */
  setGood(good: number | null): void {
    this.good = good;
    this.map?.setGood(good);
    this.ui.emit();
  }

  /** Goes to the map of trade with one good picked. */
  showGood(good: number): void {
    this.comeHome();
    this.setGood(good);
    this.setLayer('trade');
  }

  /** Goes to the map of states with the camps shown. */
  showBlocs(): void {
    this.comeHome();
    this.setCamps(true);
    this.setLayer('political');
  }

  /** Someone on the road to a war or home from it, shown on the map before the view goes to them. */
  journey: Journey | null = null;

  /** The roads to war and home that have been shown, so that each plays by itself only once. */
  private readonly shownRoads = new Set<string>();

  /** Shows someone's road to a war, or home from it, with time standing still, and then goes to them. */
  march(p: Parameters<NearView['roadOf']>[0], service: Parameters<NearView['roadOf']>[1], home: boolean): void {
    const legs = this.replay ? null : this.near.roadOf(p, service, home);
    if (!legs) return;
    this.setOut();
    this.shownRoads.add(`${p.id}:${service.from}:${home}`);
    const named = (cell: number): string => this.cityAt(cell)?.name ?? '';
    const fought = this.shown.battles?.find((b) => b.year === service.from && b.cell === service.cell);
    const arms = fought?.arms ?? (service.from >= 1920 ? 'motor' : service.from >= 1840 ? 'rifle' : 'iron');
    const house = named(legs[0][0].cell);
    const post = named(legs[legs.length - 1].at(-1)!.cell);
    this.journey = { serial: ++this.salt, id: p.id, name: p.name.split(' ')[0], home, legs, arms, from: home ? post : house, to: home ? house : post };
    this.near.leave(p);
    this.ui.emit();
  }

  /** The journey is over: seen to its end or skipped, and the view goes to them, or called off. */
  endJourney(arrive: boolean): void {
    const journey = this.journey;
    if (!journey) return;
    this.journey = null;
    if (arrive) void this.near.seek(journey.id);
    else if (!this.near.close && !this.near.busy) this.release();
    this.ui.emit();
  }

  /** History stands still from here, and takes its pace back later. */
  private hold(): void {
    this.stopRace();
    if (this.held) return;
    this.held = true;
    this.heldPace = this.status.pace;
    this.history.setPace('paused');
    this.status = { ...this.history.status };
  }

  private release(): void {
    if (!this.held || this.journey || this.away?.settlement) return;
    this.held = false;
    // Time may have passed down there; the present is whatever the history says now.
    this.live = this.history.snapshot;
    if (this.replay) this.paceBeforeReplay = this.heldPace;
    else {
      this.show(this.live);
      this.history.setPace(this.heldPace);
    }
    this.status = { ...this.history.status };
    this.placeAskedAt = 0;
    this.refreshPlace();
    this.world.emit();
    this.clock.emit();
    this.reachToday();
    void this.save();
  }

  /** The view came down among the people, or went up again. */
  private onClose(close: boolean): void {
    if (close) {
      this.hold();
      this.today = false;
      this.clock.emit();
    } else this.release();
    this.ui.emit();
  }

  /** Someone is followed, let go or sought: the panels make room. */
  private onNear(): void {
    const following = this.near.following;
    // A visit called off on the way leaves time as it was.
    if (this.held && !this.watching && !this.near.busy && !this.near.close) this.release();
    const mark = `${following?.p.id ?? ''}:${this.near.busy}:${this.near.close}`;
    if (mark === this.nearMark) return;
    this.nearMark = mark;
    if (following && (this.selection || this.card || this.story)) {
      this.selection = null;
      this.card = null;
      this.story = null;
      this.map?.setSelection(null);
    }
    this.applyInsets();
    this.ui.emit();
  }

  private lookup(): Session['lookups'] {
    const l = this.lookups;
    if (l.of !== this.shown) {
      l.of = this.shown;
      l.polities = new Map(this.shown.polities.map((p) => [p.id, p]));
      l.faiths = new Map(this.shown.faiths.map((f) => [f.id, f]));
      l.cultures = new Map(this.shown.cultures.map((c) => [c.id, c]));
      l.cities = new Map();
      // Where two settlements share a cell, the larger one stands for it.
      for (const city of this.shown.cities) {
        const other = l.cities.get(city.cell);
        if (!other || other.population < city.population) l.cities.set(city.cell, city);
      }
    }
    return l;
  }

  polity(id: number): PolityInfo | undefined {
    return this.lookup().polities.get(id);
  }
  faith(id: number): FaithInfo | undefined {
    return this.lookup().faiths.get(id);
  }
  culture(id: number): CultureInfo | undefined {
    return this.lookup().cultures.get(id);
  }
  cityAt(cell: number): CityInfo | undefined {
    return this.lookup().cities.get(cell);
  }
  city(id: number): CityInfo | undefined {
    return this.shown.cities.find((c) => c.id === id);
  }

  /** People who count themselves of a culture, and the middle and spread of where they live. */
  extent(kind: CardKind, id: number): { people: number; cells: number; lon: number; lat: number; span: number } | null {
    const cells = this.shown.cells;
    const ids = kind === 'state' ? cells.polity : kind === 'faith' ? cells.faith : cells.culture;
    let people = 0;
    let count = 0;
    let x = 0;
    let y = 0;
    let lat = 0;
    const land = this.keyframes.land;
    for (let i = 0; i < land.length; i++) {
      const c = land[i];
      if (ids[c] !== id) continue;
      people += cells.population[c];
      count++;
      // Longitudes are averaged round the circle, so that a land across the date line has a middle.
      const a = (cellLon(c) * Math.PI) / 180;
      x += Math.cos(a);
      y += Math.sin(a);
      lat += cellLat(c);
    }
    if (count === 0) return null;
    const lon = (Math.atan2(y, x) * 180) / Math.PI;
    lat /= count;
    let span = 1;
    for (let i = 0; i < land.length; i += 7) {
      const c = land[i];
      if (ids[c] === id) span = Math.max(span, Math.abs(wrapLon(cellLon(c) - lon)) * 2, Math.abs(cellLat(c) - lat) * 2.4);
    }
    return { people, cells: count, lon, lat, span };
  }

  // ---------------------------------------------------------------- other worlds

  /** To the Moon, to Mars, or home to the Earth. */
  travel(body: Body | null): void {
    if (body === (this.away?.body ?? null)) return;
    this.land(null);
    if (body) {
      this.endJourney(false);
      this.near.unfollow();
      this.clearPower();
      this.powersOpen = false;
      this.finding = false;
      this.sheet = null;
      this.today = false;
      this.clearSelection();
      // The Earth is left as a globe, and is found that way on coming back.
      const camera = this.shell.camera;
      if (!camera.planet) camera.flyTo(camera.lon, camera.lat, camera.globeScale, 0);
      this.away = { body, settlement: null, focus: null };
    } else {
      this.away = null;
      this.story = null;
      this.map?.invalidate();
    }
    this.applyInsets();
    this.ui.emit();
  }

  private comeHome(): void {
    if (this.away) this.travel(null);
  }

  /** Down to a settlement, where time stands still as it does among people on Earth, or back up. */
  land(settlement: string | null): void {
    const away = this.away;
    if (!away || away.settlement === settlement) return;
    const was = away.settlement;
    away.settlement = settlement;
    away.focus = null;
    this.story = null;
    if (settlement && !was) this.hold();
    else if (!settlement) this.release();
    this.clock.emit();
    this.ui.emit();
  }

  focusOn(focus: Focus | null): void {
    if (!this.away) return;
    this.away.focus = focus;
    if (focus) this.story = null;
    this.ui.emit();
  }

  flyTo(lon: number, lat: number, scale?: number): void {
    this.comeHome();
    const camera = this.shell.camera;
    camera.flyTo(lon, lat, scale ?? Math.max(camera.scale, 26));
  }

  /** Flies near enough to see where something is, and no closer: it may be a long way from here. */
  private flyNear(at: { lon: number; lat: number }, least: number): void {
    this.flyTo(at.lon, at.lat, Math.min(ATLAS_SCALE / 4, Math.max(this.shell.camera.scale, least)));
  }

  /** Opens the card of something in the chronicle, and flies to where it happened and marks the spot. */
  visit(event: ChronicleEvent): void {
    if (event.body) this.travel(event.body);
    else if (event.cell >= 0) this.comeHome();
    this.near.unfollow();
    this.story = { event };
    this.selection = null;
    this.card = null;
    // The card says it now: the line over the map has done its work.
    if (this.herald?.id === event.id) this.herald = null;
    this.applyInsets();
    if (event.cell >= 0) {
      const { lon, lat } = this.spot(event.cell);
      this.flyNear({ lon, lat }, 34);
      this.map?.ripple(lon, lat, EVENT_COLORS[event.kind] ?? GOLD);
      this.map?.setSelection({ lon, lat });
    } else this.map?.setSelection(null);
    this.ui.emit();
  }

  closeStory(): void {
    if (!this.story) return;
    this.story = null;
    this.map?.setSelection(null);
    this.applyInsets();
    this.ui.emit();
  }

  /** Goes down to where something is still going on, with time standing still. */
  watchEvent(event: ChronicleEvent): void {
    const battle = event.kind === 'war' || this.live.battles?.some((b) => b.cell === event.cell && this.live.year - b.year <= 1);
    // A rising is watched in the town it happened in, which the news may not have named.
    const revolt = this.live.uprisings?.find((u) => u.event === event.id);
    if (revolt && this.live.year - revolt.year <= Math.max(FRESH_YEARS, stepLength(revolt.year))) this.watchBattle(this.townSpot(revolt.cell));
    else if (battle) this.watchBattle(this.spot(event.cell));
    else {
      this.lookIn(event.cell);
    }
  }

  /** Flies down to a place to look about, without following anyone there. */
  lookIn(cell: number): void {
    this.setOut();
    this.near.go(cell);
  }

  /** Looks back at the map as it was in a year, keeping the news being followed up in hand. */
  rewindTo(year: number): void {
    const story = this.story;
    this.scrub(year);
    this.story = story;
    this.applyInsets();
    this.ui.emit();
  }

  /** Shows the whole of a state, faith or culture on its own layer. */
  showOnMap(kind: CardKind, id: number): void {
    this.comeHome();
    const extent = this.extent(kind, id);
    this.setLayer(kind === 'state' ? 'political' : kind);
    const camera = this.shell.camera;
    if (!extent) return;
    const room = Math.min(camera.width - camera.inset.left - camera.inset.right, camera.height - camera.inset.top - camera.inset.bottom);
    camera.flyTo(extent.lon, extent.lat, Math.min(90, Math.max(camera.minScale, (room * 0.8) / extent.span)));
  }

  // ---------------------------------------------------------------- places and cards

  select(cell: number, lon = cellLon(cell), lat = cellLat(cell)): void {
    this.comeHome();
    this.near.unfollow();
    this.selection = { cell, lon, lat, place: null };
    this.card = null;
    this.story = null;
    this.map?.setSelection({ lon, lat });
    this.placeAskedAt = 0;
    this.refreshPlace();
    this.applyInsets();
    // On a phone the panel that comes up now may lie over the very place that was tapped.
    if (this.shell.camera.width < PHONE) this.shell.camera.uncover(lon, lat);
    this.ui.emit();
  }

  selectCity(city: CityInfo, fly = true): void {
    const at = this.map?.cityPlace(city.id) ?? { lon: cellLon(city.cell), lat: cellLat(city.cell) };
    this.select(city.cell, at.lon, at.lat);
    if (fly) this.flyTo(at.lon, at.lat, Math.max(this.shell.camera.scale, 60));
  }

  clearSelection(): void {
    this.selection = null;
    this.card = null;
    this.story = null;
    this.map?.setSelection(null);
    this.applyInsets();
    this.ui.emit();
  }

  /** Asks the history about the chosen place again, at most once a second while the world moves. */
  private refreshPlace(): void {
    const chosen = this.selection;
    if (!chosen || this.replay) return;
    const now = performance.now();
    if (now - this.placeAskedAt < 1000) return;
    this.placeAskedAt = now;
    void this.history.place(chosen.cell).then((place) => {
      if (this.selection !== chosen || this.replay) return;
      chosen.place = place;
      this.ui.emit();
    });
  }

  openCard(kind: CardKind, id: number): void {
    if (id <= 0) return;
    this.comeHome();
    this.near.unfollow();
    this.card = { kind, id };
    this.story = null;
    this.askObituary();
    this.applyInsets();
    this.ui.emit();
  }

  /** What the history keeps of states that are not on the map, as far as it has been asked. */
  private obituaries = new Map<number, Obituary>();

  obituary(id: number): Obituary | undefined {
    return this.obituaries.get(id);
  }

  /** Asks after the state of the open card once it is no longer on the map. A fall, once told, does not change. */
  private askObituary(): void {
    const card = this.card;
    if (card?.kind !== 'state' || this.polity(card.id) || this.obituaries.get(card.id)?.ended !== undefined) return;
    this.history
      .obituary?.(card.id)
      .then((kept) => {
        if (this.closed || !kept) return;
        this.obituaries.set(kept.id, kept);
        this.ui.emit();
      })
      .catch((error: unknown) => {
        if (!this.closed) console.error(error);
      });
  }

  closeCard(): void {
    this.card = null;
    this.applyInsets();
    this.ui.emit();
  }

  toggleChronicle(open = !this.chronicleOpen): void {
    this.chronicleOpen = open;
    this.applyInsets();
    this.ui.emit();
  }

  setFilter(filter: Importance): void {
    this.filter = filter;
    this.chronicle.emit();
  }

  openSheet(sheet: Sheet | null): void {
    this.sheet = this.sheet === sheet ? null : sheet;
    this.warFocus = null;
    if (this.sheet === 'people') this.datePeople();
    this.ui.emit();
  }

  /** Opens the Wars sheet at one war. */
  openWar(id: number): void {
    this.warFocus = id;
    this.sheet = 'wars';
    this.ui.emit();
  }

  /** From a sheet to the card of a state. */
  showSide(id: number): void {
    this.sheet = null;
    this.openCard('state', id);
  }

  /** From a sheet down to where something was fought. */
  goToFight(cell: number, field = false): void {
    this.sheet = null;
    this.near.unfollow();
    this.watchBattle(field ? this.near.fieldOf(cell) : this.spot(cell));
    this.ui.emit();
  }

  /** Tells the map which part of it the panels leave free, so that flights end in the open. */
  applyInsets(): void {
    const { camera } = this.shell;
    const near = this.near;
    const beside = Boolean(this.selection || this.card || this.story || near?.following || near?.busy);
    camera.clear(
      insets({
        width: camera.width,
        height: camera.height,
        sitting: Boolean(this.sitback?.on),
        chronicle: this.chronicleOpen,
        // On the way to a place nobody is beside the map yet, unless someone is to be followed there.
        beside: camera.width < PHONE ? Boolean(this.selection || this.card || this.story || near?.following || near?.meeting) : beside,
        street: Boolean(near?.close || near?.busy),
        followed: Boolean(this.rooting?.tale),
      }),
    );
  }

  /** Closes the topmost thing that is open. Returns whether there was one. */
  dismiss(): boolean {
    if (this.finding) return this.toggleFind(false), true;
    if (this.journey) return this.endJourney(false), true;
    if (this.tour !== null) this.tour = null;
    else if (this.plan || this.aim) return this.cancelPower(), true;
    else if (this.today) this.today = false;
    else if (this.sheet) this.sheet = null;
    else if (this.choices && !this.away && !this.outThere) return this.endChoices(), true;
    else if (this.race) return this.stopRace(), true;
    else if (this.card) this.card = null;
    else if (this.story) return this.closeStory(), true;
    else if (this.away) {
      if (this.away.focus) this.away.focus = null;
      else if (this.away.settlement) return this.land(null), true;
      else return this.travel(null), true;
    } else if (this.selection) return this.clearSelection(), true;
    else if (this.near.following) return this.near.unfollow(), true;
    else if (this.replay) return this.leaveReplay(true), true;
    else if (this.powersOpen) this.powersOpen = false;
    else if (this.chronicleOpen) this.chronicleOpen = false;
    else return false;
    this.applyInsets();
    this.ui.emit();
    return true;
  }

  /** Whom to follow has been settled, or let go by: now the other way to watch may be offered. */
  endChoices(): void {
    this.choices = null;
    this.ui.emit();
    if (this.status.pace !== 'paused') this.sitback.offer();
  }

  // ---------------------------------------------------------------- powers

  /** Whether the user may use a power now: not in the past. */
  get canAct(): boolean {
    return !this.replay;
  }

  /** Why the powers are off, in words, or null. */
  get powersOff(): string | null {
    return this.replay ? 'Return to the present to use your powers.' : null;
  }

  togglePowers(): void {
    this.comeHome();
    this.powersOpen = !this.powersOpen;
    if (!this.powersOpen) this.clearPower();
    this.ui.emit();
  }

  /** Where on the map the power in hand is aimed: the planned act's places, or the first of two. */
  get aimSpots(): { lon: number; lat: number }[] {
    const plan = this.plan;
    if (!plan) return this.aimFirst ? [this.aimFirst] : [];
    if (plan.cell < 0) return [];
    return [{ lon: plan.lon, lat: plan.lat }, ...(plan.other >= 0 ? [{ lon: plan.otherLon, lat: plan.otherLat }] : [])];
  }

  private markAim(): void {
    const kind = this.plan?.kind ?? this.aim;
    this.map?.setAim(this.aimSpots, kind ? GROUP_RGB[groupOf(kind)] : GOLD);
  }

  /** Drops any power chosen or planned, without saying anything. */
  private clearPower(): void {
    const had = this.aim !== null || this.plan !== null;
    this.aim = null;
    this.aimNote = null;
    this.aimFirst = null;
    this.plan = null;
    this.planRange = null;
    this.planPreview = null;
    this.planOptions = null;
    this.previewing++;
    if (had) this.ui.emit();
  }

  /** Chooses a power. The ones that fall somewhere wait for a click; the sea asks at once. */
  choose(kind: BarKind): void {
    if (!this.canAct || this.acting) return;
    this.clearSelection();
    this.aim = null;
    this.aimNote = null;
    this.aimFirst = null;
    this.plan = null;
    this.planRange = null;
    this.planPreview = null;
    this.planOptions = null;
    this.previewing++;
    this.powersOpen = true;
    const info = POWERS.find((p) => p.kind === kind)!;
    if (info.target === 'none') {
      this.plan = freshPlan(kind);
    } else {
      this.aim = kind;
    }
    this.ui.emit();
  }

  /** The state that holds a cell in the world on show, or 0. */
  private stateAtCell(cell: number): number {
    return this.live.cells.polity[cell] ?? 0;
  }

  /** The user clicked the map while a power waits for a place. Returns whether the click was used. */
  aimAt(at: { cell: number; lon: number; lat: number; land: boolean; space?: boolean }): boolean {
    const kind = this.aim;
    if (!kind) return false;
    const info = POWERS.find((p) => p.kind === kind)!;
    const fail = (note: string): boolean => {
      this.aimNote = note;
      this.ui.emit();
      return true;
    };
    if (at.space) return fail('That is off the planet. Click on the map.');
    let cell = at.cell;
    if (info.target === 'land' && !at.land) return fail(`${info.name} needs land. Click on land.`);
    if (info.target === 'town') {
      const town = townAt(this.live, at.cell);
      if (town === null) return fail('There is no town there to strike. Click on a city.');
      cell = town;
    }
    const first = this.aimFirst;
    if (info.target === 'state') {
      const id = at.land ? this.stateAtCell(cell) : 0;
      if (id === 0) return fail('No state holds that place. Click land that a state owns.');
      if (first && this.stateAtCell(first.cell) === id) return fail('That is the same state. Click a different one.');
      // The first of two: remembered, and the second still to come.
      if (info.second && !first) {
        this.aimFirst = { cell, lon: at.lon, lat: at.lat };
        this.aimNote = null;
        this.ui.emit();
        return true;
      }
    }
    const prior = this.plan;
    this.plan = freshPlan(kind, { cell: first ? first.cell : cell, lon: first ? first.lon : at.lon, lat: first ? first.lat : at.lat, other: first ? cell : -1, otherLon: first ? at.lon : 0, otherLat: first ? at.lat : 0, size: prior?.size, severity: prior?.severity, role: prior?.role });
    this.aim = null;
    this.aimNote = null;
    this.aimFirst = null;
    this.refreshRange();
    this.ui.emit();
    void this.refreshPreview();
    return true;
  }

  /** Changes a choice on the confirm card. */
  adjust(change: Partial<Pick<Plan, 'size' | 'severity' | 'metres' | 'tech' | 'role'>>): void {
    if (!this.plan) return;
    Object.assign(this.plan, change, { error: null });
    this.refreshRange();
    this.ui.emit();
    if (change.tech !== undefined || change.role !== undefined) void this.refreshPreview();
  }

  private refreshRange(): void {
    const plan = this.plan;
    if (!plan || plan.cell < 0 || groupOf(plan.kind) !== 'wrath') {
      this.planRange = null;
      return;
    }
    const km = reachKm(toAct(plan));
    this.planRange = inRange(this.live, plan.cell, km, this.keyframes.land);
  }

  /** Asks the engine what it makes of the planned act, for the powers that have more to say than a range. */
  private async refreshPreview(): Promise<void> {
    const plan = this.plan;
    if (!plan || plan.cell < 0 || groupOf(plan.kind) === 'wrath') return;
    const token = ++this.previewing;
    try {
      if (plan.kind === 'teach' && this.planOptions === null) {
        const options = await this.history.teachable(plan.cell);
        if (token !== this.previewing || this.plan !== plan) return;
        this.planOptions = options;
        this.ui.emit();
      }
      if (plan.kind === 'teach' && !plan.tech) {
        this.planPreview = null;
        this.ui.emit();
        return;
      }
      const preview = await this.history.preview(toAct(plan));
      if (token !== this.previewing || this.plan !== plan) return;
      this.planPreview = preview;
    } catch {
      if (token !== this.previewing || this.plan !== plan) return;
      this.planPreview = null;
    }
    this.ui.emit();
  }

  /** Puts a power down again, or closes the confirm card. */
  cancelPower(): void {
    this.clearPower();
  }

  /** Whether the card may be accepted: the engine has not refused, and there is something to do. */
  get canDoIt(): boolean {
    const plan = this.plan;
    if (!plan || this.acting) return false;
    if (plan.kind === 'teach' && !plan.tech) return false;
    return !this.planPreview?.reason;
  }

  /** Does what the card says. */
  async doIt(): Promise<void> {
    const plan = this.plan;
    if (!plan || this.acting || !this.canAct || !this.canDoIt) return;
    this.stopRace();
    this.acting = true;
    plan.error = null;
    this.ui.emit();
    const act = toAct(plan);
    const weight = plan.kind === 'meteor' ? METEOR_WEIGHT[plan.size] : 1;
    // Seen from close by, the towns in reach stand until the blow is seen to land.
    const watched = this.near.brace(act, weight);
    let result;
    try {
      result = await this.history.act(act);
    } catch (error) {
      result = { ok: false as const, reason: error instanceof Error ? error.message : 'It did not work.' };
    }
    this.acting = false;
    if (this.closed) return;
    if (!result.ok) {
      this.near.relent();
      plan.error = result.reason;
      this.ui.emit();
      return;
    }
    // The sight and the sound of it start together.
    this.near.strike(result.record);
    this.shell.sound.cue(plan.kind, weight);
    // The panel it was chosen from gets out of the way of the sight.
    if (watched) this.powersOpen = false;
    this.aim = null;
    this.plan = null;
    this.planRange = null;
    this.planPreview = null;
    this.planOptions = null;
    this.previewing++;
    this.ui.emit();
    void this.save(true);
  }

  /** Blesses or curses a person, which has a small sound of its own. */
  async lay(p: Parameters<NearView['lay']>[0], fate: FateKind): Promise<ActResult> {
    const result = await this.near.lay(p, fate);
    if (result.ok) {
      this.shell.sound.cue(FATES[fate].side);
      void this.save(true);
    }
    return result;
  }

  /** What the user has done to this world, oldest first. */
  get acts(): readonly ActRecord[] {
    return this.live.acts ?? [];
  }

  /** Asks what would have happened without an act, centred on the place it touched. */
  askOtherwise(record: ActRecord): void {
    this.stopRace();
    this.endJourney(false);
    this.clearPower();
    this.leaveReplay(false);
    this.today = false;
    this.tour = null;
    // The map is behind the sheet, and shows the place when it is closed.
    const event = this.eventOf(record);
    if (event && !this.near.close) this.visit(event);
    this.questioned = record;
    this.sheet = 'otherwise';
    this.ui.emit();
  }

  /** The act a piece of news tells of, if it tells of one. */
  actOf(event: ChronicleEvent): ActRecord | undefined {
    return event.act ? this.acts.find((a) => a.event === event.id) : undefined;
  }

  /** The chronicle event of an act, to visit. */
  eventOf(record: ActRecord): ChronicleEvent | undefined {
    return this.history.events.find((e) => e.id === record.event);
  }

  // ---------------------------------------------------------------- the past

  /** Shows the world as it was in a year, or returns to the present if the year has not come yet. */
  scrub(year: number): void {
    this.stopRace();
    if (year >= this.status.year - 0.01 || this.keyframes.frames.length === 0) {
      if (this.replay) this.leaveReplay(true);
      return;
    }
    if (!this.replay) {
      this.endJourney(false);
      this.clearPower();
      this.paceBeforeReplay = this.status.pace;
      this.history.setPace('paused');
      this.status = { ...this.history.status };
      if (this.selection) this.selection.place = null;
      // The past is kept only as a map: the view comes up out of the towns to see it.
      this.near.relent();
      this.near.unfollow();
      this.shell.camera.limit(ATLAS_SCALE);
    }
    this.replay = { year };
    const frame = this.keyframes.nearest(year);
    if (frame) this.showFrame(frame);
    this.clock.emit();
    this.chronicle.emit();
    this.ui.emit();
  }

  /** Decodes one keyframe at a time; while one is at work, only the latest wish is remembered. */
  private showFrame(frame: Keyframe): void {
    this.replayWanted = frame;
    if (this.replayBusy) return;
    this.replayBusy = true;
    const next = async (): Promise<void> => {
      let shownFrame: Keyframe | null = null;
      while (this.replayWanted && this.replayWanted !== shownFrame) {
        const wanted: Keyframe = this.replayWanted;
        const snapshot = await this.keyframes.decode(wanted);
        shownFrame = wanted;
        if (this.replay) {
          this.show(snapshot);
          this.askObituary();
          this.world.emit();
        }
      }
      this.replayBusy = false;
      this.replayWanted = null;
    };
    void next();
  }

  /** Moves to the keyframe before or after the one on show. */
  stepReplay(by: number): void {
    const frames = this.keyframes.frames;
    if (frames.length === 0) return;
    const now = this.replay ? this.replay.year : this.status.year;
    let index = frames.length;
    for (let i = 0; i < frames.length; i++) {
      if (frames[i].year > now) {
        index = i;
        break;
      }
    }
    const target = by < 0 ? index - 2 : index;
    if (target >= frames.length) return this.leaveReplay(true);
    this.scrub(frames[Math.max(0, target)].year);
  }

  leaveReplay(resume: boolean): void {
    if (!this.replay) return;
    this.replay = null;
    this.replayWanted = null;
    this.shell.camera.limit(MAX_SCALE);
    this.show(this.live);
    if (resume && this.paceBeforeReplay !== 'paused') {
      this.history.setPace(this.paceBeforeReplay);
      this.status = { ...this.history.status };
    }
    this.placeAskedAt = 0;
    this.refreshPlace();
    this.near.worldChanged();
    this.world.emit();
    this.clock.emit();
    this.chronicle.emit();
    this.ui.emit();
  }

  // ---------------------------------------------------------------- people

  /** Gets ready to go and meet people: out of the past, and nothing else in the way. */
  private setOut(): void {
    this.comeHome();
    this.journey = null;
    this.leaveReplay(false);
    this.hold();
    this.clearPower();
    this.clearSelection();
    this.sheet = null;
    this.today = false;
    this.ui.emit();
  }

  /** Flies down to a place and follows someone there. */
  meet(cell: number): void {
    this.setOut();
    this.near.go(cell, { meet: true });
  }

  /** Flies to a person followed before, wherever their life has taken them. */
  seek(id: string): void {
    // Someone this world does not know cannot be visited, and nothing is held for it.
    if (!this.register.followed().some((p) => p.id === id) && this.near.following?.p.id !== id) return;
    // The first time one goes to someone who has left for a war, or just come back, their road is shown.
    const road = this.replay ? null : this.near.newRoad(id);
    if (road && !this.shownRoads.has(`${id}:${road.service.from}:${road.home}`)) {
      this.march(road.p, road.service, road.home);
      if (this.journey) return;
    }
    this.setOut();
    void this.near.seek(id);
  }

  /** Follows the child of someone followed, wherever they live. */
  carryOn(id: string): void {
    this.setOut();
    void this.near.carryOn(id);
  }

  /** Picks a peopled place anywhere, flies there and follows someone. */
  async followAnyone(): Promise<void> {
    this.setOut();
    const cell = await this.history.somewhere(Date.now() + this.salt++);
    if (this.closed) return;
    this.near.go(cell, { meet: true });
  }

  // ---------------------------------------------------------------- war

  /** Flies down to where a battle is being fought. History holds still on the way, so that it is still going on. */
  watchBattle(at: { lon: number; lat: number }): void {
    const camera = this.shell.camera;
    this.journey = null;
    this.clearSelection();
    // The past is only a map: as close as it goes is close enough.
    if (!this.replay) {
      this.hold();
      this.watching = true;
      this.clock.emit();
      this.near.watch(at, WATCH_SCALE);
    }
    camera.flyTo(at.lon, at.lat, WATCH_SCALE);
  }

  /** Called once a frame, after the view has moved. */
  tick(): void {
    // On the way down from the start screen one only passes through.
    const outThere = this.shell.camera.planet && !this.shell.camera.flying;
    if (outThere !== this.outThere) {
      this.outThere = outThere;
      this.ui.emit();
    }
    this.sitback.tick(performance.now());
    if (!this.watching || this.shell.camera.flying) return;
    this.watching = false;
    // A wheel or a drag on the way down calls the visit off, and time goes on.
    if (!this.near.close && !this.near.busy) this.release();
  }

  // ---------------------------------------------------------------- saving

  get meta(): WorldMeta {
    if (this.facts?.of !== this.live) this.facts = { of: this.live, found: factsOf(this.live, this.shell.earth, mapColours.notes()) };
    return { id: this.id, seed: this.seed, mode: this.mode, year: this.live.year, population: this.live.stats.population, states: this.live.stats.states, finished: this.status.finished, savedAt: Date.now(), ...(this.parent ? { parent: this.parent } : null), ...(this.name ? { name: this.name } : null), ...this.facts.found };
  }
  /** What the start screen will show of the present, so that two saves of one moment work it out once. */
  private facts: { of: WorldSnapshot; found: WorldFacts } | null = null;

  /** What the world is called where one speaks of it. */
  get title(): string {
    return this.name ?? this.seed;
  }

  /** Gives the world a name, which the next save keeps. */
  rename(name: string | undefined): void {
    this.name = name;
    this.changes++;
    this.ui.emit();
  }

  /**
   * Called once a second. While history moves on, the world is written every few seconds, further
   * apart the longer writing takes. A change that leaves the date as it was can wait.
   */
  autosaveIfDue(now = performance.now()): void {
    if (this.saving) return;
    const moved = this.status.year !== this.savedYear;
    const wait = moved ? Math.min(AUTOSAVE_LONGEST, Math.max(AUTOSAVE_SECONDS, this.wroteFor * AUTOSAVE_REST)) : AUTOSAVE_LONGEST;
    if (now - this.wroteAt >= wait * 1000) void this.save();
  }

  /**
   * Writes the world to the vault if anything changed since the last time, or in any case if forced.
   * Waits for a save already under way, and those forced while it ran share the one write after it.
   * Gives back whether the vault holds it, though the world may have moved on a little while it was
   * being written.
   */
  async save(force = false): Promise<boolean> {
    const mine = force ? ++this.asked : 0;
    while (this.saveRun) await this.saveRun;
    if (this.closed) return false;
    const current = this.answered === this.asked && this.written === this.changes && this.savedYear === this.status.year;
    if (force ? this.answered >= mine : current) return true;
    this.saving = true;
    this.ui.emit();
    const began = performance.now();
    this.packing = 0;
    this.saveRun = this.write().finally(() => {
      this.wroteAt = performance.now();
      this.wroteFor = (this.wroteAt - began - this.packing) / 1000;
      this.saving = false;
      this.saveRun = null;
      this.ui.emit();
    });
    return this.saveRun;
  }

  private async write(): Promise<boolean> {
    try {
      const asked = this.asked;
      const history = await this.history.save();
      const year = this.status.year;
      // The samples as they stand with the answer: later ones are not part of what was saved.
      const series = this.series.copy();
      // Everything handed over before the answer is part of what was saved, and nothing after it.
      const limit = this.handedUpTo;
      const queued = performance.now();
      await this.checkpoints.settled();
      this.packing = performance.now() - queued;
      const changes = this.changes;
      const meta = this.meta;
      const world = {
        meta,
        data: { id: this.id, history, register: this.register.serialize(), series, view: this.shell.camera.view, layer: this.sitback.ownLayer, sawToday: this.sawToday, colours: mapColours.notes(), rooting: this.rooting.data() },
        frames: this.keyframes.frames,
        routes: this.keyframes.routes,
      };
      // With no room for it all, the oldest checkpoints go and the world is kept.
      for (;;) {
        try {
          const checkpoints = this.checkpoints.upTo(limit);
          this.packing += (await this.shell.vault.save({ ...world, checkpoints })) ?? 0;
          this.checkpoints.stored(checkpoints);
          break;
        } catch (error) {
          if (!noRoom(error) || !this.checkpoints.trim()) throw error;
        }
      }
      this.savedYear = year;
      this.written = changes;
      this.answered = asked;
      this.savedAt = meta.savedAt;
      return true;
    } catch (error) {
      // A world closed while it was being written has been saved by whoever closed it.
      if (!this.closed) console.warn('The world could not be saved.', error);
      return false;
    }
  }

  /** Stops everything. The world is saved first by `Shell.leave`. */
  /** Packs a picture of the present for the timeline. A picture lost because the world was closed meanwhile is no loss. */
  private keepFrame(): void {
    this.keyframes.add(this.live).catch((error: unknown) => {
      if (!this.closed) console.error(error);
    });
  }

  close(): void {
    this.closed = true;
    this.sitback.close();
    clearInterval(this.autosave);
    clearInterval(this.crier);
    clearTimeout(this.heraldTimer);
    this.near.dispose();
    this.shell.camera.tracked = null;
    this.shell.camera.ceiling = MAX_SCALE;
    this.unsubscribe();
    this.unhand();
    this.uncount?.();
    this.unregister();
    this.history.dispose();
    this.shell.camera.inset = { top: 0, right: 0, bottom: 0, left: 0 };
    const map = this.map;
    if (map) {
      map.setSelection(null);
      map.setAim([], GOLD);
    }
  }
}

/** The page: the planet, the saved worlds, the map, and the world being watched if there is one. */
export class Shell {
  readonly store = new Store();
  /** What is heard, if anything can be. It never touches the world. */
  readonly sound = new Sound();
  /** The one view of the Earth, which the map draws and the close view stands on. */
  readonly camera = new Camera();
  map: AtlasMap | null = null;
  session: Session | null = null;
  /** The saved worlds, the last played first. One just deleted is not among them. */
  worlds: WorldMeta[] = [];
  /** The saved worlds have not been read yet. */
  looking = true;
  /** A world deleted a moment ago, which can still be had back. */
  discarded: WorldMeta | null = null;
  /** A world someone sent a link to, offered on the start screen. */
  invited: Shared | null = null;
  /** What the planet behind the start screen shows. */
  readonly backdrop: Backdrop;
  /** Changes to `backdrop`. */
  readonly scenery = new Store();
  /** What the start screen is waiting for, in words. */
  busy: string | null = null;
  /** A world is being made from another (see `branch.ts`): what it is doing, and how far it has got, 0 to 1. */
  progress: { text: string; share: number; failed?: boolean } | null = null;
  /** Changes to `progress`. */
  readonly work = new Store();
  error: string | null = null;

  constructor(
    readonly earth: Earth,
    readonly vault: Vault,
    /** Where histories and registers come from. Tests pass their own; the page uses the wiring. */
    readonly sources: { createHistoryClient: CreateHistoryClient; createRegister: CreateRegister } = { createHistoryClient, createRegister },
    /** What packs the keyframes. The page passes one that works in a worker. */
    readonly codec: Codec = inPlace,
  ) {
    this.backdrop = new Backdrop({ earth, codec, vault, map: () => this.map }, () => this.scenery.emit());
  }

  async refresh(): Promise<void> {
    try {
      const all = await this.vault.list();
      this.worlds = all.filter((world) => world.discarded === undefined);
      // Deleted just before the page was closed, with nobody left to finish it.
      for (const world of all) {
        if (world.discarded !== undefined && world.id !== this.discarded?.id && Date.now() - world.discarded > UNDO_MS * 2) void this.vault.remove(world.id);
      }
    } catch {
      this.worlds = [];
    }
    this.looking = false;
    this.store.emit();
    if (this.session || this.busy) return;
    this.backdrop.show(this.worlds[0] ?? null);
    void this.describe();
  }

  private readonly described = new Set<string>();
  /** Finds what the list shows of worlds saved before it was kept with them, one after another. */
  private async describe(): Promise<void> {
    for (const world of this.worlds) {
      if (this.session || this.busy || !this.map) return;
      if (world.picture || this.described.has(world.id)) continue;
      this.described.add(world.id);
      try {
        const past = await this.vault.past(world.id);
        if (!past) continue;
        const pictures = new Keyframes(this.earth, this.codec);
        pictures.frames = past.frames.sort((a, b) => a.year - b.year);
        const facts = factsOf(await pictures.decode(pictures.frames.at(-1)!), this.earth, past.colours);
        await this.vault.amend(world.id, facts);
        this.worlds = this.worlds.map((w) => (w.id === world.id ? { ...w, ...facts } : w));
        this.store.emit();
      } catch (error) {
        console.warn('A saved world could not be pictured.', error);
      }
    }
  }

  /** The map arrives a moment after the page, and again never: a session started before it catches up here. */
  attach(map: AtlasMap | null): void {
    this.map = map;
    const session = this.session;
    if (map) map.bare = !session;
    if (map && session) {
      map.setLayer(session.layer);
      map.setCamps(session.camps);
      map.setGood(session.good);
      map.setWorld(session.shown);
      session.applyInsets();
    }
  }

  async begin(seed: string, mode: Mode = 'wild'): Promise<Session | null> {
    return this.open('Laying out the world', async () => {
      const name = seed.trim() || 'hearth';
      const history = await this.sources.createHistoryClient({ seed: name, mode });
      const session = new Session(this, history, this.sources.createRegister(name), null);
      session.choices = choicesOf(session);
      // From the planet behind the start screen, which unrolls into the map.
      this.camera.flyTo(18, 22, this.camera.minScale * 1.02, this.map && !prefersStill() ? 2 : 0);
      // Kept from its first moment, so that a reload straight away does not lose it.
      void session.save();
      return session;
    });
  }

  async resume(id: string): Promise<Session | null> {
    return this.open('Opening the world', async () => {
      const saved = await this.vault.load(id);
      if (!saved) throw new Error('That world is no longer there.');
      const history = await this.sources.createHistoryClient({ seed: saved.meta.seed, saved: saved.data.history });
      return new Session(this, history, this.sources.createRegister(saved.meta.seed, saved.data.register), saved);
    });
  }

  private async open(busy: string, make: () => Promise<Session>): Promise<Session | null> {
    if (this.busy || this.session) return null;
    this.busy = busy;
    this.error = null;
    this.store.emit();
    this.backdrop.stop();
    try {
      this.session = await make();
      this.session.applyInsets();
      if (this.map) this.map.bare = false;
      // An address that offered this world would offer it again on a reload.
      if (this.invited) history.replaceState(null, '', location.pathname);
      this.invited = null;
    } catch (error) {
      this.error = error instanceof Error ? error.message : String(error);
    }
    this.busy = null;
    this.store.emit();
    if (!this.session) this.backdrop.show(this.worlds[0] ?? null);
    return this.session;
  }

  /** Puts a world just made in the place of the one being watched, which has been saved already. */
  replace(make: () => Session): Session {
    this.session?.close();
    const session = (this.session = make());
    session.applyInsets();
    this.store.emit();
    return session;
  }

  /** Saves the world being watched and opens another saved one. */
  async switchTo(id: string): Promise<Session | null> {
    await this.leave();
    return this.session ? null : this.resume(id);
  }

  /** Saves the world being watched and goes back to the start screen. */
  async leave(): Promise<void> {
    const session = this.session;
    if (!session) return;
    // The history is stopped without `setPace`, which would save the world a second time.
    session.leaveReplay(false);
    session.stopRace();
    session.history.setPace('paused');
    await session.save(true);
    session.close();
    this.session = null;
    if (this.map) this.map.bare = true;
    // The planet shows every world in the colours of its states, whatever was asked of the last one.
    this.map?.setCamps(false);
    this.toPlanet();
    await this.refresh();
  }

  /** Draws back until the Earth is the planet behind the start screen. */
  toPlanet(seconds = prefersStill() ? 0 : 1.8): void {
    const camera = this.camera;
    // From down among the houses the way out is long, and there is nothing to see on it any more.
    if (camera.scale > ATLAS_SCALE / 4) camera.flyTo(camera.lon, camera.lat, camera.minScale * 1.02, 0);
    camera.flyTo(camera.lon, 18, camera.globeScale, seconds);
  }

  // ---------------------------------------------------------------- saved worlds

  /** Deletes a world for good. */
  async remove(id: string): Promise<void> {
    await this.vault.remove(id);
    await this.refresh();
  }

  private undo: ReturnType<typeof setTimeout> | undefined;

  /** Deletes a world, and for a moment keeps it where it can be had back. */
  async discard(id: string): Promise<void> {
    const world = this.worlds.find((w) => w.id === id);
    if (!world) return;
    // Only the last one can be had back: an earlier one goes now.
    const earlier = this.discarded;
    clearTimeout(this.undo);
    this.discarded = world;
    this.undo = setTimeout(() => void this.forget(), UNDO_MS);
    await this.vault.amend(id, { discarded: Date.now() });
    if (earlier) await this.vault.remove(earlier.id);
    await this.refresh();
  }

  /** Brings back the world just deleted. */
  async restore(): Promise<void> {
    const world = this.discarded;
    if (!world) return;
    clearTimeout(this.undo);
    this.discarded = null;
    await this.vault.amend(world.id, { discarded: undefined });
    await this.refresh();
  }

  private async forget(): Promise<void> {
    const world = this.discarded;
    if (!world) return;
    this.discarded = null;
    await this.remove(world.id);
  }

  /** Gives a world a name of its own. An empty one, or its seed, takes the name away. */
  async rename(id: string, wanted: string): Promise<void> {
    const seed = this.worlds.find((w) => w.id === id)?.seed ?? this.session?.seed;
    const trimmed = wanted.trim();
    const name = trimmed && trimmed !== seed ? trimmed : undefined;
    if (this.session?.id === id) this.session.rename(name);
    await this.vault.amend(id, { name });
    await this.refresh();
  }

  /** Writes a world to a file the user keeps. */
  async exportWorld(id: string): Promise<void> {
    await this.doing('Writing the file', async () => {
      if (this.session?.id === id) await this.session.save(true);
      const world = await this.vault.load(id);
      if (!world) throw new Error('That world is no longer there.');
      const { name, seed, year } = world.meta;
      download(await toFile(world, this.vault, this.codec), fileName(name ?? seed, formatYear(year)));
    });
  }

  /** Puts the world of a file among the saved ones. A world that is there already is left as it is, and this one comes beside it. */
  async importWorld(file: Blob): Promise<void> {
    await this.doing('Reading the file', async () => {
      const world = await fromFile(file, this.codec);
      const taken = (await this.vault.list()).some((w) => w.id === world.meta.id);
      const id = taken ? `${world.meta.seed}-${Date.now().toString(36)}` : world.meta.id;
      await this.vault.save({ ...world, meta: { ...world.meta, id, savedAt: Date.now() }, data: { ...world.data, id } });
    });
    await this.refresh();
  }

  /** Does something the page waits for, and says so meanwhile, or why it failed. */
  private async doing(what: string, work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = what;
    this.error = null;
    this.store.emit();
    try {
      await work();
    } catch (error) {
      this.error = noRoom(error) ? 'The browser has no room for that world. Delete one and try again.' : error instanceof Error ? error.message : String(error);
    }
    this.busy = null;
    this.store.emit();
  }
}
