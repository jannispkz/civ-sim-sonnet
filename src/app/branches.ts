/** Worlds and the branches made from them, as the start screen and the menu list them. */
import { formatYear } from '../shared/time.ts';
import type { Parent, WorldMeta } from './storage.ts';

/** The years a world was branched at, from the first world down to it: none for one that is not a branch. */
export function branchYears(parent: Parent | undefined, worlds: readonly WorldMeta[] = []): number[] {
  if (!parent) return [];
  // A branch made before the line was kept: follow the worlds it came from, as far as they are still here.
  const above = parent.line ?? branchYears(worlds.find((w) => w.id === parent.id)?.parent, worlds);
  return [...above, parent.year];
}

/** "hearth", "hearth, branch from 1348", or for a branch of that one "hearth, branch from 1348, then 1500". */
export const titleOf = (seed: string, years: readonly number[]): string => (years.length > 0 ? `${seed}, branch from ${years.map(formatYear).join(', then ')}` : seed);

/** What a world is called: the name the user gave it, or its seed and the years it was branched at. */
export const worldTitle = (world: WorldMeta, worlds?: readonly WorldMeta[]): string => world.name ?? titleOf(world.seed, branchYears(world.parent, worlds));

/** What the world a branch was made from is called, also when it is gone or its entry has not been read. */
export function parentTitle(seed: string, parent: Parent, worlds: readonly WorldMeta[]): string {
  const original = worlds.find((w) => w.id === parent.id);
  return original ? worldTitle(original, worlds) : titleOf(seed, parent.line ?? []);
}

export interface Family {
  world: WorldMeta;
  /** How many branches deep: 0 for a world that is not a branch, or whose original is gone. */
  depth: number;
}

/**
 * The worlds in the order the start screen lists them: each one followed by its branches, and
 * theirs. Families are ordered by the latest save in them, so that the world just played is first;
 * a branch whose original has been deleted stands on its own.
 */
export function inFamilies(worlds: readonly WorldMeta[]): Family[] {
  const ids = new Set(worlds.map((w) => w.id));
  const children = new Map<string, WorldMeta[]>();
  const roots: WorldMeta[] = [];
  for (const world of worlds) {
    if (world.parent && ids.has(world.parent.id) && world.parent.id !== world.id) {
      const list = children.get(world.parent.id) ?? [];
      list.push(world);
      children.set(world.parent.id, list);
    } else roots.push(world);
  }
  const latest = (world: WorldMeta): number => Math.max(world.savedAt, ...(children.get(world.id) ?? []).map(latest));
  const out: Family[] = [];
  const walk = (world: WorldMeta, depth: number, seen: Set<string>): void => {
    if (seen.has(world.id)) return;
    seen.add(world.id);
    out.push({ world, depth });
    for (const child of (children.get(world.id) ?? []).sort((a, b) => a.parent!.year - b.parent!.year || a.savedAt - b.savedAt)) walk(child, depth + 1, seen);
  };
  for (const root of roots.sort((a, b) => latest(b) - latest(a))) walk(root, 0, new Set());
  return out;
}
