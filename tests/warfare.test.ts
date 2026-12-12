/** War seen and heard from inside a town: which war a town is in, how it is laid out, and its noise. */
import { describe, expect, test } from 'bun:test';
import { readEarth } from '../src/earth/node.ts';
import { CELLS, cellIndex, cellX, cellY } from '../src/shared/grid.ts';
import { type Arms, bearing } from '../src/shared/war.ts';
import type { Battle, PolityInfo } from '../src/shared/world.ts';
import { Buffers } from '../src/sound/buffers.ts';
import { Engine } from '../src/sound/engine.ts';
import { SILENT } from '../src/sound/scape.ts';
import { townSources } from '../src/sound/town.ts';
import { warShots } from '../src/sound/war.ts';
import { examplePlace } from '../src/street/examples.ts';
import { createRegister, StreetRegister } from '../src/street/register.ts';
import { Siege, streetAngle } from '../src/street/siege.ts';
import { SiegeArt } from '../src/street/siegeArt.ts';
import { Stage } from '../src/street/stage.ts';
import { type WarAt, warAt, warLine } from '../src/street/warfare.ts';

const earth = readEarth();

const town = cellIndex(800, 300);
const east = cellIndex(cellX(town) + 2, cellY(town));
const far = cellIndex(cellX(town) + 40, cellY(town));

const state = (id: number, name: string, atWarWith: number[] = []) => ({ id, name, hue: id * 90, atWarWith }) as unknown as PolityInfo;

/** A country of two states: the town belongs to `owner`, and the land to its east to the other. */
function world(owner: number, battles: Battle[] = [], atWar = true) {
  const polity = new Uint16Array(CELLS);
  for (let dx = -3; dx <= 3; dx++) polity[cellIndex(cellX(town) + dx, cellY(town))] = 1;
  for (let dx = 4; dx <= 8; dx++) polity[cellIndex(cellX(town) + dx, cellY(town))] = 2;
  polity[town] = owner;
  return { battles, polities: [state(1, 'Ost', atWar ? [2] : []), state(2, 'Varn', atWar ? [1] : [])], cells: { polity } } as unknown as Parameters<typeof warAt>[0];
}

const taken = (year: number, change: Partial<Battle> = {}): Battle => ({ year, cell: town, from: east, winner: 2, loser: 1, dead: 0.02, ...change });

describe('which war a town is in', () => {
  test('a town just taken is stormed while the record is fresh, then held, then left in peace', () => {
    const at = (age: number) => warAt(world(2, [taken(1000 - age)], false), town, 1000, []);
    expect(at(1)!.mode).toBe('storm');
    expect(at(1)!.foe.name).toBe('Varn');
    expect(at(1)!.own.name).toBe('Ost');
    expect(at(1)!.bearing).toBe(bearing(town, east));
    expect(at(1)!.end).toBe('taken');
    expect(at(2)!.mode).toBe('storm');
    expect(at(5)!.mode).toBe('held');
    expect(at(12)).toBeNull();
  });

  test('a state that fell in the war keeps the name it fought under', () => {
    const gone = { ...world(2, [taken(999)], false), polities: [state(2, 'Varn')] };
    expect(warAt(gone, town, 1000, [])!.own.name).toBe('');
    const log = [{ id: 1, sides: [2, 1], names: ['Varn', 'Ost'], hues: [180, 90], began: 998 }] as unknown as (typeof gone)['warLog'];
    expect(warAt({ ...gone, warLog: log }, town, 1000, [])!.own).toMatchObject({ name: 'Ost', hue: 90 });
  });

  test('the army’s own rear is not under attack', () => {
    const war = warAt(world(2, [taken(999, { cell: east, from: town })]), town, 1000, []);
    expect(war!.mode).toBe('muster');
  });

  test('a town beside a front musters, and one in a country at peace does not', () => {
    const war = warAt(world(1), town, 1000, ['iron'])!;
    expect(war.mode).toBe('muster');
    expect(war.arms).toBe('iron');
    expect(war.frontKm).toBeGreaterThan(0);
    // The enemy lies to the east.
    expect(war.bearing!).toBeCloseTo(Math.PI / 2, 1);
    expect(warAt(world(1, [], false), town, 1000, [])).toBeNull();
    expect(warAt(world(1, [taken(900, { cell: far })], false), town, 1000, [])).toBeNull();
  });

  test('the line under the town’s name says who', () => {
    expect(warLine(warAt(world(2, [taken(999)]), town, 1000, [])!)).toBe('Under attack by Varn');
    expect(warLine(warAt(world(1), town, 1000, [])!)).toBe('At war with Varn, the front close by');
  });
});

