/** What stands beside the map while it is close: the time controls, local news and a person's life. */
import { formatYear } from '../shared/time.ts';
import { useStore } from './hooks.ts';
import type { Session } from './session.ts';
import { Person, SPEEDS } from './wiring.ts';

export function NearBar({ session }: { session: Session }) {
  useStore(session.near);
  const near = session.near;
  const following = near.following;
  // The view has wandered off from the person followed, or time runs too fast to stay with them.
  const lost = following && (!near.tracking || near.speed.years > 0);
  if (!near.close && !lost) return null;
  const caption = near.close ? near.caption() : null;
  const coming = near.close ? near.holiday : null;
  return (
    <section class="near-bar panel" aria-label="Here">
      {near.close && (
        <div class="near-where">
          <b>{caption?.title ?? 'Open country'}</b>
          {caption && <small>{caption.line}</small>}
          {caption && (
            <small>
              {caption.weather} · {caption.sky}
              {caption.trouble && <em> · {caption.trouble}</em>}
            </small>
          )}
          {caption?.feast && <small>Today is a feast day: {caption.feast}</small>}
        </div>
      )}
      <div class="near-do">
        {lost && (
          <button class="quiet small" onClick={() => near.find()}>
            Find {following.p.name.split(' ')[0]}
          </button>
        )}
        {near.close && near.replayable && (
          <button class="quiet small" title="Tell it again from the beginning" onClick={() => near.replay()}>
            Watch again
          </button>
        )}
        {coming && (
          <button class="quiet small" title={`${coming.name}, ${coming.days === 1 ? 'tomorrow' : `in ${coming.days} days`}`} onClick={() => near.toFeast()}>
            Next feast
          </button>
        )}
        {near.close && (
          <>
            <button class="primary small near-follow" disabled={!caption?.peopled} onClick={() => near.meet()}>
              Follow someone
            </button>
            <div class="near-time" role="group" aria-label="How fast time passes">
              <span>Time, each second</span>
              <div class="segmented">
                {SPEEDS.map((speed, i) => (
                  <button key={speed.label} class={near.pace === i ? 'on' : ''} aria-pressed={near.pace === i} onClick={() => near.setPace(i)}>
                    {speed.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
      {near.failure && (
        <p class="near-failure" role="alert">
          {near.failure}
        </p>
      )}
    </section>
  );
}

export function NearNews({ session }: { session: Session }) {
  useStore(session.near);
  const near = session.near;
  const notices = near.notices;
  if (!notices.length) return null;
  const go = (id: number, there: () => void) => {
    near.dismiss(id);
    there();
  };
  return (
    <ol class="near-news" aria-live="polite" aria-label="News">
      {notices.map((n) => (
        <li key={n.id} class={n.person || n.others ? 'panel followed-news' : 'panel'}>
          <time>{formatYear(n.year)}</time>
          {n.person ? (
            <button class="news-go" title="Go to them" onClick={() => go(n.id, () => session.seek(n.person!))}>
              {n.text}
            </button>
          ) : n.others ? (
            <button class="news-go" title="See the people you follow" onClick={() => go(n.id, () => session.sheet !== 'people' && session.openSheet('people'))}>
              {n.text}
            </button>
          ) : (
            <span>{n.text}</span>
          )}
          {(n.person || n.others) && (
            <button class="quiet small news-close" aria-label="Dismiss" onClick={() => near.dismiss(n.id)}>
              ×
            </button>
          )}
          {n.heirs && (
            <div class="news-heirs">
              {n.heirs.map((heir, i) => (
                <button key={heir.id} class={i ? 'quiet small' : 'primary small'} onClick={() => go(n.id, () => session.carryOn(heir.id))}>
                  {i ? '' : 'Carry on with '}
                  {heir.name.split(' ')[0]}, {heir.age}
                </button>
              ))}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

export function NearPerson({ session }: { session: Session }) {
  useStore(session.near);
  const near = session.near;
  const following = near.following;
  const stage = near.followed;
  if (!following || !stage) return null;
  return (
    <div class="hs-person side right panel">
      <Person key={following.p.id} stage={stage} p={following.p} at={near.front()} lapse={near.speed.years > 0} choose={(p) => near.choose(p)} close={() => near.unfollow()} march={(service, home) => session.march(following.p, service, home)} now={session.history.status.year} lay={(p, fate) => session.lay(p, fate)} />
    </div>
  );
}
