/** A town rising: what history writes down of it, and what is seen and heard of it in the streets. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import type { PlaceContext, Uprising } from '../src/shared/world.ts';
import { render } from '../src/sound/bank.ts';
import { townSources } from '../src/sound/town.ts';
import { position } from '../src/street/day.ts';
import { DAY } from '../src/street/family.ts';
import { examplePlace } from '../src/street/examples.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { mannerOf, Revolt, revoltLine, seatOf } from '../src/street/revolt.ts';
import { Stage } from '../src/street/stage.ts';
import { lengthOf, startOf } from '../src/street/story.ts';

const earth = readEarth();

/** One of the example towns on the day it rises. */
function risen(index: number, kind: Uprising['kind'] = 'overthrow'): Stage {
  const base = examplePlace(index);
  const uprising: Uprising = {
    year: base.year,
    kind,
    cell: base.cell,
    polity: 1,
    from: { name: kind === 'overthrow' ? 'Marivan' : 'Dunmar', hue: 20, government: 'kingdom' },
    to: { name: 'Marivan', hue: 200, government: 'republic', ruler: 'Tessaly' },
  };
  const place: PlaceContext = { ...base, uprising };
  return new Stage(place, earth, createRegister(place.seed) as StreetRegister);
}

const revoltIn = (stage: Stage) => new Revolt(stage.place.uprising!, stage.ground);

describe('what history writes down of a revolt', () => {
  test('is kept for the town it happened in, says what fell, and is saved', () => {
    const engine = createEngine(earth, 'hearth');
    const w = engine.world;
    while (!w.s.uprisings?.length && w.s.year < 500) engine.step();
    const first = w.s.uprisings![0];
    expect(first.kind).toBe('secession');
    expect(first.to.name).toBe(w.s.polities[first.polity - 1].name);
    expect(first.from.name).not.toBe(first.to.name);
    if (first.event) expect(engine.events[first.event - 1].text).toContain(first.to.name);
    const latest = w.s.uprisings!.findLast((u) => u.cell === first.cell)!;
    expect(engine.place(first.cell).uprising).toEqual(latest);
    expect(engine.snapshot().uprisings).toContainEqual(first);

    const again = createEngine(earth, 'hearth', engine.save());
    expect(again.world.s.uprisings).toEqual(w.s.uprisings);
    expect(again.place(first.cell).uprising).toEqual(latest);

    // Old news is no longer to be seen.
    engine.advanceTo(first.year + 40);
    expect(engine.place(first.cell).uprising?.year).not.toBe(first.year);
  }, 240_000);
});

describe('a rising in the streets', () => {
  test('goes by the way of its age', () => {
    expect([1, 2, 4, 5].map((i) => mannerOf(examplePlace(i)))).toEqual(['spears', 'spears', 'powder', 'modern']);
  });

  test('gathers a crowd, brings it before the seat and sends the guards away', () => {
    const revolt = revoltIn(risen(4));
    const front = revolt.ground.project(revolt.front.u, revolt.front.v);
    const near = (t: number) => revolt.figures(t).filter((f) => f.kind !== 'guard' && Math.hypot(f.x - front.x, f.y - front.y) < 80).length;
    expect(near(5)).toBeLessThan(near(startOf(revolt.plot, 'storm')));
    expect(near(startOf(revolt.plot, 'storm'))).toBeGreaterThan(20);
    const guards = (t: number) => revolt.figures(t).filter((f) => f.kind === 'guard');
    expect(guards(10).length).toBeGreaterThan(3);
    expect(guards(startOf(revolt.plot, 'storm') + 4).some((f) => f.bearing === 'yield')).toBe(true);
    expect(guards(lengthOf(revolt.plot) + 20)).toHaveLength(0);
    expect(revolt.works.map((w) => w.kind)).toContain('barricade');
    expect(revolt.works.map((w) => w.kind)).toContain('bonfire');
  });

  test('changes the flags and says how far along it is', () => {
    const revolt = revoltIn(risen(4));
    expect(revolt.flags(0)).toEqual({ old: 1, new: 0 });
    expect(revolt.flags(lengthOf(revolt.plot))).toEqual({ old: 0, new: 1 });
    expect(revoltLine(revolt, 'barricades')).toBe('Revolution against the kingdom: barricades go up');
    expect(revoltLine(revolt, 'proclaim')).toBe('Revolution against the kingdom: Tessaly proclaims a republic');
  });

  test('of a people breaking away sends the old rulers out and builds no barricade', () => {
    const revolt = revoltIn(risen(2, 'secession'));
    expect(revolt.works.map((w) => w.kind)).not.toContain('barricade');
    expect(revolt.figures(startOf(revolt.plot, 'expel') + 5).some((f) => f.kind === 'official')).toBe(true);
    expect(revoltLine(revolt, 'proclaim')).toBe('Marivan rises against Dunmar: Tessaly proclaims Marivan');
  });

  test('is heard', () => {
    const stage = risen(4);
    const revolt = (stage.revolt = revoltIn(stage));
    stage.minute = 720;
    for (const w of stage.walkers) position(w, 720, stage.ground);
    const at = (t: number) => townSources(stage, { minute: 720, paused: false, lapse: false, warTime: t }).map((s) => s.sound);
    expect(at(startOf(revolt.plot, 'barricades') + 4)).toEqual(expect.arrayContaining(['rally', 'unrest', 'musket']));
    expect(at(startOf(revolt.plot, 'proclaim') + 1)).toContain('cheer');
    expect(render('rally')[0].some((v) => Math.abs(v) > 0.3)).toBe(true);
  });

  test('takes many into the square and keeps others behind shutters, for that day', () => {
    const stage = risen(4);
    const titles = () => stage.walkers.flatMap((w) => w.plan.map((h) => h.title));
    const many = (title: string) => titles().filter((t) => t === title).length;
    expect(many('Standing in the crowd')).toBeGreaterThan(stage.walkers.length * 0.15);
    expect(many('Keeping the shutters closed')).toBeGreaterThan(stage.walkers.length * 0.05);
    const joiner = stage.walkers.find((w) => w.plan.some((h) => h.title === 'Facing the ' + seatOf(stage.ground).name))!;
    expect(joiner.plan.every((h, i) => !i || h.start >= joiner.plan[i - 1].start)).toBe(true);
    stage.day = 5;
    stage.dawn();
    expect(stage.date - stage.place.year).toBeGreaterThan(3 * DAY);
    expect(many('Standing in the crowd')).toBe(0);
  });
});
