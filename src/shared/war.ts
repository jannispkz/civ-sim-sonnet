/**
 * The history's wars as someone watching them sees them. The engine writes down every province an
 * army takes (`WorldSnapshot.battles`); the map, the town up close, the sound and the lives all read
 * that record through here, so that they agree. The engine asks here too who is called to a battle
 * and who falls in it, so that those it names fare as their neighbours do.
 */
import { CELL_DEGREES, cellIndex, cellLat, cellLon, cellX, cellY, distanceKm } from './grid.ts';
import { roll } from './rng.ts';
import type { Battle, Service, Technique, WorldSnapshot } from './world.ts';

/** Years of battles the engine keeps: longer than anyone now alive can remember. */
export const BATTLE_MEMORY = 150;
/** A province is taken in one step of history; the fighting for it is shown for as long as the map hatches it. */
export const FRESH_YEARS = 3;
/** A town this near to where a battle was fought is in the middle of it. */
export const ASSAULT_KM = 45;
/** The furthest an enemy's land is looked for from a town. */
export const FRONT_KM = 180;

/** The battles still being fought at a year, oldest first. */
export const battlesNow = (battles: readonly Battle[] | undefined, year: number): Battle[] =>
  (battles ?? []).filter((b) => b.year <= year && b.year > year - FRESH_YEARS);

/** The fight in the open, on land or at sea, that is still going on in this cell: the newest, or null. */
export function meetingAt(battles: readonly Battle[] | undefined, cell: number, year: number): Battle | null {
  const now = battlesNow(battles, year);
  for (let i = now.length - 1; i >= 0; i--) if (now[i].met === cell) return now[i];
  return null;
}

/** The share of an army that does not come home: of the side that was beaten, and of the side that was not. */
export const FELL = 0.35;
export const FELL_WON = 0.2;

/** The soldiers of a battle who fell: of those who attacked, and of those who stood against them. */
export const fallenOf = (b: Pick<Battle, 'men' | 'foes' | 'repelled'>): [attackers: number, defenders: number] => [
  Math.round((b.men ?? 0) * (b.repelled ? FELL : FELL_WON)),
  Math.round((b.foes ?? 0) * (b.repelled ? FELL_WON : FELL)),
];

/** How near a battle, or the place its army set out from, men are called up. */
export const CALL_KM = 90;
/** The ages that are called, and the share of them who go to any one battle. */
export const CALL_AGES = [17, 40] as const;
export const CALLED = 0.2;

/** The call to the army of one attack. */
export const serviceFor = (b: Battle, until: number, attacking: boolean): Service => ({
  from: b.year,
  until,
  cell: b.cell,
  march: b.from,
  ...(b.met === undefined ? null : { met: b.met }),
  ...(attacking ? { attacking } : null),
  ...(b.repelled ? { repelled: true as const } : null),
});

/** The call to one battle, if it comes to a man living at a cell. `key` is the number his luck goes by. */
export function calledTo(key: number, born: number, cell: number, b: Battle): Service | undefined {
  const age = b.year - born;
  if (age < CALL_AGES[0] || age >= CALL_AGES[1]) return;
  const km = cell === b.cell ? 0 : distanceKm(cell, b.cell);
  if (km > CALL_KM && distanceKm(cell, b.from) > CALL_KM) return;
  const stamp = Math.round(b.year * 16);
  if (roll(key, stamp, b.cell, 82) >= CALLED) return;
  // Whoever lived nearer to where the army set out than to what it came for marched with it.
  return serviceFor(b, b.year + 1 + 2 * roll(key, stamp, b.cell, 83), km > 0 && distanceKm(cell, b.from) < km);
}

/** When a man called to a battle falls in it, if he does. */
export function fallsAt(key: number, b: Battle, served: Service): number | undefined {
  const stamp = Math.round(b.year * 16);
  if (roll(key, stamp, b.cell, 84) >= (!!served.attacking === !!b.repelled ? FELL : FELL_WON)) return;
  // Within weeks: it is in this battle that he falls, as whoever watches it sees.
  return b.year + 0.02 + roll(key, stamp, b.cell, 85) * 0.1;
}

/** The skills that decide what an army looks like. */
export const ARMS_TECHNIQUES = ['iron', 'gunpowder', 'factories', 'automobile', 'robotics'] as const satisfies readonly Technique[];

/** What the fighting is done with, by what a people knows. */
export type Arms = 'bronze' | 'iron' | 'powder' | 'rifle' | 'motor' | 'drone';
export function armsOf(known: readonly Technique[]): Arms {
  const has = (t: Technique) => known.includes(t);
  return has('robotics') ? 'drone' : has('automobile') ? 'motor' : has('factories') ? 'rifle' : has('gunpowder') ? 'powder' : has('iron') ? 'iron' : 'bronze';
}

/** The compass bearing from one cell to another, in radians: 0 north, growing eastward. */
export function bearing(from: number, to: number): number {
  const east = ((((cellLon(to) - cellLon(from)) % 360) + 540) % 360) - 180;
  return Math.atan2(east * Math.cos((cellLat(from) * Math.PI) / 180), cellLat(to) - cellLat(from));
}

/** A town's war as someone standing in it would find it. */
export interface TownWar {
  /** The newest fight for this town or its doorstep that is still going on, or null. */
  assault: Battle | null;
  /** The states the town's own state is at war with. */
  enemies: number[];
  /** The nearest land of one of them, if it is within `FRONT_KM`. */
  front: { cell: number; polity: number; km: number; bearing: number } | null;
}

export function townWar(world: Pick<WorldSnapshot, 'battles' | 'polities' | 'cells'>, cell: number, year: number): TownWar {
  let assault: Battle | null = null;
  let near = ASSAULT_KM;
  // Newest first, so that of two fights as near, the later one is told.
  const now = battlesNow(world.battles, year);
  for (let i = now.length - 1; i >= 0; i--) {
    const km = now[i].cell === cell ? 0 : distanceKm(cell, now[i].cell);
    if (km < near || (assault === null && km <= near)) {
      near = km;
      assault = now[i];
    }
  }
  const own = world.cells.polity[cell];
  const enemies = world.polities.find((p) => p.id === own)?.atWarWith.slice() ?? [];
  let front: TownWar['front'] = null;
  if (enemies.length) {
    const rows = Math.ceil(FRONT_KM / (CELL_DEGREES * 111));
    const columns = Math.ceil(rows / Math.max(0.2, Math.cos((cellLat(cell) * Math.PI) / 180)));
    for (let dy = -rows; dy <= rows; dy++) {
      for (let dx = -columns; dx <= columns; dx++) {
        const other = cellIndex(cellX(cell) + dx, cellY(cell) + dy);
        if (other < 0 || !enemies.includes(world.cells.polity[other])) continue;
        const km = distanceKm(cell, other);
        if (km <= (front?.km ?? FRONT_KM)) front = { cell: other, polity: world.cells.polity[other], km, bearing: bearing(cell, other) };
      }
    }
  }
  return { assault, enemies, front };
}
