import { Biome, type Earth, Flag } from '../shared/earth.ts';
import { cellLat } from '../shared/grid.ts';
import { hashString, mix, roll } from '../shared/rng.ts';
import type { PlaceContext } from '../shared/world.ts';
import type { Site } from './work.ts';

export interface Point {
  u: number;
  v: number;
}
export interface Pixel {
  x: number;
  y: number;
}
export type Building =
  | 'tent'
  | 'hut'
  | 'adobe'
  | 'cottage'
  | 'terrace'
  | 'apartment'
  | 'tower'
  | 'office'
  | 'school'
  | 'hospital'
  | 'station'
  | 'factory'
  | 'kiln'
  | 'market'
  | 'shrine'
  | 'temple'
  | 'hall'
  | 'palace'
  | 'gate'
  | 'wall'
  | 'dock'
  | 'boat'
  | 'ship'
  | 'steamer'
  | 'container'
  | 'field'
  | 'pen'
  | 'mine'
  | 'tree'
  | 'rock'
  | 'fire'
  | 'ruin'
  | 'yard'
  | 'cart'
  | 'well'
  | 'store'
  | 'lamp'
  | 'garden'
  | 'laundry'
  | 'grave';
export interface Prop extends Point {
  kind: Building;
  key: number;
  variant: number;
  label?: string;
}
export interface Weather {
  season: string;
  sky: string;
  dawn: number;
  dusk: number;
  temperature: number;
  weekday: number;
  day: number;
  month: string;
  date: number;
}
export const yearDays = (year: number) => new Date(Date.UTC(2000 + ((Math.floor(year) % 400 + 400) % 400), 1, 29)).getUTCMonth() === 1 ? 366 : 365;

export function conditions(place: PlaceContext, earth: Earth, offset = 0): Weather {
  const year = Math.floor(place.year);
  const localDay = Math.floor((place.year - year) * yearDays(year)) + offset;
  const d = new Date(0);
  d.setUTCFullYear(year, 0, 1 + localDay);
  const day = Math.floor(d.getTime() / 86400000);
  const n = new Date(0);
  n.setUTCFullYear(d.getUTCFullYear(), 0, 1);
  const ordinal = (d.getTime() - n.getTime()) / 86400000;
  const lat = cellLat(place.cell);
  const season = ['Winter', 'Spring', 'Summer', 'Autumn'][(Math.floor(((d.getUTCMonth() + 1) % 12) / 3) + Number(lat < 0) * 2) % 4];
  const declination = 0.409 * Math.sin((ordinal - 80) * 2 * Math.PI / 365.24);
  const hourAngle = Math.acos(Math.max(-1, Math.min(1, -Math.tan(lat * Math.PI / 180) * Math.tan(declination))));
  const halfDay = hourAngle * 720 / Math.PI;
  const key = hashString(place.seed);
  const temperature = Math.round(
    earth.tempMean[place.cell] + (earth.tempWarm[place.cell] - earth.tempCold[place.cell]) * 0.5 *
        Math.cos((ordinal - (lat < 0 ? 20 : 200)) * 2 * Math.PI / 365.24) +
      (roll(key, place.cell, day, 3) - 0.5) * 6,
  );
  const damp = roll(key, place.cell, day, 4) < Math.min(0.65, earth.rain[place.cell] / 3600);
  const sky = damp ? (temperature < 1 ? 'Snow' : 'Rain') : roll(key, place.cell, day, 5) < 0.27 ? 'Cloudy' : 'Clear';
  return {
    season,
    sky,
    temperature,
    dawn: 720 - halfDay,
    dusk: 720 + halfDay,
    day,
    weekday: d.getUTCDay(),
    month: d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }),
    date: d.getUTCDate(),
  };
}

export class Ground {
  readonly key: number;
  readonly biome: number;
  readonly rugged: number;
  readonly water: boolean;
  readonly coast: boolean;
  readonly radius: number;
  readonly props: Prop[] = [];
  readonly sites = new Map<Site, Point[]>();
  readonly paved: boolean;
  readonly modern: boolean;
  readonly industrial: boolean;
  private phase: number;

