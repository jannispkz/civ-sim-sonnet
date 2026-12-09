/**
 * How far each of the user's powers reaches and what it leaves behind. The engine does exactly
 * this (src/history/gods.ts) and the page says it before the user agrees to it, so the numbers
 * live in one place.
 */
import type { Act, ActKind, MeteorSize, PlagueSeverity } from './world.ts';

export interface Blow {
  /** Kilometres within which nearly everyone dies, and at which the dying has faded out. */
  core: number;
  edge: number;
  /** Towns within this are left in ruins, and stay so for `ruinYears`. */
  ruin: number;
  ruinYears: number;
  /** The ground is poisoned out to here, for about so long. */
  ash: number;
  ashYears: number;
  /** Knowledge is lost out to here: 0 to 1, how badly. */
  forget: number;
  forgetting: number;
  /** The whole world's harvest while its sky is dark, as a share of the usual, and for how long. 1 and 0 for none. */
  winter: number;
  winterYears: number;
}

export const METEOR: Record<MeteorSize, Blow & { wave: number; waveKm: number; worldDead: number; worldForgetting: number }> = {
  city: { core: 40, edge: 150, ruin: 70, ruinYears: 60, ash: 90, ashYears: 40, forget: 150, forgetting: 0.3, winter: 1, winterYears: 0, wave: 0.5, waveKm: 500, worldDead: 0, worldForgetting: 0 },
  country: { core: 220, edge: 900, ruin: 350, ruinYears: 120, ash: 450, ashYears: 80, forget: 700, forgetting: 0.7, winter: 0.72, winterYears: 5, wave: 0.75, waveKm: 2500, worldDead: 0, worldForgetting: 0 },
  extinction: { core: 2500, edge: 8000, ruin: 3500, ruinYears: 300, ash: 3000, ashYears: 150, forget: 5000, forgetting: 0.9, winter: 0.22, winterYears: 20, wave: 0.95, waveKm: 9000, worldDead: 0.5, worldForgetting: 0.5 },
};

export const SUPERVOLCANO: Blow = { core: 90, edge: 500, ruin: 220, ruinYears: 100, ash: 900, ashYears: 55, forget: 350, forgetting: 0.4, winter: 0.6, winterYears: 6 };

export const EARTHQUAKE = { core: 35, edge: 180, ruinYears: 8 };

export const DELUGE = { km: 260, years: 6 };

/** Share of its virgin victims a sent sickness kills. */
export const PLAGUE_KILLS: Record<PlagueSeverity, string> = { mild: 'about one in fifteen', bad: 'about one in four', terrible: 'more than half' };

export const METEOR_SIZES: MeteorSize[] = ['city', 'country', 'extinction'];
export const PLAGUE_SEVERITIES: PlagueSeverity[] = ['mild', 'bad', 'terrible'];
/** Metres the page offers to move the sea by. */
export const SEA_STEPS = [-10, -3, 1, 3, 10, 25];
/** The most the sea can stand above where it was. */
export const SEA_TOP = 60;

/** Kilometres from the target within which an act does its harm at once; 0 for the whole world. */
export function reachKm(act: Act): number {
  if (act.kind === 'meteor') return METEOR[act.size].edge;
  if (act.kind === 'supervolcano') return SUPERVOLCANO.edge;
  if (act.kind === 'earthquake') return EARTHQUAKE.edge;
  if (act.kind === 'deluge') return DELUGE.km;
  if (act.kind === 'smite') return 40;
  if (act.kind === 'plague') return 120;
  return 0;
}

export const ACT_NAMES: Record<ActKind, string> = {
  meteor: 'Meteor',
  supervolcano: 'Supervolcano',
  plague: 'Plague',
  earthquake: 'Earthquake',
  deluge: 'Deluge',
  sea: 'Move the sea',
  smite: 'Smite a city',
};
