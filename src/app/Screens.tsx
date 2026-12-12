/** The screens that stand in front of the map: the start, the guided tour and "Today". */
import { useState } from 'preact/hooks';
import { formatYear } from '../shared/time.ts';
import type { ChronicleEvent, EventKind, Mode } from '../shared/world.ts';
import { ActList } from './ActList.tsx';
import { worldTitle } from './branches.ts';
import { tally } from './Chrome.tsx';
import { area, count, money, percent } from './format.ts';
import { useStore } from './hooks.ts';
import { DiceIcon } from './icons.tsx';
import { Continue, Discarded, OpenFile, SavedWorlds } from './Saved.tsx';
import type { Session, Shell } from './session.ts';
import { SEED_LENGTH } from './share.ts';

export const MODES: { mode: Mode; title: string; text: string }[] = [
  { mode: 'wild', title: 'Anything can happen', text: 'Nobody steers. Knowledge can be lost, wars can go atomic, and 2026 may still ride horses.' },
  { mode: 'real', title: 'Like real history', text: 'People and inventions keep close to the real dates. Names, states and wars are new.' },
];

const SEEDS = ['hearth', 'ember', 'saltmarsh', 'loom', 'kiln', 'granary', 'ford', 'meridian', 'lantern', 'harvest', 'obsidian', 'monsoon', 'caravan', 'estuary', 'threshing', 'solstice'];

/** A seed nobody has to think of. */
const anySeed = (): string => `${SEEDS[Math.floor(Math.random() * SEEDS.length)]} ${Math.floor(Math.random() * 900 + 100)}`;

export function StartScreen({ shell }: { shell: Shell }) {
  useStore(shell.store);
  /** The form for a new world is up, in place of the worlds there are. */
  const [making, setMaking] = useState(Boolean(shell.invited));
  const back = shell.worlds.length > 0;
  return (
    <div class="start">
      <div class="start-card panel">
        <p class="eyebrow">A history of the world that never was</p>
        <h1>Hearth</h1>
        {shell.looking ? (
          <p class="hint">Looking for your worlds</p>
        ) : back && !making ? (
          <>
            <Continue shell={shell} />
            <div class="start-ways">
              <button class="quiet" onClick={() => setMaking(true)} disabled={shell.busy !== null}>
                New world
              </button>
              <OpenFile shell={shell} />
            </div>
            {shell.error && <p class="error">{shell.error}</p>}
            <Discarded shell={shell} />
            <SavedWorlds shell={shell} />
          </>
        ) : (
          <>
            <NewWorld shell={shell} />
            {shell.error && <p class="error">{shell.error}</p>}
            <div class="start-ways">
              {back && (
                <button class="quiet" onClick={() => setMaking(false)} disabled={shell.busy !== null}>
                  Your worlds
                </button>
              )}
              <OpenFile shell={shell} />
            </div>
            <Discarded shell={shell} />
          </>
        )}
      </div>
      <Behind shell={shell} />
    </div>
  );
}

/** Says whose history the planet behind is living through, and when. */
function Behind({ shell }: { shell: Shell }) {
  useStore(shell.scenery);
  const now = shell.backdrop.now;
  const world = now && shell.worlds.find((w) => w.id === now.world);
  if (!now || !world) return null;
  return (
    <p class="behind" aria-hidden="true">
      {worldTitle(world, shell.worlds)}
      <strong>{formatYear(now.year)}</strong>
    </p>
  );
}

