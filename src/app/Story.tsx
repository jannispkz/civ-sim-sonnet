/** The card of one piece of news: what happened, where, and the ways to see more of it. */
import { formatYear } from '../shared/time.ts';
import { KIND_NAMES } from './Chronicle.tsx';
import { useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import type { Session } from './session.ts';
import { offersFor, placeOf } from './story.ts';

export function StoryCard({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  const story = session.story;
  if (!story) return null;
  const { event } = story;
  const { watch, follow, rewind } = offersFor(session, event);
  const placed = event.cell >= 0;
  const state = placed ? session.polity(session.shown.cells.polity[event.cell]) : undefined;
  const where = placed ? placeOf(session, event.cell) : '';
  const act = session.actOf(event);
  // Long after, the lines on the map are other people's.
  const then = Math.abs(session.year - event.year) <= 10;
  return (
    <aside class={`story side right panel${event.act ? ` g-${event.group ?? 'wrath'}` : ''}`} aria-label="What happened">
      <header>
        <div>
          <p class="eyebrow">
            {story.moment && 'The next big moment: '}
            {event.act ? 'What you did' : KIND_NAMES[event.kind]}
          </p>
          <h2>{formatYear(event.year)}</h2>
        </div>
        <button class="square quiet" onClick={() => session.closeStory()} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      <div class="side-body">
        <p class="story-text">{event.text}</p>
        <p class="story-where">
          {!placed && !event.body && 'It touched the whole world.'}
          {event.body && (session.away?.body === event.body ? (event.body === 'moon' ? 'On the Moon.' : 'On Mars.') : (
            <button class="link" onClick={() => session.visit(event)} title="Go there">
              {event.body === 'moon' ? 'On the Moon' : 'On Mars'}
            </button>
          ))}
          {placed && (
            <button class="link" onClick={() => session.visit(event)} title="Go there">
              {where || 'Go there'}
            </button>
          )}
          {state && (
            <>
              {then ? ', in ' : ', now in '}
              <button class="link" onClick={() => session.openCard('state', state.id)}>
                {state.name}
              </button>
            </>
          )}
        </p>
        <div class="actions">
          {act && (
            <button class="primary" onClick={() => session.askOtherwise(act)} title="Run the history again without it, and compare the two here">
              What would have happened otherwise?
            </button>
          )}
          {watch && (
            <button class={act ? 'quiet' : 'primary'} onClick={() => session.watchEvent(event)} title="Go down among them while it is going on">
              Watch it there
            </button>
          )}
          {follow && (
            <button class={watch || act ? 'quiet' : 'primary'} onClick={() => session.meet(event.cell)} title="Follow one person who lives there now">
              Follow someone there
            </button>
          )}
          {rewind !== null && (
            <button class="quiet" onClick={() => session.rewindTo(rewind)} title="See the map as it was. From there you can branch a world of your own">
              Rewind to just before
            </button>
          )}
          {session.replay && (
            <button class="quiet" onClick={() => session.leaveReplay(true)}>
              Return to the present
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
