/** The whole course of whom the viewer follows: how many they were and where that put them, who became whom, what happened, and the guesses made. */
import { formatYear, TODAY } from '../shared/time.ts';
import { heightOf, nearestSample, valueAxis } from './chart.ts';
import { goToFollowed, openTiding } from './follow.ts';
import { called } from './following.ts';
import { count, percent, short } from './format.ts';
import { useStore } from './hooks.ts';
import { Swatch } from './Rooting.tsx';
import type { Session } from './session.ts';
import { Sheet } from './Sheets.tsx';
import { highPoint, linkAt, tallyOf, type Point, type Tale, type Tiding, type Wager } from './tale.ts';
import { nth, placeInWorld, speak } from './tidings.ts';
import { positionOf, timelineEnd, yearAtPosition } from './timeline.ts';
import { useState } from 'preact/hooks';

const W = 800;
const H = 150;
const RANK_H = 70;
const KIND = { culture: 'people', state: 'state', town: 'town' } as const;

/** What turned their course: the weightiest things, far enough apart on the chart to be told from each other. `at` says how far along it a year is, from 0 to 1. */
export function turningPoints(tale: Tale, at: (year: number) => number, most = 22): Tiding[] {
  const picked: Tiding[] = [];
  // Of things that weigh the same, the end of a state turns more than a war does.
  const turn = (m: Tiding): number => m.weight + (m.kind === 'fall' || m.kind === 'state' ? 0.5 : 0);
  for (const m of tale.moments.filter((m) => m.weight >= 3).sort((a, b) => turn(b) - turn(a) || a.year - b.year)) {
    if (picked.length >= most) break;
    if (picked.every((p) => Math.abs(at(p.year) - at(m.year)) > 0.024)) picked.push(m);
  }
  return picked.sort((a, b) => a.year - b.year);
}

/** One line for each of those followed in turn, with gaps where nobody was left. */
function pieces(tale: Tale, x: (p: Point) => number, y: (p: Point) => number): string[] {
  const out: string[] = [];
  let open = '';
  let link = tale.line[0];
  for (const p of tale.course) {
    const now = linkAt(tale, p[0]);
    if (p[2] === 0 || now !== link) {
      if (open) out.push(open);
      open = '';
      link = now;
      if (p[2] === 0) continue;
    }
    open += `${open ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p).toFixed(1)}`;
  }
  if (open) out.push(open);
  return out;
}

