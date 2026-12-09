import { useRef, useState } from 'preact/hooks';
import { BIOME_NAMES } from '../shared/earth.ts';
import { distanceKm } from '../shared/grid.ts';
import type { StreetScreenProps } from '../shared/street.ts';
import type { ActResult, FateKind, HistoryClient, Notable, PlaceContext } from '../shared/world.ts';
import { formatYear } from '../shared/time.ts';
import { clock, planDay } from './day.ts';
import { useMountEffect } from './hooks.ts';
import { PLAN_NAMES } from './layout.ts';
import { ageAt, deadAt, type Life, livesAt } from './lives.ts';
import { LANDMARK_NAMES } from './monuments.ts';
import { pastOf } from './place.ts';
import { Person } from './Person.tsx';
import { StreetRegister } from './register.ts';
import { View } from './renderer.ts';
import { Stage } from './stage.ts';
import { nextTarget, SPEEDS, stepAt, yearsPerSecond } from './time.ts';
import './street.css';

type Biographies = HistoryClient & { notable?: (id: number) => Promise<Notable | null> };

interface Notice {
  id: number;
  year: number;
  text: string;
  until: number;
}
/** The chosen speed outlives the street it was chosen in. */
type Pace = { current: number };

function Visit(props: StreetScreenProps & { pace: Pace; arrived: (cell: number, follow?: string) => void }) {
  const [visit, setVisit] = useState<{ stage: Stage; n: number } | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState('');
  const active = useRef(true), revision = useRef(0), working = useRef(false);
  const last = useRef<{ cell: number; follow?: string }>({ cell: props.cell, follow: props.follow });
  const callbacks = useRef(props);
  callbacks.current = props;
  const book = props.register as StreetRegister;
  async function load(cell: number, follow?: string, meet = false) {
    if (working.current) return;
    last.current = { cell, follow };
    const token = ++revision.current;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      const saved = follow ? book.get(follow) : undefined;
      if (saved?.notable) {
        const record = await (props.history as Biographies).notable?.(saved.notable.id);
        if (!active.current || token !== revision.current) return;
        if (record) book.updateNotable(record);
      }
      const where = saved ? livesAt(saved, props.history.status.year) : cell;
      const place = await props.history.place(where);
      if (!active.current || token !== revision.current) return;
      const next = new Stage(place, props.earth, book, follow, { past: pastOf(props.history.events, where, place.year), acts: props.history.snapshot.acts ?? [] });
      if (meet && !follow) {
        const someone = next.interesting();
        if (someone) next.select(someone);
      }
      setVisit({ stage: next, n: token });
      if (where !== props.cell) callbacks.current.arrived(where, follow);
    } catch (e) {
      if (active.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (active.current && token === revision.current) {
        setBusy(false);
        working.current = false;
      }
    }
  }
  useMountEffect(() => {
    void load(props.cell, props.follow, props.followSomeone);
    return () => {
      active.current = false;
      revision.current++;
    };
  });
  const retry = () => void load(last.current.cell, last.current.follow);
  if (!visit) {
    return (
      <section class='hs-screen hs-loading'>
        {error
          ? (
            <>
              <p>{error}</p>
              <button onClick={retry}>Try again</button>
            </>
          )
          : <p>Opening the street…</p>}
        <button onClick={props.onExit}>Back to map</button>
      </section>
    );
  }
  return (
    <Street
      key={visit.n}
      first={visit.stage}
      history={props.history}
      book={book}
      pace={props.pace}
      busy={busy}
      error={error}
      retry={retry}
      exit={props.onExit}
      move={(p, stage) => {
        book.remember(p, stage.families, stage.place);
        void load(livesAt(p, stage.date), p.id);
      }}
    />
  );
}