function stageOf(index: number, year?: number): Stage {
  const place = examplePlace(index, year);
  return new Stage(place, earth, createRegister(place.seed) as StreetRegister);
}

const walled = stageOf(2);
const city = stageOf(5);

const war = (change: Partial<WarAt> = {}): WarAt => ({
  mode: 'storm',
  end: 'taken',
  arms: 'iron',
  bearing: Math.PI / 2,
  foe: { id: 2, name: 'Varn', hue: 10 },
  own: { id: 1, name: 'Ost', hue: 200 },
  enemies: 1,
  frontKm: 30,
  key: 11,
  ...change,
});

const ARMS: Arms[] = ['bronze', 'iron', 'powder', 'rifle', 'motor', 'drone'];

describe('a siege laid out', () => {
  test('the army comes from the side it marched from, or the nearest dry one', () => {
    for (const from of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const siege = new Siege(war({ bearing: from }), walled.ground);
      const off = siege.angle - streetAngle(from);
      expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThanOrEqual(2.2);
      // The camp is outside the line, on that side.
      expect(Math.hypot(...siege.camp)).toBeGreaterThan(Math.hypot(...siege.front));
    }
  });

  test('walls are manned', () => {
    const siege = new Siege(war(), walled.ground);
    expect(siege.walled).toBe(true);
    expect(siege.units(20, 1).filter((u) => u.side === 'own' && u.lift > 0).length).toBeGreaterThan(4);
  });

  test('the same war gives the same picture, and a volley is told once however the time is cut', () => {
    for (const arms of ARMS) {
      const a = new Siege(war({ arms }), walled.ground), b = new Siege(war({ arms }), walled.ground);
      expect(a.units(12.3, 1)).toEqual(b.units(12.3, 1));
      const whole = a.shots(0, 40).map((s) => s.key).sort();
      const halves = [...b.shots(0, 29.7), ...b.shots(29.7, 40)].map((s) => s.key).sort();
      expect(halves).toEqual(whole);
      expect(new Set(whole).size).toBe(whole.length);
      expect(whole.length).toBeGreaterThan(5);
    }
  });

  test('each age fights with its own arms', () => {
    const kinds = (arms: Arms) => new Set(new Siege(war({ arms }), walled.ground).shots(0, 60).map((s) => s.kind));
    expect(kinds('iron')).toContain('arrows');
    expect(kinds('iron')).toContain('stone');
    expect(kinds('powder')).toContain('musket');
    expect(kinds('powder')).toContain('cannon');
    expect(kinds('rifle')).toContain('shell');
    expect(kinds('motor')).toContain('tankgun');
    expect(kinds('drone')).toContain('bolt');
    for (const arms of ['rifle', 'motor', 'drone'] as const) expect(kinds(arms).has('arrows')).toBe(false);
  });

  test('people take shelter, most of all on the attacked side, and some leave', () => {
    const siege = new Siege(war(), walled.ground);
    const r = siege.line * 0.8;
    const near = siege.stays(Math.cos(siege.angle) * r, Math.sin(siege.angle) * r);
    const away = siege.stays(-Math.cos(siege.angle) * r, -Math.sin(siege.angle) * r);
    expect(near).toBeLessThan(away);
    expect(away).toBeLessThan(0.6);
    expect(siege.units(30, 1).some((u) => u.side === 'none')).toBe(true);
  });

  test('the one followed stays in sight when everyone else goes in', () => {
    const art = new SiegeArt(new Siege(war(), walled.ground));
    art.time = 40;
    const hidden = walled.walkers.find((w) => art.battle.shelters(w.p.key, w.u, w.v, 40))!;
    expect(art.crowd(walled.walkers)).not.toContain(hidden);
    art.keep = hidden.p.id;
    expect(art.crowd(walled.walkers)).toContain(hidden);
  });

  test('a mustering town drills by day only, and marches', () => {
    const siege = new Siege(war({ mode: 'muster' }), walled.ground);
    expect(siege.units(40, 1).length).toBeGreaterThan(siege.units(40, 0).length);
    expect(siege.units(40, 0).filter((u) => u.kind === 'bearer').length).toBeGreaterThan(0);
    expect(siege.shots(0, 60)).toEqual([]);
  });
});

