/** The sheet that tells the wars: those being fought, and those over within about a lifetime. */
import { useRef, useState } from 'preact/hooks';
import { mapColours } from '../atlas/colours.ts';
import { css } from '../atlas/layers.ts';
import { Flag } from '../shared/earth.ts';
import { formatYear } from '../shared/time.ts';
import { BATTLE_MEMORY } from '../shared/war.ts';
import { ColdFront } from './Diplomacy.tsx';
import { steadiness } from './affairs.ts';
import { count, percent } from './format.ts';
import { useMountEffect, useStore } from './hooks.ts';
import type { Session } from './session.ts';
import { Sheet } from './Sheets.tsx';
import { beginning, campsOf, deadOf, ending, fightDetail, fightsOf, greatTitle, groupWars, placeAt, span, verdict, warsOf, type War, type WarGroup, type WarSide } from './wars.ts';

/** How many battles of a war, and how many wars that are over, are listed before asking for more. */
const FIGHTS = 8;
const OVER = 25;

const swatch = (side: WarSide) => <i class="war-swatch" style={{ background: css(mapColours.rgb('political', side)) }} />;

/** A side by name, which opens its card: of a state that has left the map, the account of its fall. */
function Side({ session, side }: { session: Session; side: WarSide }) {
  return (
    <>
      {swatch(side)}
      <button class={session.polity(side.id) ? 'link' : 'link war-gone'} onClick={() => session.showSide(side.id)} title={session.polity(side.id) ? 'Show its card' : 'No longer on the map: show what became of it'}>
        {side.name}
      </button>
    </>
  );
}

