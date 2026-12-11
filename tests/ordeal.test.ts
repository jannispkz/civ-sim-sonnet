/** A town living through a sickness or a famine: what is seen and heard, and how it follows the toll. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import type { Scourge } from '../src/shared/scourge.ts';
import type { PlaceContext } from '../src/shared/world.ts';
import { render, type SoundName } from '../src/sound/bank.ts';
import { townSources } from '../src/sound/town.ts';
import { position } from '../src/street/day.ts';
import { examplePlace } from '../src/street/examples.ts';
import { Ordeal, ordealLine, ordealsAt, type SorrowKind } from '../src/street/ordeal.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Stage } from '../src/street/stage.ts';
import { Stories } from '../src/street/stories.ts';
import { lengthOf, startOf } from '../src/street/story.ts';

const earth = readEarth();

const scourge = (kind: Scourge['kind'], dead: number, more: Partial<Scourge> = {}): Scourge => ({
  kind,
  year: 1199.8,
  lasts: kind === 'plague' ? 2 : 3,
  cell: 0,
  km: 0,
  dead,
  outbreak: kind === 'plague' ? 4 : -3,
  ...more,
});

/** One of the example towns with something killing in it. */
function stricken(index: number, kind: Scourge['kind'], dead: number): Stage {
  const base = examplePlace(index);
  const place: PlaceContext = { ...base, strife: { ...base.strife, [kind]: true }, scourges: [scourge(kind, dead)] };
  return new Stage(place, earth, createRegister(place.seed) as StreetRegister);
}

const ordealOf = (stage: Stage) => new Ordeal(ordealsAt(stage.place)[0], stage.ground);

/** Every kind of figure to be seen from one end of the story to the other. */
function seen(ordeal: Ordeal): Map<SorrowKind, number> {
  const most = new Map<SorrowKind, number>();
  for (let t = 0; t < lengthOf(ordeal.plot) + 20; t++) {
    const now = new Map<SorrowKind, number>();
    for (const f of ordeal.figures(t)) now.set(f.kind, (now.get(f.kind) ?? 0) + 1);
    for (const [kind, n] of now) most.set(kind, Math.max(n, most.get(kind) ?? 0));
  }
  return most;
}

describe('what a town is going through', () => {
  test('is what history records, the worst first, and a mild one where there is no record', () => {
    const place = examplePlace(3);
    expect(ordealsAt(place)).toEqual([]);
    const both = ordealsAt({ ...place, strife: { war: false, plague: true, famine: true }, scourges: [scourge('plague', 0.1, { name: 'the pale fever' }), scourge('famine', 0.2), scourge('plague', 0.03)] });
    expect(both.map((o) => [o.kind, o.dead])).toEqual([['famine', 0.2], ['plague', 0.1]]);
    expect(both[1].name).toBe('the pale fever');
    const unrecorded = ordealsAt({ ...place, strife: { war: false, plague: false, famine: true } });
    expect(unrecorded).toHaveLength(1);
    expect(unrecorded[0].dead).toBeLessThan(0.05);
  });

  test('is named under the town: what it is, how bad and how far along', () => {
    const plague = ordealsAt({ ...examplePlace(3), strife: { war: false, plague: true, famine: false }, scourges: [scourge('plague', 0.4, { name: 'the pale fever' })] })[0];
    expect(ordealLine(plague, 'worst')).toBe('The pale fever, a ruinous outbreak: the worst of it');
    expect(ordealLine({ ...plague, name: undefined, dead: 0.03 }, 'comes')).toBe('Sickness, a mild outbreak: the first cases');
    const hunger = { ...plague, kind: 'famine' as const, name: undefined };
    expect(ordealLine({ ...hunger, dead: 0.2 }, 'leaving')).toBe('A terrible famine: people are leaving');
    expect(ordealLine({ ...hunger, dead: 0.03 }, 'bare')).toBe('A lean time: the stalls are bare');
  });
});

