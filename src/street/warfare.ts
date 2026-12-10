/**
 * What war a town is in, as someone standing in it would find it. It reads history's record of
 * battles and wars through `shared/war.ts` and nothing else, so the street, the map and the lives
 * agree, and looking changes nothing.
 */
import { distanceKm } from '../shared/grid.ts';
import { mix } from '../shared/rng.ts';
import { ASSAULT_KM, type Arms, armsOf, bearing, FRESH_YEARS, townWar } from '../shared/war.ts';
import type { Battle, Technique, WorldSnapshot } from '../shared/world.ts';

/** Years the new masters of a taken town are still to be seen holding it. */
export const HELD_YEARS = 10;
/** Years after the battle at which a town that has changed hands is shown broken into. */
export const BREACH_AFTER = 1.5;

/**
 * `storm`: the army is at the walls. `breached`: it is in the streets. `held`: the fighting is over
 * and the new masters keep the town. `muster`: the country is at war and the town is not yet in it.
 */
export type WarMode = 'storm' | 'breached' | 'held' | 'muster';

export interface Side {
  id: number;
  name: string;
  /** Degrees, as the state is coloured on the map. */
  hue: number;
}

export interface WarAt {
  mode: WarMode;
  arms: Arms;
  /** Where the army comes from, or where the front lies: 0 north, growing eastward. Null if neither. */
  bearing: number | null;
  /** The army attacking or now holding the town. In a muster, the enemy. */
  foe: Side;
  /** The town's defenders. In a muster or a held town, the town's own state or its new one. */
  own: Side;
  /** How many states the town's own is at war with. */
  enemies: number;
  /** How far off the nearest enemy land is, if it is near. */
  frontKm: number | null;
  /** The same for as long as it is the same war here, for scattering things the same way. */
  key: number;
}

type World = Pick<WorldSnapshot, 'battles' | 'polities' | 'cells'>;

/** A state by its id, whether or not it still stands. */
function side(world: World, id: number): Side {
  const found = world.polities.find((p) => p.id === id);
  return found ? { id, name: found.name, hue: found.hue } : { id, name: '', hue: (id * 137) % 360 };
}

/** The fight for this town that is still going on. The army's own rear is not under attack. */
function assaultOn(cell: number, owner: number, battle: Battle | null): Battle | null {
  if (!battle || battle.from === cell) return null;
  if (battle.cell === cell || owner !== battle.winner) return battle;
  return distanceKm(cell, battle.cell) < distanceKm(cell, battle.from) ? battle : null;
}

export function warAt(world: World, cell: number, year: number, techniques: readonly Technique[]): WarAt | null {
  const { assault, enemies, front } = townWar(world, cell, year);
  const owner = world.cells.polity[cell];
  const arms = armsOf(techniques);
  const fought = assaultOn(cell, owner, assault);
  if (fought) {
    const taken = owner === fought.winner && year - fought.year > BREACH_AFTER;
    return {
      mode: taken ? 'breached' : 'storm',
      arms,
      bearing: bearing(cell, fought.from),
      foe: side(world, fought.winner),
      // Whoever holds the town defends it, though the fight was begun over a neighbour's land.
      own: side(world, owner && owner !== fought.winner ? owner : fought.loser),
      enemies: enemies.length,
      frontKm: front?.km ?? null,
      key: mix(fought.cell, Math.round(fought.year * 4), fought.winner),
    };
  }
  const battles = world.battles ?? [];
  for (let i = battles.length - 1; i >= 0; i--) {
    const b = battles[i];
    const age = year - b.year;
    if (b.cell !== cell || age < 0) continue;
    // Only the last fight for the place says who holds it now.
    if (age < FRESH_YEARS || age >= HELD_YEARS || owner !== b.winner || b.winner === b.loser) break;
    return {
      mode: 'held',
      arms,
      bearing: b.from === cell ? null : bearing(cell, b.from),
      foe: side(world, b.winner),
      own: side(world, b.winner),
      enemies: enemies.length,
      frontKm: front?.km ?? null,
      key: mix(b.cell, Math.round(b.year * 4), b.winner),
    };
  }
  if (!owner || (!enemies.length && !assault)) return null;
  // The army that has just marched out from here, or past here, is the war this town sees.
  const marched = assault && assault.winner === owner && distanceKm(cell, assault.cell) <= ASSAULT_KM * 2 && assault.cell !== cell ? assault : null;
  const enemy = marched?.loser ?? front?.polity ?? enemies[0];
  return {
    mode: 'muster',
    arms,
    bearing: marched ? bearing(cell, marched.cell) : (front?.bearing ?? null),
    foe: side(world, enemy),
    own: side(world, owner),
    enemies: enemies.length,
    frontKm: marched ? distanceKm(cell, marched.cell) : (front?.km ?? null),
    key: mix(cell, enemy, owner),
  };
}

/** The line under a town's name that says what war it is in. */
export function warLine(war: WarAt): string {
  const foe = war.foe.name || 'an enemy';
  if (war.mode === 'storm') return `Under attack by ${foe}`;
  if (war.mode === 'breached') return `Stormed by ${foe}`;
  if (war.mode === 'held') return `Taken by ${foe}`;
  const others = war.enemies - 1;
  const against = others > 0 ? `${foe} and ${others} other${others > 1 ? 's' : ''}` : foe;
  return war.frontKm === null ? `At war with ${against}` : `At war with ${against}, the front close by`;
}