const clock = (warTime: number, paused = false) => ({ minute: 600, paused, lapse: false, warTime });

/** Everything the war adds to a town's sounds, over a while. */
function din(stage: Stage, info: WarAt): Set<string> {
  stage.war = new Siege(info, stage.ground);
  const found = new Set<string>();
  for (let t = 0; t < 70; t += 0.25) {
    for (const shot of warShots(stage.war, clock(t))) found.add(shot.sound);
    if (t % 8 === 0) for (const source of townSources(stage, clock(t))) found.add(source.sound);
  }
  stage.war = null;
  return found;
}

describe('the noise of it', () => {
  test('the bell before there is current, the siren after', () => {
    expect(din(walled, war()).has('alarmBell')).toBe(true);
    expect(din(walled, war()).has('siren')).toBe(false);
    expect(din(city, war({ arms: 'motor' })).has('siren')).toBe(true);
    expect(din(city, war({ arms: 'motor' })).has('alarmBell')).toBe(false);
  });

  test('the arms of the age are heard, and the market is not', () => {
    const iron = din(walled, war());
    for (const sound of ['arrows', 'stoneHit', 'clash', 'warHorn', 'warDrum']) expect(iron).toContain(sound);
    for (const sound of ['volley', 'rifleShot', 'market', 'anvil', 'cartHorse']) expect(iron.has(sound)).toBe(false);
    const motor = din(city, war({ arms: 'motor' }));
    for (const sound of ['tankShot', 'rifleShot', 'shellFall', 'tracks']) expect(motor).toContain(sound);
    for (const sound of ['traffic', 'carPass', 'clash']) expect(motor.has(sound)).toBe(false);
  });

  test('a front that is only near is heard as thuds far off', () => {
    const muster = { mode: 'muster' as const, arms: 'rifle' as const };
    expect(din(walled, war(muster)).has('farGuns')).toBe(true);
    expect(din(walled, war({ ...muster, frontKm: null })).has('farGuns')).toBe(false);
    expect(din(walled, war({ mode: 'muster' })).has('farDrums')).toBe(true);
  });

  test('no volleys while time stands still', () => {
    const siege = new Siege(war({ arms: 'powder' }), walled.ground);
    for (let t = 0; t < 20; t += 0.5) expect(warShots(siege, clock(t, true))).toEqual([]);
  });

  test('each volley is played once, however often it is looked for', () => {
    const param = () => ({ value: 0, setTargetAtTime() {} });
    const node = () => ({ connect() {}, disconnect() {}, start() {}, stop() {}, gain: param(), pan: param(), frequency: param(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), playbackRate: param() });
    const context = {
      currentTime: 0, sampleRate: 8000, destination: node(),
      createGain: node, createStereoPanner: node, createBiquadFilter: node, createDynamicsCompressor: node, createWaveShaper: node, createConvolver: node, createBufferSource: node,
      createBuffer(channels: number, length: number, rate: number) {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return { numberOfChannels: channels, length, duration: length / rate, getChannelData: (i: number) => data[i] };
      },
    } as unknown as BaseAudioContext;
    const engine = new Engine(context, new Buffers(context));
    const due = { key: 5, sound: 'volley' as const, in: 0.2, pan: 0, gain: 0.5 };
    for (let now = 0; now < 1; now += 0.07) engine.update({ ...SILENT, shots: [due] }, now);
    expect(engine.stats.played.world).toBe(1);
  });
});
