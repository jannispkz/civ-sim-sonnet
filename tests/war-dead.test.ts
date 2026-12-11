/** What a battle costs the history: the soldiers who fall, and those of note who are called to it. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { createEngine } from '../src/history/engine.ts';
import { addNotable } from '../src/history/people.ts';
import { bury, callNotables } from '../src/history/polity.ts';
import { fallenOf, fallsAt } from '../src/shared/war.ts';
import { hashString, mix } from '../src/shared/rng.ts';
import type { Battle } from '../src/shared/world.ts';

const engine = createEngine(readEarth(), 'hearth');
while (engine.year < -1500) engine.step();
const w = engine.world;
const [attacker, defender] = w.s.alive.map((id) => w.s.polities[id - 1]).filter((p) => p.provinces > 1).sort((a, b) => b.pop - a.pop);
const cell = w.cellOfProvince(defender.capital);
const battle: Battle = { year: w.s.year, from: w.cellOfProvince(attacker.capital), cell, winner: attacker.id, loser: defender.id, dead: 0, men: Math.round(attacker.pop * 0.006), foes: Math.round(defender.pop * 0.004) };

describe('the dead of a battle', () => {
  test('soldiers who fall come out of the people of the states that sent them', () => {
    const before = [attacker.pop, defender.pop];
    const dead = bury(w, battle, attacker, defender);
    for (const [i, expected] of fallenOf(battle).entries()) {
      expect(dead[i] / expected).toBeGreaterThan(0.95);
      expect(dead[i] / expected).toBeLessThan(1.05);
    }
    expect(Math.abs(before[0] - attacker.pop - dead[0])).toBeLessThan(2);
    expect(Math.abs(before[1] - defender.pop - dead[1])).toBeLessThan(2);
    // However great the armies, one battle cannot empty a state.
    const people = defender.pop;
    bury(w, { ...battle, men: 0, foes: 1e9 }, attacker, defender);
    expect(defender.pop).toBeGreaterThan(people * 0.94);
  });

  test('those of note near it are called, and some of them fall', () => {
    const person = (female: boolean, role: 'scholar' | 'ruler') => addNotable(w, { name: 'Ur Ada', female, role, age: 25, cell, polity: defender.id, deed: '' });
    const scholars = Array.from({ length: 200 }, () => person(false, 'scholar'));
    const others = [...Array.from({ length: 50 }, () => person(true, 'scholar')), ...Array.from({ length: 50 }, () => person(false, 'ruler'))];
    callNotables(w, battle, defender.capital);
    expect(others.some((n) => n.served)).toBe(false);
    const called = scholars.filter((n) => n.served);
    const fallen = called.filter((n) => n.fell !== undefined);
    expect(called.length).toBeGreaterThan(15);
    expect(called.length).toBeLessThan(80);
    expect(fallen.length).toBeGreaterThan(0);
    expect(fallen.length).toBeLessThan(called.length);
    for (const n of called) expect(n.fell).toBe(fallsAt(mix(hashString(w.s.seed), n.id), battle, n.served!));
    for (const n of fallen) expect(n.dies).toBe(n.fell!);
    expect(w.s.events.filter((e) => e.text.includes('falls in the fighting')).length).toBeGreaterThan(0);
    // Nobody goes twice, and history buries those who fell at its next reckoning.
    const first = called.map((n) => n.served);
    callNotables(w, { ...battle, year: battle.year + 0.5 }, defender.capital);
    expect(called.map((n) => n.served)).toEqual(first);
    engine.step();
    engine.step();
    for (const n of fallen) expect(n.died).not.toBe(-1);
  });
});
