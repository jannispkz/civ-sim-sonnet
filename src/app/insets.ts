/**
 * How much of the map the panels cover at each edge, so that flights end in the open. It is worked
 * out from what is about to be shown, before any of it is, because a flight sets out at once. On a
 * phone the panels lie over the top and the foot of the map (see the rules for it in styles.css).
 */
import type { Inset } from '../atlas/camera.ts';

export interface Covering {
  width: number;
  height: number;
  /** Sitting back: only the story is told, over the foot of the map. */
  sitting: boolean;
  chronicle: boolean;
  /** A place, a card, a story or a person beside the map. */
  beside: boolean;
  /** Down among the houses, or on the way: their bar is at the foot. */
  street: boolean;
  /** Whoever is followed through history is told of over the top of the map. */
  followed?: boolean;
}

/** Below this width there are no panels beside the map, and below the other all of them lie across it. */
const NARROW = 1100;
export const PHONE = 600;
/** On a phone: the foot of the tools, with and without the row of layers, and the tops of what stands at the foot. */
const TOOLS = 262, TOOLS_ALONE = 190, TIMELINE = 160, STREET = 216, BAR = 152;
/** What the strip of the followed takes under the tools; an open panel takes its place. */
const STRIP = 112;
/** The shares of the height a panel takes there, over the map and over the street. */
const PANEL = 0.52, PANEL_STREET = 0.38;
/** A place needs at least this much of the map to be seen in. */
const LEAST = 60;

export function insets({ width, height, sitting, chronicle, beside, street, followed = false }: Covering): Inset {
  if (sitting) return { top: followed ? (width < NARROW ? 214 : 110) : 56, bottom: width < NARROW ? 190 : 176, left: 0, right: 0 };
  if (width >= PHONE) return { top: 56, bottom: 92, left: chronicle && width >= NARROW ? 350 : 0, right: beside && width >= NARROW ? 372 : 0 };
  const panel = beside || chronicle;
  const bottom = Math.round(street ? (panel ? BAR + height * PANEL_STREET : STREET) : panel ? 8 + height * PANEL : TIMELINE);
  // On a very low window the tools give way: what matters is that it is not behind the panel.
  const tools = panel ? (street ? TOOLS_ALONE : TOOLS) : TOOLS + (followed ? STRIP : 0);
  return { top: Math.max(0, Math.min(tools, height - bottom - LEAST)), bottom, left: 0, right: 0 };
}
