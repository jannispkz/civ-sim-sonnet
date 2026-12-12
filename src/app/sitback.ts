/**
 * Sit back: the app has the camera. It asks the director (`director.ts`) what is worth seeing, flies
 * there, goes down among the houses where there is something to watch, stays until it has played and
 * comes up again, with a line or two on what it is. It does nothing a user could not do, through the
 * same calls of the session, and gives everything back at the first touch.
 */
import type { Layer } from '../atlas/layers.ts';
import { blocs } from '../atlas/camps.ts';
import { wrapLon } from '../atlas/camera.ts';
import { Flag } from '../shared/earth.ts';
import { cellAt, cellLat, cellLon } from '../shared/grid.ts';
import { counts, seenKinds } from '../shared/moments.ts';
import { formatYear, stepLength } from '../shared/time.ts';
import { FRESH_YEARS } from '../shared/war.ts';
import { FAMINE_YEARS, PLAGUE_YEARS } from '../shared/scourge.ts';
import { Strife, type Battle, type Body, type ChronicleEvent, type EventKind, type WarRecord } from '../shared/world.ts';
import { peopleOn, settlements } from '../space/settlements.ts';
import { reasons } from './diplomacy.ts';
import { Director, placeOfScene, URGENT, type Lead, type Scene, type Stand } from './director.ts';
import { concernOf } from './follow.ts';
import { count } from './format.ts';
import type { Session } from './session.ts';
import { Store } from './store.ts';
import { placeOf } from './story.ts';
import { beginning, ending, placeAt, verdict, warsOf } from './wars.ts';

/** What is said of the scene on show. */
export interface Caption {
  /** Null while nothing in particular is told. */
  year: number | null;
  place: string;
  text: string;
  /** A second line: how it goes on, or what led up to it. */
  more: string;
}

/**
 * `offer`: the user is asked whether they would like it. `on`: the app has the camera. `yours`: the
 * user has just taken it back, and is told so.
 */
export type SitMode = 'off' | 'offer' | 'on' | 'yours';

/** The story of whoever the viewer follows, which the director puts before others of the same weight. */
const THEIRS = 'theirs';

const OFFER_SECONDS = 40;
const YOURS_SECONDS = 14;

/** Seconds on the map: to fly there and see it, and to read what is said of it. */
const LOOK = 4.5;
const LETTERS_A_SECOND = 22;
const SHORTEST = 6;
const LONGEST = 9.5;
/** A scene on the map can give way to a greater one after so long. */
const LEAST = 4.5;
/** Seconds an ordinary day is watched for, and a feast: the way there, and then the feast itself, quicker. */
const DAY = 15;
const PROCESSION = 15;
const FEAST = 11;
/** Seconds of a town in which nothing can be seen after all. */
const NOTHING = 7;
/** Seconds for which what led up to a scene is told under it. */
const ASIDE = 6;
/** The chapters in which it is seen how a battle ends. */
const ENDS: ReadonlySet<string> = new Set(['surrender', 'repulse', 'withdraw', 'rout', 'after']);
/** However long a story is, the view goes up after this. */
const STORY = 105;
/** Seconds to wait for the view to get down, before it is given up. */
const DESCENT = 14;
/** Over another world, and on its ground. */
const ORBIT = 6;
const GROUND = 12;
const TODAY_SHEET = 14;

/** Which of the speeds close up: a minute a second to watch a battle, a quarter of an hour for the day to pass. */
const SLOW = 1;
const MORNING = 8.75 * 60;
const BRISK = 2;

/** The layer that explains a piece of news. */
const LAYER_OF: Partial<Record<EventKind, Layer>> = {
  state: 'political',
  empire: 'political',
  collapse: 'political',
  war: 'political',
  peace: 'political',
  revolution: 'political',
  treaty: 'political',
  faith: 'faith',
};

/** Screen pixels a degree from which a speck of land in the ocean is seen with the coasts around it. */
const OFFSHORE = 14;
/** The same for news: wide for what is wide, near for what is one place. */
const REACH: Partial<Record<EventKind, number>> = { city: 60, invention: 48, farming: 40, war: 44, revolution: 40, treaty: 16, plague: 22, famine: 34, voyage: 24, empire: 20, collapse: 22, faith: 26 };

