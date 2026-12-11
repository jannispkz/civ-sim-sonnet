/**
 * Away from the Earth: the picture of the Moon or Mars, the way there and back, and what is known
 * of the world one has come to.
 */
import { useRef } from 'preact/hooks';
import { formatYear } from '../shared/time.ts';
import { BODIES, type Body } from '../space/bodies.ts';
import { outpost } from '../space/outpost.ts';
import { SpaceScene } from '../space/scene.ts';
import { constraints, peopleOn, settlements, ships, supplied, type Settlement } from '../space/settlements.ts';
import { count } from './format.ts';
import { useMountEffect, useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import type { Session } from './session.ts';
import { StoryCard } from './Story.tsx';

/** The canvases of another world and the hand on them. Made afresh for each world. */
export function SpaceView({ session }: { session: Session }) {
  const holder = useRef<HTMLDivElement>(null);
  const scene = useRef<SpaceScene | null>(null);

  useMountEffect(() => {
    const element = holder.current;
    const [globe, over] = element?.querySelectorAll('canvas') ?? [];
    const body = session.away?.body;
    if (!element || !globe || !over || !body) return;
    const made = new SpaceScene(body, element, globe, over, {
      read: () => ({ seed: session.seed, year: session.shown.year, future: session.shown.future, cultures: session.shown.cultures, landed: session.away?.settlement ?? null }),
      land: (id) => session.land(id),
      focus: (focus) => session.focusOn(focus),
    });
    scene.current = session.spaceView = made;
    let told = -Infinity;
    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop);
      try {
        if (session.away?.body === body) made.frame(now);
      } catch (error) {
        // A picture that fails on every frame would bury the console.
        if (now - told > 10_000) {
          told = now;
          console.error(error);
        }
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      if (session.spaceView === made) session.spaceView = null;
      scene.current = null;
      made.dispose();
    };
  });

  const at = (event: MouseEvent): [number, number] => {
    const box = holder.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    scene.current?.down(...at(event));
  };
  const onPointerMove = (event: PointerEvent) => {
    const words = scene.current?.move(...at(event)) ?? null;
    const element = holder.current!;
    element.style.cursor = words ? 'pointer' : '';
    element.title = words ?? '';
  };
  const onPointerUp = (event: PointerEvent) => scene.current?.up(...at(event));
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 33 : 1) * (event.ctrlKey ? 6 : 1);
    scene.current?.wheel(...at(event), Math.exp(-delta * 0.0016));
  };
  const onDblClick = (event: MouseEvent) => scene.current?.wheel(...at(event), 2.2);

  return (
    <div class="map space" ref={holder} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel} onDblClick={onDblClick}>
      <canvas />
      <canvas />
    </div>
  );
}

const PLACES: { body: Body | null; title: string }[] = [
  { body: null, title: 'Earth' },
  { body: 'moon', title: 'Moon' },
  { body: 'mars', title: 'Mars' },
];