  constructor(readonly place: PlaceContext, readonly earth: Earth) {
    this.key = mix(hashString(place.seed), place.cell);
    this.phase = roll(this.key, 77) * 6;
    this.biome = earth.biome[place.cell];
    this.rugged = earth.rugged[place.cell] / 255;
    this.coast = Boolean(earth.flags[place.cell] & Flag.Coast) || !(earth.flags[place.cell] & Flag.Land);
    this.water = this.coast || earth.river[place.cell] > 0 || place.transport.port || this.biome === Biome.Lake;
    this.paved = place.techniques.includes('roads') || place.transport.road;
    this.modern = place.techniques.includes('automobile') || place.techniques.includes('computing');
    this.industrial = place.techniques.includes('factories');
    this.radius = !place.population
      ? 0
      : ({ camp: 5, village: 10, town: 16, city: 22, metropolis: 26 }[place.settlement?.kind ?? (place.population > 300 ? 'village' : 'camp')]);
    this.build();
  }
  /**
   * How many people this neighbourhood is drawn with. A cell is 28 km wide, so the census counts
   * far more people than live on these few streets; filling them with everyone makes a mob.
   */
  get capacity(): number {
    const homes = this.sites.get('home')?.length ?? 0;
    const perHome = this.modern ? 16 : this.industrial ? 13 : this.radius <= 5 ? 6 : 9;
    return Math.min(5000, Math.max(30, homes * perHome));
  }
  bank(v: number) {
    return 12 + Math.sin(v * 0.14 + this.phase) * 1.5 + Math.sin(v * 0.31) * 0.7;
  }
  wet(u: number, v: number) {
    if (!this.water) return false;
    if (!(this.earth.flags[this.place.cell] & Flag.Land)) return true;
    const dist = u - this.bank(v);
    return dist > 0 && (this.coast || dist < 3 + this.earth.river[this.place.cell] * 1.4);
  }
  project(u: number, v: number): Pixel {
    const bend = this.modern ? 0.19 : this.paved ? 0.8 : 1.45;
    const a = u + bend * Math.sin(v * 0.27 + this.phase) + .25 * Math.sin(v * .48 + this.phase);
    const b = v + bend * Math.sin(u * 0.24 + this.phase);
    return { x: (a - b) * 16, y: (a + b) * 8 - this.rugged * (10 + 16 * Math.sin(u * 0.24 + v * 0.17) + 7 * Math.cos(v * .22)) };
  }
  site(kind: Site, key: number): Point {
    const candidates = this.sites.get(kind) ?? this.sites.get('square')!;
    return candidates[key % candidates.length];
  }
  private addSite(site: Site, p: Point) {
    const list = this.sites.get(site) ?? [];
    list.push(p);
    this.sites.set(site, list);
  }
  private add(kind: Building, u: number, v: number, site?: Site, label?: string) {
    const key = mix(this.key, Math.round(u * 23), Math.round(v * 23));
    this.props.push({ kind, u, v, key, variant: roll(key, 1), label });
    if (site) this.addSite(site, { u: u + 0.28, v: v + 0.27 });
  }
  private build() {
    const p = this.place;
    const has = (t: PlaceContext['techniques'][number]) => p.techniques.includes(t);
    const camp = this.radius <= 5 && !has('farming');
    const dense = this.radius >= 16;
    const dry = [Biome.Desert, Biome.Steppe, Biome.Mediterranean, Biome.Savanna].some((b) => b === this.biome);
    this.addSite('square', { u: 0.55, v: 0.6 });
    this.addSite('wild', { u: -this.radius - 1, v: 0 });
    if (this.water) {
      for (let v = -Math.max(4, this.radius); v <= Math.max(4, this.radius); v += 1.2) {
        this.addSite('water', { u: this.bank(v) - 0.45, v });
      }
    }
    for (let i = 0; i < 36; i++) {
      const t = roll(this.key, i, 55) * Math.PI * 2;
      const r = this.radius + 1 + roll(this.key, i, 56) * 4;
      const u = Math.cos(t) * r, v = Math.sin(t) * r;
      if (!this.wet(u, v)) this.addSite('wild', { u, v });
    }
    if (p.population > 0) {
      for (let a = -28; a <= 24; a += 4) {
        for (let b = -28; b <= 28; b += 4) {
          const key = mix(this.key, a, b);
          const u = a + 1.8 + (roll(key, 1) - 0.5) * 0.7;
          const v = b + 1.8 + (roll(key, 2) - 0.5) * 0.7;
          const distance = Math.hypot(u + 1, v);
          if (this.wet(u, v) || (this.water && u > this.bank(v) - 1.6)) continue;
          if (distance > this.radius || (a === 0 && b === 0)) {
            if (p.grows.length && distance < this.radius + 8 && distance > this.radius * 0.8 && roll(key, 6) < Math.min(0.94, p.land.farmed * 2 + 0.15)) {
              this.add('field', u, v, 'field', p.grows[key % p.grows.length]);
            }
            continue;
          }
          let kind: Building = camp ? 'tent' : dry && (has('masonry') || has('pottery')) ? 'adobe' : has('masonry') ? 'cottage' : 'hut';
          let site: Site = 'home';
          const near = (x: number, y: number) => a === x && b === y;
          if (p.settlement?.ruined && key % 3 === 0) kind = 'ruin';
          else if ((near(this.water && !dense ? 8 : -4, 0) || (dense && key % 17 === 0)) && has('pottery') && !this.industrial) {
            kind = 'kiln';
            site = 'kiln';
          } else if ((near(0, -4) || (dense && distance > 8 && key % 14 === 0)) && !camp) {
            kind = 'market';
            site = 'market';
          } else if (near(4, -4) && p.faith && p.faith.kind !== 'secular') {
            kind = p.faith.kind === 'ancestral' ? 'shrine' : 'temple';
            site = 'shrine';
          } else if ((near(-4, -8) || (this.modern && distance > 9 && key % 31 === 0)) && has('writing') && p.health.literacy > 0.05) {
            kind = 'school';
            site = 'school';
          } else if ((near(4, 0) || (dense && distance > 12 && key % 37 === 0)) && has('germ-theory')) {
            kind = 'hospital';
            site = 'hospital';
          } else if (near(0, 4) && p.transport.rail) {
            kind = 'station';
            site = 'station';
          } else if ((near(-8, -4) || roll(key, 57) < p.economy.industryShare * .22) && this.industrial && p.economy.industryShare > 0.04) {
            kind = 'factory';
            site = 'mill';
          } else if (near(-8, 4) && (has('copper') || has('iron')) && this.earth.resources[p.cell]) {
            kind = 'mine';
            site = 'mine';
          } else if (near(-4, 4) && p.polity && dense) {
            kind = p.settlement?.capital && !this.modern ? 'palace' : 'hall';
            site = 'hall';
          } else if (near(-8, 0) && p.keeps.length) {
            kind = 'pen';
            site = 'pen';
          } else if (this.modern && dense) {
            if (key % 6 === 0) {
              kind = 'office';
              site = 'office';
            } else kind = key % 7 === 0 && p.land.urban > 0.5 ? 'tower' : 'apartment';
          } else if (dense && (this.industrial || has('printing'))) kind = 'terrace';
          const frontU = u + 0.65, frontV = v + 0.58;
          this.add(kind, frontU, frontV, site);
          if (!camp) {
            this.add('yard', u + 1.25, v + 1.15);
            if (site === 'home' && roll(key, 90) < Math.min(.95, .18 + p.land.urban * .5 + Math.log1p(p.population) / 32)) {
              const sideU = u - 0.8, sideV = v + 0.85;
              const extra = this.modern
                ? (key % 3 === 0 ? 'office' : 'apartment')
                : dense
                ? (this.industrial ? 'terrace' : kind)
                : (key % 2 === 0 ? 'store' : 'garden');
              this.add(extra, sideU, sideV, extra === 'office' ? 'office' : extra === 'garden' || extra === 'store' ? undefined : 'home');
            }
            if (site === 'home' || site === 'office') {
              this.addSite('workshop', { u: frontU + .35, v: frontV + .42 });
              if (has('writing') && key % 3 === 0) this.addSite('office', { u: frontU + .25, v: frontV + .27 });
            }
            if (site === 'home' && key % 4 === 0) this.add('laundry', u + .7, v - .95);
            if (key % 4 === 1 && has('wheel')) this.add('cart', u + 1.61, v + .75);
            if (key % 4 === 2 && !this.modern) this.add('garden', u - 1.0, v - .62);
            if (this.modern || this.industrial) this.add('lamp', u + 1.54, v + 1.3);
            if (key % 7 === 0 && site === 'home') this.add('tree', u + 1.2, v - 1.08);
          }
          if (site === 'home' && key % 3 === 0) this.addSite('workshop', { u: u + 0.8, v: v + 0.6 });
        }
      }
      if (camp) {
        this.add('fire', 0.4, 0.5, 'market');
        for (let i = 0; i < 6; i++) {
          const t = i * Math.PI / 3 + this.phase, r = 3.0 + roll(this.key, i, 70);
          this.add('tent', Math.cos(t) * r, Math.sin(t) * r, 'home');
        }
      } else {
        this.add('well', 1.8, 1.8, 'square');
        this.addSite('market', { u: 1.55, v: 1.26 });
        if (this.radius >= 16) this.add('market', 1.9, 3.0, 'market');
      }
      if (p.strife.plague) this.add('tent', .6, 2.1, 'hospital');
      if (p.strife.famine) this.add('store', 2.4, .6, 'market');
      if (p.strife.war) this.add('store', -1.6, .7, 'hall');
      if (has('pottery') && !this.sites.has('kiln')) {
        const v = 1.5, u = this.water ? this.bank(v) - 1.4 : -this.radius * .45;
        this.add('kiln', u, v, 'kiln');
      }
      if (p.faith && p.faith.kind !== 'secular' && !this.sites.has('shrine')) this.add('shrine', -0.5, 2.4, 'shrine');
      if (p.keeps.length && !this.sites.has('pen')) this.add('pen', -4.8, 2, 'pen');
      if (p.grows.length && !this.sites.has('field')) this.add('field', -this.radius - 1, -3, 'field', p.grows[0]);
      for (let i = 0; i < 8; i++) {
        const u = -this.radius - .6 - (i % 2) * .7, v = 2 + Math.floor(i / 2) * .9;
        this.add('grave', u, v, 'burial');
      }
      if (p.settlement?.walled) {
        for (let b = -this.radius + 1; b < this.radius; b += 2) this.add(Math.abs(b) <= 1 ? 'gate' : 'wall', -this.radius + 1, b);
        for (let a = -this.radius + 3; a < Math.min(10, this.radius); a += 2) this.add(Math.abs(a) <= 1 ? 'gate' : 'wall', a, -this.radius + 1);
      }
      if (p.transport.port) {
        for (let k = -2; k <= 2; k++) {
          const v = k * 3.3;
          this.add('dock', this.bank(v) - 0.3, v);
          this.add('store', this.bank(v) - .85, v - .5, 'dock');
          this.addSite('dock', { u: this.bank(v) + 0.3, v });
          this.add(
            k === -1 ? 'boat' : has('containers') ? 'container' : has('steam') ? 'steamer' : has('sail') ? 'ship' : 'boat',
            this.bank(v) + 2.4 + (k & 1),
            v + 1,
          );
        }
      } else if (this.water && has('boats')) this.add('boat', this.bank(3) + 1.3, 3);
    }
    const forest = Math.min(0.93, Math.max(0.06, p.land.forest));
    for (let i = 0; i < 5400; i++) {
      const u = roll(this.key, i, 61) * 90 - 45, v = roll(this.key, i, 62) * 90 - 45;
      if (this.wet(u, v)) continue;
      const d = Math.hypot(u + 1, v);
      if (d < this.radius + (p.grows.length ? 7 : 1)) {
        if (d < this.radius && this.radius > 5 && i % 36 === 0 && Math.abs(u % 4) > 0.8 && Math.abs(v % 4) > 0.8) this.add('tree', u, v);
        continue;
      }
      const grove = 0.55 + Math.sin(u * 0.33) * Math.sin(v * 0.27) * 0.45;
      if (roll(this.key, i, 63) < forest * grove) this.add('tree', u, v);
      else if (i % 24 === 0) this.add('rock', u, v);
    }
  }
}