describe('a sickness in a town', () => {
  test('shuts more doors, digs more graves and drives more away the more it kills', () => {
    const mild = ordealOf(stricken(3, 'plague', 0.03));
    const grave = ordealOf(stricken(3, 'plague', 0.1));
    const ruinous = ordealOf(stricken(3, 'plague', 0.5));
    const graves = (o: Ordeal) => o.raised.filter((r) => r.kind === 'grave').length;
    expect(mild.shut.length).toBeGreaterThan(0);
    expect(mild.shut.length * 4).toBeLessThan(ruinous.shut.length);
    expect(grave.shut.length).toBeGreaterThan(mild.shut.length);
    expect(graves(mild) * 4).toBeLessThan(graves(ruinous));
    const late = lengthOf(ruinous.plot);
    expect(ruinous.emptied(late)).toBeGreaterThan(mild.emptied(late) * 2);
    // A mild one drives nobody away.
    expect(mild.plot.map(([c]) => c)).not.toContain('leaving');
    expect(seen(mild).get('leaving')).toBeUndefined();
    expect(seen(ruinous).get('leaving')!).toBeGreaterThan(10);
  });

  test('comes before it spreads, and the dead are buried at its worst', () => {
    const o = ordealOf(stricken(3, 'plague', 0.35));
    expect(o.plot.map(([c]) => c)).toEqual(['comes', 'spreads', 'worst', 'leaving', 'after']);
    const doors = (t: number) => o.doors(t).length;
    expect(doors(2)).toBe(0);
    expect(doors(startOf(o.plot, 'spreads'))).toBeGreaterThan(0);
    expect(doors(startOf(o.plot, 'worst') + 12)).toBe(o.shut.length);
    expect(o.trade(0)).toBe(1);
    expect(o.trade(startOf(o.plot, 'worst') + 6)).toBeLessThan(0.3);
    expect(o.raised.every((r) => r.at > startOf(o.plot, 'spreads'))).toBe(true);
    expect(o.burial.length).toBeGreaterThan(0);
  });

  test('looks of its age', () => {
    const early = ordealOf(stricken(3, 'plague', 0.3));
    const modern = ordealOf(stricken(5, 'plague', 0.3));
    expect(early.medicine).toBe(false);
    expect(early.raised.some((r) => r.kind === 'tent')).toBe(false);
    expect(seen(early).has('deadcart')).toBe(true);
    expect(seen(early).has('ambulance')).toBe(false);
    expect(modern.medicine).toBe(true);
    expect(modern.raised.some((r) => r.kind === 'tent')).toBe(true);
    expect(seen(modern).has('ambulance')).toBe(true);
    expect(seen(modern).has('nurse')).toBe(true);
    expect(seen(modern).has('deadcart')).toBe(false);
  });

  test('is told the same way each time, and is nobody in particular', () => {
    const stage = stricken(3, 'plague', 0.3);
    const a = ordealOf(stage), b = ordealOf(stage);
    expect(a.figures(40)).toEqual(b.figures(40));
    expect(a.shut.map((s) => s.prop.key)).toEqual(b.shut.map((s) => s.prop.key));
  });

  test('is quick enough to lay out as a town is repainted', () => {
    const stage = stricken(5, 'plague', 0.5);
    const from = performance.now();
    ordealOf(stage);
    expect(performance.now() - from).toBeLessThan(80);
  });
});

