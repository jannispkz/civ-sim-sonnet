/**
 * When each blow lands, in seconds after the user has done it. The sound of a power and the sight of
 * it up close both keep to these, so that they come together.
 */

/** A smiting: the crack of it, and how long the blaze it leaves is heard. */
export const SMITE_STRIKE = 0.35;
/** A meteor of ordinary weight falls this long before it strikes; a greater one longer (see `METEOR_WEIGHT`). */
export const METEOR_FALL = 1.7;
/** The great reports of an erupting mountain. */
export const ERUPTION_BOOMS = [0.9, 2.2, 3.9, 5.3] as const;
/** The ground begins to break, is at its worst, and lies still again. */
export const QUAKE = { breaks: 0.9, worst: 1.3, still: 5.8 } as const;
/** The water comes: it starts, and has done its climbing. */
export const WAVE = { starts: 0.5, crashes: [2.7, 4.1] as const, high: 7 } as const;
/** The bell that is tolled for the sick. */
export const TOLLS = [0.4, 2.9] as const;