function NewWorld({ shell }: { shell: Shell }) {
  const [seed, setSeed] = useState(() => shell.invited?.seed ?? anySeed());
  const [mode, setMode] = useState<Mode>(shell.invited?.mode ?? 'wild');
  const busy = shell.busy !== null;
  // The same seed and kind would be the same history over again.
  const same = shell.worlds.find((w) => !w.parent && w.seed === seed.trim() && (w.mode ?? 'real') === mode);
  return (
    <>
      <p class="lede">
        {shell.invited
          ? 'Someone sent you this world. Begin it and you will see the same history they did, from the end of the last ice age.'
          : 'The real Earth, at the end of the last ice age. A few million people, no farms, no towns, no states. Watch twelve thousand years go by, and see what they make of it this time.'}
      </p>
      <form
        class="seed"
        onSubmit={(e) => {
          e.preventDefault();
          void shell.begin(seed, mode).then((session) => {
            if (!session) return;
            session.setPace('watch');
            let toured = false;
            try {
              toured = localStorage.getItem('hearth2.toured') === '1';
              localStorage.setItem('hearth2.toured', '1');
            } catch {
              // A browser that refuses storage simply sees the tour again.
            }
            if (!toured) {
              session.tour = 0;
              session.ui.emit();
            }
            // Whom to follow is asked first, and this when that is settled.
            if (!session.choices?.length) session.sitback.offer();
          });
        }}
      >
        <label for="seed">Seed</label>
        <div class="seed-row">
          <input id="seed" value={seed} onInput={(e) => setSeed((e.target as HTMLInputElement).value)} maxLength={SEED_LENGTH} spellcheck={false} autocomplete="off" disabled={busy} />
          <button type="button" class="quiet dice" onClick={() => setSeed(anySeed())} disabled={busy} title="Surprise me" aria-label="Surprise me with another seed">
            <DiceIcon />
          </button>
        </div>
        {same ? (
          <p class="hint">
            You have this world already, in {formatYear(same.year)}.{' '}
            <button type="button" class="link" onClick={() => void shell.resume(same.id)} disabled={busy}>
              Open it
            </button>
          </p>
        ) : (
          <p class="hint">The same seed and choice always give the same history.</p>
        )}
        <fieldset class="modes" disabled={busy}>
          <legend>What kind of history</legend>
          {MODES.map((option) => (
            <label key={option.mode} class={mode === option.mode ? 'on' : ''}>
              <input type="radio" name="mode" value={option.mode} checked={mode === option.mode} onChange={() => setMode(option.mode)} />
              <strong>{option.title}</strong>
              <span>{option.text}</span>
            </label>
          ))}
        </fieldset>
        <button type="submit" class="primary large" disabled={busy}>
          {shell.busy ?? 'Begin in 10,000 BCE'}
        </button>
      </form>
    </>
  );
}

const STEPS: { target: string | null; title: string; text: string }[] = [
  { target: null, title: 'The Earth, 10,000 BCE', text: 'The land, seas and rivers are the real ones. What happens on them is made up anew for every seed. Drag to move, turn the wheel to zoom: there is always more to see closer in, and far enough out the map becomes a planet.' },
  { target: '[data-tour="date"]', title: 'Time', text: 'The date, and how fast it passes. At watching pace all of history takes about forty minutes: quiet years go by quickly, and time slows when there is something to see. Space pauses. The buttons below skip the quiet years, or let you sit back while the app shows you what matters.' },
  { target: '[data-tour="layers"]', title: 'Seven maps of one world', text: 'The land itself, states, where people live, what they believe, who they are, how rich they are, and the lights they burn at night.' },
  { target: '[data-tour="tools"]', title: 'What is going on', text: 'The chronicle lists what happens; click an entry or a headline to see more of it. Statistics draws the world in numbers. People lists whom you follow.' },
  { target: '[data-tour="timeline"]', title: 'All of history on one line', text: 'The curve is the number of people; the pins are turning points. Drag back along it to see the world as it was, then return to the present.' },
  { target: null, title: 'Places and people', text: 'Click any place to ask who lives there and under whom. "Follow someone here" takes you down to a single life, and so does zooming all the way into a peopled place.' },
];

