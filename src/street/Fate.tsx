/**
 * Fate: the user blesses or curses the person they follow. The choice is asked about, then sent to
 * the history as an act (see `fate` in src/history/gods.ts), and the life changes from then on.
 */
import { useState } from 'preact/hooks';
import { BLESSINGS, CHILDBEARING_LAST, CURSES, FATES, isChildFate } from '../shared/acts.ts';
import { formatYear } from '../shared/time.ts';
import type { ActResult, FateKind, FateMark } from '../shared/world.ts';
import { ageAt, deadAt, type Life } from './lives.ts';

/** The blessing and the curse a life carries now: the last of each side. */
export function carried(p: Life): { bless?: FateMark; curse?: FateMark } {
  const found: { bless?: FateMark; curse?: FateMark } = {};
  for (const m of p.fates ?? []) found[FATES[m.fate].side] = m;
  return found;
}

/** Why a fate cannot be laid on a person in a year, or null. The engine says the same, and more. */
export function fateRefusal(p: Life, fate: FateKind, year: number): string | null {
  const first = p.name.split(' ')[0];
  if (deadAt(p, year)) return `${first} is dead.`;
  if (p.born > year) return `${first} is not born yet.`;
  const info = FATES[fate];
  if (carried(p)[info.side]?.fate === fate) return `${first} is already ${info.side === 'bless' ? 'blessed' : 'cursed'} with ${info.with}.`;
  if (isChildFate(fate)) {
    if (p.notable) return `History keeps no household for ${first}, so there are no children to change.`;
    if (p.member >= 2) return `${first} has no household of their own, so there are no children to change.`;
    if (fate === 'many-children' && ageAt(p, year) > CHILDBEARING_LAST) return `${first} is past the age of having children.`;
  }
  return null;
}

/** "Blessed by you with a long life." */
export const fateLine = (m: FateMark) => `${FATES[m.fate].side === 'bless' ? 'Blessed' : 'Cursed'} by you with ${FATES[m.fate].with}.`;

type Step = { at: 'closed' } | { at: 'choose' } | { at: 'confirm'; fate: FateKind; error?: string } | { at: 'doing'; fate: FateKind } | { at: 'done'; text: string };

export function Fate({ p, year, lay }: { p: Life; year: number; lay: (p: Life, fate: FateKind) => Promise<ActResult> }) {
  const [step, setStep] = useState<Step>({ at: 'closed' });
  const first = p.name.split(' ')[0];
  const held = carried(p);
  const marks = (
    <>
      {held.bless && <p class='hs-fate-mark bless'>{fateLine(held.bless).slice(0, -1)}, {formatYear(held.bless.year)}.</p>}
      {held.curse && <p class='hs-fate-mark curse'>{fateLine(held.curse).slice(0, -1)}, {formatYear(held.curse.year)}.</p>}
    </>
  );
  if (deadAt(p, year)) return held.bless || held.curse ? <div class='hs-fate'>{marks}</div> : null;
  async function confirm(fate: FateKind) {
    setStep({ at: 'doing', fate });
    let result: ActResult;
    try {
      result = await lay(p, fate);
    } catch (e) {
      result = { ok: false, reason: e instanceof Error ? e.message : 'It did not work.' };
    }
    if (result.ok) {
      const info = FATES[fate];
      setStep({ at: 'done', text: `You ${info.side === 'bless' ? 'blessed' : 'cursed'} ${first} with ${info.with} in ${formatYear(result.record.year)}. ${result.record.result}` });
    }
    else setStep({ at: 'confirm', fate, error: result.reason });
  }
  const group = (label: string, kinds: FateKind[]) => (
    <div class='hs-fate-group' role='group' aria-label={label}>
      <h4>{label}</h4>
      {kinds.map((kind) => {
        const why = fateRefusal(p, kind, year);
        return (
          <button key={kind} class={'hs-fate-choice ' + FATES[kind].side} disabled={why !== null} title={why ?? FATES[kind].gist} onClick={() => setStep({ at: 'confirm', fate: kind })}>
            {FATES[kind].name}
          </button>
        );
      })}
    </div>
  );
  return (
    <div class='hs-fate'>
      {marks}
      {step.at === 'closed' && (
        <button class='hs-fate-open' onClick={() => setStep({ at: 'choose' })} aria-expanded='false'>
          Fate
        </button>
      )}
      {step.at === 'choose' && (
        <div class='hs-fate-card' role='dialog' aria-label={`The fate of ${p.name}`}>
          <p>Bless or curse {first}. It changes the rest of their life; what they have lived stays.</p>
          <div class='hs-fate-groups'>
            {group('Bless', BLESSINGS)}
            {group('Curse', CURSES)}
          </div>
          <button class='hs-fate-cancel' onClick={() => setStep({ at: 'closed' })}>Cancel</button>
        </div>
      )}
      {(step.at === 'confirm' || step.at === 'doing') && (
        <div class='hs-fate-card' role='dialog' aria-label={`${FATES[step.fate].side === 'bless' ? 'Bless' : 'Curse'} ${p.name}: confirm`}>
          <span class='hs-caption'>{formatYear(year)}</span>
          <h4>
            {FATES[step.fate].side === 'bless' ? 'Bless' : 'Curse'} {first} with {FATES[step.fate].with}?
          </h4>
          <p>{FATES[step.fate].gist}</p>
          {held[FATES[step.fate].side] && <p>It takes the place of {FATES[held[FATES[step.fate].side]!.fate].with}.</p>}
          {p.notable && <p>{first} is remembered by history, so this changes history too.</p>}
          {step.at === 'confirm' && step.error && <p class='hs-fate-error' role='alert'>{step.error}</p>}
          <div class='hs-fate-actions'>
            <button class='hs-fate-cancel' onClick={() => setStep({ at: 'choose' })} disabled={step.at === 'doing'}>Back</button>
            <button class='hs-fate-do' onClick={() => void confirm(step.fate)} disabled={step.at === 'doing'}>
              {step.at === 'doing' ? 'Doing it' : 'Do it'}
            </button>
          </div>
        </div>
      )}
      {step.at === 'done' && (
        <div class='hs-fate-card done' role='status'>
          <p>{step.text}</p>
          <button class='hs-fate-cancel' onClick={() => setStep({ at: 'closed' })}>Close</button>
        </div>
      )}
    </div>
  );
}