function Course({ session, tale }: { session: Session; tale: Tale }) {
  const [read, setRead] = useState<number | null>(null);
  const course = tale.course;
  const end = timelineEnd(session.status.year);
  const from = positionOf(course[0][0], end);
  const to = positionOf(course[course.length - 1][0], end);
  const width = Math.max(1e-6, to - from);
  const at = (year: number): number => Math.min(1, Math.max(0, (positionOf(year, end) - from) / width));
  const living = course.filter((p) => p[2] > 0);
  const axis = valueAxis(
    living.map((p) => p[1]),
    true,
  );
  const worst = Math.max(10, ...living.map((p) => p[2]));
  const rankAt = (rank: number): number => Math.log(rank) / Math.log(worst);
  const x = (p: Point): number => at(p[0]) * W;
  const marks = turningPoints(tale, at);
  const index = Math.min(course.length - 1, read ?? course.length - 1);
  const here = course[index];
  const years = course.map((p) => p[0]);
  const told = here[2] > 0 ? `${count(here[1])} people, ${nth(here[2])} of ${here[3]}` : 'nobody left';
  const point = (e: PointerEvent): void => {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setRead(nearestSample(years, yearAtPosition(from + ((e.clientX - box.left) / box.width) * width, end)));
  };
  const step = (e: KeyboardEvent): void => {
    const way = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!way) return;
    e.preventDefault();
    e.stopPropagation();
    setRead(Math.min(course.length - 1, Math.max(0, index + way * Math.max(1, Math.round(course.length / (e.shiftKey ? 10 : 80))))));
  };
  const ticks = [1, 3, 10, 30, 100, 300, 1000].filter((r) => r <= worst);
  const named = [years[0], -3999, 1, 1000, 1500, 1800, 1900, TODAY, years[years.length - 1]].filter((year, i, all) => (i === 0 || i === all.length - 1 || (at(year) > 0.1 && at(year) < 0.9)) && year >= years[0] && year <= years[years.length - 1]);
  const spaced = named.filter((year, i) => i === 0 || i === named.length - 1 || named.slice(0, i).every((other) => Math.abs(at(other) - at(year)) > 0.12));
  // A phone has room for fewer: the rest are hidden there by the style sheet.
  const last = spaced.length - 1;
  const few = spaced.filter((year, i) => i === 0 || i === last || (at(year) > at(spaced[0]) + 0.34 && at(year) < at(spaced[last]) - 0.3));
  const fewest = few.filter((year, i) => i < 2 || i === few.length - 1 || at(year) - at(few[1]) > 0.25);
  return (
    <figure class="chart tale-chart">
      <figcaption>
        <span>
          People <small>log scale</small>
        </span>
        <strong>
          {formatYear(here[0])}: {told}
        </strong>
      </figcaption>
      <div class="chart-body">
        <div class="chart-y" aria-hidden="true">
          {axis.ticks.map((tick) => (
            <span key={tick} style={{ bottom: `${heightOf(axis, tick) * 100}%` }}>
              {short(tick)}
            </span>
          ))}
        </div>
        <div class="chart-plot tale-people">
          <div class="tale-read" role="slider" tabIndex={0} aria-label="People and rank over time" aria-valuemin={0} aria-valuemax={course.length - 1} aria-valuenow={index} aria-valuetext={`${formatYear(here[0])}: ${told}`} onPointerMove={point} onPointerDown={point} onPointerLeave={(e) => e.pointerType !== 'touch' && setRead(null)} onKeyDown={step} onBlur={() => setRead(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
              {axis.ticks.map((tick) => (
                <line key={tick} x1="0" x2={W} y1={H - heightOf(axis, tick) * H} y2={H - heightOf(axis, tick) * H} class={tick === axis.low ? 'axis' : 'guide'} />
              ))}
              {tale.line.slice(1).map((l) => (
                <line key={l.from} x1={at(l.from) * W} x2={at(l.from) * W} y1="0" y2={H} class="guide now" />
              ))}
              {pieces(tale, x, (p) => H - heightOf(axis, p[1]) * H).map((d) => (
                <path key={d.slice(0, 24)} d={d} class="line" />
              ))}
              {read !== null && <line x1={x(here)} x2={x(here)} y1="0" y2={H} class="cross" />}
            </svg>
          </div>
          {marks.map((m) => {
            const near = course[nearestSample(years, m.year)];
            return <button key={`${m.year}${m.text}`} class={`tale-mark ${m.tone}`} style={{ left: `${at(m.year) * 100}%`, bottom: `${(near[2] > 0 ? heightOf(axis, near[1]) : 0) * 100}%` }} title={`${formatYear(m.year)}: ${speak(m.text)}`} aria-label={`${formatYear(m.year)}: ${speak(m.text)}`} onClick={() => openTiding(session, m)} />;
          })}
        </div>
      </div>
      <figcaption>
        <span>
          Place in the world <small>by people</small>
        </span>
      </figcaption>
      <div class="chart-body">
        <div class="chart-y" aria-hidden="true">
          {ticks.map((rank) => (
            <span key={rank} style={{ bottom: `${(1 - rankAt(rank)) * 100}%` }}>
              {nth(rank)}
            </span>
          ))}
        </div>
        <div class="chart-plot tale-rank">
          <svg viewBox={`0 0 ${W} ${RANK_H}`} preserveAspectRatio="none" aria-hidden="true">
            {ticks.map((rank) => (
              <line key={rank} x1="0" x2={W} y1={rankAt(rank) * RANK_H} y2={rankAt(rank) * RANK_H} class="guide" />
            ))}
            {pieces(tale, x, (p) => rankAt(p[2]) * RANK_H).map((d) => (
              <path key={d.slice(0, 24)} d={d} class="line" />
            ))}
            {read !== null && <line x1={x(here)} x2={x(here)} y1="0" y2={RANK_H} class="cross" />}
          </svg>
        </div>
        <div class="chart-x" aria-hidden="true">
          {spaced.map((year, i) => (
            <span key={year} class={`${i > 0 && at(year) > 0.97 ? 'end' : ''}${fewest.includes(year) ? '' : ' wide-only'}`} style={{ left: `${at(year) * 100}%` }}>
              {year === TODAY ? 'today' : formatYear(year)}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

function Guesses({ wagers }: { wagers: readonly Wager[] }) {
  const { right, decided, open } = tallyOf(wagers);
  return (
    <section>
      <h3>Your guesses</h3>
      <p>
        {decided === 0 ? 'None decided yet.' : `${right} right of ${decided}.`}
        {open > 0 && ` ${open === 1 ? 'One war is' : `${open} wars are`} still being fought.`}
      </p>
      <ul class="tale-guesses">
        {wagers
          .slice(-8)
          .reverse()
          .map((w) => (
            <li key={`${w.war}:${w.year}`}>
              <time>{formatYear(w.year)}</time>
              <span>
                {w.names[w.pick]} to beat {w.names[1 - w.pick]}
              </span>
              <em>{w.ended === undefined ? 'still fought' : w.right === null ? 'nobody won' : w.right ? 'right' : 'wrong'}</em>
            </li>
          ))}
      </ul>
    </section>
  );
}

export function TaleSheet({ session }: { session: Session }) {
  useStore(session.tidings);
  useStore(session.world);
  const { rooting } = session;
  const { tale, who, wagers } = rooting;
  const close = (): void => session.openSheet(null);
  if (!tale || !who)
    return (
      <Sheet title="Your guesses" onClose={close}>
        {wagers.length > 0 ? <Guesses wagers={wagers} /> : <p class="note">You follow nobody through the ages yet. Open the card of a people, a state or a town to begin.</p>}
      </Sheet>
    );
  const high = highPoint(tale);
  const then = high && linkAt(tale, high[0]);
  const moments = tale.moments.filter((m) => m.weight >= 4);
  const shown = (moments.length >= 8 ? moments : tale.moments.filter((m) => m.weight >= 3)).slice(-40);
  // Read from the top, a state is introduced the first time it is named.
  const met = new Set<string>();
  const told = (name: string): boolean => met.has(name) || !met.add(name);
  return (
    <Sheet title={`The story of ${called(who, who.name)}`} sub={high && then ? `${then.kind === 'culture' ? 'They' : 'It'} stood highest in ${formatYear(high[0])}: ${placeInWorld(high[2])} ${KIND[then.kind]} in the world, with ${count(high[1])} people${high[4] >= 0.01 ? `, ${percent(high[4])} of everyone alive` : ''}.` : undefined} onClose={close} wide kind="tale">
      {tale.course.length > 1 ? <Course session={session} tale={tale} /> : <p class="note">Their story has only just begun.</p>}
      <div class="tale-columns">
        <section>
          <h3>What happened to them</h3>
          {shown.length === 0 && <p class="note">Nothing much yet.</p>}
          <ol class="tale-moments">
            {shown
              .slice()
              .reverse()
              .map((m) => (
                <li key={`${m.year}${m.text}`} class={m.tone}>
                  <button onClick={() => openTiding(session, m)}>
                    <time>{formatYear(m.year)}</time>
                    <span>{speak(m.text, told)}</span>
                  </button>
                </li>
              ))}
          </ol>
        </section>
        <div>
          <section>
            <h3>Who became whom</h3>
            <ol class="tale-line">
              {tale.line.map((link) => (
                <li key={`${link.kind}${link.id}${link.from}`}>
                  <Swatch kind={link.kind} entity={link} />
                  <div>
                    <b>{link.name}</b> <small>{`${formatYear(link.from)} to ${link.until === undefined ? 'now' : formatYear(link.until)}`}</small>
                    {link.how && <p>{link.how}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          {wagers.length > 0 && <Guesses wagers={wagers} />}
          <div class="actions">
            <button
              class="primary"
              onClick={() => {
                close();
                goToFollowed(session);
              }}
            >
              Show on the map
            </button>
            <button
              class="quiet"
              onClick={() => {
                close();
                rooting.leave();
              }}
            >
              Stop following
            </button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
