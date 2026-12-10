/** The user's powers: the bar above the timeline, the hint while aiming, and the card that asks before it is done. */
import { useRef, useState } from 'preact/hooks';
import { GREAT_NAMES, GREATNESS_LIST, METEOR_SIZES, PLAGUE_SEVERITIES, SEA_STEPS, SEA_TOP } from '../shared/acts.ts';
import type { MeteorSize, PlagueSeverity, TeachOption } from '../shared/world.ts';
import { ActList } from './ActList.tsx';
import { useMountEffect, useStore } from './hooks.ts';
import { GROUPS, POWERS, cardSide, consequences, groupOf, previewLines, reachLine, type CardSide } from './powers.ts';
import type { Session } from './session.ts';

const SIZE_NAMES: Record<MeteorSize, string> = { city: 'A city', country: 'A country', extinction: 'Extinction' };
const SIZE_NOTES: Record<MeteorSize, string> = { city: 'Wrecks one city and what lies round it', country: 'Wrecks a country and chills the world for a few years', extinction: 'Ends most of the world, for a long time' };
const SEVERITY_NAMES: Record<PlagueSeverity, string> = { mild: 'Mild', bad: 'Bad', terrible: 'Terrible' };

const STATUS_NAMES: Record<TeachOption['status'], string> = { lost: 'Lost arts the world once had', never: 'Never made by anyone yet', known: 'Known somewhere else' };
const ROLE_NOTES = { genius: 'Ideas ripen faster there and next door', conqueror: 'Leads a state to war', prophet: 'Founds a faith, or spreads one' };

export function PowerBar({ session }: { session: Session }) {
  useStore(session.ui);
  if (!session.powersOpen) return null;
  const off = session.powersOff;
  const aiming = session.aim ? POWERS.find((p) => p.kind === session.aim)! : null;
  const firstState = session.aimFirst ? session.polity(session.live.cells.polity[session.aimFirst.cell])?.name : null;
  return (
    <>
      {session.plan && <PowerCard session={session} />}
      <div class="powers panel" data-tour="powers">
        <div class="powers-row">
          <span class="powers-title">Powers</span>
          <button class="quiet square" title="Close the powers (G)" aria-label="Close the powers" onClick={() => session.togglePowers()}>
            ×
          </button>
        </div>
        {GROUPS.map(({ group, name }) => (
          <div key={group} class={`powers-group g-${group}`} role="group" aria-label={name}>
            <span class="powers-kind">{name}</span>
            {POWERS.filter((power) => power.group === group).map((power) => {
              const on = session.aim === power.kind || session.plan?.kind === power.kind;
              return (
                <button key={power.kind} class={on ? 'on' : ''} disabled={off !== null || session.acting} title={power.blurb} onClick={() => session.choose(power.kind)}>
                  {power.name}
                </button>
              );
            })}
          </div>
        ))}
        {off && <p class="powers-hint">{off}</p>}
        {!off && aiming && (
          <p class="powers-hint aim-hint">
            {session.aimFirst && aiming.second ? `${firstState ? `${firstState}. ` : ''}${aiming.second}` : aiming.aim} Esc to cancel.
            {session.aimNote && <span class="powers-note"> {session.aimNote}</span>}
          </p>
        )}
        {!off && !aiming && !session.plan && <p class="powers-hint">{session.live.wild ? 'Choose a power.' : 'Choose a power. The first one ends the steering of history: from then on the world goes its own way.'}</p>}
        {!aiming && !session.plan && session.acts.length > 0 && (
          <section class="turns acts powers-done" aria-label="What you did">
            <h3>What you did{session.acts.length > 3 ? `, the last 3 of ${session.acts.length}` : ''}</h3>
            <ActList session={session} last={3} />
          </section>
        )}
      </div>
    </>
  );
}