export function Tour({ session }: { session: Session }) {
  useStore(session.ui);
  const index = session.tour;
  if (index === null) return null;
  const step = STEPS[index];
  const box = step.target ? document.querySelector(step.target)?.getBoundingClientRect() : null;
  const go = (to: number | null) => {
    session.tour = to;
    session.ui.emit();
  };
  const width = 340;
  let style: Record<string, string>;
  if (box) {
    const below = box.top < window.innerHeight / 2;
    const left = Math.min(window.innerWidth - width - 16, Math.max(16, box.left + box.width / 2 - width / 2));
    style = below ? { left: `${left}px`, top: `${box.bottom + 14}px` } : { left: `${left}px`, bottom: `${window.innerHeight - box.top + 14}px` };
  } else {
    style = { left: `calc(50% - ${width / 2}px)`, top: '34%' };
  }
  return (
    <div class="tour">
      {box && <div class="tour-ring" style={{ left: `${box.left - 5}px`, top: `${box.top - 5}px`, width: `${box.width + 10}px`, height: `${box.height + 10}px` }} />}
      <div class="tour-card panel" style={{ ...style, width: `${width}px` }} role="dialog" aria-label="Guided tour">
        <p class="eyebrow">
          {index + 1} of {STEPS.length}
        </p>
        <h3>{step.title}</h3>
        <p>{step.text}</p>
        <div class="actions">
          <button class="quiet" onClick={() => go(null)}>
            {index === STEPS.length - 1 ? 'Close' : 'Skip'}
          </button>
          {index > 0 && (
            <button class="quiet" onClick={() => go(index - 1)}>
              Back
            </button>
          )}
          {index < STEPS.length - 1 && (
            <button class="primary" onClick={() => go(index + 1)}>
              Next
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** The kinds of turning point that count as a first of something. */
const FIRSTS: EventKind[] = ['farming', 'invention', 'city', 'state', 'empire', 'faith', 'voyage', 'industry'];

export function Today({ session, shell }: { session: Session; shell: Shell }) {
  useStore(session.ui);
  if (!session.today) return null;
  const world = session.live;
  const stats = world.stats;
  const states = [...world.polities].sort((a, b) => b.population - a.population).slice(0, 6);
  const cities = world.cities
    .filter((c) => !c.ruined)
    .sort((a, b) => b.population - a.population)
    .slice(0, 8);
  const faiths = tally(session, 'faith').slice(0, 3);
  const firsts: ChronicleEvent[] = [];
  const seen = new Set<EventKind>();
  // The first of each kind, then the other turning points of those kinds, in the order they came.
  for (const event of session.turning) {
    if (!FIRSTS.includes(event.kind)) continue;
    if (!seen.has(event.kind) || firsts.length < 12) firsts.push(event);
    seen.add(event.kind);
    if (firsts.length >= 12) break;
  }
  const close = () => {
    session.today = false;
    session.ui.emit();
  };
  const wild = world.wild;
  // The turns it has taken, with the chronicle's own telling of each so one can go and look.
  const turns = wild ? wild.forks.slice(-8).map((turn) => ({ ...turn, event: session.turning.find((e) => e.fork && e.year === turn.year) })) : [];
  const acts = session.acts;
  const where = (event: ChronicleEvent): string => {
    if (event.cell < 0) return '';
    const state = session.polity(world.cells.polity[event.cell]);
    return state ? `In what is now ${state.name}` : 'In land no state holds today';
  };
  return (
    <div class="today">
      <div class="today-sheet panel" role="dialog" aria-label="Today">
        <p class="eyebrow">History has reached</p>
        <h1>Today</h1>
        <p class="lede">
          Twelve thousand years after the ice, the world of "{session.title}" holds {count(stats.population)} people in {stats.states} {stats.states === 1 ? 'state' : 'states'}.
        </p>
        {wild && (
          <p class="lede kind">
            <strong>{wild.age}.</strong> The most it has in common use is {wild.reached}. {wild.missing}
          </p>
        )}
        {wild?.freed !== undefined && (
          <p class="lede kind">
            History followed the real calendar until {formatYear(wild.freed)}, when you stepped in. Since then nothing has steered it.
          </p>
        )}
        {turns.length > 0 && (
          <section class="turns">
            <h3>What changed its course</h3>
            <ul>
              {turns.map((turn) => (
                <li key={`${turn.kind}${turn.year}`}>
                  <button
                    class="link"
                    disabled={!turn.event || turn.event.cell < 0}
                    title={turn.event?.text}
                    onClick={() => {
                      close();
                      session.visit(turn.event!);
                    }}
                  >
                    {turn.title}
                  </button>
                  <span>{formatYear(turn.year)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {acts.length > 0 && (
          <section class="turns acts">
            <h3>What you did</h3>
            <ActList session={session} last={8} leave={close} />
          </section>
        )}
        <div class="numbers">
          <div>
            <strong>{percent(stats.urbanShare)}</strong>
            <span>live in towns</span>
          </div>
          <div>
            <strong>{Math.round(stats.lifeExpectancy)}</strong>
            <span>years of life expected</span>
          </div>
          <div>
            <strong>{percent(stats.literacy)}</strong>
            <span>can read</span>
          </div>
          <div>
            <strong>{money(stats.incomePerHead)}</strong>
            <span>income a head</span>
          </div>
          {(!wild || stats.internetShare >= 0.005) && (
            <div>
              <strong>{percent(stats.internetShare)}</strong>
              <span>are online</span>
            </div>
          )}
          {(!wild || Math.abs(stats.warming) >= 0.05) && (
            <div>
              <strong>
                {stats.warming >= 0 ? '+' : ''}
                {stats.warming.toFixed(1)} °C
              </strong>
              <span>warmer than before industry</span>
            </div>
          )}
        </div>
        <div class="today-columns">
          <section>
            <h3>Largest states</h3>
            <ol class="ranked">
              {states.map((state) => (
                <li key={state.id}>
                  <button
                    class="link"
                    onClick={() => {
                      close();
                      session.openCard('state', state.id);
                      session.showOnMap('state', state.id);
                    }}
                  >
                    {state.name}
                  </button>
                  <span>
                    {count(state.population)}, {area(state.areaKm2)}
                  </span>
                </li>
              ))}
            </ol>
            {faiths.length > 0 && (
              <>
                <h3>Largest faiths</h3>
                <ol class="ranked">
                  {faiths.map(([id, people]) => (
                    <li key={id}>
                      <button
                        class="link"
                        onClick={() => {
                          close();
                          session.openCard('faith', id);
                          session.showOnMap('faith', id);
                        }}
                      >
                        {session.faith(id)?.name ?? 'Unnamed'}
                      </button>
                      <span>{count(people)}</span>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
          <section>
            <h3>Largest cities</h3>
            <ol class="ranked">
              {cities.map((city) => (
                <li key={city.id}>
                  <button
                    class="link"
                    onClick={() => {
                      close();
                      session.selectCity(city);
                    }}
                  >
                    {city.name}
                  </button>
                  <span>{count(city.population)}</span>
                </li>
              ))}
            </ol>
          </section>
          <section class="firsts">
            <h3>The firsts, and where they happened</h3>
            <ul class="happenings">
              {firsts.map((event) => (
                <li key={event.id}>
                  <button
                    class="first"
                    disabled={event.cell < 0}
                    onClick={() => {
                      close();
                      session.visit(event);
                    }}
                  >
                    <span class="event-year">{formatYear(event.year)}</span>
                    <p>{event.text}</p>
                    <span class="minor">{where(event)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <div class="actions">
          <button class="primary" onClick={close}>
            Look around
          </button>
          <button
            class="quiet"
            onClick={() => {
              close();
              session.setPace('watch');
            }}
          >
            Let history run on
          </button>
          <button class="quiet" onClick={() => void shell.leave()}>
            Begin another world
          </button>
        </div>
      </div>
    </div>
  );
}
