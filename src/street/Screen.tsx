import { useRef, useState } from 'preact/hooks';
import { BIOME_NAMES } from '../shared/earth.ts';
import type { StreetScreenProps } from '../shared/street.ts';
import type { HistoryClient, Notable } from '../shared/world.ts';
import { formatYear } from '../shared/time.ts';
import { clock } from './day.ts';
import { useMountEffect } from './hooks.ts';
import { deadAt, type Life, livesAt } from './lives.ts';
import { yearDays } from './place.ts';
import { Person } from './Person.tsx';
import { StreetRegister } from './register.ts';
import { View } from './renderer.ts';
import { Stage } from './stage.ts';
import './street.css';

type Biographies = HistoryClient & { notable?: (id: number) => Promise<Notable | null> };

function Visit(props: StreetScreenProps & { arrived: (cell: number, follow?: string) => void }) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [busy, setBusy] = useState(true), [error, setError] = useState('');
  const active = useRef(true), revision = useRef(0), working = useRef(false);
  const last = useRef<{ cell: number; follow?: string; target?: number }>({ cell: props.cell, follow: props.follow });
  const callbacks = useRef(props);
  callbacks.current = props;
  const book = props.register as StreetRegister;
  async function load(cell: number, follow?: string, target?: number, meet = false) {
    if (working.current) return;
    last.current = { cell, follow, target };
    const token = ++revision.current;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      if (target !== undefined && target > props.history.status.year) await props.history.advanceTo(target);
      if (!active.current || token !== revision.current) return;
      const saved = follow ? book.get(follow) : undefined;
      if (saved?.notable) {
        const record = await (props.history as Biographies).notable?.(saved.notable.id);
        if (!active.current || token !== revision.current) return;
        if (record) book.updateNotable(record);
      }
      const where = saved ? livesAt(saved, props.history.status.year) : cell;
      const place = await props.history.place(where);
      if (!active.current || token !== revision.current) return;
      const next = new Stage(place, props.earth, book, follow);
      if (meet && !follow) {
        const someone = next.interesting();
        if (someone) next.select(someone);
      }
      if (stage) {
        next.rate = stage.rate;
        next.minute = stage.minute;
      }
      setStage(next);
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
    void load(props.cell, props.follow, undefined, props.followSomeone);
    return () => {
      active.current = false;
      revision.current++;
    };
  });
  const retry = () => void load(last.current.cell, last.current.follow, last.current.target);
  if (!stage) {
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
      key={stage.place.cell + ':' + stage.place.year}
      stage={stage}
      busy={busy}
      error={error}
      retry={retry}
      exit={props.onExit}
      skip={(n) => void load(stage.place.cell, stage.selected?.id, props.history.status.year + n + stage.day / yearDays(props.history.status.year))}
      move={(p) => {
        book.remember(p, stage.families, stage.place);
        void load(livesAt(p, stage.place.year), p.id);
      }}
    />
  );
}

