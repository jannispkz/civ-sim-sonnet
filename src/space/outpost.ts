/**
 * The plan of one settlement as it is seen close up: what stands where, what drives between, and
 * who is out at what work. Metres, x east and y south of its middle. Everything takes its place
 * from its own number, so that a settlement that grows adds to itself and nothing already built
 * moves. A picture only: nothing here touches the history.
 */
import { familyName, personName } from '../shared/names.ts';
import { Rng, hashString, mix } from '../shared/rng.ts';
import type { CultureInfo, FutureInfo } from '../shared/world.ts';
import { homeGrown, launchWindow, powerOf, supplied, type Settlement } from './settlements.ts';

export type PartKind = 'habitat' | 'dome' | 'greenhouse' | 'mast' | 'array' | 'reactor' | 'fusion' | 'pad' | 'lander' | 'ship' | 'drill' | 'tank' | 'printer' | 'dish' | 'antenna' | 'pit' | 'flag' | 'workshop';

export interface Part {
  kind: PartKind;
  x: number;
  y: number;
  /** Half its width. */
  r: number;
  /** A number of its own, for what varies between two of a kind. */
  mark: number;
  title: string;
  about: string;
}

export interface Mover {
  kind: 'hauler' | 'buggy' | 'crawler';
  /** Where it goes and comes back: x, y pairs. */
  path: number[];
  /** Metres a second on screen, and where in its round it starts. */
  speed: number;
  phase: number;
  title: string;
}

export type Task = 'farm' | 'panels' | 'weld' | 'cargo' | 'drill' | 'survey' | 'build' | 'walk' | 'explore';

export interface Worker {
  /** Two ends of the stretch they work along. */
  from: [number, number];
  to: [number, number];
  task: Task;
  /** In shirt sleeves, under a roof that can be seen through. */
  inside: boolean;
  phase: number;
  name: string;
  /** Born here, or the world they came from. */
  born: boolean;
}

export interface Outpost {
  parts: Part[];
  /** Pressurised walkways, as pairs of ends. */
  tubes: number[];
  /** Graded tracks, as pairs of ends. */
  roads: number[];
  movers: Mover[];
  workers: Worker[];
  /** Craters and boulders: x, y, radius, three to each. */
  craters: number[];
  rocks: number[];
  /** Ground that the sun never reaches: a circle (x, y, radius), or none. */
  shadow: [number, number, number] | null;
  /** The parts of the settlement one can go and look at. */
  places: { name: string; x: number; y: number }[];
  /** Half the width of what is built, in metres. */
  reach: number;
}

export const TASK_WORDS: Record<Task, string> = {
  farm: 'Tending the crops under the grow lamps',
  panels: 'Clearing dust from the solar panels',
  weld: 'Welding a pipe joint',
  cargo: 'Unloading cargo from the lander',
  drill: 'Working the ice drill',
  survey: 'Surveying ground for the next building',
  build: 'Watching the printer lay a wall of fused soil',
  walk: 'Walking over to the next shift',
  explore: 'Taking samples of the rock',
};

const HEX: [number, number][] = [
  [1, 0],
  [0.5, 0.866],
  [-0.5, 0.866],
  [-1, 0],
  [-0.5, -0.866],
  [0.5, -0.866],
];

/** The nth place of a honeycomb spiral outwards from the middle, one unit apart. */
export function spiral(n: number): [number, number] {
  if (n === 0) return [0, 0];
  let ring = 1;
  while (n > 3 * ring * (ring + 1)) ring++;
  const along = n - 3 * ring * (ring - 1) - 1;
  const side = Math.floor(along / ring);
  const step = along % ring;
  const [ax, ay] = HEX[side];
  const [bx, by] = HEX[(side + 1) % 6];
  return [ax * (ring - step) + bx * step, ay * (ring - step) + by * step];
}

/** On the rim of a polar crater of the Moon, where the sun only circles the horizon. */
export const isPolar = (settlement: Settlement): boolean => settlement.body === 'moon' && (settlement.site.kind === 'rim' || settlement.site.id === 'haworth');

