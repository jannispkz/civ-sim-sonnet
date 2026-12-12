/**
 * Looks over what lies under the camera when it is above the streets: a scatter of points across the
 * screen, the land, the sky and the history under each, and whatever passes or is fought near the
 * middle. It only ever looks.
 */
import type { Camera } from '../atlas/camera.ts';
import type { Weather } from '../street/place.ts';
import { Biome, type Earth } from '../shared/earth.ts';
import { cellAreaKm2, cellAt, cellLat, cellLon } from '../shared/grid.ts';
import { battlesNow } from '../shared/war.ts';
import { type Route, type RouteKind, Strife, type WorldSnapshot } from '../shared/world.ts';
import { type Aloft, felt, NOTHING } from './aloft.ts';
import { clamp01, smooth } from './dsp.ts';
import { BIRDS, heard, type View } from './mix.ts';

export interface Surveyed {
  readonly earth: Earth;
  readonly camera: Camera;
  readonly shown: WorldSnapshot;
  /** The minute of the day. */
  readonly minute: number;
  /** The longitude where it is that time: the sun is further on to the east of it. Absent where it is that time everywhere. */
  readonly meridian?: number;
  /** The weather of a cell on the day on show. */
  sky(cell: number): Weather;
}

/** The minute of the day at one longitude when it is `minute` at another: the sun takes four minutes to a degree. */
export function hourAt(minute: number, from: number, to: number): number {
  const east = ((((to - from + 180) % 360) + 360) % 360) - 180;
  return (((minute + east * 4) % 1440) + 1440) % 1440;
}

const COLUMNS = 9;
const ROWS = 7;

const YEAR: Record<string, number> = { Spring: 1.2, Summer: 1, Autumn: 0.6, Winter: 0.22 };

/** What a sample of the view adds to a share, and the side it lies to. */
class Tally {
  private sum = 0;
  private side = 0;

  add(amount: number, pan: number): void {
    this.sum += amount;
    this.side += amount * pan;
  }

  over(total: number): [share: number, pan: number] {
    return [total > 0 ? this.sum / total : 0, this.sum > 0 ? this.side / this.sum : 0];
  }
}

/** The strongest of what is near, and where it is. */
interface Most {
  gain: number;
  pan: number;
}

const strongest = (best: Most, gain: number, pan: number) => {
  if (gain <= best.gain) return;
  best.gain = gain;
  best.pan = pan;
};

/** The lines of travel passing near the middle of the view, each kind by its nearest. */
function passing(routes: readonly Route[], lon: number, lat: number, reach: number): Record<RouteKind, Most> {
  const found = {} as Record<RouteKind, Most>;
  for (const kind of ['track', 'road', 'rail', 'sea', 'air', 'maglev', 'space'] as const) found[kind] = { gain: 0, pan: 0 };
  const k = Math.max(0.34, Math.cos((lat * Math.PI) / 180));
  const round = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
  for (const route of routes) {
    const p = route.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = round(p[i] - lon) * k;
      const ay = p[i + 1] - lat;
      const dx = round(p[i + 2] - p[i]) * k;
      const dy = p[i + 3] - p[i + 1];
      const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const x = ax + dx * t;
      const distance = Math.hypot(x, ay + dy * t);
      if (distance >= reach) continue;
      strongest(found[route.kind], (1 - distance / reach) * (0.4 + 0.6 * route.weight), Math.max(-1, Math.min(1, x / reach)) * 0.8);
    }
  }
  return found;
}

const engined = new WeakMap<readonly Route[], boolean>();

