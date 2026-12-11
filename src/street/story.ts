/**
 * The shape of a battle, sickness or famine as it is watched: its chapters, when each begins in seconds of its own clock,
 * and what each is called. The clock starts when the viewer arrives and does not wait for history.
 * The picture, the sound and the caption all read it here.
 */

export type Chapter =
  | 'march'
  | 'camp'
  | 'bombard'
  | 'assault'
  | 'breach'
  | 'surrender'
  | 'repulse'
  | 'withdraw'
  | 'deploy'
  | 'volleys'
  | 'charge'
  | 'approach'
  | 'broadsides'
  | 'close'
  | 'rout'
  // A sickness or a famine (see `ordeal.ts`).
  | 'comes'
  | 'spreads'
  | 'wither'
  | 'bare'
  | 'worst'
  | 'leaving'
  | 'after';

/** The chapters in order, with the second each begins. */
export type Plot = readonly (readonly [chapter: Chapter, from: number])[];

export const TAKEN: Plot = [['march', 0], ['camp', 14], ['bombard', 22], ['assault', 42], ['breach', 60], ['surrender', 72], ['after', 82]];
export const REPELLED: Plot = [['march', 0], ['camp', 14], ['bombard', 22], ['assault', 42], ['repulse', 60], ['withdraw', 70], ['after', 86]];
export const FIELD: Plot = [['deploy', 0], ['volleys', 13], ['charge', 28], ['rout', 40], ['after', 56]];
export const SEA: Plot = [['approach', 0], ['broadsides', 14], ['close', 32], ['rout', 46], ['after', 62]];

export function chapterAt(plot: Plot, t: number): Chapter {
  let found = plot[0][0];
  for (const [chapter, from] of plot) if (t >= from) found = chapter;
  return found;
}

/** When a chapter begins, or never if the story has no such chapter. */
export const startOf = (plot: Plot, chapter: Chapter): number => plot.find(([name]) => name === chapter)?.[1] ?? Infinity;

/** Seconds until all is over and only the quiet is left. */
export const lengthOf = (plot: Plot): number => plot[plot.length - 1][1];