/** The nth place in a row that grows to both sides of its middle: 0, 1, -1, 2, -2. */
const beside = (i: number): number => (i % 2 ? (i + 1) / 2 : -i / 2);

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export function outpost(settlement: Settlement, seed: string, future: FutureInfo | undefined, year: number, cultures: readonly CultureInfo[]): Outpost {
  const key = mix(hashString(seed), hashString(settlement.id));
  const u = (a: number, b = 0): number => mix(key, a, b) / 4294967296;
  const { body, site, stage, population } = settlement;
  const parts: Part[] = [];
  const tubes: number[] = [];
  const roads: number[] = [];
  const movers: Mover[] = [];
  const workers: Worker[] = [];
  const places: Outpost['places'] = [];
  const add = (kind: PartKind, x: number, y: number, r: number, title: string, about: string): Part => {
    const part: Part = { kind, x, y, r, mark: parts.length * 7 + 3, title, about };
    parts.push(part);
    return part;
  };
  const gone = stage === 'ruin';
  const visit = stage === 'landing';
  const people = gone ? Math.max(120, Math.round(u(1) * 400)) : population;
  const cultured = cultures.length ? cultures : null;
  const born = future?.space?.[body]?.child;
  const hire = (task: Task, from: [number, number], to: [number, number], inside = false): void => {
    if (gone) return;
    const n = workers.length;
    const rng = new Rng(mix(key, 0x9e0, n));
    const culture = cultured ? cultured[mix(key, 0x77, n) % cultured.length] : null;
    const female = rng.chance(0.5);
    const name = culture ? `${personName(rng, culture, female)} ${familyName(rng, culture)}` : 'A settler';
    // A generation after the first birth, grown people born there are at work.
    const native = born !== undefined && year - born > 18 && rng.chance(Math.min(0.8, (year - born - 18) / 60));
    workers.push({ from, to, task, inside, phase: rng.next() * 100, name, born: native });
  };

  // Which way the pad, the farms, the power and the diggings lie.
  const turn = u(2) * Math.PI * 2;
  const toward = (angle: number, far: number): [number, number] => [Math.cos(turn + angle) * far, Math.sin(turn + angle) * far];

  if (visit) {
    add('lander', 0, 0, 5, 'The first lander', 'It brought them down, and its upper half will take them home.');
    add('flag', 11, 6, 1, 'A flag', 'Planted in the first hour.');
    places.push({ name: 'The lander', x: 0, y: 0 });
    movers.push({ kind: 'buggy', path: [8, -6, 60, -30, 90, 20, 40, 45, 8, -6], speed: 5, phase: 0, title: 'An open rover, out for samples' });
    hire('explore', [-14, 8], [-26, 22]);
    hire('explore', [16, -9], [34, -16]);
    return finish(60);
  }

  // The habitats: buried huts for a station, then domes for a city. Tube towns live below.
  const city = stage === 'city';
  const below = site.kind === 'tube';
  const hutCount = clamp(Math.ceil(people / (below ? 120 : 26)), 1, city ? 60 : 55);
  const spacing = city ? 62 : 24;
  const middle = below ? toward(Math.PI * 0.75, 70) : [0, 0];
  if (below) add('pit', 0, 0, city ? 60 : 34, 'The skylight', `A collapsed roof into a lava tube. ${gone ? 'The homes below are dark.' : 'Most of the town is down there, lit and warm, out of reach of radiation and meteorites.'}`);
  const slot = (i: number): [number, number] => {
    const [x, y] = spiral(i);
    const jitter = (u(11, i) - 0.5) * spacing * 0.12;
    return [middle[0] + x * spacing + jitter, middle[1] + y * spacing + (u(12, i) - 0.5) * spacing * 0.12];
  };
  const joined: [number, number][] = below ? [[0, 0]] : [];
  for (let i = 0; i < hutCount; i++) {
    const [x, y] = slot(i);
    const dome = city && i % 3 !== 2;
    if (dome) add('dome', x, y, 25, 'A pressure dome', 'Streets and trees under glass, with the bedrooms below ground.');
    else if (i % 11 === 5) add('workshop', x, y, 9.5, 'Workshop', 'Where things are mended, because a new one is far away.');
    else add('habitat', x, y, 9, i === 0 ? 'The first habitat' : 'Habitat', i === 0 ? 'The module the first crew lived in.' : 'Homes for a few dozen, heaped over with soil.');
    // Each is joined to the nearest one built before it.
    let best: [number, number] | null = null;
    let near = Infinity;
    for (const other of joined) {
      const far = Math.hypot(other[0] - x, other[1] - y);
      if (far < near) [best, near] = [other, far];
    }
    if (best) tubes.push(best[0], best[1], x, y);
    joined.push([x, y]);
  }
  // Room left for growing: the farms, the power and the pads are laid out clear of the largest it can be at its stage.
  const core = (city ? 320 : 120) + (below ? 70 : 0);
  places.push({ name: below ? 'The skylight' : 'Homes', x: 0, y: 0 });

  // The next one, going up.
  if (!gone && supplied(future) && stage !== 'outpost') {
    const [x, y] = slot(hutCount + 1);
    add('printer', x, y, 11, 'A building printer', 'An arm that sinters soil into walls, layer on layer. The next building is half done.');
    hire('build', [x - 15, y + 6], [x - 12, y + 11]);
    hire('survey', [x + 20, y + 10], [x + 38, y + 24]);
  }

  // Greenhouses, in rows off to one side.
  const food = homeGrown(people, future);
  const farms = clamp(Math.ceil((people * food) / 42), people > 20 ? 1 : 0, 40);
  const farmAt = toward(0, core + 110);
  for (let i = 0; i < farms; i++) {
    const [sx, sy] = spiral(i);
    const x = farmAt[0] + sx * 36;
    const y = farmAt[1] + sy * 23;
    add('greenhouse', x, y, 15, 'Greenhouse', `Lettuce, potatoes, soya and wheat. ${body === 'moon' ? 'Lamps do the work of the sun.' : 'The Martian light is weak, so lamps help it out.'}`);
    if (i < 24 && (i % 2 === 0 || farms < 5)) hire('farm', [x - 9, y + 1], [x + 9, y + 1], true);
    if (i === 0) tubes.push(0, 0, x, y);
  }
  if (farms) {
    roads.push(0, 0, farmAt[0], farmAt[1]);
    places.push({ name: 'Farms', x: farmAt[0], y: farmAt[1] });
  }

  // Power.
  const power = powerOf(settlement, future);
  const powerAt = toward(-Math.PI / 2, core + (power === 'sunlight' ? 80 : 170));
  roads.push(0, 0, powerAt[0], powerAt[1]);
  places.push({ name: 'Power', x: powerAt[0], y: powerAt[1] });
  if (power === 'sunlight') {
    const masts = clamp(Math.ceil(people / 40) + 2, 2, 36);
    for (let i = 0; i < masts; i++) {
      const [sx, sy] = spiral(i);
      add('mast', powerAt[0] + sx * 22, powerAt[1] + sy * 17, 4, 'Solar mast', 'A tall panel that turns all month to follow the sun round the horizon.');
    }
    hire('panels', [powerAt[0] - 14, powerAt[1] + 8], [powerAt[0] + 14, powerAt[1] + 8]);
    hire('weld', [powerAt[0] + 26, powerAt[1] + 14], [powerAt[0] + 28, powerAt[1] + 15]);
  } else {
    const big = power === 'fusion';
    const plants = clamp(Math.ceil(people / (big ? 20000 : 600)), 1, big ? 3 : 6);
    for (let i = 0; i < plants; i++) {
      add(big ? 'fusion' : 'reactor', powerAt[0] + beside(i) * (big ? 56 : 34), powerAt[1], big ? 22 : 8, big ? 'Fusion plant' : 'Fission reactor', big ? 'More power than the town can use.' : 'A small reactor behind a bank of soil, well away from the homes.');
    }
    hire('weld', [powerAt[0] - 20, powerAt[1] + 24], [powerAt[0] - 18, powerAt[1] + 25]);
    // Panels help out where there is sun enough part of the time.
    const panelsAt = toward(-Math.PI * 0.82, core + 60);
    const rows = clamp(Math.ceil(people / 90), 2, 24);
    for (let i = 0; i < rows; i++) add('array', panelsAt[0] + (i % 4) * 17 - 25, panelsAt[1] + Math.floor(i / 4) * 11, 7, 'Solar array', body === 'mars' ? 'Dust settles on it and has to be swept off.' : isPolar(settlement) ? 'The sun here rarely sets, so these still earn their keep beside the reactor.' : 'Dead for the two weeks of every night.');
    hire('panels', [panelsAt[0] - 25, panelsAt[1] + 5], [panelsAt[0] + 20, panelsAt[1] + 5]);
  }

  // The landing field, a safe distance off: exhaust throws gravel.
  const padAt = toward(Math.PI / 2, core + 190);
  const pads = clamp(Math.ceil(people / 1500), 1, 4);
  const fleet = launchWindow(year);
  roads.push(0, 0, padAt[0], padAt[1]);
  places.push({ name: 'Landing field', x: padAt[0], y: padAt[1] });
  for (let i = 0; i < pads; i++) {
    const x = padAt[0] + beside(i) * 58;
    const y = padAt[1];
    add('pad', x, y, 21, 'Landing pad', 'Fused soil, ringed by a berm against the blast.');
    if (gone || !supplied(future)) continue;
    if (body === 'mars') {
      // Ships that came with the last window wait here for the planets to line up again.
      if (fleet.state === 'waiting' || (fleet.state === 'open' && i % 2 === 0)) add('ship', x, y, 5, 'A ship from Earth', 'It came down with the last fleet and is taking on fuel made here for the way back.');
    } else if (u(41, i + Math.floor(year * 6)) < 0.75 || i === 0) add('lander', x, y, 6, 'Cargo lander', 'Three days out from Earth. Medicine, circuit boards, letters and coffee.');
  }
  if (!gone) {
    const ship = parts.some((p) => p.kind === 'ship' || p.kind === 'lander');
    if (ship) {
      hire('cargo', [padAt[0] - 14, padAt[1] + 12], [padAt[0] - 32, padAt[1] - 4]);
      hire('cargo', [padAt[0] + 15, padAt[1] + 14], [padAt[0] + 8, padAt[1] - 20]);
    }
    movers.push({ kind: 'hauler', path: [0, 0, padAt[0], padAt[1] - 26], speed: 7, phase: u(5) * 100, title: ship ? 'A cargo hauler on the pad road' : 'An empty hauler: nothing has come down lately' });
  }

  // Diggings: ice if there is any near, ore otherwise.
  const mineAt = toward(Math.PI, core + 150);
  const digs = site.ice || site.kind === 'mine';
  if (digs) {
    const drills = clamp(Math.ceil(people / 220), 1, 9);
    for (let i = 0; i < drills; i++) {
      const [sx, sy] = spiral(i);
      add('drill', mineAt[0] + sx * 28, mineAt[1] + sy * 22, 6, site.ice ? 'Ice drill' : 'Digger', site.ice ? (body === 'moon' ? 'It warms soil at forty degrees above absolute zero until the water boils off, and catches it.' : 'It bores into the buried glacier and melts it from inside.') : 'It scoops soil for the metals and gases locked in it.');
      if (i < 6) hire('drill', [mineAt[0] + sx * 28 + 9, mineAt[1] + sy * 22 + 5], [mineAt[0] + sx * 28 + 11, mineAt[1] + sy * 22 + 6]);
    }
    roads.push(0, 0, mineAt[0], mineAt[1]);
    places.push({ name: site.ice ? 'Ice works' : 'Diggings', x: mineAt[0], y: mineAt[1] });
    const tankAt = toward(Math.PI * 0.8, core + 36);
    const tanks = clamp(Math.ceil(people / 250), 1, 8);
    for (let i = 0; i < tanks; i++) add('tank', tankAt[0] + (i % 4) * 13, tankAt[1] + Math.floor(i / 4) * 13, 5, 'Tanks', body === 'mars' ? 'Water, oxygen, and methane made from the air for the ships going home.' : 'Water, and the oxygen and hydrogen split from it.');
    if (!gone) {
      const trucks = clamp(Math.ceil(drills / 2), 1, 5);
      for (let i = 0; i < trucks; i++) movers.push({ kind: 'hauler', path: [tankAt[0], tankAt[1], mineAt[0] + i * 6, mineAt[1] + 12 + i * 4], speed: 6 + u(51, i) * 3, phase: u(52, i) * 200, title: site.ice ? 'A hauler bringing ice in' : 'A hauler bringing ore in' });
    }
  }

  const dishAt = toward(-Math.PI * 0.2, core + 90);
  if (site.kind === 'farside') {
    const spread = toward(Math.PI * 0.4, core + 120);
    places.push({ name: 'Antennas', x: spread[0], y: spread[1] });
    for (let i = 0; i < 90; i++) {
      const [sx, sy] = spiral(i);
      add('antenna', spread[0] + sx * 17, spread[1] + sy * 14, 1.5, 'Radio antenna', 'Shielded by the whole Moon from the din of Earth, they listen to the oldest things there are.');
    }
  } else add('dish', dishAt[0], dishAt[1], 6, 'Dish', body === 'moon' ? 'The line home: a second and a quarter each way.' : 'The line home: between three and twenty two minutes each way.');

  // Others about their business.
  const crawl = clamp(Math.floor(people / 300), stage === 'outpost' ? 0 : 1, 8);
  for (let i = 0; i < crawl && !gone; i++) {
    const a = u(61, i) * Math.PI * 2;
    const far = core + 40 + u(62, i) * 120;
    movers.push({ kind: i % 3 === 2 ? 'crawler' : 'buggy', path: [Math.cos(a) * core, Math.sin(a) * core, Math.cos(a) * far, Math.sin(a) * far, Math.cos(a + 0.9) * far, Math.sin(a + 0.9) * far, Math.cos(a) * core, Math.sin(a) * core], speed: i % 3 === 2 ? 2.5 : 5.5, phase: u(63, i) * 300, title: i % 3 === 2 ? 'A pressurised crawler out for days at a time' : 'A rover on an errand' });
  }
  if (gone) {
    movers.push({ kind: 'buggy', path: [core, 10, core, 10], speed: 0, phase: 0, title: 'A rover where it was left' });
  }
  const walkers = clamp(Math.round(Math.sqrt(people) * 0.9), 1, 45);
  for (let i = 0; i < walkers && !gone; i++) {
    const a = u(71, i) * Math.PI * 2;
    const far = core * (0.7 + u(72, i) * 0.8);
    const x = middle[0] + Math.cos(a) * far;
    const y = middle[1] + Math.sin(a) * far;
    hire(i % 5 === 4 ? 'explore' : 'walk', [x, y], [x + (u(73, i) - 0.5) * 44, y + (u(74, i) - 0.5) * 30]);
  }
  return finish(core + 190);

  function finish(reach: number): Outpost {
    // The ground around: craters and stones, but none under what stands.
    const craters: number[] = [];
    const rocks: number[] = [];
    const span = reach * 1.8 + 200;
    const clear = (x: number, y: number, r: number) => parts.every((p) => Math.hypot(p.x - x, p.y - y) > p.r + r);
    for (let i = 0; i < 260; i++) {
      const x = (u(81, i) - 0.5) * 2 * span;
      const y = (u(82, i) - 0.5) * 2 * span;
      const r = 2 + 34 * u(83, i) ** 5;
      if (clear(x, y, r)) craters.push(x, y, r);
    }
    for (let i = 0; i < 700; i++) {
      const x = (u(91, i) - 0.5) * 2 * span;
      const y = (u(92, i) - 0.5) * 2 * span;
      const r = 0.25 + 1.6 * u(93, i) ** 4;
      if (clear(x, y, r)) rocks.push(x, y, r);
    }
    // Beside the Moon's polar rims lies ground the sun has never seen. The diggings are in it.
    let shadow: [number, number, number] | null = null;
    if (isPolar(settlement)) {
      const [x, y] = toward(Math.PI, (visit ? 90 : reach * 0.55) + 190);
      shadow = [x, y, 190 + reach * 0.15];
    }
    return { parts, tubes, roads, movers, workers, craters, rocks, shadow, places, reach };
  }
}

