/**
 * Who stands with whom, as the state card, the wars sheet and the map tell it. It reads what the
 * history keeps and changes nothing.
 */
import { Cause, type PolityInfo, type Tie, type WorldSnapshot } from '../shared/world.ts';

type Diplomatic = Pick<WorldSnapshot, 'polities' | 'ties'>;

const REASONS: [number, string][] = [
  [Cause.ColdWar, 'a cold war'],
  [Cause.Beaten, 'beaten in war'],
  [Cause.Betrayal, 'broken faith'],
  [Cause.Strait, 'a strait shut or taxed'],
  [Cause.SharedEnemy, 'a common enemy'],
  [Cause.Comrades, 'have fought side by side'],
  [Cause.Marriage, 'ruling houses joined by marriage'],
  [Cause.SharedThreat, 'fear of the same neighbour'],
  [Cause.Bomb, 'both hold the bomb'],
  [Cause.Contest, 'each wants to be first'],
  [Cause.OtherGovernment, 'opposed ways of government'],
  [Cause.Government, 'alike in government'],
  [Cause.OldWar, 'a war not long past'],
  [Cause.OtherFaith, 'faiths at odds'],
  [Cause.Faith, 'one faith'],
  [Cause.Language, 'kindred tongues'],
  [Cause.Might, 'one far the stronger'],
  [Cause.Neighbours, 'a shared border'],
];

const FRIENDLY = Cause.SharedEnemy | Cause.Comrades | Cause.Marriage | Cause.SharedThreat | Cause.Government | Cause.Faith | Cause.Language | Cause.Neighbours;
const HOSTILE = Cause.ColdWar | Cause.Betrayal | Cause.Bomb | Cause.Contest | Cause.OtherGovernment | Cause.OldWar | Cause.OtherFaith | Cause.Neighbours | Cause.Strait;
const TRIBUTE = Cause.Beaten | Cause.Might | Cause.Neighbours;

/** Why a tie is what it is, the weightiest first, at most three. */
export function reasons(tie: Tie): string {
  // An alliance is not explained by what divides the two, nor a rivalry by what they share.
  const telling = tie.why & (tie.kind === 'alliance' ? FRIENDLY : tie.kind === 'rivalry' ? HOSTILE : TRIBUTE);
  return REASONS.filter(([bit]) => telling & bit)
    .slice(0, 3)
    .map(([, words]) => words)
    .join(', ');
}

export interface Bond {
  other: PolityInfo;
  tie: Tie;
}

export interface Relations {
  allies: Bond[];
  rivals: Bond[];
  /** Whom it pays tribute to, and who pays it. */
  pays: Bond[];
  paidBy: Bond[];
}

export function relationsOf(world: Diplomatic, id: number): Relations {
  const states = new Map(world.polities.map((p) => [p.id, p]));
  const out: Relations = { allies: [], rivals: [], pays: [], paidBy: [] };
  for (const tie of world.ties ?? []) {
    if (tie.a !== id && tie.b !== id) continue;
    const other = states.get(tie.a === id ? tie.b : tie.a);
    if (!other) continue;
    const list = tie.kind === 'alliance' ? out.allies : tie.kind === 'rivalry' ? out.rivals : tie.a === id ? out.paidBy : out.pays;
    list.push({ other, tie });
  }
  for (const list of Object.values(out) as Bond[][]) list.sort((a, b) => b.other.population - a.other.population);
  return out;
}

export interface ColdWar {
  sides: [PolityInfo, PolityInfo];
  tie: Tie;
}

/** The cold wars of the day, the oldest first. */
export function coldWars(world: Diplomatic): ColdWar[] {
  const states = new Map(world.polities.map((p) => [p.id, p]));
  return (world.ties ?? [])
    .filter((tie) => tie.why & Cause.ColdWar && states.has(tie.a) && states.has(tie.b))
    .sort((a, b) => a.since - b.since)
    .map((tie) => ({ sides: [states.get(tie.a)!, states.get(tie.b)!], tie }));
}
