/** The user's powers: the bar above the timeline, the hint while aiming, and the card that asks before it is done. */
import { METEOR_SIZES, PLAGUE_SEVERITIES, SEA_STEPS, SEA_TOP } from '../shared/acts.ts';
import type { MeteorSize, PlagueSeverity } from '../shared/world.ts';
import { useStore } from './hooks.ts';
import { POWERS, consequences, reachLine } from './powers.ts';
import type { Session } from './session.ts';

const SIZE_NAMES: Record<MeteorSize, string> = { city: 'A city', country: 'A country', extinction: 'Extinction' };
const SIZE_NOTES: Record<MeteorSize, string> = { city: 'Wrecks one city and what lies round it', country: 'Wrecks a country and chills the world for a few years', extinction: 'Ends most of the world, for a long time' };
const SEVERITY_NAMES: Record<PlagueSeverity, string> = { mild: 'Mild', bad: 'Bad', terrible: 'Terrible' };

export function PowerBar({ session }: { session: Session }) {
  useStore(session.ui);
  if (!session.powersOpen) return null;
  const off = session.powersOff;
  const aiming = session.aim ? POWERS.find((p) => p.kind === session.aim)! : null;
  return (
    <>
      {session.plan && <PowerCard session={session} />}
      <div class="powers panel" data-tour="powers">
        <div class="powers-row">
          <span class="powers-title">Powers</span>
          {POWERS.map((power) => {
            const on = session.aim === power.kind || session.plan?.kind === power.kind;
            return (
              <button key={power.kind} class={on ? 'on' : ''} disabled={off !== null || session.acting} title={power.blurb} onClick={() => session.choose(power.kind)}>
                {power.name}
              </button>
            );
          })}
          <button class="quiet square" title="Close the powers (G)" aria-label="Close the powers" onClick={() => session.togglePowers()}>
            ×
          </button>
        </div>
        {off && <p class="powers-hint">{off}</p>}
        {!off && aiming && (
          <p class="powers-hint aim-hint">
            Click where it falls. Esc to cancel.
            {session.aimNote && <span class="powers-note"> {session.aimNote}</span>}
          </p>
        )}
        {!off && !aiming && !session.plan && <p class="powers-hint">{session.live.wild ? 'Choose a power.' : 'Choose a power. The first one ends the steering of history: from then on the world goes its own way.'}</p>}
      </div>
    </>
  );
}

function PowerCard({ session }: { session: Session }) {
  const plan = session.plan!;
  const info = POWERS.find((p) => p.kind === plan.kind)!;
  const first = !session.live.wild;
  const lines = consequences(plan);
  const reach = reachLine(plan, session.planRange);
  return (
    <div class="power-card panel" role="dialog" aria-label={`${info.name}: confirm`}>
      <div class="eyebrow">{info.name}</div>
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
      <ul class="power-lines">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {reach && <p class="power-reach">{reach}</p>}
      {first && <p class="note">This is your first act. From now on nothing steers this world back towards the calendar of real history.</p>}
      {plan.error && <p class="power-error">{plan.error}</p>}
      <div class="power-actions">
        <button class="quiet" onClick={() => session.cancelPower()}>
          Cancel
        </button>
        <button class="primary" disabled={session.acting} onClick={() => void session.doIt()}>
          {session.acting ? 'Doing it' : 'Do it'}
        </button>
      </div>
    </div>
  );
}
