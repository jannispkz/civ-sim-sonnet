import { BT } from './buildings.ts';
import { DAYS_PER_YEAR } from './constants.ts';
import { killPerson } from './people.ts';
import type { Sim } from './sim.ts';
import { dist, overDays } from './util.ts';
import { B } from './world.ts';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'snow';

export interface Weather {
  kind: WeatherKind;
  /** Temperature departure from the seasonal norm, degrees. */
  anomaly: number;
  /** Rainfall available to plants; 1 is a normal year. */
  moisture: number;
  droughtDays: number;
  /** Extra cold this winter. */
  winterBite: number;
  /** Days for which a comet is visible. */
  omen: number;
  pending: number;
}

export function createWeather(): Weather {
  return { kind: 'clear', anomaly: 0, moisture: 1, droughtDays: 0, winterBite: 0, omen: 0, pending: 0 };
}

/** Seasonal temperature swing around the annual mean. */
export function seasonalSwing(doy: number): number {
  return 9 * Math.sin((2 * Math.PI * (doy - 111)) / DAYS_PER_YEAR);
}

export function airTemp(sim: Sim, tile: number, minute = sim.minute): number {
  const swing = seasonalSwing(sim.doy);
  const bite = swing < -3 ? sim.weather.winterBite : 0;
  const diurnal = 4 * Math.sin((2 * Math.PI * (minute - 540)) / 1440);
  return sim.world.temp[tile] + swing + sim.weather.anomaly - bite + diurnal;
}

export function sunTimes(doy: number): { rise: number; set: number } {
  const shift = 100 * Math.sin((2 * Math.PI * (doy - 80)) / DAYS_PER_YEAR);
  return { rise: 360 - shift, set: 1085 + shift };
}

/** 0 at night, 1 in full daylight, with soft dawn and dusk. */
export function daylight(doy: number, minute: number): number {
  const { rise, set } = sunTimes(doy);
  const up = (minute - (rise - 45)) / 90;
  const down = (set + 45 - minute) / 90;
  return Math.max(0, Math.min(1, Math.min(up, down)));
}

export function environmentDaily(sim: Sim, dt: number): void {
  const w = sim.weather;
  const rng = sim.rng;
  const season = sim.season();

  const rainChance = w.droughtDays > 0 ? 0.05 : { Spring: 0.32, Summer: 0.2, Autumn: 0.36, Winter: 0.3 }[season];
  const mid = sim.world.at(sim.world.w / 2, sim.world.h / 2);
  w.anomaly = w.anomaly * (dt > 3 ? 0.2 : 0.7) + rng.gauss(0, 1.3);
  const wet = rng.chance(rainChance);
  const cold = sim.world.temp[mid] + seasonalSwing(sim.doy) + w.anomaly < 2.5;
  w.kind = wet ? (cold ? 'snow' : rng.chance(0.15) ? 'storm' : 'rain') : rng.chance(0.35) ? 'cloudy' : 'clear';
  const target = w.droughtDays > 0 ? 0.5 : 1 + (rng.next() - 0.5) * 0.5;
  w.moisture += (target - w.moisture) * Math.min(1, 0.03 * dt);

  if (w.droughtDays > 0) {
    w.droughtDays -= dt;
    if (w.droughtDays <= 0) {
      w.droughtDays = 0;
      sim.chronicle.add(sim.day, 'disaster', 1, 'The rains have returned and the drought is over.');
    }
  } else if (rng.chance(overDays(1 / (13 * DAYS_PER_YEAR), dt))) {
    w.droughtDays = 150 + rng.int(500);
    sim.chronicle.add(sim.day, 'disaster', 2, 'A drought begins. The rivers run low and the grass turns brown.');
  }

  if (sim.passed(335, dt)) {
    w.winterBite = rng.chance(0.12) ? rng.range(4, 8) : rng.range(-1.5, 1.5);
    if (w.winterBite > 3.5) sim.chronicle.add(sim.day, 'disaster', 1, 'A bitter winter closes in over the land.');
  }

  if (w.omen > 0) w.omen = Math.max(0, w.omen - dt);
  if (rng.chance(overDays(1 / (70 * DAYS_PER_YEAR), dt))) {
    w.omen = 40;
    sim.chronicle.add(sim.day, 'disaster', 2, 'A comet blazes across the night sky. People wonder what it means.');
  }

  if (sim.passed(105, dt) && rng.chance(0.08)) flood(sim);
  if (w.droughtDays > 0 && season === 'Summer' && rng.chance(overDays(1 / 120, dt))) wildfire(sim);
  if (rng.chance(overDays(1 / (120 * DAYS_PER_YEAR), dt))) earthquake(sim);

  w.pending += dt;
  if (w.pending >= 5) {
    regrow(sim, w.pending);
    w.pending = 0;
  }
}