const COLD_WAR_OVER = /^The cold war .* is over/;

/** The stories a war belongs to: its own, and that of the friend's war it was joined for. */
const storyOf = (war: WarRecord): string[] => [`war:${war.id}`, ...(war.aid === undefined ? [] : [`war:${war.aid}`])];

interface Show {
  scene: Scene | null;
  cell: number;
  began: number;
  /** When the view got there. */
  there: number | null;
  until: number;
  /** The view is on its way up again. */
  leaving: boolean;
  /** Time stood still for it since then. */
  heldAt: number | null;
  told: boolean;
  went: boolean;
  today?: boolean;
}

export class SitBack extends Store {
  mode: SitMode = 'off';
  caption: Caption | null = null;
  readonly director = new Director();
  /** The moment of the click or turn of the wheel that took the camera back, which does nothing else on the map. */
  wokeAt = -1;

  private show: Show | null = null;
  private own: Layer = 'natural';
  private ownCamps = false;
  private pace = SLOW;
  private clock = 0;
  private last = 0;
  private asked = 0;
  private ended = 0;
  /** Events read, and the year up to which the battles have been. */
  private read = 0;
  private year = -Infinity;
  private battles = -Infinity;
  private rested = false;
  private seen: Set<EventKind> = new Set();
  /** The name of every state, faith and people met with, and the story it stands for. */
  private readonly names = new Map<string, string>();
  private fields = 0;
  /** An ordinary day has been seen. */
  private visited = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly session: Session) {
    super();
    this.director.followed.add(THEIRS);
  }

  get on(): boolean {
    return this.mode === 'on';
  }

  /** The layer the user chose, whatever is on show. */
  get ownLayer(): Layer {
    return this.on ? this.own : this.session.layer;
  }

  private turn(mode: SitMode, seconds = 0): void {
    this.mode = mode;
    clearTimeout(this.timer);
    if (seconds) this.timer = setTimeout(() => this.turn('off'), seconds * 1000);
    this.emit();
  }

  /** Asks whether the user would like it. The question goes away by itself. */
  offer(): void {
    if (this.mode === 'off') this.turn('offer', OFFER_SECONDS);
  }

  decline(): void {
    if (!this.on) this.turn('off');
  }

  toggle(): void {
    if (this.on) this.stop();
    else this.start();
  }

  start(): void {
    const { session } = this;
    if (this.on) return;
    const { camera } = session.shell;
    session.leaveReplay(false);
    session.endJourney(false);
    session.cancelPower();
    session.travel(null);
    session.near.unfollow();
    session.clearSelection();
    session.tour = null;
    session.today = false;
    session.sheet = null;
    session.finding = false;
    session.powersOpen = false;
    this.own = session.layer;
    this.ownCamps = session.camps;
    this.pace = session.near.pace;
    camera.cuts = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    session.setPace('watch');
    // What has only just happened is worth telling at once; the rest is known to have been.
    const events = session.history.events;
    const recent = session.status.year - Math.max(6, stepLength(session.status.year) * 3);
    let from = events.length;
    while (from > 0 && events[from - 1].year > recent) from--;
    this.read = from;
    this.seen = seenKinds(events.slice(0, from));
    this.year = this.battles = recent;
    this.last = 0;
    this.ended = this.clock;
    this.rested = false;
    this.caption = { year: null, place: '', text: 'Sit back. The story comes to you.', more: '' };
    this.show = session.near.close ? this.showing(null, -1) : null;
    this.turn('on');
    session.applyInsets();
    session.ui.emit();
    if (this.show) this.leave(this.show);
    else camera.flyTo(camera.lon, camera.lat, Math.min(camera.scale, this.overview), 2);
  }

  /** The user has the camera again, from this very moment. `woke` is when the click that did it came. */
  stop(woke = -1): void {
    if (!this.on) return;
    const { session } = this;
    const { camera } = session.shell;
    this.wokeAt = woke;
    this.show = null;
    this.caption = null;
    this.turn('yours', YOURS_SECONDS);
    camera.halt();
    camera.cuts = false;
    session.near.setPace(this.pace);
    this.layer(this.own, this.ownCamps);
    session.map?.setSelection(null);
    session.applyInsets();
    session.ui.emit();
  }

  close(): void {
    clearTimeout(this.timer);
    this.mode = 'off';
    this.session.shell.camera.cuts = false;
  }

  // ---------------------------------------------------------------- what has happened

  /** The stories a text tells of, by the names in it. */
  private named(text: string): string[] {
    const found: string[] = [];
    for (const [name, thread] of this.names) {
      const at = text.indexOf(name);
      if (at < 0 || found.includes(thread)) continue;
      const after = text.charCodeAt(at + name.length);
      // "Tas" is not in "Tasmania".
      if (at + name.length < text.length && ((after >= 97 && after <= 122) || (after >= 65 && after <= 90))) continue;
      found.push(thread);
    }
    return found;
  }

  private learn(): void {
    const { live } = this.session;
    for (const p of live.polities) this.names.set(p.name, `state:${p.id}`);
    for (const f of live.faiths) this.names.set(f.name, `faith:${f.id}`);
    for (const c of live.cultures) if (!this.names.has(c.name)) this.names.set(c.name, `culture:${c.id}`);
  }

  private hear(): void {
    const { session } = this;
    const { events } = session.history;
    const { live } = session;
    if (events.length === this.read && live.year === this.year) return;
    const leads: Lead[] = [];
    if (events.length > this.read) {
      this.learn();
      for (; this.read < events.length; this.read++) leads.push(this.lead(events[this.read]));
    }
    // What the chronicle leaves out: how the wars go on, those that have been told of before all others.
    const people = live.cells.population;
    const fresh = (live.battles ?? []).filter((b) => b.year > this.battles && live.year - b.year < FRESH_YEARS && b.war !== undefined && people[b.cell] >= 1 && (b.met !== undefined || session.cityAt(b.cell)) && !leads.some((l) => l.cell === b.cell));
    const told = (b: Battle): number => Number(this.director.knows(`war:${b.war}`));
    fresh.sort((a, b) => told(b) - told(a) || people[b.cell] - people[a.cell]);
    this.battles = Math.max(this.battles, live.battles?.at(-1)?.year ?? -Infinity);
    for (const b of fresh.slice(0, 2)) leads.push(this.battle(b));
    this.year = live.year;
    if (leads.length) this.director.hear(leads, this.clock);
  }

  private lead(event: ChronicleEvent): Lead {
    const { live } = this.session;
    const { kind, cell, year, text } = event;
    const first = counts(event) && !this.seen.has(kind);
    if (counts(event)) this.seen.add(kind);
    const threads = this.named(text);
    const war = kind === 'war' || kind === 'peace' ? this.warOf(event) : undefined;
    if (war) threads.push(...storyOf(war));
    const holder = cell >= 0 ? live.cells.polity[cell] : 0;
    if (holder && !threads.includes(`state:${holder}`) && kind !== 'voyage') threads.push(`state:${holder}`);
    // What only happened in their land is theirs if it is of some account.
    if (concernOf(this.session, event) >= (event.importance >= 2 ? 1 : 2)) threads.push(THEIRS);
    return {
      id: `event:${event.id}`,
      year,
      kind,
      cell,
      importance: event.importance,
      text,
      body: event.body,
      threads,
      first,
      great: Boolean(event.fork || event.act),
      ends: kind === 'peace' || kind === 'collapse' || (kind === 'treaty' && COLD_WAR_OVER.test(text)),
      opens: war !== undefined && kind === 'war' && Math.abs(war.began - year) < 0.01,
      drama: cell >= 0 ? this.dramaOf(event) : undefined,
    };
  }

  /** What of a piece of news can be watched, and where. */
  private dramaOf({ id, kind, cell }: ChronicleEvent): Lead['drama'] {
    const { live } = this.session;
    const { population, strife } = live.cells;
    const revolt = live.uprisings?.find((u) => u.event === id);
    if (revolt) return { what: 'rising', years: FRESH_YEARS, cell: revolt.cell };
    if (population[cell] >= 1 && live.battles?.some((b) => b.cell === cell && live.year - b.year < FRESH_YEARS)) return { what: 'battle', years: FRESH_YEARS };
    if (kind === 'famine') return strife[cell] & Strife.Famine ? { what: 'ordeal', years: FAMINE_YEARS } : undefined;
    if (kind !== 'plague') return undefined;
    // A sickness is told of where it came from; by then it may be killing in other towns.
    let worst: number | undefined = strife[cell] & Strife.Plague ? cell : undefined;
    let most = 0;
    if (worst === undefined) for (const c of live.cities) if (!c.ruined && c.population > most && strife[c.cell] & Strife.Plague) [worst, most] = [c.cell, c.population];
    return worst === undefined ? undefined : { what: 'ordeal', years: PLAGUE_YEARS + 0.5, cell: worst };
  }

  /** The war a piece of news is about. */
  private warOf(event: ChronicleEvent): WarRecord | undefined {
    const { live } = this.session;
    const log = live.warLog ?? [];
    const step = stepLength(event.year) + 0.01;
    const fought = live.battles?.findLast((b) => b.cell === event.cell && Math.abs(b.year - event.year) <= step);
    return (
      log.findLast((w) => (event.kind === 'peace' ? w.ended !== undefined && Math.abs(w.ended - event.year) <= step : true) && w.names.every((name) => event.text.includes(name))) ??
      (fought?.war === undefined ? undefined : log.find((w) => w.id === fought.war))
    );
  }

  private battle(b: Battle): Lead {
    const { session } = this;
    const war = session.live.warLog?.find((w) => w.id === b.war);
    const name = (id: number): string => session.polity(id)?.name ?? war?.names[war.sides.indexOf(id)] ?? 'The enemy';
    const place = placeAt(b.cell, (cell) => session.cityAt(cell), session.live.cities);
    const [attacker, defender] = [name(b.winner), name(b.loser)];
    // Far from any town there is no name for what they fight over.
    const wild = place.startsWith('the country at');
    const sea = b.met !== undefined && !(session.shell.earth.flags[b.met] & Flag.Land);
    return {
      id: `battle:${b.year}:${b.cell}`,
      year: b.year,
      kind: 'war',
      cell: b.cell,
      importance: 1,
      before: sea
        ? `The fleet of ${attacker} sails against ${defender}.`
        : wild
          ? `${attacker} marches against ${defender}.`
          : `${attacker} marches on ${place}, which ${defender} holds.`,
      text: wild ? (b.repelled ? `${defender} beats off ${attacker}.` : `${attacker} takes the land from ${defender}.`) : b.repelled ? `${defender} beats off ${attacker} at ${place}.` : `${attacker} takes ${place} from ${defender}.`,
      threads: [...(war ? storyOf(war) : [`war:${b.war}`]), `state:${b.winner}`, `state:${b.loser}`, ...(session.rooting.standing?.realms.some((r) => r.id === b.winner || r.id === b.loser) ? [THEIRS] : [])],
      drama: { what: 'battle', years: FRESH_YEARS },
    };
  }

  /** Where one could go on a day without news: where the stories told so far are at home, and the greatest places. */
  private stands(): Stand[] {
    const { session } = this;
    const { live } = session;
    const out: Stand[] = [];
    const told = this.director.threads;
    const known = told.filter((t) => t.startsWith('state:')).slice(-4).map((t) => Number(t.slice(6)));
    const greatest = [...live.polities].sort((a, b) => b.population - a.population).slice(0, 3).map((p) => p.id);
    const states = [...new Set([...known.reverse(), ...greatest])].filter((id) => session.polity(id));
    const towns = live.cities.filter((c) => !c.ruined && !c.scorched && live.cells.population[c.cell] >= 1).sort((a, b) => b.population - a.population);
    // Until there are states the days are much alike, and one of them will do.
    const visit = (town: (typeof towns)[number], threads: string[]): void => {
      out.push({ id: `day:${town.id}`, how: 'day', cell: town.cell, threads });
      // Feasts want a town to walk through.
      if (town.population >= 2000) out.push({ id: `feast:${town.id}`, how: 'feast', cell: town.cell, threads });
    };
    for (const id of states) {
      const thread = `state:${id}`;
      out.push({ id: thread, how: 'state', cell: session.polity(id)!.capital, threads: [thread] });
      for (const town of towns.filter((c) => c.polity === id).slice(0, 2)) visit(town, [thread]);
    }
    if (!states.length && !this.visited) for (const town of towns.slice(0, 3)) visit(town, []);
    const faiths = [...live.faiths].sort((a, b) => b.followers - a.followers);
    for (const faith of faiths.filter((f) => f.kind !== 'ancestral' && f.followers >= 1e5).slice(0, 2)) out.push({ id: `faith:${faith.id}`, how: 'faith', cell: -1, threads: [`faith:${faith.id}`] });
    for (const body of ['moon', 'mars'] as const) if (peopleOn(body, live.future) >= 1) out.push({ id: body, how: 'world', cell: -1, threads: [`body:${body}`], body });
    return out;
  }

  // ---------------------------------------------------------------- the scenes

  /** The scale from which a good part of the world is in view; all of it while there is little in it. */
  private get overview(): number {
    const { camera } = this.session.shell;
    return camera.minScale * (this.session.live.polities.length ? 1.7 : 1.02);
  }

  private showing(scene: Scene | null, cell: number): Show {
    return { scene, cell, began: this.clock, there: null, until: Infinity, leaving: false, heldAt: null, told: false, went: false };
  }

  /** Called once a frame. */
  tick(now: number): void {
    const dt = this.last ? Math.min(0.1, Math.max(0, (now - this.last) / 1000)) : 0;
    if (!this.on) return;
    this.last = now;
    this.clock += dt;
    const { session } = this;
    const { show } = this;
    if (show) return this.carryOn(show);
    if (session.today) {
      this.show = { ...this.showing(null, -1), today: true, until: this.clock + TODAY_SHEET };
      this.say(session.status.year, 'Today', 'History has reached today. It runs on in a moment.');
      return;
    }
    // Today has been seen already, and history waits there to be told to go on.
    if (session.status.pace === 'paused') session.setPace('watch');
    if (this.clock - this.asked < 0.2) return;
    this.asked = this.clock;
    this.hear();
    const idle = this.clock - this.ended;
    const scene = this.director.next({ at: this.clock, year: session.status.year, idle, stands: () => this.stands() });
    if (scene) return this.begin(scene);
    if (idle > 2.5 && !this.rested) this.rest();
  }

  /** Nothing to see for now: the view draws back to where the world can be seen changing, on the user's own layer. */
  private rest(): void {
    this.rested = true;
    const { session } = this;
    const { camera } = session.shell;
    this.layer(this.own, this.ownCamps);
    if (camera.scale > this.overview * 1.2) camera.flyTo(camera.lon, camera.lat, this.overview, 4);
    this.say(null, '', 'Quiet years go by.');
  }

  private say(year: number | null, place: string, text: string, more = ''): void {
    this.caption = { year, place, text, more };
    this.emit();
  }

  private begin(scene: Scene): void {
    const { session } = this;
    const { lead, stand } = scene;
    const show = (this.show = this.showing(scene, placeOfScene(scene)));
    this.rested = false;
    session.map?.setSelection(null);
    const body = lead?.body ?? stand?.body;
    if (body) return this.toWorld(show, body, lead);
    if (session.away) session.travel(null);
    const year = lead?.year ?? session.status.year;
    const place = show.cell >= 0 ? placeOf(session, show.cell) : lead ? 'The whole world' : '';
    if (scene.how === 'down') {
      show.heldAt = this.clock;
      this.say(year, place, lead!.before ?? lead!.text, this.aside(lead!, true));
      this.layer('natural');
      this.goDown(lead!);
      session.near.setPace(SLOW);
    } else if (scene.how === 'day' || scene.how === 'feast') {
      show.heldAt = this.clock;
      this.visited = true;
      const town = session.cityAt(show.cell)?.name ?? 'the country';
      this.say(year, place, scene.how === 'feast' ? `${town} gets ready for a feast day.` : `An ordinary day in ${town}.`);
      this.layer('natural');
      // Everyone is up, and the light lasts.
      session.near.minute = MORNING;
      session.lookIn(show.cell);
      session.near.setPace(SLOW);
    } else if (stand) this.portrait(show, stand);
    else this.onMap(show, lead!, place);
  }

  private layer(layer: Layer, camps = false): void {
    if (this.session.camps !== camps) this.session.setCamps(camps);
    if (this.session.layer !== layer) this.session.setLayer(layer);
  }

  /** Whether a piece of news is best seen with every state in the colour of the camp it stands in. */
  private camped(lead: Lead): boolean {
    const { live } = this.session;
    const war = lead.kind === 'war' && live.warLog?.find((w) => lead.threads.includes(`war:${w.id}`));
    return (lead.kind === 'treaty' || Boolean(war && war.great)) && blocs(live).length > 1;
  }

  private onMap(show: Show, lead: Lead, place: string): void {
    const { session } = this;
    const { camera } = session.shell;
    const layer = LAYER_OF[lead.kind] ?? 'natural';
    this.layer(layer, this.camped(lead));
    const more = this.aside(lead);
    this.say(lead.year, place, lead.text, more);
    const state = lead.threads.find((t) => t.startsWith('state:'));
    const whole = state && (lead.kind === 'state' || lead.kind === 'empire') ? session.extent('state', Number(state.slice(6))) : null;
    if (whole) camera.flyTo(whole.lon, whole.lat, Math.min(60, this.fitting(whole.span)), 1.8);
    else if (lead.cell < 0) camera.flyTo(camera.lon, 18, camera.minScale * 1.02, 1.8);
    else camera.flyTo(cellLon(lead.cell), cellLat(lead.cell), Math.max(camera.minScale * 1.3, this.atSea(lead.cell) ? OFFSHORE : (REACH[lead.kind] ?? 34)), 1.8);
    if (lead.cell >= 0) {
      const at = { lon: cellLon(lead.cell), lat: cellLat(lead.cell) };
      session.map?.setSelection(at);
      session.map?.ripple(at.lon, at.lat, [255, 214, 107], lead.importance === 3);
    }
    this.stay(show, LOOK + (lead.text.length + more.length) / LETTERS_A_SECOND, lead.importance === 3 || Boolean(lead.first || lead.opens));
  }

  /** Whether there is next to nothing but water around a place, so that from close by nobody could tell where it is. */
  private atSea(cell: number): boolean {
    const { earth } = this.session.shell;
    const [lon, lat] = [cellLon(cell), cellLat(cell)];
    let land = 0;
    for (let y = -6; y <= 6; y += 2) for (let x = -10; x <= 10; x += 2) if (earth.flags[cellAt(wrapLon(lon + x), Math.max(-89, Math.min(89, lat + y)))] & Flag.Land) land++;
    return land < 77 * 0.08;
  }

  /** The scale at which so many degrees fill the part of the view that is free. */
  private fitting(span: number): number {
    const { camera } = this.session.shell;
    const { inset } = camera;
    const room = Math.min(camera.width - inset.left - inset.right, camera.height - inset.top - inset.bottom);
    return Math.max(camera.minScale, (room * 0.7) / span);
  }

  /** A state or a faith as it stands, on its own layer. */
  private portrait(show: Show, stand: Stand): void {
    const { session } = this;
    const id = Number(stand.id.slice(stand.id.indexOf(':') + 1));
    const year = session.status.year;
    if (stand.how === 'state') {
      const state = session.polity(id);
      if (state) {
        const town = session.cityAt(state.capital)?.name;
        const age = Math.round(year - state.founded);
        this.say(year, town ? `Ruled from ${town}` : '', `${state.name} holds ${count(state.population)} people, under ${state.ruler}.`, age >= 2 ? `It has stood for ${age.toLocaleString('en-US')} years.` : '');
      }
    } else {
      const faith = session.faith(id);
      if (faith) this.say(year, '', `${count(faith.followers)} people follow ${faith.name}.`, faith.founder ? `It goes back to ${faith.founder}, in ${formatYear(faith.founded)}.` : '');
    }
    if (session.camps) session.setCamps(false);
    session.showOnMap(stand.how === 'state' ? 'state' : 'faith', id);
    this.stay(show, SHORTEST + 1, false);
  }

  /** How long a scene on the map is. Time slows for the lesser ones as it does for any news, and for the great ones it waits. */
  private stay(show: Show, seconds: number, slow: boolean): void {
    const stay = Math.min(LONGEST, Math.max(SHORTEST, seconds));
    show.until = this.clock + stay;
    if (slow) this.session.history.setPace('watch', { linger: stay });
  }

  /** To where it is being fought, or to the town it goes on in. */
  private goDown(lead: Lead): void {
    const { session } = this;
    const event = lead.id.startsWith('event:') ? session.history.events.findLast((e) => `event:${e.id}` === lead.id) : undefined;
    if (lead.drama?.what !== 'battle') return event && lead.drama?.what === 'rising' ? session.watchEvent(event) : session.lookIn(lead.drama?.cell ?? lead.cell);
    const { live } = session;
    const fought = live.battles?.findLast((b) => b.cell === lead.cell && live.year - b.year < FRESH_YEARS);
    // An attack beaten off in the open never got to the town. Of the others, some are watched in the field and some at the walls.
    const open = fought?.met !== undefined && (fought.repelled || !session.cityAt(lead.cell) || this.fields++ % 3 === 1);
    session.goToFight(open ? fought.met! : lead.cell, open);
  }

  private toWorld(show: Show, body: Body, lead: Lead | null): void {
    const { session } = this;
    const year = lead?.year ?? session.status.year;
    const people = peopleOn(body, session.live.future);
    const name = body === 'moon' ? 'the Moon' : 'Mars';
    this.say(year, body === 'moon' ? 'On the Moon' : 'On Mars', lead?.text ?? `${count(people)} people live on ${name} now.`, lead && people >= 1 ? `${count(people)} people live here now.` : '');
    this.layer('natural');
    session.travel(body);
    show.heldAt = this.clock;
    show.until = this.clock + ORBIT;
    session.history.setPace('watch', { linger: ORBIT });
  }

  private carryOn(show: Show): void {
    const { session } = this;
    if (show.today) {
      if (this.clock < show.until && session.today) return;
      session.today = false;
      session.ui.emit();
      session.setPace('watch');
      return this.finish();
    }
    if (show.leaving) {
      // Up again once the houses are out of sight and history has its time back.
      if (session.near.close && this.clock - show.until < 8) return;
      return this.finish(show.heldAt === null ? 0 : this.clock - show.heldAt);
    }
    const how = show.scene?.how;
    if (session.away) return this.onWorld(show);
    if (how === 'down' || how === 'day' || how === 'feast') return this.among(show, how);
    if (this.clock >= show.until) return this.finish();
    this.hear();
    if (this.clock - show.began < LEAST || this.clock - this.asked < 0.2) return;
    this.asked = this.clock;
    const better = this.director.next({ at: this.clock, year: session.status.year, idle: 0, stands: () => [] }, URGENT);
    if (better) this.begin(better);
  }

  /** Down among the houses. */
  private among(show: Show, how: 'down' | 'day' | 'feast'): void {
    const { session } = this;
    const { near } = session;
    if (!near.close || session.shell.camera.flying || near.busy) {
      if (show.there === null && this.clock - show.began > DESCENT) this.leave(show);
      return;
    }
    show.there ??= this.clock;
    const been = this.clock - show.there;
    if (how === 'down') {
      const telling = near.telling;
      if (telling) {
        show.told = true;
        const line = near.caption()?.trouble.split(' · ')[0] ?? '';
        const lead = show.scene!.lead!;
        // How it ends is told when it can be seen, and what led up to it has been read by the time it starts in earnest.
        // The town may be suffering from another sickness than the one the news was of.
        const other = lead.kind === 'plague' && line !== '' && !lead.text.includes(line.split(',')[0].replace(/^The /, ''));
        const text = other ? `Sickness has come to ${session.cityAt(show.cell)?.name ?? 'the country'}.` : lead.before && !ENDS.has(telling.chapter) ? lead.before : lead.text;
        if (line && this.caption && (been > ASIDE || other) && (this.caption.more !== line || this.caption.text !== text)) this.say(this.caption.year, this.caption.place, text, line);
        // The scene has played: what is left is the quiet after it.
        if ((telling.chapter === 'after' && telling.since > 2) || (telling.chapter === 'leaving' && telling.since > 4)) return this.leave(show);
      } else if (show.told ? been > 3 : been > NOTHING) return this.leave(show);
      if (been > STORY) this.leave(show);
      return;
    }
    if (!show.went && near.here) {
      show.went = true;
      show.there = this.clock;
      if (how === 'feast' && near.holiday) {
        near.toFeast();
        const feast = near.caption()?.feast;
        if (feast && this.caption) this.say(near.date, this.caption.place, `A feast day in ${session.cityAt(show.cell)?.name ?? 'the town'}: ${feast}.`);
        return;
      }
      show.told = true;
      // Those spared the motion see the town from where they stand.
      const someone = session.shell.camera.cuts ? null : near.stroll();
      near.setPace(BRISK);
      if (someone && this.caption) this.say(this.caption.year, this.caption.place, `An ordinary day in ${session.cityAt(show.cell)?.name ?? 'the country'}.`, `${someone.name}, ${someone.age}, ${someone.work.toLowerCase()}.`);
      return;
    }
    if (show.went && !show.told && been > PROCESSION && near.pace === SLOW) near.setPace(BRISK);
    if (been > (show.went ? (show.told ? DAY : PROCESSION + FEAST) : NOTHING)) this.leave(show);
  }

  /** Over the Moon or Mars, and down to where people live there. */
  private onWorld(show: Show): void {
    const { session } = this;
    if (this.clock < show.until) return;
    const { live } = session;
    const body = session.away!.body;
    if (!show.went) {
      show.went = true;
      const places = settlements(body, session.seed, live.future).filter((s) => s.population >= 1);
      const place = places.sort((a, b) => b.population - a.population)[this.fields++ % Math.max(1, Math.min(3, places.length))];
      if (place) {
        show.until = this.clock + GROUND;
        session.land(place.id);
        if (this.caption) this.say(this.caption.year, this.caption.place, this.caption.text, `${place.name}, at ${place.site.place}: ${count(place.population)} people.`);
        return;
      }
    }
    if (session.away!.settlement) {
      session.land(null);
      show.until = this.clock + 2;
      return;
    }
    session.travel(null);
    this.finish(this.clock - (show.heldAt ?? this.clock));
  }

  /** Up from among the houses. */
  private leave(show: Show): void {
    const { session } = this;
    const { camera } = session.shell;
    show.leaving = true;
    show.until = this.clock;
    session.near.unfollow();
    const at = show.cell >= 0 ? { lon: cellLon(show.cell), lat: cellLat(show.cell) } : camera;
    camera.flyTo(wrapLon(at.lon), at.lat, 34, 1.8);
  }

  private finish(away = 0): void {
    this.show = null;
    this.ended = this.clock;
    this.director.over(this.clock);
    const { session } = this;
    if (away > 0) session.history.setPace('watch', { away, linger: 1.5 });
  }

  // ---------------------------------------------------------------- what is said

  /** What led up to a piece of news, or how it went on: one sentence, or nothing. Never how it ends while it has yet to be seen. */
  private aside(lead: Lead, unseen = false): string {
    const { session } = this;
    const { live } = session;
    const thread = (kind: string): number => Number(lead.threads.find((t) => t.startsWith(kind))?.slice(kind.length) ?? NaN);
    if (lead.kind === 'war' || lead.kind === 'peace') {
      const war = warsOf(live).find((w) => w.id === thread('war:'));
      if (!war) return '';
      if (lead.kind === 'peace') return verdict(war).side === null ? ending(war) : verdict(war).text;
      if (unseen && (war.began ?? lead.year) < lead.year) return `They have been at war since ${formatYear(war.began!)}.`;
      if ((war.began ?? lead.year) < lead.year) return war.ended === undefined ? `They have been at war since ${formatYear(war.began!)}. ${verdict(war).text}` : verdict(war).text;
      return beginning(war)?.text ?? '';
    }
    if (lead.kind === 'treaty') {
      const tie = live.ties?.find((t) => t.kind === 'rivalry' && lead.threads.includes(`state:${t.a}`) && lead.threads.includes(`state:${t.b}`));
      const why = tie ? reasons(tie) : '';
      return why ? `What divides them: ${why}.` : '';
    }
    const state = session.polity(thread('state:'));
    if (!state) return '';
    // Not of a town that was left, nor of the land around it.
    if ((lead.kind === 'collapse' || lead.kind === 'empire') && lead.text.includes(`${state.name} `)) {
      const age = Math.round(lead.year - state.founded);
      return age >= 2 ? `${state.name} was founded ${age.toLocaleString('en-US')} years ago.` : '';
    }
    return '';
  }
}