/** The arts a place could be taught, in three lists, to choose one from. */
function Arts({ session }: { session: Session }) {
  const plan = session.plan!;
  const options = session.planOptions;
  if (!options) return <p class="minor">Looking at what they know.</p>;
  if (options.length === 0) return <p class="minor">They know everything there is to know.</p>;
  // What cannot be given here is not offered, only counted: too far ahead, of another age, or of no use there.
  const open = options.filter((option) => !option.reason);
  const out = options.filter((option) => option.reason);
  return (
    <div class="arts" role="group" aria-label="What to teach">
      {open.length === 0 && <p class="minor">Nothing they lack can be given to them now.</p>}
      {(['lost', 'never', 'known'] as const).map((status) => {
        const list = open.filter((option) => option.status === status);
        if (list.length === 0) return null;
        return (
          <div key={status} class="art-group">
            <span class="art-title">{STATUS_NAMES[status]}</span>
            <div class="art-list">
              {list.map((option) => (
                <button key={option.tech} class={`art${plan.tech === option.tech ? ' on' : ''}`} title={option.also.length ? `Also teaches: ${option.also.join(', ').replace(/-/g, ' ')}` : 'Nothing under it is missing'} onClick={() => session.adjust({ tech: option.tech })}>
                  {option.tech.replace(/-/g, ' ')}
                  {option.also.length > 0 && <span class="art-also"> +{option.also.length}</span>}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      {out.length > 0 && (
        <p class="out" title={out.map((option) => `${option.tech.replace(/-/g, ' ')}: ${option.reason}`).join('\n')}>
          {out.length} more {out.length === 1 ? 'art is' : 'arts are'} out of reach here: too far ahead of what they know, of a later age, or of no use in this place.
        </p>
      )}
    </div>
  );
}

/** Keeps the card off the spots the power is aimed at, as they are on screen now: the map can be moved while it asks. */
function useClearOfSpots(session: Session) {
  const card = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<CardSide>('right');
  useMountEffect(() => {
    let now: CardSide = 'right';
    let frame = requestAnimationFrame(function look() {
      frame = requestAnimationFrame(look);
      const camera = session.map?.camera;
      const width = card.current?.offsetWidth;
      if (!camera || !width) return;
      const seen = session.aimSpots.map((spot) => camera.locate(spot.lon, spot.lat)).filter((spot) => spot.facing > 0);
      const next = cardSide(now, seen.map((spot) => spot.x), camera.width, width, session.chronicleOpen);
      if (next !== now) setSide((now = next));
    });
    return () => cancelAnimationFrame(frame);
  });
  return { card, side };
}

function PowerCard({ session }: { session: Session }) {
  const plan = session.plan!;
  const { card, side } = useClearOfSpots(session);
  const info = POWERS.find((p) => p.kind === plan.kind)!;
  const first = !session.live.wild;
  const lines = consequences(plan);
  const reach = reachLine(plan, session.planRange);
  const about = previewLines(plan, session.planPreview);
  const refused = plan.error ?? session.planPreview?.reason ?? null;
  return (
    <div ref={card} class={`power-card panel g-${groupOf(plan.kind)} at-${side}`} role="dialog" aria-label={`${info.name}: confirm`}>
      <div class="eyebrow">{info.name}</div>
      {/* Only this scrolls on a low window: the buttons below it stay in view. */}
      <div class="power-body">
        {plan.kind === 'meteor' && (
          <div class="choice" role="group" aria-label="Size of the rock">
            <div class="segmented text">
              {METEOR_SIZES.map((size) => (
                <button key={size} class={plan.size === size ? 'on' : ''} title={SIZE_NOTES[size]} onClick={() => session.adjust({ size })}>
                  {SIZE_NAMES[size]}
                </button>
              ))}
            </div>
            <span class="minor">{SIZE_NOTES[plan.size]}</span>
          </div>
        )}
        {plan.kind === 'plague' && (
          <div class="choice" role="group" aria-label="How bad the plague is">
            <div class="segmented text">
              {PLAGUE_SEVERITIES.map((severity) => (
                <button key={severity} class={plan.severity === severity ? 'on' : ''} onClick={() => session.adjust({ severity })}>
                  {SEVERITY_NAMES[severity]}
                </button>
              ))}
            </div>
          </div>
        )}
        {plan.kind === 'sea' && (
          <div class="choice" role="group" aria-label="Metres">
            <div class="segmented text">
              {SEA_STEPS.map((metres) => (
                <button key={metres} class={plan.metres === metres ? 'on' : ''} onClick={() => session.adjust({ metres })}>
                  {metres > 0 ? `+${metres}` : `${metres}`} m
                </button>
              ))}
            </div>
            <span class="minor">Up to {SEA_TOP} m above where the sea stands now.</span>
          </div>
        )}
        {plan.kind === 'send' && (
          <div class="choice" role="group" aria-label="Who to send">
            <div class="segmented text">
              {GREATNESS_LIST.map((role) => (
                <button key={role} class={plan.role === role ? 'on' : ''} title={ROLE_NOTES[role]} onClick={() => session.adjust({ role })}>
                  {GREAT_NAMES[role].replace('A ', '')[0].toUpperCase() + GREAT_NAMES[role].replace('A ', '').slice(1)}
                </button>
              ))}
            </div>
            <span class="minor">{ROLE_NOTES[plan.role]}</span>
          </div>
        )}
        {plan.kind === 'teach' && <Arts session={session} />}
        <ul class="power-lines">
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {about.length > 0 && (
          <ul class="power-lines power-about" aria-label="What it means here">
            {about.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
        {reach && <p class="power-reach">{reach}</p>}
        {first && <p class="note">This is your first act. From now on nothing steers this world back towards the calendar of real history.</p>}
      </div>
      {refused && <p class="power-error">{refused}</p>}
      <div class="power-actions">
        <button class="quiet" onClick={() => session.cancelPower()}>
          Cancel
        </button>
        <button class="primary" disabled={!session.canDoIt} onClick={() => void session.doIt()}>
          {session.acting ? 'Doing it' : 'Do it'}
        </button>
      </div>
    </div>
  );
}
