import { Biome } from '../shared/earth.ts';
import { mix, roll } from '../shared/rng.ts';
import type { Brush } from './art.ts';
import { paintProp, poly } from './art.ts';
import type { Ground, Weather } from './place.ts';

export const MAP_W = 3000, MAP_H = 1560;
export function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
const rgb = (r: number, g: number, b: number) => 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';
function palette(g: Ground, w: Weather) {
  if (w.temperature < -2 && w.season === 'Winter') return [200, 206, 182];
  if (g.biome === Biome.Desert) return [207, 183, 130];
  if (g.biome === Biome.Steppe || g.biome === Biome.Savanna) return [176, 165, 109];
  if (g.biome === Biome.Mediterranean) return [168, 168, 112];
  if (g.biome === Biome.Tundra || g.biome === Biome.Alpine) return [151, 157, 126];
  if (g.biome === Biome.Jungle) return [122, 151, 98];
  return w.season === 'Autumn' ? [159, 157, 103] : [145, 161, 106];
}
function band(c: Brush, g: Ground, u: number, v: number, alongU: boolean, length: number, width: number, color: string, offset = 0) {
  const at = (d: number, s: number) => g.project(u + (alongU ? d : s + offset), v + (alongU ? s + offset : d));
  const a = at(0, -width), b = at(length, -width), d = at(length, width), e = at(0, width);
  poly(c, color, a.x, a.y, b.x, b.y, d.x, d.y, e.x, e.y);
}
export function paintGround(g: Ground, weather: Weather) {
  const layer = canvas(MAP_W, MAP_H), c = layer.getContext('2d')!;
  const [r, gr, b] = palette(g, weather);
  c.fillStyle = rgb(r, gr, b);
  c.fillRect(0, 0, MAP_W, MAP_H);
  c.translate(MAP_W / 2, MAP_H / 2);
  const shore = g.water;
  for (let u = -80; u < 81; u++) {
    for (let v = -80; v < 81; v++) {
      const a = g.project(u, v);
      if (Math.abs(a.x) > MAP_W / 2 + 32 || Math.abs(a.y) > MAP_H / 2 + 24) continue;
      const wet = shore && g.wet(u + .5, v + .5);
      const dist = Math.abs(u - g.bank(v));
      const shoreTile = shore && !wet && dist < 1.6;
      const h = Math.sin(u * .15 + Math.cos(v * .12)) * 2.4 + Math.sin(v * .34 + u * .16) * 1.8;
      const key = mix(g.key, u, v);
      const relief = g.rugged * (9 * Math.cos(u * .24 + v * .17) - 5 * Math.sin(v * .22));
      const noise = h + relief + (roll(key, 1) - .5) * 1.2;
      const urban = g.radius > 5 && Math.hypot(u + 1, v) < g.radius && !wet;
      const color = wet
        ? rgb(84 + noise + Math.max(0, 5 - dist) * 4, 137 + noise + Math.max(0, 5 - dist) * 3, 144 + noise + Math.max(0, 5 - dist) * 2)
        : shoreTile
        ? rgb(193 + noise, 183 + noise, 140 + noise)
        : urban
        ? rgb(r * .51 + 92 + noise * 1.1, gr * .51 + 85 + noise, b * .51 + 62 + noise)
        : rgb(r + noise * 2, gr + noise * 1.7, b + noise * 1.4);
      const right = g.project(u + 1, v), bottom = g.project(u + 1, v + 1), left = g.project(u, v + 1);
      poly(c, color, a.x, a.y - 0.8, right.x + 1, right.y, bottom.x, bottom.y + 1, left.x - 1, left.y);
      const d = g.project(u + roll(key, 2), v + roll(key, 3));
      if (wet && key % 3 !== 0) {
        c.fillStyle = key % 5 === 0 ? '#d1d6b17a' : '#aac6b970';
        c.fillRect(d.x, d.y, 2 + key % 7, 1);
      } else if (!wet && key % 4 !== 0) {
        c.fillStyle = urban ? '#82795136' : '#6f794742';
        c.fillRect(d.x, d.y, 1 + key % 3, 1);
        if (!urban) {
          c.fillRect(d.x + 1, d.y - 1, 1, 1);
          c.fillStyle = '#ded39b68';
          c.fillRect(d.x + 3, d.y, 2, 1);
        }
      }
    }
  }
  if (shore && (g.earth.flags[g.place.cell] & 1)) {
    const riverWidth = 3 + g.earth.river[g.place.cell] * 1.4;
    const strip = (a: number, b: number, color: string) => {
      c.beginPath();
      for (let v = -83; v <= 83; v += .5) {
        const pt = g.project(g.bank(v) + a, v);
        if (v === -83) c.moveTo(pt.x, pt.y);
        else c.lineTo(pt.x, pt.y);
      }
      for (let v = 83; v >= -83; v -= .5) {
        const pt = g.project(g.bank(v) + b, v);
        c.lineTo(pt.x, pt.y);
      }
      c.closePath();
      c.fillStyle = color;
      c.fill();
    };
    strip(-.5, .9, '#c6ba8f');
    strip(-.08, .95, '#b5c3a7');
    strip(.10, .99, '#83aaaa');
    strip(.36, 1.05, '#64959a');
    if (!g.coast) {
      strip(riverWidth - .8, riverWidth + .5, '#c6ba8f');
      strip(riverWidth - .85, riverWidth + .05, '#92b4ac');
      strip(riverWidth - 1.05, riverWidth - .28, '#639599');
    }
    for (let i = 0; i < 1800; i++) {
      const v = roll(g.key, i, 13) * 120 - 60, u = g.bank(v) + roll(g.key, i, 14) * 2.1 - .58;
      const p = g.project(u, v);
      c.fillStyle = u < g.bank(v) ? '#aa9d73' : '#c6d5bd';
      c.fillRect(p.x, p.y, 1 + i % 4, 1);
    }
  }
  for (const p of g.props) {
    if (p.kind === 'yard' || p.kind === 'field') {
      const a = g.project(p.u, p.v);
      c.save();
      c.translate(Math.round(a.x), Math.round(a.y));
      paintProp(c, g, p, weather);
      c.restore();
    }
  }
  if (g.radius > 0 && g.radius <= 5) {
    const hearth = g.project(.4, .5);
    for (const tent of g.props.filter((q) => q.kind === 'tent')) {
      const end = g.project(tent.u, tent.v);
      c.beginPath();
      c.moveTo(hearth.x, hearth.y);
      c.quadraticCurveTo(end.x * .52 + 5, end.y * .45 + 4, end.x, end.y);
      c.strokeStyle = '#b9ac7e';
      c.lineWidth = 3;
      c.stroke();
    }
  }
  if (g.radius > 5) {
    const R = g.radius + 2, camp = R <= 7;
    for (let lane = -32; lane <= 32; lane += 4) {
      for (let t = -32; t < 32; t += .75) {
        if (Math.hypot(lane, t) > R || (camp && lane !== 0)) continue;
        for (const along of [false, true]) {
          const u = along ? t : lane, v = along ? lane : t;
          if (g.wet(u, v) || (g.water && u > g.bank(v) - .5)) continue;
          const major = lane === 0;
          const width = camp ? .19 : major ? (g.modern ? .57 : .32) : g.modern ? .33 : .20;
          const paving = g.modern && g.paved;
          const edge = paving ? '#c3bca4' : g.paved ? '#aa9b79' : '#b8a47a';
          band(c, g, u, v, along, .84, width + .14, edge);
          band(c, g, u, v, along, .84, width, paving ? '#85877e' : g.paved ? '#c5b799' : '#d0bb92');
          if (paving && major && Math.floor(t * 4) % 6 === 0) band(c, g, u, v, along, .36, .025, '#d7cba2');
          if (!paving && !camp && Math.floor(t * 4) % 3 === 0) band(c, g, u, v, along, .37, .025, '#af9f80', width * .47);
        }
      }
    }
    if (g.place.transport.rail) {
      for (let v = -32; v < 32; v += .5) {
        if (g.wet(4, v)) continue;
        band(c, g, 4, v, false, .55, .31, '#9b9380');
        band(c, g, 4, v, false, .095, .34, '#776e5c');
        band(c, g, 4, v, false, .56, .035, '#5d655e', -.21);
        band(c, g, 4, v, false, .56, .035, '#d2c8a9', .21);
      }
    }
  }
  return layer;
}
