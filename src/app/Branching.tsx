/** Rewind and branch, as the page shows it: the button while looking back, the progress, and the banner on a branch. */
import { formatYear } from '../shared/time.ts';
import { branchFromHere, branchYear, offerFor } from './branch.ts';
import { parentTitle } from './branches.ts';
import { useStore } from './hooks.ts';
import { rebuildPast } from './rebuild.ts';
import type { Session, Shell } from './session.ts';

/** In the date panel while the past is on show: make a world from this year. */
export function BranchOffer({ session }: { session: Session }) {
  useStore(session.ui);
  const year = branchYear(session);
  if (year === null) return null;
  const offer = offerFor(session);
  const rebuilding = session.rebuilding;
  const busy = session.checkpoints.busy || (rebuilding !== null && !('error' in rebuilding));
  if (offer.kind === 'ready') {
    return (
      <div class="branch-offer">
        <button class="primary small" onClick={() => void branchFromHere(session.shell)} title="Start a new world from this year, and leave this one as it is">
          Branch from here
        </button>
        <span class="minor">
          {formatYear(year)}
          {offer.years > 400 ? ': it will take a while to get there' : ''}
        </span>
        {session.checkpoints.trimmed && <span class="minor">The browser kept room for only some of the past, so early years take longer.</span>}
      </div>
    );
  }
  return (
    <div class="branch-offer">
      {rebuilding && 'year' in rebuilding ? (
        <>
          <span class="minor">
            Rebuilding the past, now at {formatYear(rebuilding.year)}. You can go on looking around.
          </span>
          <div class="bar">
            <i style={{ width: `${Math.round(Math.min(1, Math.max(0, (rebuilding.year - -9999) / (rebuilding.target - -9999))) * 100)}%` }} />
          </div>
        </>
      ) : (
        <>
          <span class="minor">{busy ? 'Getting ready to branch.' : 'This world was saved without its past, so it cannot be branched yet.'}</span>
          {!busy && (
            <button class="small" onClick={() => void rebuildPast(session.shell, session)} title="Run this world again from its seed in the background, about a minute and a half">
              Rebuild the past
            </button>
          )}
          {rebuilding && 'error' in rebuilding && <span class="minor error">{rebuilding.error}</span>}
        </>
      )}
    </div>
  );
}

/** Over everything while a branch is being made: what it is doing, and how far it has got. */
export function Working({ shell }: { shell: Shell }) {
  useStore(shell.work);
  const work = shell.progress;
  if (!work) return null;
  return (
    <div class="working" role="alertdialog" aria-label={work.text}>
      <div class="working-card panel">
        <p class={work.failed ? 'error' : ''}>{work.text}</p>
        {work.failed ? (
          <button
            class="primary small"
            onClick={() => {
              shell.progress = null;
              shell.work.emit();
            }}
          >
            Close
          </button>
        ) : (
          <div class="bar">
            <i style={{ width: `${Math.round(work.share * 100)}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

export function BranchBanner({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.clock);
  const parent = session.parent;
  if (!parent || !session.fresh) return null;
  const here = session.status.year <= parent.year + 0.01;
  return (
    <div class="branch-banner panel" role="note">
      <p>
        <strong>{here ? 'A new world, branched from' : 'A branch of'} "{parentTitle(session.seed, parent, session.shell.worlds)}" at {formatYear(parent.year)}.</strong>{' '}
        {here ? 'It is paused at that year. Everything before it is the same as the world it came from.' : 'Everything before that year is the same as the world it came from.'}
      </p>
      {session.acts.length === 0 && <p class="minor">Your powers work in this world too. Press G.</p>}
      <div class="actions">
        <button class="small primary" onClick={() => session.openSheet('compare')}>
          Compare
        </button>
        <button
          class="small quiet"
          onClick={() => {
            session.fresh = false;
            session.ui.emit();
          }}
        >
          Close
        </button>
      </div>
    </div>
  );
}