export function survey(source: Surveyed, view: Pick<View, 'width' | 'height' | 'focus'>): Aloft {
  const { earth, camera, shown, meridian } = source;
  const cells = shown.cells;
  const out: Aloft = { ...NOTHING };

  const water = new Tally(), river = new Tally(), rain = new Tally(), settled = new Tally(), lit = new Tally(), war = new Tally(), plague = new Tally(), famine = new Tally();
  let total = 0, skies = 0;
  let forest = 0, bare = 0, songbirds = 0, jungleBirds = 0, jungle = 0, grass = 0, sunny = 0, farmed = 0;
  let snow = 0, cloudy = 0, chill = 0, day = 0, chorus = 0, warm = 0, hot = 0;
  // The year as the sky over the middle has it, for the birds of the samples that look at no sky.
  let season = 'Summer';
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      const x = ((column + 0.5) / COLUMNS) * view.width;
      const y = ((row + 0.5) / ROWS) * view.height;
      const at = heard(view, x, y, 1.6);
      if (at.gain <= 0) continue;
      const world = camera.see(x, y);
      if (!world || Math.abs(world[1]) > 90) continue;
      const cell = cellAt(world[0], world[1]);
      const w = at.gain;
      total += w;

      // Every other point looks at the sky: enough to tell how much of the view it is raining on.
      if ((row + column) % 2 === 0) {
        const weather = source.sky(cell);
        const minute = meridian === undefined ? source.minute : hourAt(source.minute, meridian, world[0]);
        season = weather.season;
        skies += w;
        if (weather.sky === 'Rain') rain.add(w, at.pan);
        else if (weather.sky === 'Snow') snow += w;
        else if (weather.sky === 'Cloudy') cloudy += w;
        chill += w * (weather.season === 'Winter' ? 1 : weather.season === 'Autumn' ? 0.7 : 0);
        day += w * smooth(weather.dawn - 40, weather.dawn + 30, minute) * (1 - smooth(weather.dusk - 10, weather.dusk + 60, minute));
        chorus += w * smooth(weather.dawn - 50, weather.dawn, minute) * (1 - smooth(weather.dawn + 80, weather.dawn + 190, minute));
        warm += w * clamp01((weather.temperature - 9) / 9);
        hot += w * clamp01((weather.temperature - 22) / 6);
      }

      const biome = earth.biome[cell];
      if (biome === Biome.Ocean || biome === Biome.Lake || (cells.flood?.[cell] ?? 0) > 160) {
        water.add(w, at.pan);
        continue;
      }
      if (earth.river[cell] > 0) river.add(w * (0.4 + 0.2 * earth.river[cell]), at.pan);
      const wooded = (cells.forest[cell] ?? 0) / 255;
      forest += w * wooded;
      if (biome === Biome.Desert || biome === Biome.Steppe || biome === Biome.Tundra || biome === Biome.Ice || biome === Biome.Alpine) bare += w;
      const voice = w * Math.min(1.4, (BIRDS[biome] ?? 0) + wooded * 0.3);
      if (biome === Biome.Jungle) {
        jungle += w;
        jungleBirds += voice;
      } else songbirds += voice * (biome === Biome.Savanna ? 0.8 : (YEAR[season] ?? 1));
      if (biome === Biome.Grassland || biome === Biome.Steppe) grass += w;
      if (biome === Biome.Mediterranean || biome === Biome.Savanna) sunny += w;
      farmed += w * ((cells.farmed[cell] ?? 0) / 255);

      // A hundred to the square kilometre is thickly settled; a band of foragers is hardly there.
      settled.add(w * clamp01(Math.log10(1 + (cells.population[cell] ?? 0) / cellAreaKm2(cell)) / 2), at.pan);
      lit.add(w * clamp01((cells.light[cell] ?? 0) / 170), at.pan);
      const strife = cells.strife[cell] ?? 0;
      if (strife & Strife.War) war.add(w, at.pan);
      if (strife & Strife.Plague) plague.add(w, at.pan);
      if (strife & Strife.Famine) famine.add(w, at.pan);
    }
  }
  if (total <= 0) return out;

  [out.water, out.waterPan] = water.over(total);
  [out.river, out.riverPan] = river.over(total);
  [out.settled, out.settledPan] = settled.over(total);
  [out.lit, out.litPan] = lit.over(total);
  [out.plague, out.plaguePan] = plague.over(total);
  [out.famine, out.faminePan] = famine.over(total);
  const [fighting, fightingPan] = war.over(total);
  out.war = fighting;
  // Where sea and land are both in view there is a shore between them.
  out.shore = clamp01(4 * out.water * (1 - out.water) - 0.15);
  out.shorePan = out.waterPan;
  out.forest = forest / total;
  out.bare = bare / total;
  out.songbirds = songbirds / total;
  out.jungleBirds = jungleBirds / total;
  out.jungle = jungle / total;
  out.grass = grass / total;
  out.sunny = sunny / total;
  out.farmed = farmed / total;
  if (skies > 0) {
    [out.rain, out.rainPan] = rain.over(skies);
    out.snow = snow / skies;
    out.cloudy = cloudy / skies;
    out.chill = chill / skies;
    out.day = day / skies;
    out.chorus = chorus / skies;
    out.warm = warm / skies;
    out.hot = hot / skies;
  }

  const [lon, lat] = camera.toWorld(view.focus[0], view.focus[1]);
  const reach = Math.min(25, (0.45 * Math.max(view.width, view.height)) / camera.px);
  const near = passing(shown.routes, lon, lat, reach);
  const take = (key: 'rail' | 'air' | 'seaway' | 'maglev' | 'space', from: Most) => {
    out[key] = from.gain;
    out[`${key}Pan`] = from.pan;
  };
  take('rail', near.rail);
  take('air', near.air);
  take('seaway', near.sea);
  take('maglev', near.maglev);
  take('space', near.space);
  out.roads = near.road.gain > 0 || near.rail.gain > 0 || out.lit > 0.05 ? 1 : 0;
  let engines = engined.get(shown.routes);
  if (engines === undefined) engined.set(shown.routes, (engines = shown.routes.some((route) => route.kind === 'rail')));
  out.engines = engines ? 1 : 0;

  /** How loud and where a cell of the world is heard, if it can be seen at all. */
  const hear = (cell: number, carry: number) => {
    const spot = camera.locate(cellLon(cell), cellLat(cell));
    return spot.facing > 0 ? heard(view, spot.x, spot.y, carry) : { pan: 0, gain: 0 };
  };

  // The nearest town. The list can be thousands long, so what is far off is passed over cheaply.
  const town: Most = { gain: 0, pan: 0 };
  for (const city of shown.cities) {
    if (city.ruined || Math.abs(cellLat(city.cell) - lat) > reach) continue;
    const away = Math.abs(((cellLon(city.cell) - lon + 540) % 360) - 180);
    if (away > reach * 3) continue;
    const at = hear(city.cell, 0.9);
    strongest(town, at.gain * clamp01(Math.log10(Math.max(1, city.population)) / 4.5), at.pan);
  }
  out.town = town.gain;
  out.townPan = town.pan;

  // The fighting that can be seen, by its weapons; and a war with no battle in view, by the land's own.
  const drums: Most = { gain: 0, pan: 0 };
  const guns: Most = { gain: 0, pan: 0 };
  for (const battle of battlesNow(shown.battles, shown.year)) {
    const at = hear(battle.cell, 1.4);
    strongest(battle.arms === 'bronze' || battle.arms === 'iron' || !battle.arms ? drums : guns, at.gain, at.pan);
  }
  const unseen = felt(fighting) * 0.7;
  if (unseen > 0 && drums.gain < 0.1 && guns.gain < 0.1) strongest(out.lit > 0.08 ? guns : drums, unseen, fightingPan);
  out.drums = drums.gain;
  out.drumsPan = drums.pan;
  out.guns = guns.gain;
  out.gunsPan = guns.pan;
  return out;
}

/** Eases what is heard of one view into the next, `share` of the way. */
export function eased(from: Aloft | null, to: Aloft, share: number): Aloft {
  if (!from) return { ...to };
  const out = { ...from };
  for (const key of Object.keys(NOTHING) as (keyof Aloft)[]) out[key] += (to[key] - out[key]) * share;
  return out;
}