function Street(
  { stage, busy, error, retry, exit, skip, move }: {
    stage: Stage;
    busy: boolean;
    error: string;
    retry: () => void;
    exit: () => void;
    skip: (n: number) => void;
    move: (p: Life) => void;
  },
) {
  const [, redraw] = useState(0);
  const refresh = () => redraw((n) => n + 1);
  const cRef = useRef<HTMLCanvasElement>(null), viewRef = useRef<View | null>(null), panel = useRef<HTMLDivElement>(null);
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
  function choose(p: Life) {
    if (hold.current) return;
    if (livesAt(p, stage.place.year) !== stage.place.cell) {
      move(p);
      return;
    }
    stage.select(p);
    enable(true);
    const w = stage.people.get(p.id);
    if (w) viewRef.current?.focus(w);
    else if (deadAt(p, stage.place.year)) viewRef.current?.focusGrave(p);
    refresh();
  }
  function interesting() {
    const p = stage.interesting();
    if (p) choose(p);
  }
  function pause() {
    stage.rate = stage.rate ? 0 : 1;
    refresh();
  }
  function overview() {
    enable(false);
    const c = cRef.current;
    if (c) viewRef.current?.overview(c.clientWidth, c.clientHeight);
  }
  function close() {
    stage.selected = undefined;
    enable(false);
    refresh();
  }
  useMountEffect(() => {
    const c = cRef.current!, ctx = c.getContext('2d', { alpha: false });
    if (!ctx) return;
    const view = new View(stage.ground, stage.weather);
    viewRef.current = view;
    let width = 1, height = 1;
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
    view.framePeople(stage.walkers, stage.minute);
    const initial = stage.selected && stage.people.get(stage.selected.id);
    if (initial) view.focus(initial);
    else if (stage.selected && deadAt(stage.selected, stage.place.year)) view.focusGrave(stage.selected);
    if (stage.selected) {
      view.x = view.targetX;
      view.y = view.targetY;
      view.zoom = view.targetZoom;
    }
    let req = 0, previous = performance.now(), nextUi = 0;
    const frame = (now: number) => {
      const dt = Math.max(.001, Math.min(.12, (now - previous) / 1000));
      previous = now;
      if (!hold.current && stage.tick(dt)) view.season(stage.weather);
      if (stage.rate) view.framePeople(stage.walkers, stage.minute);
      view.panel = panel.current?.offsetWidth ?? 0;
      const selected = stage.selected ? stage.people.get(stage.selected.id) : undefined;
      if (selected && track.current) view.focus(selected, false);
      view.draw(
        ctx,
        width,
        height,
        stage.walkers,
        stage.minute,
        selected,
        dt,
        stage.selected && deadAt(stage.selected, stage.place.year) ? stage.selected : undefined,
      );
      if (now >= nextUi) {
        nextUi = now + 260;
        c.dataset.inView = String(view.inView);
        c.dataset.drawn = String(view.drawn);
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
        track.current && stage.selected ? undefined : e.clientX - bounds.left,
        e.clientY - bounds.top,
        width,
        height,
      );
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(req);
      resize.disconnect();
      c.removeEventListener('wheel', wheel);
      viewRef.current = null;
    };
  });
  const place = stage.place, city = place.settlement, weather = stage.weather;
  const area = stage.earth.features[stage.earth.region[place.cell]]?.name;
  const river = stage.earth.features[stage.earth.riverName[place.cell]]?.name;
  const title = city?.name || area || 'Open country';
  const weekday = place.techniques.includes('writing') ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weather.weekday] + ' ' : '';
  const date = [weekday + weather.month + ' ' + weather.date, formatYear(place.year)].join(', ');
  const crisis = [place.strife.war ? 'War' : null, place.strife.famine ? 'Food shortage' : null, place.strife.plague ? 'Epidemic' : null].filter(Boolean)
    .join(' · ');
  return (
    <section class='hs-screen' aria-label='Street view'>
      <header class='hs-header'>
        <button class='hs-back' onClick={exit}>
          <span>‹</span> Map
        </button>
        <div class='hs-heading'>
          <h1>{title}</h1>
          <p>{[city?.kind || BIOME_NAMES[stage.ground.biome], place.polity?.name || place.culture.name].join(' · ')}</p>
        </div>
        <div class='hs-date'>
          <strong>{clock(stage.minute)}</strong>
          <span>{date}</span>
        </div>
      </header>
      <div class='hs-map-area'>
        <canvas
          class='hs-map'
          ref={cRef}
          tabIndex={0}
          aria-label='Settlement. Select a person to follow. Drag to pan and scroll to zoom.'
          data-people={stage.walkers.length}
          onKeyDown={(e) => {
            if (e.key === ' ') {
              e.preventDefault();
              pause();
            } else if (e.key === '+' || e.key === '=') viewRef.current?.zoomBy(1.4);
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
            const w = viewRef.current?.pick(stage.walkers, e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
            if (w) choose(w.p);
          }}
        />
        <div class='hs-environment'>
          <span class='hs-sun' aria-hidden='true'>☼</span>
          <div>
            <b>
              {weather.season} <span>·</span> {weather.temperature}°C
            </b>
            <small>{[weather.sky, river || BIOME_NAMES[stage.ground.biome]].join(' · ')}</small>
          </div>
        </div>
        {crisis && <div class='hs-crisis'>{crisis}</div>}
        {person && (
          <div class='hs-panel-slot' ref={panel}>
            <Person key={person.id} stage={stage} p={person} choose={choose} close={close} />
          </div>
        )}
        <div class='hs-map-controls'>
          <button onClick={() => viewRef.current?.zoomBy(1.5)} aria-label='Zoom in'>+</button>
          <button onClick={() => viewRef.current?.zoomBy(1 / 1.5)} aria-label='Zoom out'>−</button>
          <button onClick={overview} aria-label='Show whole settlement'>⌗</button>
        </div>
        {person && !tracking && !deadAt(person, place.year) && (
          <button class='hs-recenter' onClick={() => choose(person)}>Find {person.name.split(' ')[0]}</button>
        )}
        {busy && <div class='hs-notice' role='status'>Opening the next year…</div>}
        {error && (
          <div class='hs-notice' role='alert'>
            {error} <button onClick={retry}>Try again</button>
          </div>
        )}
      </div>
      <footer class='hs-footer'>
        <button class='hs-follow' onClick={interesting} disabled={busy || !stage.walkers.length}>
          <span aria-hidden='true'>◎</span> Follow someone
        </button>
        <div class='hs-speed' aria-label='Day speed'>
          {[{ n: 0, label: 'Pause' }, { n: 1, label: 'Slow' }, { n: 15, label: 'Fast' }, { n: 90, label: 'Faster' }].map(({ n, label }) => (
            <button
              key={n}
              aria-pressed={stage.rate === n}
              onClick={() => {
                stage.rate = n;
                refresh();
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div class='hs-skip'>
          <span>Skip</span>
          <button disabled={busy} onClick={() => skip(1)}>1 year</button>
          <button disabled={busy} onClick={() => skip(10)}>10 years</button>
        </div>
      </footer>
    </section>
  );
}
export function StreetScreen(props: StreetScreenProps) {
  const anchor = useRef<{ cell: number; id?: string; external?: string } | null>(null);
  // A host may immediately update its cell prop in onMove, remounting this visit.
  const follow = anchor.current?.cell === props.cell && anchor.current.external === props.follow ? anchor.current.id : props.follow;
  return (
    <Visit
      key={props.cell + ':' + props.history.seed + ':' + (props.follow ?? '')}
      {...props}
      follow={follow}
      arrived={(cell, id) => {
        anchor.current = { cell, id, external: props.follow };
        props.onMove?.(cell);
      }}
    />
  );
}
