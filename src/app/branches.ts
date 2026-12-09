/** Worlds and the branches made from them, as the start screen and the menu list them. */
import { formatYear } from '../shared/time.ts';
import type { WorldMeta } from './storage.ts';

/** "hearth", or "hearth, branch from 1348". */
export const worldTitle = (world: WorldMeta): string => (world.parent ? `${world.seed}, branch from ${formatYear(world.parent.year)}` : world.seed);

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