/** Plants, trees, fish, soil and trails recover or fade. */
function regrow(sim: Sim, days: number): void {
  const world = sim.world;
  const season = sim.season();
  const w = sim.weather;
  const moisture = Math.max(0.2, Math.min(1.3, w.moisture));
  const growth = { Spring: 0.022, Summer: 0.024, Autumn: 0.018, Winter: 0 }[season] * moisture;
  const g = Math.min(1, growth * days);
  const winterLoss = season === 'Winter' ? Math.min(1, 0.012 * days) : 0;
  const woodGain = 0.0003 * days * moisture;
  const fishGain = 0.05 * days;
  const soil = Math.min(1, 0.0007 * days);
  const trail = Math.pow(0.992, days);
  for (let i = 0; i < world.size; i++) {
    const fm = world.forageMax[i];
    if (fm > 0) {
      if (winterLoss > 0) world.forage[i] -= (world.forage[i] - fm * 0.25) * winterLoss;
      else world.forage[i] += (fm - world.forage[i]) * g;
    }
    const wm = world.woodMax[i];
    if (wm > 0 && world.wood[i] < wm && world.building[i] < 0) world.wood[i] = Math.min(wm, world.wood[i] + wm * woodGain);
    const b = world.biome[i];
    if (b <= B.River) {
      const max = b === B.Deep ? 14 : b === B.River ? 6 : 10;
      if (world.fish[i] < max) world.fish[i] = Math.min(max, world.fish[i] + fishGain);
    }
    if (world.fert[i] < world.fertBase[i]) world.fert[i] += (world.fertBase[i] - world.fert[i]) * soil;
    const wear = world.wear[i];
    if (wear > 0) {
      const next = wear * trail;
      if (wear > 0.35 && next <= 0.35) sim.dirty.add(i);
      world.wear[i] = next < 0.02 ? 0 : next;
    }
  }
}

function flood(sim: Sim): void {
  const world = sim.world;
  const hit: string[] = [];
  for (const s of sim.settlements.values()) {
    let damaged = 0;
    for (const id of s.buildings) {
      const b = sim.buildings.get(id);
      if (!b || b.type !== BT.Field) continue;
      const near = world.findNear(b.x, b.y, 3, (i) => world.biome[i] === B.River);
      if (near < 0) continue;
      b.growth *= 0.3;
      b.care *= 0.5;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = world.idx(b.x + dx, b.y + dy);
          world.fert[i] = Math.min(world.fertBase[i] * 1.25, world.fert[i] + 0.15);
        }
      }
      damaged++;
    }
    if (damaged > 1) hit.push(s.name);
  }
  if (hit.length) {
    sim.chronicle.add(sim.day, 'disaster', 1, `Spring floods drown the fields of ${hit.slice(0, 3).join(', ')}, leaving rich silt behind.`);
  }
}

function wildfire(sim: Sim): void {
  const world = sim.world;
  const rng = sim.rng;
  for (let tries = 0; tries < 60; tries++) {
    const x = rng.int(world.w);
    const y = rng.int(world.h);
    if (world.wood[world.idx(x, y)] < 40) continue;
    const r = 4 + rng.int(8);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r || !world.inBounds(x + dx, y + dy) || !rng.chance(0.75)) continue;
        const i = world.idx(x + dx, y + dy);
        world.wood[i] *= 0.05;
        world.forage[i] *= 0.1;
        sim.dirty.add(i);
      }
    }
    sim.chronicle.add(sim.day, 'disaster', 1, 'Wildfire sweeps through the dry forest.', { x, y });
    return;
  }
}

function earthquake(sim: Sim): void {
  const list = [...sim.settlements.values()];
  if (!list.length) return;
  const centre = sim.rng.pick(list);
  let lost = 0;
  for (const s of list) {
    if (dist(s.x, s.y, centre.x, centre.y) > 30) continue;
    for (const id of s.buildings) {
      const b = sim.buildings.get(id);
      if (b && b.type !== BT.Field && b.type !== BT.Fire && sim.rng.chance(0.25)) {
        b.progress = Math.min(b.progress, sim.rng.range(0.2, 0.6));
        b.built = 0;
      }
    }
    for (const pid of s.members.slice()) {
      const p = sim.people.get(pid);
      if (!p || !sim.rng.chance(0.03)) continue;
      if (sim.rng.chance(0.25)) {
        killPerson(sim, p, 'earthquake');
        lost++;
      } else {
        p.injury = Math.min(1, p.injury + 0.4);
        p.injuryCause = 'crushed in the earthquake';
      }
    }
  }
  const toll = lost ? ` ${lost} ${lost === 1 ? 'person is' : 'people are'} killed.` : '';
  sim.chronicle.add(sim.day, 'disaster', 2, `The earth shakes near ${centre.name}; walls crack and roofs fall.${toll}`, {
    x: centre.x,
    y: centre.y,
    settlementId: centre.id,
  });
}
