/**
 * What war a town is in, as someone standing in it would find it, and what was fought in the open. It
 * reads history's record of battles and wars through `shared/war.ts` and nothing else, so the street,
 * the map and the lives agree, and looking changes nothing.
 */
import { distanceKm } from '../shared/grid.ts';
import { mix } from '../shared/rng.ts';
import { ASSAULT_KM, armsOf, bearing, FRESH_YEARS, townWar } from '../shared/war.ts';
import type { Battle, Technique, WorldSnapshot } from '../shared/world.ts';
import type { Fought, Side } from './battle.ts';
import type { SideName } from './casualties.ts';
import type { Chapter } from './story.ts';

export type { Side } from './battle.ts';

/** Years the new masters of a taken town are still to be seen holding it. */
export const HELD_YEARS = 10;

/**
 * `storm`: an army is coming against the town. `held`: the fighting is over and the new masters keep
 * the town. `muster`: the country is at war and the town is not yet in it. `guard`: an army on its way
 * here was beaten in the open, and the town keeps watch.
 */
export type WarMode = 'storm' | 'held' | 'muster' | 'guard';

export interface WarAt extends Fought {
  mode: WarMode;
  /** Where the army comes from, or where the front lies: 0 north, growing eastward. Null if neither. */
  bearing: number | null;
  /** The army attacking or now holding the town. In a muster or on guard, the enemy. */
  foe: Side;
  /** The town's defenders. In a muster or a held town, the town's own state or its new one. */
  own: Side;
  /** How many states the town's own is at war with. */
  enemies: number;
  /** How far off the nearest enemy land is, if it is near. */
  frontKm: number | null;
  /**
   * How an attack goes: the town falls, the attackers are driven off, or (for a town near the fighting
   * and not the one fought over) they draw off.
   */
  end?: 'taken' | 'repelled' | 'drawn';
  /** The year history fought it. */
  fought?: number;
  /** Soldiers who came and who stood against them, where the record says. */
  men?: number;
  foes?: number;
  /** Whether the attacker's ruler, and the defender's, were there in person. */
  leader?: boolean;
  lord?: boolean;
}

/** A battle fought on the way, in open country or between fleets. */
export interface FieldAt extends Fought {
  kind: 'field' | 'sea';
  /** The cell it was fought in. */
  met: number;
  /** Where the attackers came from: 0 north, growing eastward. */
  bearing: number;
  winner: SideName;
  fought: number;
  men?: number;
  foes?: number;
  leader?: boolean;
  lord?: boolean;
}

type World = Pick<WorldSnapshot, 'battles' | 'polities' | 'cells' | 'warLog'>;

/** A state by its id, whether or not it still stands. */
function side(world: Pick<WorldSnapshot, 'polities' | 'warLog'>, id: number): Side {
  const found = world.polities.find((p) => p.id === id);
  if (found) return { id, name: found.name, hue: found.hue };
  // One that fell in the war is still known by the name it fought under.
  const war = world.warLog?.findLast((w) => w.sides.includes(id));
  const at = war ? war.sides.indexOf(id) : -1;
  return war ? { id, name: war.names[at], hue: war.hues[at] } : { id, name: '', hue: (id * 137) % 360 };
}

const keyOf = (battle: Battle) => mix(battle.cell, Math.round(battle.year * 4), battle.winner);

/** The fight for this town that is still going on. The army's own rear is not under attack. */
function assaultOn(cell: number, owner: number, battle: Battle | null): Battle | null {
  if (!battle || battle.from === cell) return null;
  // An army driven off a neighbour never was any danger to its own side's towns.
  if (battle.repelled) return battle.cell === cell || owner === battle.loser ? battle : null;
  if (battle.cell === cell || owner !== battle.winner) return battle;
  return distanceKm(cell, battle.cell) < distanceKm(cell, battle.from) ? battle : null;
}

/** The conquest of this town whose masters still keep it, if there is one. An attack beaten off changes nothing. */
function conquest(battles: readonly Battle[], cell: number, owner: number, year: number): Battle | null {
  for (let i = battles.length - 1; i >= 0; i--) {
    const b = battles[i];
    const age = year - b.year;
    if (b.cell !== cell || age < 0 || b.repelled) continue;
    // Only the last fight that took the place says who holds it now.
    return age < FRESH_YEARS || age >= HELD_YEARS || owner !== b.winner || b.winner === b.loser ? null : b;
  }
  return null;
}

