/**
 * A world as plain data, for saving. The structured clone algorithm keeps maps and typed
 * arrays but drops class identities, which are restored on the way back.
 */
import { Chronicle } from './chronicle.ts';
import { Pathfinder } from './path.ts';
import { Rng } from './rng.ts';
import { Sim, type SimOptions } from './sim.ts';
import { Stats } from './stats.ts';
import { N_TECH } from './tech.ts';
import { Animal, Building, Household, Person, Settlement } from './types.ts';
import { World } from './world.ts';

export const SAVE_VERSION = 1;

const KEYS = [
  'day',
  'minute',
  'mode',
  'nextId',
  'people',
  'dead',
  'households',
  'settlements',
  'buildings',
  'animals',
  'cultures',
  'religions',
  'chronicle',
  'stats',
  'weather',
  'discoveries',
  'alive',
  'outbreaks',
  'raids',
] as const;

export interface SaveData {
  version: number;
  techs: number;
  opts: SimOptions;
  rng: [number, number, number, number];
  world: object;
  state: Record<string, unknown>;
}

/** A snapshot sharing objects with the simulation; clone it before the world moves on. */
export function serialize(sim: Sim): SaveData {
  const state: Record<string, unknown> = {};
  for (const key of KEYS) state[key] = sim[key];
  return { version: SAVE_VERSION, techs: N_TECH, opts: sim.opts, rng: sim.rng.state(), world: sim.world, state };
}

export function deserialize(data: SaveData): Sim {
  if (data.version !== SAVE_VERSION || data.techs !== N_TECH) throw new Error('This save is from another version.');
  const as = <T extends object>(value: object, type: { prototype: T }): T => Object.setPrototypeOf(value, type.prototype) as T;
  const world = as(data.world, World);
  const sim = new Sim(data.opts, world);
  Object.assign(sim, data.state);
  sim.rng = new Rng(data.rng);
  sim.paths = new Pathfinder(world);
  as(sim.chronicle, Chronicle);
  as(sim.stats, Stats);
  for (const p of sim.people.values()) as(p, Person);
  for (const h of sim.households.values()) as(h, Household);
  for (const s of sim.settlements.values()) as(s, Settlement);
  for (const b of sim.buildings.values()) as(b, Building);
  for (const a of sim.animals) as(a, Animal);
  return sim;
}