/** Where something that goes to and fro along a path is at a moment, and which way it faces. */
export function along(path: readonly number[], speed: number, phase: number, seconds: number): { x: number; y: number; heading: number; going: boolean } {
  let length = 0;
  for (let i = 0; i + 3 < path.length; i += 2) length += Math.hypot(path[i + 2] - path[i], path[i + 3] - path[i + 1]);
  if (length < 1 || speed <= 0) return { x: path[0], y: path[1], heading: 0, going: false };
  // Out, a pause, back, a pause.
  const pause = 3 * speed;
  const round = 2 * (length + pause);
  let at = (((seconds + phase) * speed) % round + round) % round;
  const back = at >= length + pause;
  if (back) at -= length + pause;
  const going = at < length;
  let far = back ? length - Math.min(at, length) : Math.min(at, length);
  for (let i = 0; i + 3 < path.length; i += 2) {
    const dx = path[i + 2] - path[i];
    const dy = path[i + 3] - path[i + 1];
    const piece = Math.hypot(dx, dy);
    if (far <= piece || i + 5 >= path.length) {
      const t = piece ? Math.min(1, far / piece) : 0;
      return { x: path[i] + dx * t, y: path[i + 1] + dy * t, heading: Math.atan2(back ? -dy : dy, back ? -dx : dx), going };
    }
    far -= piece;
  }
  return { x: path[0], y: path[1], heading: 0, going: false };
}

/** Where a worker is: most of the time at their task, now and then moving between its two ends. */
export function workerAt(worker: Worker, seconds: number): { x: number; y: number; moving: boolean; left: boolean } {
  const walks = worker.task === 'walk' || worker.task === 'cargo' || worker.task === 'panels' || worker.task === 'survey' || worker.task === 'explore' || worker.task === 'farm';
  const [ax, ay] = worker.from;
  const [bx, by] = worker.to;
  if (!walks) return { x: ax, y: ay, moving: false, left: bx < ax };
  const speed = worker.task === 'walk' ? 1.5 : 0.8;
  const spot = along([ax, ay, bx, by], speed, worker.phase, seconds);
  return { x: spot.x, y: spot.y, moving: spot.going, left: Math.cos(spot.heading) < 0 };
}
