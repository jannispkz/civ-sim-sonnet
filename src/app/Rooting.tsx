/**
 * Whom the viewer roots for, on screen: the strip that stays in view, their news, whom to go on
 * with when they are gone, the choice a new world begins with, and the guess at who wins a war.
 */
import { mapColours } from '../atlas/colours.ts';
import { css } from '../atlas/layers.ts';
import { formatYear, START_YEAR } from '../shared/time.ts';
import { follow, goToFollowed, onShow, openTiding, surprise } from './follow.ts';
import { called, fares, foeOf, leadOf, warsNow, type Standing, type Who } from './following.ts';
import { capital, count } from './format.ts';
import { useMountEffect, useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import type { Session } from './session.ts';
import { trendOf } from './tale.ts';
import { nth } from './tidings.ts';

export function Swatch({ kind, entity }: { kind: Who['kind']; entity: { id: number; name: string; hue: number } }) {
  // A town has no colour of its own: the sign of one will do.
  if (kind === 'town') return <i class="swatch town" />;
  return <i class="swatch" style={{ background: css(mapColours.rgb(kind === 'state' ? 'political' : 'culture', entity)) }} />;
}

/** Follow, or follow no more. For the cards of states, peoples and towns. */
export function FollowButton({ session, who, name }: { session: Session; who: Who; name: string }) {
  useStore(session.tidings);
  const on = session.rooting.follows(who);
  const title = on ? 'Their story so far' : `Keep ${called(who, name)} in view through the ages, and hear what becomes of them`;
  return (
    <button class={`follow-through${on ? ' on' : ' quiet'}`} aria-pressed={on} title={title} onClick={() => (on ? session.openSheet('tale') : follow(session, who))}>
      {on ? 'Their story' : `Follow ${name}`}
    </button>
  );
}

const Way = ({ up, label }: { up: boolean; label: string }) => (
  <svg class={`way ${up ? 'up' : 'down'}`} width="9" height="9" viewBox="0 0 10 10" role="img" aria-label={label}>
    <path d={up ? 'M5 1.5 9 8.5H1z' : 'M5 8.5 1 1.5h8z'} fill="currentColor" />
  </svg>
);

/** Who leads them, or under whom they live, in a few words. */
export function ledBy(standing: Standing): string {
  const lead = leadOf(standing);
  if (standing.who.kind === 'town') {
    if (!lead) return 'no state rules it';
    return standing.towns[0]?.capital ? `capital of ${lead.name}, under ${lead.ruler}` : `in ${lead.name}, under ${lead.ruler}`;
  }
  if (standing.who.kind === 'state') return lead ? `${lead.government}, led by ${lead.ruler}` : '';
  if (standing.under) return `most live under ${standing.under.name}`;
  if (lead) return `led by ${lead.ruler} of ${lead.name}`;
  return 'no ruler';
}

const FARES = { ahead: 'winning', behind: 'losing', even: 'neither ahead' } as const;

function Facts({ session, standing, now }: { session: Session; standing: Standing; now: boolean }) {
  const trend = session.rooting.tale && trendOf(session.rooting.tale, standing.year, standing.rank, standing.people);
  const wars = warsNow(standing).filter((f) => !f.among);
  const [war] = wars;
  return (
    <ul class="strip-facts">
      <li>
        <b>{count(standing.people)}</b> people
        {trend?.people ? <Way up={trend.people > 0} label={`${trend.people > 0 ? 'growing' : 'shrinking'} since ${formatYear(trend.since)}`} /> : null}
      </li>
      <li>
        <b>{nth(standing.rank)}</b> of {standing.of.toLocaleString('en-US')}
        {trend?.rank ? <Way up={trend.rank > 0} label={`${trend.rank > 0 ? 'rising' : 'falling'} since ${formatYear(trend.since)}`} /> : null}
      </li>
      <li>{ledBy(standing)}</li>
      {war && (
        <li class="strip-war">
          at war with {foeOf(war).name}
          {now && `, ${FARES[fares(war)]}`}
          {wars.length > 1 && `, and ${wars.length - 1} more`}
        </li>
      )}
    </ul>
  );
}

/** Seconds a piece of news stands out before it fades back. */
const BRIGHT_SECONDS = 11;

export function FollowStrip({ session }: { session: Session }) {
  useStore(session.tidings);
  useStore(session.world);
  useStore(session.ui);
  const { rooting, replay } = session;
  const at = onShow(session);
  if (!at) return null;
  const { link, standing, before } = at;
  const fallen = !replay && rooting.fallen;
  const ruined = !!standing?.ruined;
  const news = replay ? null : rooting.crier.shown;
  const alive = standing && standing.people > 0 && !before;
  const where = `Go to ${called(link, link.name)}`;
  return (
    <section class="strip panel" aria-label={`Following ${called(link, link.name)}`}>
      <div class="strip-row">
        <button class="strip-who" onClick={() => goToFollowed(session)} disabled={!alive && !ruined} title={where}>
          <Swatch kind={link.kind} entity={link} />
          <strong>{link.name}</strong>
        </button>
        {alive ? <Facts session={session} standing={standing} now={!replay} /> : <p class="strip-facts">{ruined ? 'in ruins' : before ? 'not yet heard of' : fallen ? `gone since ${formatYear(link.until!)}` : 'not on the map then'}</p>}
        <button class="small quiet" onClick={() => session.openSheet('tale')}>
          Their story
        </button>
        <button class="square quiet strip-close" aria-label={`Stop following ${link.name}`} title="Stop following" onClick={() => rooting.leave()}>
          <CloseIcon />
        </button>
      </div>
      {!replay && (
        <div class="strip-news" aria-live="polite">
          {!news && !fallen && rooting.tale!.moments.length === 0 && <p class="strip-wait">What happens to them is told here.</p>}
          {news && (
            <button key={news.serial} class={`strip-tiding ${news.tone}`} style={{ animationDelay: `0s, ${BRIGHT_SECONDS}s` }} onClick={() => openTiding(session, news)} title="See where it happened">
              <span class="herald-year">{formatYear(news.year)}</span>
              {news.text}
            </button>
          )}
        </div>
      )}
      {!replay && rooting.heirs.length > 0 && (
        <div class="strip-heirs" role="group" aria-label="Whom to go on with">
          <span>Go on with</span>
          {rooting.heirs.map((heir) => (
            <button key={`${heir.kind}${heir.id}`} class="small quiet" onClick={() => follow(session, heir)}>
              <Swatch kind={heir.kind} entity={heir} />
              <b>{capital(called(heir, heir.name))}</b>, {heir.why}
            </button>
          ))}
          <button class="small quiet" onClick={() => rooting.stay()}>
            {fallen ? 'Nobody' : `Stay with ${link.name}`}
          </button>
        </div>
      )}
    </section>
  );
}

/** "Who will win?", asked once about a war worth watching, and how the guess turned out. */
export function WarQuestion({ session }: { session: Session }) {
  useStore(session.tidings);
  useStore(session.clock);
  const { question, outcome } = session.rooting;
  if (session.replay) return null;
  if (outcome)
    return (
      <div class={`guess outcome panel${outcome.right === null ? '' : outcome.right ? ' right' : ' wrong'}`} role="status">
        <button title="Your guesses so far" onClick={() => session.openSheet('tale')}>
          {outcome.text}
        </button>
      </div>
    );
  if (!question) return null;
  return (
    <section class="guess panel" aria-label="A guess">
      <p aria-live="polite">
        <span class="herald-year">{formatYear(question.year)}</span>
        {question.text} <b>Who will win?</b>
      </p>
      <div class="guess-sides">
        {question.sides.map((side, i) => (
          <button key={side.id} class="small quiet" onClick={() => session.rooting.guess(i as 0 | 1)}>
            <Swatch kind="state" entity={side} />
            <b>{side.name}</b> {count(side.people)}
            <span class="guess-unit"> people</span>
          </button>
        ))}
        <button class="square quiet" aria-label="No guess" title="No guess" onClick={() => session.rooting.guess(null)}>
          <CloseIcon />
        </button>
      </div>
    </section>
  );
}

/** Seconds the choice of whom to follow stays up over a world that has begun to move. */
const OFFER_SECONDS = 60;
/** And years: by then the peoples are not what their lines say. */
const OFFER_YEARS = 1200;

function Choosing({ session }: { session: Session }) {
  const close = () => {
    session.choices = null;
    session.ui.emit();
  };
  useMountEffect(() => {
    let left = OFFER_SECONDS;
    const timer = setInterval(() => {
      if (session.status.pace !== 'paused') left--;
      if (left <= 0 || session.status.year > START_YEAR + OFFER_YEARS) close();
    }, 1000);
    return () => clearInterval(timer);
  });
  return (
    <section class="choosing panel" aria-label="Whom will you follow?">
      <header>
        <h2>Whom will you follow?</h2>
        <p class="sub">You will hear how they fare through the ages. Change or stop at any time.</p>
      </header>
      <ul>
        {session.choices!.map((choice) => (
          <li key={choice.id}>
            <button onClick={() => follow(session, choice)}>
              <strong>
                <Swatch kind="culture" entity={choice} />
                The {choice.name}
              </strong>
              <span>{choice.line}</span>
            </button>
          </li>
        ))}
      </ul>
      <div class="actions">
        <button
          class="quiet small"
          onClick={() => {
            const one = surprise(session);
            if (one) follow(session, one);
          }}
        >
          Surprise me
        </button>
        <button class="quiet small" onClick={close}>
          Nobody
        </button>
      </div>
    </section>
  );
}

/** The peoples a new world offers, once nothing else is being explained. */
export function Choices({ session }: { session: Session }) {
  useStore(session.ui);
  return session.choices?.length && session.tour === null && !session.replay ? <Choosing session={session} /> : null;
}
