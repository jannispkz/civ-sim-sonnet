/** Who stands with whom: on a state's card, and beside the wars. */
import { blocs } from '../atlas/camps.ts';
import { mapColours } from '../atlas/colours.ts';
import { css } from '../atlas/layers.ts';
import { formatYear } from '../shared/time.ts';
import type { PolityInfo } from '../shared/world.ts';
import { coldWars, reasons, relationsOf, type Bond } from './diplomacy.ts';
import type { Session } from './session.ts';

const Name = ({ session, state }: { session: Session; state: PolityInfo }) => (
  <button class="link" onClick={() => session.openCard('state', state.id)} title="Show its card">
    {state.name}
  </button>
);

/** So many of each kind are named on a card. */
const SHOWN = 5;

function Bonds({ session, title, bonds }: { session: Session; title: string; bonds: Bond[] }) {
  if (!bonds.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <ul class="bonds">
        {bonds.slice(0, SHOWN).map(({ other, tie }) => (
          <li key={other.id}>
            <Name session={session} state={other} />
            <span class="minor">
              {reasons(tie)}
              {reasons(tie) && ', '}since {formatYear(tie.since)}
            </span>
          </li>
        ))}
      </ul>
      {bonds.length > SHOWN && <p class="minor">And {bonds.length - SHOWN} more.</p>}
    </>
  );
}

/** The part of a state's card about its friends and rivals. */
export function Standing({ session, id }: { session: Session; id: number }) {
  const world = session.shown;
  const { allies, rivals, pays, paidBy } = relationsOf(world, id);
  const bloc = blocs(world).find((b) => b.members.some((p) => p.id === id));
  const league = world.leagues?.find((l) => l.members.includes(id));
  if (!allies.length && !rivals.length && !pays.length && !paidBy.length && !bloc && !league) return null;
  return (
    <section class="standing" aria-label="Friends and rivals">
      <h3>Friends and rivals</h3>
      <Bonds session={session} title="Allies" bonds={allies} />
      <Bonds session={session} title="Rivals" bonds={rivals} />
      <Bonds session={session} title="Pays tribute to" bonds={pays} />
      <Bonds session={session} title="Paid tribute by" bonds={paidBy} />
      {bloc && (
        <p class="minor">
          {bloc.lead.id === id ? `Leads a camp of ${bloc.members.length} states.` : `In the camp of ${bloc.lead.name}, ${bloc.members.length} states.`}{' '}
          <button class="link" onClick={() => session.showBlocs()}>
            See the camps on the map
          </button>
        </p>
      )}
      {league && (
        <p class="minor">
          Member of the {league.name}, founded {formatYear(league.founded)}.
        </p>
      )}
    </section>
  );
}

/** The cold wars, and the body of nations if there is one, after the wars that are fought. */
export function ColdFront({ session }: { session: Session }) {
  const world = session.shown;
  const cold = coldWars(world);
  const league = world.leagues?.[0];
  const swatch = (state: PolityInfo) => <i class="war-swatch" style={{ background: css(mapColours.rgb('political', state)) }} />;
  const friends = (state: PolityInfo, against: PolityInfo) =>
    relationsOf(world, state.id)
      .allies.map((bond) => bond.other.name)
      .filter((name) => name !== against.name)
      .slice(0, 4)
      .join(', ');
  if (!cold.length && !league) return null;
  return (
    <>
      {cold.length > 0 && <h3>Cold wars</h3>}
      {cold.length > 0 && (
        <ul class="war-list">
          {cold.map(({ sides: [a, b], tie }) => (
            <li key={`${a.id}:${b.id}`} class="war cold-war">
              <p>
                {swatch(a)}
                <Name session={session} state={a} /> against {swatch(b)}
                <Name session={session} state={b} />
              </p>
              <p class="minor">
                Since {formatYear(tie.since)}: {reasons(tie).replace(/^a cold war(, )?/, '')}.
              </p>
              {[a, b].map((side, i) => {
                const with_ = friends(side, i === 0 ? b : a);
                return with_ ? (
                  <p class="minor" key={side.id}>
                    With {side.name}: {with_}.
                  </p>
                ) : null;
              })}
            </li>
          ))}
        </ul>
      )}
      {league && (
        <p class="note league">
          The {league.name}, founded {formatYear(league.founded)}, has {league.members.length} members.
        </p>
      )}
    </>
  );
}
