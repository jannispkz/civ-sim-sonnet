/** What a wedding or a burial puts into the street: the bier, the grave, the arch and the table. */
import { type Brush, line, oval, poly, rect, top } from './draw.ts';
import { along, processionOf as way } from './day.ts';
import type { Walker } from './day.ts';
import type { Rite } from './occasions.ts';
import type { Ground, Point } from './place.ts';
import { bucket, type Veil } from './renderer.ts';

/** Where the body of the dead is at a minute of the day they are buried. */
export function bierAt(ground: Ground, rite: Rite, minute: number): Point {
  if (minute < rite.leaves) return { u: rite.from.u + 0.25, v: rite.from.v + 0.25 };
  if (minute >= rite.arrives) return { u: rite.at.u - 0.28, v: rite.at.v - 0.27 };
  return along(way(ground, rite), (minute - rite.leaves) / (rite.arrives - rite.leaves));
}

function bearer(c: Brush, x: number, y: number) {
  rect(c, '#3b3a34', x - 1, y - 3, 3, 3);
  rect(c, '#55504a', x - 1.5, y - 8, 4, 5);
  rect(c, '#b88a64', x - 0.5, y - 11, 3, 3);
}

/** The dead on the way, borne as their people bear them. */
function bier(c: Brush, rite: Rite, carried: boolean) {
  const lift = carried ? 8 : 3;
  oval(c, '#3a3c3040', 1, 1, 9, 3);
  if (carried) bearer(c, -9, -2);
  if (rite.era === 'industrial' || rite.era === 'modern') {
    // A coffin, on a black cloth or under flowers.
    poly(c, rite.era === 'industrial' ? '#1f1d22' : '#4a4038', -9, -lift, 3, -lift + 5, 10, -lift + 1, -2, -lift - 4);
    poly(c, '#6b472f', -8, -lift - 4, 3, -lift + 1, 9, -lift - 2, -2, -lift - 7);
    line(c, '#c9a45e', 0.8, -6, -lift - 4, 6, -lift - 1);
    if (rite.era === 'modern') for (let i = 0; i < 4; i++) rect(c, i % 2 ? '#f4efe2' : '#c96a66', -3 + i * 2, -lift - 6 + i, 2, 2);
  } else if (rite.era === 'future') {
    oval(c, '#9fd8d0', 0, -lift + 2, 9, 2.4);
    oval(c, '#e8efec', 0, -lift - 2, 9, 4);
    line(c, '#6fc4cc', 1, -7, -lift - 2, 7, -lift - 2);
    rect(c, '#6b563c', -0.5, -lift - 10, 1, 5);
    oval(c, '#7f9b58', 0, -lift - 11, 2.6, 2.4);
  } else {
    // Poles on the shoulder, and the body wrapped in hide, in a mat or in white linen.
    line(c, '#6f5438', 1.4, -11, -lift + 1, 11, -lift + 1);
    const wrap = rite.era === 'band' ? '#a0583c' : rite.era === 'village' ? '#c6a468' : '#ece6d4';
    oval(c, wrap, 0, -lift - 2, 8.5, 3);
    oval(c, wrap, 7, -lift - 3, 2.6, 2.4);
    for (let i = -1; i < 2; i++) line(c, '#7f6a4c', 0.8, i * 4, -lift - 5, i * 4, -lift + 1);
    if (rite.era === 'band') for (let i = 0; i < 3; i++) rect(c, '#f3d37d', -4 + i * 3, -lift - 4, 1.4, 1.4);
  }
  if (carried) bearer(c, 10, 3);
}

/**
 * The procession the followed one is in, or is carried in, over everything round it: houses between
 * would otherwise hide it. Returns where the bier is, if there is one.
 */
export function showProcession(c: Brush, ground: Ground, rite: Rite, minute: number, walkers: readonly Walker[], draw: (w: Walker) => void) {
  const moving = minute >= rite.leaves && minute < rite.arrives;
  const company = moving ? walkers.filter((w) => !w.gone && !w.indoors && w.plan[w.index].rite?.key === rite.key).sort((a, b) => a.y - b.y) : [];
  const at = rite.kind === 'funeral' ? bierAt(ground, rite, minute) : null;
  const q = at && ground.project(at.u, at.v);
  const behind = q ? company.filter((w) => w.y <= q.y) : company;
  behind.forEach(draw);
  if (q && minute < (rite.arrives + rite.ends) / 2) {
    c.save();
    c.translate(Math.round(q.x), Math.round(q.y));
    bier(c, rite, moving);
    c.restore();
  }
  company.slice(behind.length).forEach(draw);
  return q;
}

/** A grave newly filled, with what is laid on it. */
export function mound(c: Brush, era: Rite['era'], marked: boolean) {
  top(c, '#5d4a35', 3, 3, 6, 11);
  top(c, '#7a6244', 2, 1.5, 4, 9);
  for (let i = 0; i < 5; i++) rect(c, i % 2 ? '#f4efe2' : '#c96a66', -3 + i * 1.6, -3 - i * 0.6, 1.4, 1.4);
  if (!marked) return;
  if (era === 'future') {
    rect(c, '#6b563c', -5, -13, 1.2, 7);
    oval(c, '#7f9b58', -4.4, -14, 3, 3);
  } else if (era === 'band' || era === 'village') {
    for (let i = 0; i < 3; i++) rect(c, '#9a937c', -7 + i * 2, -7 - (i === 1 ? 2 : 0), 2.4, 2.4);
  } else {
    rect(c, '#7a5c3e', -5, -13, 1.4, 8);
    rect(c, '#7a5c3e', -7, -11, 5.4, 1.4);
  }
}