export function warAt(world: World, cell: number, year: number, techniques: readonly Technique[]): WarAt | null {
  const battles = world.battles ?? [];
  // An army beaten on the way never got to any town.
  const reached = battles.filter((b) => !(b.repelled && b.met !== undefined));
  const { assault, enemies, front } = townWar({ ...world, battles: reached }, cell, year);
  const owner = world.cells.polity[cell];
  const arms = armsOf(techniques);
  const told = { enemies: enemies.length, frontKm: front?.km ?? null };
  const held = conquest(battles, cell, owner, year);
  const fought = assaultOn(cell, owner, assault);
  if (fought && !(held && fought.cell !== cell && fought.repelled)) {
    const here = fought.cell === cell;
    return {
      ...told,
      mode: 'storm',
      arms: fought.arms ?? arms,
      bearing: bearing(cell, fought.from),
      foe: side(world, fought.winner),
      // Whoever holds the town defends it, though the fight was begun over a neighbour's land.
      own: side(world, owner && owner !== fought.winner ? owner : fought.loser),
      key: keyOf(fought),
      end: fought.repelled ? (here ? 'repelled' : 'drawn') : here || owner === fought.winner ? 'taken' : 'drawn',
      fought: fought.year,
      men: fought.men,
      foes: fought.foes,
      leader: here && fought.leader !== undefined,
      lord: here && fought.lord !== undefined,
    };
  }
  if (held) {
    return {
      ...told,
      mode: 'held',
      arms,
      bearing: held.from === cell ? null : bearing(cell, held.from),
      foe: side(world, held.winner),
      own: side(world, held.winner),
      key: keyOf(held),
    };
  }
  if (!owner) return null;
  // An army that was coming here and was beaten in the open.
  const stopped = battles.findLast((b) => b.repelled && b.met !== undefined && b.cell === cell && b.year <= year && year - b.year < FRESH_YEARS);
  if (stopped) {
    return {
      ...told,
      mode: 'guard',
      arms: stopped.arms ?? arms,
      bearing: stopped.from === cell ? null : bearing(cell, stopped.from),
      foe: side(world, stopped.winner),
      own: side(world, owner),
      key: keyOf(stopped),
      fought: stopped.year,
    };
  }
  if (!enemies.length && !assault) return null;
  // The army that has just marched out from here, or past here, is the war this town sees.
  const marched = assault && assault.winner === owner && distanceKm(cell, assault.cell) <= ASSAULT_KM * 2 && assault.cell !== cell ? assault : null;
  const enemy = marched?.loser ?? front?.polity ?? enemies[0];
  return {
    ...told,
    mode: 'muster',
    arms,
    bearing: marched ? bearing(cell, marched.cell) : (front?.bearing ?? null),
    foe: side(world, enemy),
    own: side(world, owner),
    frontKm: marched ? distanceKm(cell, marched.cell) : (front?.km ?? null),
    key: mix(cell, enemy, owner),
  };
}

/** The battle fought in the open that a record with a meeting place tells of. */
export function fieldAt(world: Pick<WorldSnapshot, 'polities'>, battle: Battle & { met: number }, sea: boolean): FieldAt {
  return {
    kind: sea ? 'sea' : 'field',
    met: battle.met,
    arms: battle.arms ?? 'iron',
    bearing: battle.from === battle.met ? 0 : bearing(battle.met, battle.from),
    foe: side(world, battle.winner),
    own: side(world, battle.loser),
    // Beaten off, the attackers lost here; otherwise they won and went on to the town.
    winner: battle.repelled ? 'own' : 'foe',
    fought: battle.year,
    key: mix(keyOf(battle), battle.met),
    men: battle.men,
    foes: battle.foes,
    leader: battle.leader !== undefined,
    lord: battle.lord !== undefined,
  };
}

const sentence = (line: string) => line[0].toUpperCase() + line.slice(1);
const BROKEN_OFF = 'The fighting is broken off';

/** How far a battle's story has got, for the line that says so. */
export interface Told {
  chapter: Chapter | null;
  walled?: boolean;
  /** Something has put a stop to it. */
  broken?: boolean;
}

/** The line under a town's name that says what war it is in. */
export function warLine(war: WarAt, told: Told = { chapter: null }): string {
  const foe = war.foe.name || 'an enemy';
  const own = war.own.name || 'the garrison';
  if (war.mode === 'held') return `Taken by ${foe}`;
  if (war.mode === 'guard') return `On guard: ${own} drove off ${foe} before they got here`;
  if (war.mode === 'muster') {
    const others = war.enemies - 1;
    const against = others > 0 ? `${foe} and ${others} other${others > 1 ? 's' : ''}` : foe;
    return war.frontKm === null ? `At war with ${against}` : `At war with ${against}, the front close by`;
  }
  if (told.broken) return BROKEN_OFF;
  const drawn = war.end === 'drawn';
  switch (told.chapter) {
    case 'march':
      return sentence(`${foe} marches on the town`);
    case 'camp':
      return sentence(`${foe} makes camp before the town`);
    case 'assault':
      return sentence(`${foe} storms ${told.walled ? 'the walls' : 'the town'}`);
    case 'breach':
      return told.walled ? `The walls give way to ${foe}` : sentence(`${foe} breaks into the town`);
    case 'surrender':
      return sentence(`${own} surrenders to ${foe}`);
    case 'repulse':
      return sentence(drawn ? `${foe} draws off` : `${own} drives off ${foe}`);
    case 'withdraw':
      return sentence(drawn ? `${foe} draws off` : `${foe} withdraws, driven off by ${own}`);
    case 'after':
      return war.end === 'repelled' ? sentence(`${own} drove off ${foe}`) : drawn ? sentence(`${foe} has drawn off`) : `Taken by ${foe}`;
    default:
      return `Under attack by ${foe}`;
  }
}

/** The line that says what is being fought in the open. */
export function fieldLine(field: FieldAt, told: Told): string {
  if (told.broken) return BROKEN_OFF;
  const foe = field.foe.name || 'an enemy';
  const own = field.own.name || 'the defender';
  const [winner, loser] = field.winner === 'own' ? [own, foe] : [foe, own];
  const sea = field.kind === 'sea';
  switch (told.chapter) {
    case 'volleys':
    case 'broadsides':
      return sea ? `The fleets of ${foe} and ${own} open fire` : sentence(`${foe} and ${own} trade volleys`);
    case 'charge':
      return `The lines of ${foe} and ${own} close`;
    case 'close':
      return `The fleets of ${foe} and ${own} close`;
    case 'rout':
      return sentence(sea ? `${winner} puts the fleet of ${loser} to flight` : `${winner} puts ${loser} to flight`);
    case 'after':
      return sentence(sea ? `${winner} beat the fleet of ${loser} here` : `${winner} beat ${loser} here`);
    default:
      return sea ? `The fleets of ${foe} and ${own} come in sight` : sentence(`${foe} and ${own} draw up their lines`);
  }
}
