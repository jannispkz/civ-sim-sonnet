/** What is said while the app has the camera, how to take it back, and how to give it again. */
import { formatYear } from '../shared/time.ts';
import { useStore } from './hooks.ts';
import type { Session } from './session.ts';

/** The part of the page that can be pressed without taking the camera back. */
export const onSit = (target: EventTarget | null): boolean => target instanceof Element && target.closest('[data-sit]') !== null;

export function SitBar({ session }: { session: Session }) {
  const { sitback } = session;
  useStore(sitback);
  useStore(session.ui);
  const { mode, caption } = sitback;
  if (mode === 'on') {
    return (
      <section class="sit-bar panel on" aria-label="Sitting back" data-sit>
        <div class="sit-told" aria-live="polite">
          {caption && (
            <>
              {caption.year !== null && (
                <p class="sit-when">
                  <b>{formatYear(caption.year)}</b>
                  {caption.place}
                </p>
              )}
              <p>{caption.text}</p>
              {caption.more && <p class="sit-more">{caption.more}</p>}
            </>
          )}
        </div>
        <button class="quiet small" onClick={() => sitback.stop()} title="Or press any key, or drag the map">
          Take over
        </button>
      </section>
    );
  }
  // The question waits for the tour to be over.
  if (mode === 'offer' && session.tour === null) {
    return (
      <section class="sit-bar panel" aria-label="Sit back" data-sit>
        <p>Would you like to sit back? The app flies you to what matters. Any key or drag gives you the map.</p>
        <div class="actions">
          <button class="quiet small" onClick={() => sitback.decline()}>
            Not now
          </button>
          <button class="primary small" onClick={() => sitback.start()}>
            Sit back
          </button>
        </div>
      </section>
    );
  }
  if (mode === 'yours') {
    return (
      <section class="sit-bar panel" aria-live="polite" data-sit>
        <p>The map is yours.</p>
        <button class="primary small" onClick={() => sitback.start()} title="Give the app the camera again (B)">
          Sit back again
        </button>
      </section>
    );
  }
  return null;
}

/** In the masthead: the way in, and out again. */
export function SitToggle({ session }: { session: Session }) {
  const { sitback } = session;
  useStore(sitback);
  return (
    <button class={`small quiet sit-toggle${sitback.on ? ' on' : ''}`} data-sit aria-pressed={sitback.on} onClick={() => sitback.toggle()} title="Let the app show you what matters. Any key or drag gives you the map (B)">
      {sitback.on ? 'Take over' : 'Sit back'}
    </button>
  );
}