function Street(
  { first, history, book, pace, busy, error, retry, exit, move }: {
    first: Stage;
    history: HistoryClient;
    book: StreetRegister;
    pace: Pace;
    busy: boolean;
    error: string;
    retry: () => void;
    exit: () => void;
    move: (p: Life, stage: Stage) => void;
  },
) {
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  const cRef = useRef<HTMLCanvasElement>(null), viewRef = useRef<View | null>(null), panel = useRef<HTMLDivElement>(null);
  const live = useRef(first);
  const stage = live.current;
  /** The date on show. At year speeds it runs smoothly toward the year the town was last drawn at. */
  const shown = useRef(first.date);
  const arrived = useRef(first.date);
  const notices = useRef<Notice[]>([]);
  const failure = useRef('');
  const resume = useRef(pace.current || 1);
  const hold = useRef(busy);
  hold.current = busy;
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; pan: boolean } | null>(null);
  const [tracking, setTracking] = useState(true);
  const track = useRef(true);
  const enable = (yes: boolean) => {
    track.current = yes;
    setTracking(yes);
  };
  const person = stage.selected;
  const speed = SPEEDS[pace.current];
  const lapse = speed.years > 0;
  function setSpeed(i: number) {
    i = Math.max(0, Math.min(SPEEDS.length - 1, i));
    const stage = live.current;
    const next = SPEEDS[i];
    if (!next.years && SPEEDS[pace.current].years) {
      // Back from the lapse: the date, the sky and everyone's day line up with the town again.
      if (shown.current < stage.place.year) shown.current = stage.place.year;
      stage.date = shown.current;
      stage.look();
      for (const w of stage.walkers) planDay(w, stage.ground, stage.weather);
      viewRef.current?.season(stage.weather);
    }
    if (i) resume.current = i;
    pace.current = i;
    stage.rate = next.minutes;
    failure.current = '';
    refresh();
  }
  function choose(p: Life) {
    if (hold.current) return;
    const stage = live.current;
    if (!deadAt(p, stage.date) && livesAt(p, stage.date) !== stage.place.cell) {
      move(p, stage);
      return;
    }
    stage.select(p);
    enable(true);
    const w = stage.people.get(p.id);
    if (w) viewRef.current?.focus(w);
    else if (deadAt(p, stage.date)) viewRef.current?.focusGrave(p);
    refresh();
  }
  /** Blesses or curses a person: an act of the history, after which their life is what the acts say. */
  async function lay(p: Life, fate: FateKind): Promise<ActResult> {
    const year = history.status.year;
    const stage = live.current;
    const cell = livesAt(p, year);
    const { origin, line, generation, member } = p;
    const result = await history.act({
      kind: 'fate',
      cell,
      person: { origin, line, generation, member },
      fate,
      name: p.name,
      place: cell === stage.place.cell ? stage.place.settlement?.name ?? '' : '',
      ...(p.notable ? { notable: p.notable.id } : {}),
    });
    if (!result.ok) return result;
    const now = live.current;
    now.families.use(history.snapshot.acts);
    book.reconcile(now.families);
    if (p.notable) {
      const record = await (history as Biographies).notable?.(p.notable.id);
      if (record) book.updateNotable(record);
    }
    refresh();
    return result;
  }
  function interesting() {
    const p = live.current.interesting();
    if (p) choose(p);
  }
  function overview() {
    enable(false);
    const c = cRef.current;
    if (c) viewRef.current?.overview(c.clientWidth, c.clientHeight);
  }
  function close() {
    live.current.selected = undefined;
    enable(false);
    refresh();
  }
  useMountEffect(() => {
    const c = cRef.current!, ctx = c.getContext('2d', { alpha: false });
    if (!ctx) return;
    const view = new View(first.ground, first.weather);
    viewRef.current = view;
    first.rate = SPEEDS[pace.current].minutes;
    let width = 1, height = 1, alive = true;
    const size = () => {
      width = Math.max(1, c.clientWidth);
      height = Math.max(1, c.clientHeight);
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      c.width = Math.round(width * dpr);
      c.height = Math.round(height * dpr);
    };
    const resize = new ResizeObserver(size);
    resize.observe(c);
    size();
    c.focus();
    view.framePeople(first.walkers, first.minute);
    const initial = first.selected && first.people.get(first.selected.id);
    if (initial) view.focus(initial);
    else if (first.selected && deadAt(first.selected, first.date)) view.focusGrave(first.selected);
    if (first.selected) {
      view.x = view.targetX;
      view.y = view.targetY;
      view.zoom = view.targetZoom;
    }

    let serial = 0, read = history.events.length, fate = '';
    const notice = (year: number, text: string) => {
      notices.current = [...notices.current.slice(-2), { id: ++serial, year, text, until: performance.now() + 7000 }];
    };
    const news = () => {
      const stage = live.current, events = history.events;
      for (; read < events.length; read++) {
        const e = events[read];
        const near = e.cell >= 0 ? distanceKm(stage.place.cell, e.cell) : Infinity;
        if (near < 150 || (e.importance >= 2 && near < 600) || (e.cell < 0 && e.importance === 3)) notice(e.year, e.text);
      }
      const p = stage.selected;
      const state = !p ? '' : p.id + (deadAt(p, shown.current) ? ':dead' : livesAt(p, shown.current) !== stage.place.cell ? ':away' : ':here');
      if (p && fate === p.id + ':here') {
        if (state.endsWith(':dead')) notice(shown.current, p.name + ' has died, aged ' + ageAt(p, shown.current) + '.');
        else if (state.endsWith(':away')) notice(shown.current, p.name + ' has moved away.');
      }
      fate = state;
      notices.current = notices.current.filter((n) => n.until > performance.now());
    };

    // The town as history now has it takes the old one's place, under the same camera.
    const swap = (place: PlaceContext) => {
      const old = live.current;
      const next = new Stage(place, old.earth, book, old.selected?.id, {
        past: pastOf(history.events, place.cell, place.year),
        families: old.families,
        acts: history.snapshot.acts ?? [],
      });
      next.rate = old.rate;
      next.minute = old.minute;
      // Stopped while history was still moving: the date follows the town.
      if (!SPEEDS[pace.current].years && shown.current < place.year) shown.current = place.year;
      next.date = shown.current;
      if (SPEEDS[pace.current].years >= 1) next.weather = old.weather;
      else next.look();
      live.current = next;
      view.set(next.ground, next.weather, true);
      view.framePeople(next.walkers, next.minute);
    };
    let pending = false, swapped = 0;
    const advance = async (target: number) => {
      pending = true;
      try {
        const before = history.status.year;
        await history.advanceTo(target);
        const wait = 400 - (performance.now() - swapped);
        if (wait > 0) await new Promise((done) => setTimeout(done, wait));
        if (!alive) return;
        if (history.status.year <= before) {
          pace.current = 0;
          live.current.rate = 0;
          failure.current = 'History has not been written beyond this year.';
          return;
        }
        const chosen = live.current.selected;
        if (chosen?.notable) {
          const record = await (history as Biographies).notable?.(chosen.notable.id);
          if (record) book.updateNotable(record);
        }
        const place = await history.place(live.current.place.cell);
        if (!alive) return;
        swap(place);
        swapped = performance.now();
      } catch (e) {
        pace.current = 0;
        live.current.rate = 0;
        failure.current = e instanceof Error ? e.message : String(e);
      } finally {
        pending = false;
      }
    };

    let req = 0, previous = performance.now(), nextUi = 0, frames = 0, since = previous;
    const frame = (now: number) => {
      const dt = Math.max(.001, Math.min(.12, (now - previous) / 1000));
      previous = now;
      const speed = SPEEDS[pace.current], stage = live.current;
      if (!hold.current) {
        if (speed.years) {
          const world = history.status.year;
          shown.current = Math.min(shown.current + speed.years * dt, world + stepAt(world));
          // While years race, keep the town in daylight with people about.
          stage.minute += dt * 25;
          if (stage.minute > 17.5 * 60 || stage.minute < 7.5 * 60) stage.minute = 7.5 * 60;
          const day = stage.day;
          stage.date = shown.current;
          if (speed.years < 1 && stage.day !== day) {
            stage.look();
            view.season(stage.weather);
          }
        } else if (speed.minutes) {
          if (stage.tick(dt)) view.season(stage.weather);
          shown.current = stage.date;
        }
        const target = pending ? null : nextTarget(shown.current, yearsPerSecond(speed), history.status.year);
        if (target !== null) void advance(target);
      }
      const town = live.current;
      if (speed.minutes || speed.years) view.framePeople(town.walkers, town.minute);
      view.panel = panel.current?.offsetWidth ?? 0;
      const selected = town.selected ? town.people.get(town.selected.id) : undefined;
      if (selected && track.current && !speed.years) view.focus(selected, false);
      view.draw(
        ctx,
        width,
        height,
        town.walkers,
        town.minute,
        selected,
        dt,
        town.selected && deadAt(town.selected, shown.current) ? town.selected : undefined,
        speed.years > 0,
      );
      frames++;
      if (now >= nextUi) {
        nextUi = now + 200;
        news();
        c.dataset.inView = String(view.inView);
        c.dataset.drawn = String(view.drawn);
        c.dataset.people = String(town.walkers.length);
        c.dataset.date = shown.current.toFixed(3);
        if (now - since > 1000) {
          c.dataset.fps = String(Math.round(frames * 1000 / (now - since)));
          frames = 0;
          since = now;
        }
        refresh();
      }
      req = requestAnimationFrame(frame);
    };
    req = requestAnimationFrame(frame);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const bounds = c.getBoundingClientRect();
      view.zoomBy(
        Math.exp(-e.deltaY * .0015),
        track.current && live.current.selected ? undefined : e.clientX - bounds.left,
        e.clientY - bounds.top,
        width,
        height,
      );
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => {
      alive = false;
      cancelAnimationFrame(req);
      resize.disconnect();
      c.removeEventListener('wheel', wheel);
      viewRef.current = null;
    };
  });
  const place = stage.place, city = place.settlement, weather = stage.weather, ground = stage.ground;
  const area = stage.earth.features[stage.earth.region[place.cell]]?.name;
  const river = stage.earth.features[stage.earth.riverName[place.cell]]?.name;
  const title = city?.name || area || 'Open country';
  const year = formatYear(shown.current);
  const day = weather.month + ' ' + weather.date;
  const weekday = place.techniques.includes('writing') ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weather.weekday] + ' ' : '';
  const gone = Math.floor(shown.current - arrived.current);
  const since = gone >= 1 ? gone.toLocaleString('en-US') + (gone === 1 ? ' year' : ' years') + ' since you arrived' : 'Time is racing';
  const crisis = [place.strife.war ? 'War' : null, place.strife.famine ? 'Food shortage' : null, place.strife.plague ? 'Epidemic' : null].filter(Boolean)
    .join(' · ');
  const people = city?.population ?? place.population;
  const known = ground.camp || ground.ruined || ground.radius <= 0 ? [] : [
    PLAN_NAMES[ground.layout.kind],
    ground.landmark ? 'known for ' + LANDMARK_NAMES[ground.landmark] : null,
  ];
  return (
    <section
      class='hs-screen'
      aria-label='Street view'
      onKeyDown={(e) => {
        if (e.key === ',' || e.key === '<') setSpeed(pace.current - 1);
        else if (e.key === '.' || e.key === '>') setSpeed(pace.current + 1);
        else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          setSpeed(pace.current ? 0 : resume.current);
        }
      }}
    >
      <header class='hs-header'>
        <button class='hs-back' onClick={exit}>
          <span>‹</span> Map
        </button>
        <div class='hs-heading'>
          <h1>{title}</h1>
          <p>
            {[
              // A wild world says what has happened to a town.
              ground.scorch > 0.5 ? (place.wild?.struck ? 'Burnt' : 'Bombed') : place.wild && city?.ruined ? 'Ruins' : city?.kind || BIOME_NAMES[ground.biome],
              people >= 1 ? Math.round(people).toLocaleString('en-US') + ' people' : 'nobody',
              place.polity?.name || place.culture.name,
              ...known,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div class={'hs-date' + (speed.years >= 1 ? ' hs-racing' : '')}>
          {speed.years >= 1
            ? (
              <>
                <strong>{year}</strong>
                <span>{since}</span>
              </>
            )
            : lapse
            ? (
              <>
                <strong>{day}, {year}</strong>
                <span>{speed.years < 0.01 ? 'Days are going by' : 'Months are going by'}</span>
              </>
            )
            : (
              <>
                <strong>{clock(stage.minute)}</strong>
                <span>{weekday + day}, {year}</span>
              </>
            )}
        </div>
      </header>
      <div class='hs-map-area'>
        <canvas
          class='hs-map'
          ref={cRef}
          tabIndex={0}
          aria-label='Settlement. Select a person to follow. Drag to pan and scroll to zoom. Comma and full stop change how fast time passes.'
          onKeyDown={(e) => {
            if (e.key === '+' || e.key === '=') viewRef.current?.zoomBy(1.4);
            else if (e.key === '-') viewRef.current?.zoomBy(1 / 1.4);
            else if (e.key === 'Enter') interesting();
            else if (e.key.startsWith('Arrow')) {
              e.preventDefault();
              enable(false);
              viewRef.current?.pan(
                e.key === 'ArrowLeft' ? 60 : e.key === 'ArrowRight' ? -60 : 0,
                e.key === 'ArrowUp' ? 60 : e.key === 'ArrowDown' ? -60 : 0,
              );
            }
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, pan: false };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (!d) return;
            if (Math.hypot(e.clientX - d.ox, e.clientY - d.oy) > 4) d.pan = true;
            if (d.pan) {
              if (track.current) enable(false);
              viewRef.current?.pan(e.clientX - d.x, e.clientY - d.y);
            }
            d.x = e.clientX;
            d.y = e.clientY;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (!d || d.pan) return;
            const c = e.currentTarget, rect = c.getBoundingClientRect();
            const w = viewRef.current?.pick(live.current.walkers, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
            if (w) choose(w.p);
          }}
        />
        <div class='hs-environment'>
          <span class='hs-sun' aria-hidden='true'>☼</span>
          <div>
            <b>
              {weather.season} <span>·</span> {weather.temperature}°C
            </b>
            <small>{[weather.sky, river || BIOME_NAMES[ground.biome]].join(' · ')}</small>
          </div>
        </div>
        {crisis && <div class='hs-crisis'>{crisis}</div>}
        {notices.current.length > 0 && (
          <ol class='hs-news' aria-live='polite' aria-label='News'>
            {notices.current.map((n) => (
              <li key={n.id}>
                <time>{formatYear(n.year)}</time>
                <span>{n.text}</span>
              </li>
            ))}
          </ol>
        )}
        {person && (
          <div class='hs-panel-slot' ref={panel}>
            <Person key={person.id} stage={stage} p={person} lapse={lapse} choose={choose} close={close} now={history.status.year} lay={lay} />
          </div>
        )}
        <div class='hs-map-controls'>
          <button onClick={() => viewRef.current?.zoomBy(1.5)} aria-label='Zoom in'>+</button>
          <button onClick={() => viewRef.current?.zoomBy(1 / 1.5)} aria-label='Zoom out'>−</button>
          <button onClick={overview} aria-label='Show whole settlement'>⌗</button>
        </div>
        {person && (!tracking || lapse) && !deadAt(person, shown.current) && stage.people.has(person.id) && (
          <button
            class='hs-recenter'
            onClick={() => {
              choose(person);
              const w = live.current.people.get(person.id);
              if (w) viewRef.current?.focus(w);
            }}
          >
            Find {person.name.split(' ')[0]}
          </button>
        )}
        {busy && <div class='hs-notice' role='status'>Going there…</div>}
        {(error || failure.current) && (
          <div class='hs-notice' role='alert'>
            {error || failure.current} {error && <button onClick={retry}>Try again</button>}
          </div>
        )}
      </div>
      <footer class='hs-footer'>
        <button class='hs-follow' onClick={interesting} disabled={busy || !stage.walkers.length}>
          <span aria-hidden='true'>◎</span> Follow someone
        </button>
        <div class='hs-time' role='group' aria-label='How fast time passes'>
          <b>
            Time<small>per second</small>
          </b>
          <div class='hs-speed'>
            {SPEEDS.map((s, i) => (
              <button
                key={s.label}
                class={i === 4 ? 'hs-first-lapse' : ''}
                aria-pressed={pace.current === i}
                onClick={() => setSpeed(i)}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </footer>
    </section>
  );
}
export function StreetScreen(props: StreetScreenProps) {
  const anchor = useRef<{ cell: number; id?: string; external?: string } | null>(null);
  const pace = useRef(1);
  // A host may immediately update its cell prop in onMove, remounting this visit.
  const follow = anchor.current?.cell === props.cell && anchor.current.external === props.follow ? anchor.current.id : props.follow;
  return (
    <Visit
      key={props.cell + ':' + props.history.seed + ':' + (props.follow ?? '')}
      {...props}
      pace={pace}
      follow={follow}
      arrived={(cell, id) => {
        anchor.current = { cell, id, external: props.follow };
        props.onMove?.(cell);
      }}
    />
  );
}
