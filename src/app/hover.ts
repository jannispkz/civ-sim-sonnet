/** What the pointer rests on, in words, on the maps of states, faiths and cultures. */
import { UNALIGNED, blocs } from '../atlas/camps.ts';
import { mapColours } from '../atlas/colours.ts';
import { css, type Layer } from '../atlas/layers.ts';
import type { CityInfo } from '../shared/world.ts';
import { capital } from './format.ts';
import { FAITH_KINDS } from './Panels.tsx';
import type { Session } from './session.ts';

export interface Told {
  /** The state, faith or culture there, or that there is none. */
  title: string;
  /** Its colour on the map, if it has one. */
  color?: string;
  /** What more there is to say, a line each. */
  lines: string[];
}

export function whatIsThere(session: Session, layer: Layer, cell: number, town: CityInfo | null): Told | null {
  if (layer !== 'political' && layer !== 'faith' && layer !== 'culture') return null;
  const cells = session.shown.cells;
  const lines: string[] = [];
  if (town) lines.push(town.ruined ? `The ruins of ${town.name}` : `${town.capital ? 'Capital: ' : ''}${town.name}`);
  const nobody = cells.population[cell] < 1;
  if (layer === 'political') {
    const state = session.polity(cells.polity[cell]);
    if (!state) return { title: 'No state', lines };
    const overlord = session.polity(state.overlord);
    const kind = overlord ? `${capital(state.government)} under ${overlord.name}` : capital(state.government);
    if (!session.camps) return { title: state.name, color: css(mapColours.rgb('political', state)), lines: [kind, ...lines] };
    const camp = blocs(session.shown).find((bloc) => bloc.members.some((member) => member.id === state.id));
    const side = !camp ? 'In no camp' : camp.lead.id === state.id ? `Leads a camp of ${camp.members.length}` : `In the camp of ${camp.lead.name}`;
    return { title: state.name, color: css(camp?.color ?? UNALIGNED), lines: [side, kind, ...lines] };
  }
  if (layer === 'faith') {
    const faith = session.faith(cells.faith[cell]);
    if (!faith) return { title: nobody ? 'Nobody lives here' : 'No faith', lines };
    return { title: faith.name, color: css(mapColours.rgb('faith', faith)), lines: [FAITH_KINDS[faith.kind], ...lines] };
  }
  const culture = session.culture(cells.culture[cell]);
  if (!culture) return { title: 'Nobody lives here', lines };
  return { title: culture.name, color: css(mapColours.rgb('culture', culture)), lines };
}
