/** The sheets that open over the middle of the map: statistics, people, shortcuts and the menu. */
import type { ComponentChildren } from 'preact';
import { TODAY, formatYear } from '../shared/time.ts';
import { worldTitle } from './branches.ts';
import { ago, area, count, money, percent } from './format.ts';
import { useMountEffect, useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import type { SeriesKey } from './series.ts';
import type { Session, Shell } from './session.ts';
import { positionOf, timelineEnd } from './timeline.ts';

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

const CHARTS: { key: Exclude<SeriesKey, 'millionCities'>; title: string; show: (value: number) => string; log?: boolean }[] = [
  { key: 'population', title: 'People', show: count, log: true },
  { key: 'states', title: 'States', show: (v) => String(Math.round(v)) },
  { key: 'largestStateKm2', title: 'Largest state', show: area },
  { key: 'urbanShare', title: 'Living in towns', show: percent },
  { key: 'lifeExpectancy', title: 'Life expectancy', show: (v) => `${Math.round(v)} years` },
  { key: 'literacy', title: 'Can read', show: percent },
  { key: 'incomePerHead', title: 'Income a head', show: money, log: true },
  { key: 'internetShare', title: 'Online', show: percent },
  { key: 'warming', title: 'Warming', show: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} °C` },
];

const W = 250;
const H = 78;
const GUIDES = [-4000, 1, 1500, 1900];

function Chart({ session, chart }: { session: Session; chart: (typeof CHARTS)[number] }) {
  const { years, values } = session.series;
  const data = values[chart.key];
  const end = timelineEnd(session.status.year);
  const scale = (v: number) => (chart.log ? Math.log10(Math.max(v, 1)) : v);
  let low = Infinity;
  let high = -Infinity;
  for (const v of data) {
    low = Math.min(low, scale(v));
    high = Math.max(high, scale(v));
  }
  if (!chart.log) low = Math.min(low, 0);
  if (!(high > low)) high = low + 1;
  const x = (year: number) => positionOf(year, end) * W;
  const y = (v: number) => H - 3 - ((scale(v) - low) / (high - low)) * (H - 8);
  // There is a sample for every step of history, far more than the chart has room for.
  let line = '';
  let drawn = -1;
  for (let i = 0; i < years.length; i++) {
    const px = x(years[i]);
    if (px - drawn < 0.5 && i < years.length - 1) continue;
    drawn = px;
    line += `${line ? 'L' : 'M'}${px.toFixed(1)} ${y(data[i]).toFixed(1)}`;
  }
  const at = years.length ? session.series.indexAt(session.year) : -1;
  const now = at >= 0 ? data[at] : session.shown.stats[chart.key];
  return (
    <figure class="chart">
      <figcaption>
        <span>{chart.title}</span>
        <strong>{chart.show(now)}</strong>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${chart.title} over time`}>
        {[...GUIDES, ...(end > TODAY ? [TODAY] : [])].map((year) => (
          <line key={year} x1={x(year)} x2={x(year)} y1="0" y2={H} class={year === TODAY ? 'guide now' : 'guide'} />
        ))}
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} class="axis" />
        {years.length > 1 && (
          <>
            <path d={`${line}L${x(years[years.length - 1]).toFixed(1)} ${H}L${x(years[0]).toFixed(1)} ${H}Z`} class="fill" />
            <path d={line} class="line" />
          </>
        )}
        {at >= 0 && <circle cx={x(years[at])} cy={y(data[at])} r="2.6" class="mark" />}
      </svg>
    </figure>
  );
}

export function StatsSheet({ session }: { session: Session }) {
  useStore(session.world);
  useStore(session.clock);
  return (
    <Sheet title="The world in numbers" sub={`${formatYear(session.year)}. Each chart runs from 10,000 BCE to the present, with marks at 4000 BCE, 1 CE, 1500 and 1900${session.status.year > TODAY + 1 ? ', and a bright one at today' : ''}.`} onClose={() => session.openSheet(null)} wide>
      <div class="charts">
        {CHARTS.map((chart) => (
          <Chart key={chart.key} session={session} chart={chart} />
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
    <Sheet title="Keys" sub="Drag the map to move it and turn the wheel to zoom. Zoom out past the whole world for the planet, and drag to spin it. Click any place to ask what is there." onClose={() => session.openSheet(null)}>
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
  // Branches made since the list was last read.
  useMountEffect(() => void shell.refresh());
  const branches = shell.worlds.filter((world) => world.parent?.id === session.id);
  const kept = session.checkpoints.size;
  return (
    <Sheet title={`The world of "${session.seed}"`} sub={session.saving ? 'Saving' : session.savedAt ? `Saved ${ago(session.savedAt)}. It is saved by itself as history goes on.` : 'Not saved yet. It is saved by itself as history goes on.'} onClose={() => session.openSheet(null)}>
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