/** The way from one world to another. */
export function TravelBar({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  const here = session.away?.body ?? null;
  return (
    <div class="travel panel" role="group" aria-label="Travel">
      <div class="segmented text">
        {PLACES.map(({ body, title }) => {
          const people = body ? peopleOn(body, session.shown.future) : 0;
          return (
            <button key={title} class={here === body ? 'on' : ''} aria-pressed={here === body} onClick={() => session.travel(body)} title={body ? `Go to ${BODIES[body].name.replace('The ', 'the ')}` : 'Back to the Earth'}>
              {title}
              {people >= 1 && <small> {count(people)}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const STAGES: Record<Settlement['stage'], string> = { landing: 'Visited', ruin: 'Abandoned', outpost: 'Outpost', base: 'Base', town: 'Town', city: 'City' };

function Firsts({ session, body }: { session: Session; body: Body }) {
  const known = session.shown.future?.space?.[body];
  if (!known) return null;
  const rows: [string, string][] = [];
  if (known.landed !== undefined) rows.push(['First landing', formatYear(known.landed)]);
  if (known.since !== undefined) rows.push([known.name ? 'Lived on since' : 'First settled', formatYear(known.since)]);
  if (known.child !== undefined) rows.push(['First child born', formatYear(known.child)]);
  if (known.free) rows.push(['Rule', 'Governs itself']);
  return (
    <dl>
      {rows.map(([label, value]) => (
        <div class="row" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function nobody(session: Session): string {
  const future = session.shown.future;
  if (future?.space?.closed) return 'Wreckage rings the Earth. Nothing gets out, and nobody is here.';
  return 'Nobody from Earth has set foot here. People may come later in this history, or never.';
}

/** On the right while away: the world, its settlements, and what was pointed out. */
export function SpacePanel({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  if (session.story) return <StoryCard session={session} />;
  const away = session.away;
  if (!away) return null;
  const facts = BODIES[away.body];
  const snapshot = session.shown;
  const list = settlements(away.body, session.seed, snapshot.future);
  const here = list.find((s) => s.id === away.settlement);
  const focus = away.focus;
  const total = peopleOn(away.body, snapshot.future);
  const plan = here ? outpost(here, session.seed, snapshot.future, snapshot.year, snapshot.cultures) : null;
  return (
    <aside class="side right panel away-panel" aria-label={here ? here.name : facts.name}>
      <header>
        <div>
          <p class="eyebrow">{here ? `${STAGES[here.stage]} ${away.body === 'moon' ? 'on the Moon' : 'on Mars'}` : 'Beyond Earth'}</p>
          <h2>{here ? here.name : facts.name}</h2>
        </div>
        <button class="square quiet" onClick={() => (here ? session.land(null) : session.travel(null))} aria-label={here ? 'Back to orbit' : 'Back to the Earth'} title={here ? 'Back to orbit (Esc)' : 'Back to the Earth (Esc)'}>
          <CloseIcon />
        </button>
      </header>
      <div class="side-body">
        {focus && (
          <div class="focus">
            <strong>{focus.title}</strong>
            {focus.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {here && plan ? (
          <>
            <p>
              {here.population >= 1 ? `${count(here.population)} ${here.population === 1 ? 'person' : 'people'} at ${here.site.place}.` : `At ${here.site.place}.`}
            </p>
            <dl>
              {constraints(here, snapshot.year, snapshot.future).map(({ label, text }) => (
                <div class="row" key={label}>
                  <dt>{label}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
            <section>
              <h3>Look at</h3>
              <div class="actions">
                {plan.places.map((place) => (
                  <button class="quiet small" key={place.name} onClick={() => session.spaceView?.lookAt(place.x, place.y)}>
                    {place.name}
                  </button>
                ))}
              </div>
              <p class="note">Click a person or a machine to ask about it. Scroll out to leave.</p>
            </section>
          </>
        ) : (
          <>
            <p>{facts.about}</p>
            {total >= 1 && <p>{count(total)} people live here.</p>}
            <Firsts session={session} body={away.body} />
            {list.length === 0 && <p class="note">{nobody(session)}</p>}
            {list.length > 0 && (
              <section>
                <h3>{list.length === 1 && !list[0].population ? 'To see' : 'Where people are'}</h3>
                <ul class="settlements">
                  {list.map((s) => (
                    <li key={s.id}>
                      <button class="link" onClick={() => session.land(s.id)} title="Go down">
                        {s.name}
                      </button>
                      <span>{s.population >= 1 ? count(s.population) : STAGES[s.stage].toLowerCase()}</span>
                      <small>{s.site.place}</small>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {list.length > 0 && (away.body === 'mars' || !supplied(snapshot.future)) && <p class="note">{ships(away.body, snapshot.year, snapshot.future)}</p>}
            <p class="note">Drag to turn and scroll to come closer. Click a name to read about it.</p>
          </>
        )}
      </div>
    </aside>
  );
}
