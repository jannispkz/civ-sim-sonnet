/** The sheets that open over the middle of the map: statistics, people, shortcuts and the menu. */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { START_YEAR, TODAY, formatYear } from '../shared/time.ts';
import { worldTitle } from './branches.ts';
import { heightOf, nearestSample, valueAxis } from './chart.ts';
import { ago, area, count, money, percent, short } from './format.ts';
import { useMountEffect, useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import { CopyLink, RenameForm } from './Saved.tsx';
import type { SeriesKey } from './series.ts';
import type { Session, Shell } from './session.ts';
import { positionOf, timelineEnd, yearAtPosition } from './timeline.ts';

export function Sheet({ title, sub, onClose, wide, kind, children }: { title: string; sub?: string; onClose: () => void; wide?: boolean; kind?: string; children: ComponentChildren }) {
  return (
    <div class="sheet-holder" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`sheet panel${wide ? ' wide' : ''}${kind ? ` ${kind}` : ''}`} role="dialog" aria-label={title}>
        <header>
          <div>
            <h2>{title}</h2>
            {sub && <p class="sub">{sub}</p>}
          </div>
          <button class="square quiet" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

interface ChartSpec {
  key: Exclude<SeriesKey, 'millionCities'>;
  title: string;
  /** A value in full, for the reading. */
  show: (value: number) => string;
  /** A round value, short, for the axis. */
  mark: (value: number) => string;
  /** What the axis counts, where the marks do not say it. */
  unit?: string;
  log?: boolean;
  /** Only whole numbers make sense. */
  whole?: boolean;
}

const share = (v: number): string => `${Number((v * 100).toFixed(1))}%`;

const CHARTS: ChartSpec[] = [
  { key: 'population', title: 'People', show: count, mark: short, log: true },
  { key: 'states', title: 'States', show: (v) => String(Math.round(v)), mark: short, whole: true },
  { key: 'largestStateKm2', title: 'Largest state', show: area, mark: short, unit: 'km²' },
  { key: 'urbanShare', title: 'Living in towns', show: percent, mark: share },
  { key: 'lifeExpectancy', title: 'Life expectancy', show: (v) => `${Math.round(v)} years`, mark: short, unit: 'years' },
  { key: 'literacy', title: 'Can read', show: percent, mark: share },
  { key: 'incomePerHead', title: 'Income a head', show: money, mark: (v) => `$${short(v)}`, log: true },
  { key: 'internetShare', title: 'Online', show: percent, mark: share },
  { key: 'warming', title: 'Warming', show: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} °C`, mark: (v) => `${v > 0 ? '+' : ''}${Number(v.toFixed(2))}`, unit: '°C' },
];

const W = 250;
const H = 100;
const GUIDES = [-4000, 1, 1500, 1900];

/** The years named under a chart: those of the guides that have room for their names. */
function namedYears(end: number): { year: number; at: number; text: string }[] {
  const named = [{ year: START_YEAR, at: 0, text: formatYear(START_YEAR) }];
  // The first name is long and starts at the edge, so the next one has to stand well clear of it.
  let room = 0.27;
  for (const year of [...GUIDES, TODAY]) {
    const at = positionOf(year, end);
    if (at < room) continue;
    named.push({ year, at, text: year === TODAY ? 'today' : year === 1 ? '1 CE' : formatYear(year) });
    room = at + 0.16;
  }
  return named;
}

/** The year being read off the charts, and the chart it is read on. */
interface Reading {
  index: number;
  key: string;
}

function Chart({ session, chart, reading, read }: { session: Session; chart: ChartSpec; reading: Reading | null; read: (next: Reading | null) => void }) {
  const { years, values } = session.series;
  const data = values[chart.key];
  const end = timelineEnd(session.status.year);
  const axis = valueAxis(data, chart.log ?? false, chart.whole);
  const x = (year: number) => positionOf(year, end) * W;
  const y = (v: number) => H - heightOf(axis, v) * H;
  // There is a sample for every step of history, far more than the chart has room for. Years
  // with no value leave a gap.
  const pieces: { line: string; from: number; to: number }[] = [];
  let open = false;
  let drawn = -1;
  for (let i = 0; i < years.length; i++) {
    if (!Number.isFinite(data[i])) {
      open = false;
      continue;
    }
    const px = x(years[i]);
    if (open && px - drawn < 0.5 && i < years.length - 1) continue;
    drawn = px;
    const point = `${px.toFixed(1)} ${y(data[i]).toFixed(1)}`;
    if (open) {
      const piece = pieces[pieces.length - 1];
      piece.line += `L${point}`;
      piece.to = px;
    } else pieces.push({ line: `M${point}`, from: px, to: px });
    open = true;
  }
  const here = years.length ? session.series.indexAt(session.year) : -1;
  const at = reading ? Math.min(reading.index, years.length - 1) : here;
  const value = at >= 0 ? data[at] : session.shown.stats[chart.key];
  const text = Number.isFinite(value) ? chart.show(value) : 'no record';
  const left = at >= 0 ? positionOf(years[at], end) : 0;

  const point = (e: PointerEvent) => {
    if (!years.length) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    read({ key: chart.key, index: nearestSample(years, yearAtPosition((e.clientX - box.left) / box.width, end)) });
  };
  // The arrows step along the chart by a hundredth of its width, ten times that with Shift.
  const step = (e: KeyboardEvent) => {
    const way = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if ((!way && e.key !== 'Home' && e.key !== 'End') || !years.length) return;
    e.preventDefault();
    e.stopPropagation();
    let index = e.key === 'Home' ? 0 : years.length - 1;
    if (way) {
      index = nearestSample(years, yearAtPosition(positionOf(years[at], end) + way * (e.shiftKey ? 0.1 : 0.01), end));
      if (index === at) index = Math.max(0, Math.min(years.length - 1, at + way));
    }
    read({ key: chart.key, index });
  };

  return (
    <figure class="chart">
      <figcaption>
        <span>
          {chart.title}
          {(chart.unit || chart.log) && <small>{[chart.unit, chart.log && 'log scale'].filter(Boolean).join(', ')}</small>}
        </span>
        <strong>{text}</strong>
      </figcaption>
      <div class="chart-body">
        <div class="chart-y" aria-hidden="true">
          {axis.ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${heightOf(axis, tick) * 100}%` }}>
              {chart.mark(tick)}
            </span>
          ))}
        </div>
        <div
          class="chart-plot"
          role="slider"
          tabIndex={0}
          aria-label={`${chart.title} over time`}
          aria-valuemin={0}
          aria-valuemax={Math.max(0, years.length - 1)}
          aria-valuenow={Math.max(0, at)}
          aria-valuetext={at >= 0 ? `${formatYear(years[at])}: ${text}` : text}
          onPointerMove={point}
          onPointerDown={point}
          // A finger lifted leaves the reading up; a mouse that goes away takes it along.
          onPointerLeave={(e) => e.pointerType !== 'touch' && read(null)}
          onKeyDown={step}
          onBlur={() => read(null)}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            {axis.ticks.map((tick) => (
              <line key={`y${tick}`} x1="0" x2={W} y1={y(tick)} y2={y(tick)} class={tick === axis.low ? 'axis' : 'guide'} />
            ))}
            {[...GUIDES, ...(end > TODAY ? [TODAY] : [])].map((year) => (
              <line key={year} x1={x(year)} x2={x(year)} y1="0" y2={H} class={year === TODAY ? 'guide now' : 'guide'} />
            ))}
            {pieces.map((piece) => (
              <g key={piece.from}>
                <path d={`${piece.line}L${piece.to.toFixed(1)} ${H}L${piece.from.toFixed(1)} ${H}Z`} class="fill" />
                <path d={piece.line} class="line" />
              </g>
            ))}
            {reading && at >= 0 && <line x1={x(years[at])} x2={x(years[at])} y1="0" y2={H} class="cross" />}
          </svg>
          {at >= 0 && Number.isFinite(value) && <i class="chart-dot" style={{ left: `${left * 100}%`, bottom: `${heightOf(axis, value) * 100}%` }} />}
          {reading?.key === chart.key && at >= 0 && (
            <span class={`chart-tip${left > 0.55 ? ' before' : ''}`} style={{ left: `${left * 100}%` }}>
              <strong>{text}</strong> {formatYear(years[at])}
            </span>
          )}
        </div>
        <div class="chart-x" aria-hidden="true">
          {namedYears(end).map((named) => (
            <span key={named.year} class={named.at > 0.92 ? 'end' : undefined} style={{ left: `${named.at * 100}%` }}>
              {named.text}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

export function StatsSheet({ session }: { session: Session }) {
  useStore(session.world);
  useStore(session.clock);
  const [reading, read] = useState<Reading | null>(null);
  const { years } = session.series;
  const year = reading && years.length ? years[Math.min(reading.index, years.length - 1)] : session.year;
  return (
    <Sheet title="The world in numbers" sub={`${formatYear(year)}. Point at a chart, or use the arrow keys on it, to read any year.`} onClose={() => session.openSheet(null)} wide>
      <div class="charts">
        {CHARTS.map((chart) => (
          <Chart key={chart.key} session={session} chart={chart} reading={reading} read={read} />
        ))}
      </div>
    </Sheet>
  );
}

export function PeopleSheet({ session }: { session: Session }) {
  useStore(session.ui);
  const people = session.register.followed();
  return (
    <Sheet title="People" sub="History is made of single lives. Follow one, and come back to them whenever you like." onClose={() => session.openSheet(null)}>
      <div class="actions">
        <button class="primary" onClick={() => void session.followAnyone()}>
          Follow anyone on Earth
        </button>
      </div>
      {people.length === 0 ? (
        <p class="note">You follow nobody yet. Pick anyone on Earth, choose "Follow someone here" on a place, or zoom all the way into a peopled place and click someone.</p>
      ) : (
        <ul class="followed">
          {people.map((person) => (
            <li key={person.id}>
              <button class="person" onClick={() => session.seek(person.id)} title="Go to them">
                <strong>{person.name}</strong>
                <span>{person.note}</span>
                <span class="minor">
                  Born {formatYear(person.born)}
                  {person.died !== -1 ? `, died ${formatYear(person.died)}` : ''}
                </span>
              </button>
              <button class="quiet small" onClick={() => session.register.forget(person.id)}>
                Forget
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

export const SHORTCUTS: [string, string][] = [
  ['Space', 'Pause or go on'],
  [', and .', 'Slower and faster'],
  ['1 to 7', 'Map layers'],
  ['/', 'Find a place or a year'],
  ['B', 'Sit back, or take over again'],
  ['N', 'Skip to the next big moment'],
  ['C', 'Chronicle'],
  ['W', 'Wars'],
  ['S', 'Statistics'],
  ['P', 'People'],
  ['F', 'Follow anyone on Earth'],
  ['G', 'Powers'],
  ['[ and ]', 'Step back and forward in time'],
  ['End', 'Return to the present'],
  ['Arrows', 'Move the map'],
  ['+ and -', 'Zoom'],
  ['0', 'The whole world'],
  ['M', 'Sound on or off'],
  ['T', 'Guided tour'],
  ['?', 'This list'],
  ['Esc', 'Close what is open'],
];

export function HelpSheet({ session }: { session: Session }) {
  return (
    <Sheet title="Keys" sub="Drag the map to move it and turn the wheel to zoom. Zoom out past the whole world for the planet, and drag to spin it; from there you can travel to the Moon and Mars. Click any place to ask what is there." onClose={() => session.openSheet(null)}>
      <dl class="keys">
        {SHORTCUTS.map(([key, what]) => (
          <div key={key} class="row">
            <dt>
              <kbd>{key}</kbd>
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}

export function MenuSheet({ session, shell }: { session: Session; shell: Shell }) {
  useStore(session.ui);
  useStore(shell.store);
  const [naming, setNaming] = useState(false);
  // Branches made since the list was last read.
  useMountEffect(() => void shell.refresh());
  const branches = shell.worlds.filter((world) => world.parent?.id === session.id);
  const kept = session.checkpoints.size;
  return (
    <Sheet title={`The world of "${session.title}"`} sub={session.saving ? 'Saving' : session.savedAt ? `Saved ${ago(session.savedAt)}. It is saved by itself as history goes on.` : 'Not saved yet. It is saved by itself as history goes on.'} onClose={() => session.openSheet(null)}>
      <div class="menu">
        <button onClick={() => void session.save(true)} disabled={session.saving}>
          Save now
        </button>
        <button
          onClick={() => {
            session.openSheet(null);
            session.tour = 0;
            session.ui.emit();
          }}
        >
          Take the guided tour
        </button>
        {session.parent && <button onClick={() => session.openSheet('compare')}>Compare with the original</button>}
        {session.parent && <button onClick={() => void shell.switchTo(session.parent!.id)}>Open the original</button>}
        {naming ? <RenameForm world={session} busy={false} done={() => setNaming(false)} rename={(id, name) => shell.rename(id, name)} /> : <button onClick={() => setNaming(true)}>Rename this world</button>}
        <CopyLink seed={session.seed} mode={session.mode} small={false} />
        <button onClick={() => void shell.exportWorld(session.id)} disabled={shell.busy !== null}>
          {shell.busy ?? 'Save to a file'}
        </button>
        {shell.error && <p class="error">{shell.error}</p>}
        <button onClick={() => void shell.leave()}>Save and leave this world</button>
      </div>
      {branches.length > 0 && (
        <>
          <h3>Branches of this world</h3>
          <ul class="followed">
            {branches.map((world) => (
              <li key={world.id}>
                <button class="person" onClick={() => void shell.switchTo(world.id)}>
                  <strong>From {formatYear(world.parent!.year)}</strong>
                  <span>
                    {worldTitle(world, shell.worlds)}: {formatYear(world.year)}, {count(world.population)} people
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p class="note">
        {session.checkpoints.list.length} moments of the past are kept for going back ({(kept.all / 1e6).toFixed(0)} MB).
        {session.checkpoints.trimmed ? ' The browser had no room for all of them, so the oldest are further apart.' : ''}
      </p>
    </Sheet>
  );
}