describe('a famine in a town', () => {
  test('has a queue at the store, fewer beasts, and no sickbeds', () => {
    const stage = stricken(3, 'famine', 0.25);
    const o = ordealOf(stage);
    const worst = startOf(o.plot, 'worst');
    expect(o.store).not.toBeNull();
    expect(o.queued(0)).toBe(0);
    expect(o.queued(worst + 4)).toBeGreaterThan(8);
    const left = (t: number) => Array.from({ length: 400 }, (_, key) => o.beast(key, t)).filter(Boolean).length;
    expect(left(0)).toBe(400);
    expect(left(worst + 6)).toBeLessThan(220);
    const kinds = seen(o);
    expect(kinds.has('queuing')).toBe(true);
    expect(kinds.has('leaving')).toBe(true);
    for (const kind of ['helped', 'litter', 'lying', 'ambulance', 'nurse'] as const) expect(kinds.has(kind)).toBe(false);
    expect(o.raised.some((r) => r.kind === 'grave')).toBe(true);
    // Sickness leaves the beasts be.
    expect(ordealOf(stricken(3, 'plague', 0.25)).beast(1, 40)).toBe(true);
  });

  test('has a shorter queue where it bites less', () => {
    const mild = ordealOf(stricken(3, 'famine', 0.03));
    const hard = ordealOf(stricken(3, 'famine', 0.3));
    expect(mild.queued(35)).toBeLessThan(hard.queued(35));
  });
});

describe('its story', () => {
  test('starts on arrival and keeps up with years racing by', () => {
    const o = ordealOf(stricken(3, 'plague', 0.3));
    const stories = new Stories();
    const frame = { clock: 100, dt: 0.016, moving: true, arrived: true, now: 0 };
    expect(stories.follow('a', o, 0.2, frame).t).toBe(0);
    expect(o.since).toBe(100);
    // A year of the two it lasts goes by in one frame, so half of the story does.
    expect(stories.follow('a', o, 1.2, { ...frame, now: 16 }).t).toBeCloseTo(lengthOf(o.plot) / 2, 0);
  });
});

describe('what it sounds like', () => {
  function heard(stage: Stage, t: number): Map<SoundName, number> {
    stage.ordeal ??= ordealOf(stage);
    for (const w of stage.walkers) position(w, 660, stage.ground);
    const found = new Map<SoundName, number>();
    for (const s of townSources(stage, { minute: 660, paused: false, lapse: false, warTime: t })) found.set(s.sound, Math.max(s.level, found.get(s.sound) ?? 0));
    return found;
  }

  test('coughing, a tolling bell and a hushed market', () => {
    const stage = stricken(3, 'plague', 0.35);
    const before = heard(stage, 0), worst = heard(stage, 40);
    expect(worst.has('cough')).toBe(true);
    expect(worst.has('toll')).toBe(true);
    expect(before.has('toll')).toBe(false);
    expect(worst.has('laugh')).toBe(false);
    expect(worst.get('market') ?? 0).toBeLessThan((before.get('market') ?? 0) * 0.4);
    expect(worst.has('vendor')).toBe(false);
    expect(before.has('bell')).toBe(true);
    expect(worst.has('bell')).toBe(false);
    // Children at play are not heard laughing either, at any hour.
    for (let minute = 360; minute < 1200; minute += 60) {
      for (const w of stage.walkers) position(w, minute, stage.ground);
      expect(townSources(stage, { minute, paused: false, lapse: false, warTime: 40 }).some((s) => s.sound === 'laugh')).toBe(false);
    }
  });

  test('a dry quiet in a famine', () => {
    const stage = stricken(3, 'famine', 0.25);
    const worst = heard(stage, 40);
    expect(worst.has('parched')).toBe(true);
    expect(worst.has('scoop')).toBe(true);
    expect(worst.has('vendor')).toBe(false);
    expect(heard(stricken(3, 'plague', 0.25), 40).has('parched')).toBe(false);
  });

  test('the sounds made for it can be made', () => {
    for (const name of ['parched', 'lament', 'scoop', 'ambulance'] as const) {
      for (const channel of render(name, 0)) {
        let loudest = 0;
        for (const x of channel) loudest = Math.max(loudest, Math.abs(x));
        expect(loudest).toBeGreaterThan(0.01);
        expect(loudest).toBeLessThanOrEqual(1);
      }
    }
  });
});
