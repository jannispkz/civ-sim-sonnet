/** The chronicle: everything that has happened, newest first, in a list that only draws what shows. */
import { useRef, useState } from 'preact/hooks';
import { formatYear } from '../shared/time.ts';
import type { EventKind } from '../shared/world.ts';
import { useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import type { Importance, Session } from './session.ts';

/** Every row is this tall, so that the list can tell what is on screen without measuring. */
const ROW = 62;
const FILTERS: { least: Importance; label: string; title: string }[] = [
  { least: 3, label: 'Turning points', title: 'Only what changed the course of history' },
  { least: 2, label: 'Notable', title: 'Leave out local colour' },
  { least: 1, label: 'Everything', title: 'All that is recorded' },
];

/** One word for each kind of event, shown small beside the year. */
export const KIND_NAMES: Record<EventKind, string> = {
  farming: 'Farming',
  invention: 'Invention',
  city: 'City',
  state: 'State',
  empire: 'Empire',
  collapse: 'Collapse',
  war: 'War',
  peace: 'Peace',
  plague: 'Plague',
  famine: 'Famine',
  faith: 'Faith',
  voyage: 'Voyage',
  industry: 'Industry',
  revolution: 'Revolution',
  disaster: 'Disaster',
  person: 'Person',
  milestone: 'Milestone',
  climate: 'Climate',
  space: 'Space',
  act: 'You',
};

export function Chronicle({ session }: { session: Session }) {
  useStore(session.chronicle);
  const scroller = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  // While the reader has scrolled down, the list holds still; what happens meanwhile waits above.
  const held = useRef<number | null>(null);

  const list = session.events();
  const total = session.eventsUntil(list);
  if (top <= 4 || (held.current !== null && held.current > total)) held.current = null;
  else if (held.current === null) held.current = total;
  const shown = held.current ?? total;
  const waiting = total - shown;

  const height = scroller.current?.clientHeight || 520;
  const first = Math.max(0, Math.floor(top / ROW) - 3);
  const last = Math.min(shown, Math.ceil((top + height) / ROW) + 3);
  const rows = [];
  for (let i = first; i < last; i++) {
    const event = list[shown - 1 - i];
    rows.push(
      <button key={event.id} class={`event importance-${event.importance}${event.fork ? ' fork' : ''}${event.act ? ` act g-${event.group ?? 'wrath'}` : ''}`} style={{ top: `${i * ROW}px` }} onClick={() => session.visit(event)} disabled={event.cell < 0} title={event.cell < 0 ? undefined : 'Go there'}>
        <span class="event-head">
          <span class="event-year">{formatYear(event.year)}</span>
          <span class="event-kind">{KIND_NAMES[event.kind]}</span>
        </span>
        <span class="event-text">{event.text}</span>
      </button>,
    );
  }

  const toTop = () => {
    held.current = null;
    if (scroller.current) scroller.current.scrollTop = 0;
    setTop(0);
  };

  return (
    <aside class="chronicle side left panel" aria-label="Chronicle">
      <header>
        <h2>Chronicle</h2>
        <button class="square quiet" onClick={() => session.toggleChronicle(false)} aria-label="Close the chronicle">
          <CloseIcon />
        </button>
      </header>
      <div class="segmented text" role="group" aria-label="How much to list">
        {FILTERS.map((f) => (
          <button
            key={f.least}
            class={session.filter === f.least ? 'on' : ''}
            aria-pressed={session.filter === f.least}
            title={f.title}
            onClick={() => {
              session.setFilter(f.least);
              toTop();
            }}
          >
            {f.label}
          </button>
        ))}
      </div>
      {waiting > 0 && (
        <button class="chronicle-new" onClick={toTop}>
          {waiting} more since you scrolled down
        </button>
      )}
      <div class="chronicle-list" ref={scroller} onScroll={(e) => setTop((e.currentTarget as HTMLElement).scrollTop)}>
        {shown === 0 ? (
          <p class="empty">{session.filter === 1 ? 'Nothing has been recorded yet.' : 'Nothing of this weight has happened yet. The first ten thousand years are quiet.'}</p>
        ) : (
          <div class="chronicle-rows" style={{ height: `${shown * ROW}px` }}>
            {rows}
          </div>
        )}
      </div>
    </aside>
  );
}