function arch(c: Brush, rite: Rite) {
  const post = rite.era === 'future' ? '#dfe8e4' : '#7a5c3e';
  rect(c, post, -13, -22, 1.6, 22);
  rect(c, post, 11, -22, 1.6, 22);
  for (let i = 0; i <= 12; i++) {
    const x = -13 + i * 2.1, y = -22 - Math.sin(i / 12 * Math.PI) * 8;
    oval(c, '#66824f', x, y, 2.2, 2);
    rect(c, rite.era === 'future' ? '#8ee6f0' : ['#f4efe2', '#c96a66', '#f3d37d'][i % 3], x - 1, y - 1, 2, 2);
  }
}

function table(c: Brush, rite: Rite) {
  if (rite.era === 'band') {
    oval(c, '#6f6252', 0, 0, 6, 3);
    poly(c, '#d98a3d', -4, 0, 0, -8, 4, 0);
    rect(c, '#f6cf6a', -1, -4, 2, 4);
    return;
  }
  poly(c, '#7c5c40', -11, -2, 0, -7, 11, -2, 0, 3);
  poly(c, rite.era === 'industrial' || rite.era === 'modern' ? '#f1ecdc' : '#a98258', -11, -4, 0, -9, 11, -4, 0, 1);
  for (let i = 0; i < 4; i++) {
    rect(c, '#efe3c2', -7 + i * 4, -5 - (i % 2) * 2, 3, 2);
    rect(c, '#b5703f', -6 + i * 4, -6 - (i % 2) * 2, 1.4, 1);
  }
  oval(c, '#e9d9a8', 0, -8, 2.4, 2);
}

interface Thing extends Point {
  paint(c: Brush): void;
}

/** The day's gatherings as they stand at one minute, drawn in among what else stands in the town. */
export function riteVeil(ground: Ground, rites: readonly Rite[], graves: readonly Point[], minute: number): Veil | null {
  if (!rites.length && !graves.length) return null;
  const things: Thing[] = [];
  const petals: Point[] = [];
  for (const grave of graves) {
    // A grave being dug today is not yet a grave to visit.
    if (!rites.some((r) => r.kind === 'funeral' && r.at === grave)) things.push({ u: grave.u - 0.28, v: grave.v - 0.27, paint: (c) => mound(c, 'old', false) });
  }
  for (const rite of rites) {
    if (rite.kind === 'funeral') {
      const spot = { u: rite.at.u - 0.28, v: rite.at.v - 0.27 };
      const lowered = minute >= (rite.arrives + rite.ends) / 2;
      if (lowered) things.push({ ...spot, paint: (c) => mound(c, rite.era, minute >= rite.ends) });
      // The grave is open and waiting before they set out.
      else if (minute < rite.arrives) things.push({ ...spot, paint: (c) => top(c, '#2f261c', 3, 3, 6, 11) });
      if (!lowered && minute >= 540) {
        things.push({ ...bierAt(ground, rite, minute), paint: (c) => bier(c, rite, minute >= rite.leaves && minute < rite.arrives) });
      }
      continue;
    }
    // A festival's procession is dressed by `festivalArt.ts`.
    if (rite.kind !== 'wedding') continue;
    if (minute >= 540 && minute < rite.ends) things.push({ u: rite.at.u - 0.05, v: rite.at.v - 0.05, paint: (c) => arch(c, rite) });
    if (minute >= 750 && minute < rite.ends) things.push({ u: rite.at.u + 0.9, v: rite.at.v - 0.5, paint: (c) => table(c, rite) });
    if (minute >= rite.leaves && minute < rite.ends) {
      const path = way(ground, rite), gone = Math.min(1, (minute - rite.leaves) / (rite.arrives - rite.leaves));
      const many = Math.floor(path[path.length - 1] * 3);
      for (let i = 0; i < many * gone; i++) {
        const p = along(path, i / many);
        petals.push({ u: p.u + Math.sin(i * 7.3) * 0.22, v: p.v + Math.cos(i * 5.1) * 0.22 });
      }
    }
  }
  const rows = new Map<number, Thing[]>();
  for (const thing of things) {
    const row = bucket(thing.u + thing.v);
    rows.set(row, [...(rows.get(row) ?? []), thing]);
  }
  const put = (c: Brush, at: Point, paint: (c: Brush) => void) => {
    const q = ground.project(at.u, at.v);
    c.save();
    c.translate(Math.round(q.x), Math.round(q.y));
    paint(c);
    c.restore();
  };
  return {
    stir: () => 1,
    crowd: (walkers) => walkers,
    under(c) {
      for (const [i, p] of petals.entries()) put(c, p, (c) => rect(c, ['#f4efe2', '#c96a66', '#f3d37d'][i % 3], 0, 0, 1.6, 1.2));
    },
    row(c, row) {
      for (const thing of rows.get(row) ?? []) put(c, thing, thing.paint);
    },
    over() {},
  };
}