function Battles({ session, war }: { session: Session; war: War }) {
  const [all, setAll] = useState(false);
  const fights = fightsOf(session.shown.battles, war);
  const cityAt = (cell: number) => session.cityAt(cell);
  return (
    <>
      <ol class="war-battles">
        {(all ? fights : fights.slice(0, FIGHTS)).map(({ battle, attacker }, i) => {
          const atSea = battle.met !== undefined && !(session.shell.earth.flags[battle.met] & Flag.Land);
          const detail = fightDetail(battle, atSea);
          return (
            <li key={`${battle.year}:${battle.cell}:${i}`}>
              <button class="war-fight" onClick={() => session.goToFight(battle.cell)} title="Go to the town">
                <span class="event-year">{formatYear(battle.year)}</span>
                <span>
                  {war.sides[attacker].name} attacked {placeAt(battle.cell, cityAt, session.shown.cities)}
                </span>
                <strong class={battle.repelled ? 'beaten' : ''}>{battle.repelled ? 'Beaten off' : 'Taken'}</strong>
                {detail && <span class="minor">{detail}</span>}
              </button>
              {battle.met !== undefined && (
                <button class="quiet small" onClick={() => session.goToFight(battle.met!, true)} title={atSea ? 'Go to where the fleets met' : 'Go to where the armies met'}>
                  {atSea ? 'Sea fight' : 'Field fight'}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {!all && fights.length > FIGHTS && (
        <button class="quiet small" onClick={() => setAll(true)}>
          All {fights.length} battles
        </button>
      )}
    </>
  );
}

/** Of a war being fought: how near each side is to giving up, and how steady it is at home. */
function Holding({ session, war }: { session: Session; war: War }) {
  if (war.sides.every((side) => side.wear === undefined)) return null;
  return (
    <div class="war-holding">
      <p class="minor">How they are holding up. A side that is wholly worn out gives up.</p>
      {war.sides.map((side) => {
        const stability = session.polity(side.id)?.affairs?.stability;
        return (
          <div key={side.id} class="war-wear">
            <span>
              {swatch(side)}
              {side.name}
            </span>
            <div class="meter low" role="meter" aria-label={`How worn out ${side.name} is`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((side.wear ?? 0) * 100)}>
              <i style={{ width: `${(side.wear ?? 0) * 100}%` }} />
            </div>
            <span class="minor">
              {percent(side.wear ?? 0)} worn out{stability !== undefined && `, ${steadiness(stability).toLowerCase()} at home`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** One war in full: how long, why, the numbers of both sides, who is ahead and its battles. */
function Account({ session, war, open }: { session: Session; war: War; open: boolean }) {
  const [battles, setBattles] = useState(open);
  const told = verdict(war);
  const began = beginning(war);
  const ended = ending(war);
  const fights = fightsOf(session.shown.battles, war).length;
  return (
    <div class="war-account">
      {/* The line of a war that is over has said when it was. */}
      <p class="war-when">
        {war.ended === undefined && `${span(war.began, undefined, session.shown.year)}. `}
        {war.cell >= 0 && `It began over ${placeAt(war.cell, (cell) => session.cityAt(cell), session.shown.cities)}.`}
        {began && ` ${began.text}`}
      </p>
      {began && began.favoured.length > 0 && (
        <ul class="war-why" aria-label="What favoured the quarrel">
          {began.favoured.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <table class="war-table">
        <thead>
          <tr>
            <th scope="col">Side</th>
            {war.recorded && (
              <>
                <th scope="col">Provinces taken</th>
                <th scope="col">Attacks beaten off</th>
                <th scope="col">Soldiers lost</th>
                <th scope="col">Civilians killed</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {war.sides.map((side, i) => (
            <tr key={side.id} class={told.side === i ? 'ahead' : ''}>
              <th scope="row">
                <Side session={session} side={side} />
              </th>
              {war.recorded && (
                <>
                  <td>{side.taken}</td>
                  <td>{side.held}</td>
                  <td>{count(side.soldiers)}</td>
                  <td>{count(side.dead)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p class="war-verdict">{told.text}</p>
      {ended && <p class="war-end">{ended}</p>}
      <Holding session={session} war={war} />
      {fights > 0 && (
        <button class="quiet small" aria-expanded={battles} onClick={() => setBattles(!battles)}>
          {battles ? 'Hide the battles' : `Battles (${fights})`}
        </button>
      )}
      {battles && fights > 0 && <Battles session={session} war={war} />}
    </div>
  );
}

/** A war that is over takes one line until it is asked about. */
function Past({ session, war, focus }: { session: Session; war: War; focus: boolean }) {
  const [open, setOpen] = useState(focus);
  return (
    <>
      <button class="war-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          {swatch(war.sides[0])}
          {war.sides[0].name} against {swatch(war.sides[1])}
          {war.sides[1].name}
        </span>
        <span class="minor">
          {span(war.began, war.ended, session.shown.year)}. {verdict(war).short}.
        </span>
      </button>
      {open && <Account session={session} war={war} open={focus} />}
    </>
  );
}

function Entry({ session, war }: { session: Session; war: War }) {
  const focus = session.warFocus === war.id;
  const row = useRef<HTMLLIElement>(null);
  // The war asked for is brought into sight.
  useMountEffect(() => {
    if (focus) row.current?.scrollIntoView?.({ block: 'nearest' });
  });
  return (
    <li ref={row} class="war">
      {war.ended === undefined ? <Account session={session} war={war} open={focus} /> : <Past session={session} war={war} focus={focus} />}
    </li>
  );
}

function Group({ session, group }: { session: Session; group: WarGroup }) {
  const entry = (war: War) => <Entry key={war.id} session={session} war={war} />;
  if (group.great === undefined) return <ul class="war-list">{group.wars.map(entry)}</ul>;
  const [ours, theirs] = campsOf(group.wars);
  return (
    <section class="war-great" aria-label={greatTitle(group.great)}>
      <h4>{greatTitle(group.great)}</h4>
      <p class="minor">
        {span(group.began, group.ended, session.shown.year)}. {group.wars.length} {group.wars.length === 1 ? 'war' : 'wars'}, {count(deadOf(group.wars))} dead.
      </p>
      <p class="war-camps">
        <b>{ours.join(', ')}</b> against <b>{theirs.join(', ')}</b>.
      </p>
      <ul class="war-list">{group.wars.map(entry)}</ul>
    </section>
  );
}

export function WarsSheet({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  const { fought, over } = groupWars(warsOf(session.shown));
  // Enough of the old wars to show the one asked for.
  const asked = over.findIndex((group) => group.wars.some((war) => war.id === session.warFocus));
  const [shown, setShown] = useState(Math.max(OVER, asked + 1));
  const past = session.replay !== null;
  const year = formatYear(session.shown.year);
  const sub = past ? `As things stood in ${year}. Of the past only the wars then being fought are kept, with the battles of their last few years.` : `${year}. The wars being fought, and those over within the last ${BATTLE_MEMORY} years.`;
  return (
    <Sheet title="Wars" sub={sub} onClose={() => session.openSheet(null)} kind="wars">
      {fought.length === 0 && over.length === 0 ? (
        <>
          <p class="note">{past ? 'No war was being fought then.' : 'No war is being fought, and none is remembered. The Powers can start one.'}</p>
          <ColdFront session={session} />
        </>
      ) : (
        <>
          <h3>Being fought</h3>
          {fought.length === 0 && <p class="note">{past ? 'No war was being fought then.' : 'No war is being fought.'}</p>}
          {fought.map((group) => (
            <Group key={group.key} session={session} group={group} />
          ))}
          <ColdFront session={session} />
          {over.length > 0 && <h3>Over</h3>}
          {over.slice(0, shown).map((group) => (
            <Group key={group.key} session={session} group={group} />
          ))}
          {over.length > shown && (
            <button class="quiet small war-more" onClick={() => setShown(shown + OVER)}>
              Show more ({over.length - shown} left)
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}
