/** Where people live and work, from thatch to curtain glass, each in the manner of its builders. */
import { block, type Brush, cone, cylinder, dome, eaves, gable, glazed, glazing, hip, line, type Opening, openings, oval, pane, poly, rect, solid, top, vault } from './draw.ts';
import { roll } from '../shared/rng.ts';
import type { Prop, Weather } from './place.ts';
import { blend, houseStyle, type Style, type Tone, tone } from './style.ts';

const snowed = (t: Tone, snow: boolean): Tone => snow ? { front: blend(t.front, '#f4f6f4', 0.62), side: blend(t.side, '#dfe6ea', 0.55), top: '#fbfcf8' } : t;
/** No two roofs on a street are quite the same age. */
const weathered = (t: Tone, key: number): Tone => {
  const k = key % 4;
  if (k < 2) return t;
  const other = k === 2 ? '#2a2430' : '#f6e7c0';
  return { front: blend(t.front, other, 0.13), side: blend(t.side, other, 0.13), top: blend(t.top, other, 0.13) };
};

function stilts(c: Brush, w: number, d: number, trim: string) {
  top(c, '#4a443055', 0, 0, w, d);
  for (const [x, y] of [[-1, -1], [-w + 1, -w / 2], [d - 1, -d / 2], [d - w, -(w + d) / 2 + 1], [-w / 2, -w / 4], [d / 2, -d / 4]]) rect(c, trim, x - 0.6, y - 7, 1.4, 7);
  c.translate(0, -7);
  top(c, blend(trim, '#c9a56c', 0.5), 0, 1, w + 2, d + 2);
}

function flatTop(c: Brush, w: number, d: number, h: number, style: Style, roof: Tone, key: number) {
  block(c, 0, -h, w + 0.6, d + 0.6, 2, style.wall.front, style.wall.side, style.wall.top);
  top(c, blend(roof.front, style.wall.top, 0.35), 0, -h - 2, w - 2, d - 2);
  if (key % 3 === 0) solid(c, -2, -h - 4, 6, 5, 5, style.wall);
  if (key % 3 === 1) {
    line(c, style.trim, 1, -8, -h - 6, -8, -h - 13, 4, -h - 18, 4, -h - 11);
    poly(c, key % 2 ? style.second : style.accent, -8, -h - 13, 4, -h - 18, 7, -h - 14, -5, -h - 9);
  }
}

/** How far the people who built a house had come, which shows in what it is made of. */
export type Age = 'early' | 'old' | 'industrial' | 'modern' | 'future';
/** What a house has beyond its four walls. */
type Extra = 'none' | 'leanto' | 'porch' | 'wing' | 'clutter';

/** The manner in which this one of the town's houses is built. */
const mannerFor = (style: Style, p: Prop) => houseStyle(style, roll(p.key, 99));

/**
 * The shape of a traditional house, which `house` builds and others paint on afterwards. It follows
 * from the house itself, so no two along a street need be alike.
 */
function shapeOf(style: Style, p: Prop) {
  const key = p.key, rich = p.kind === 'villa', tall = p.kind === 'terrace', primitive = p.kind === 'hut';
  const grow = rich ? 1.22 : 1;
  const w = Math.round((12 + key % 6) * grow), d = Math.round((11 + (key >>> 5) % 6) * grow);
  // Some families have built a second floor.
  const storeys = !primitive && !tall && !rich && roll(key, 91) < 0.22;
  const h = tall ? 15 + key % 7 : rich ? 12 : primitive ? 7 : 8 + (key % 3) + (storeys ? 5 : 0);
  // A round house of several floors would be a tower, so the tall ones are square.
  const family = tall && style.family === 'round' ? (style.cover === 'thatch' ? 'hip' : 'flat') : style.family;
  const round = family === 'round';
  // The ridge and the door of one lie one way, of the next the other.
  const turned = !round && roll(key, 92) < 0.5;
  const usual: Opening = family === 'dome' ? 'arch' : family === 'flat' ? 'slit' : family === 'eaves' ? 'tall' : 'square';
  const form: Opening = usual === 'square' && roll(key, 93) < 0.25 ? 'tall' : usual;
  const pick = roll(key, 94);
  const damp = style.climate === 'rainforest' || style.climate === 'sunny';
  const extra: Extra = round || tall || rich ? 'none' : pick < 0.2 ? 'leanto' : pick < (damp ? 0.55 : 0.34) ? 'porch' : pick < (damp ? 0.64 : 0.46) && !primitive ? 'wing' : pick < 0.74 ? 'clutter' : 'none';
  return { w, d, h, family, round, turned, form, extra, rich, tall, primitive };
}

/** Where smoke leaves a house, from the spot it stands on, before it is scaled up (see `paintProp`). */
export function smokeAt(town: Style, p: Prop): { x: number; y: number } {
  const style = mannerFor(town, p);
  const { w, d, h, family, turned, tall, primitive } = shapeOf(style, p);
  // Some houses have a chimney; the others let the smoke out through the roof.
  if (style.chimney && (family === 'gable' || family === 'step') && !primitive && !tall) return { x: ((w - d) / 2 + d * 0.45) * (turned ? -1 : 1), y: (w + d) / 4 - d * 0.2 - h - 4 * style.pitch - 7 };
  return { x: 0, y: -h - 5 - 3 * style.pitch };
}

/**
 * The walls of a traditional house as `house` builds them, for painting on afterwards: where its
 * nearest corner stands from its spot, before it is scaled up, and how big its faces are. For a
 * house that is `turned`, all of it is to be mirrored about its spot.
 */
export function walls(town: Style, p: Prop) {
  const style = mannerFor(town, p);
  const { w, d, h, round, turned, form, tall } = shapeOf(style, p);
  return { x: (w - d) / 2, y: (w + d) / 4 - (style.stilts && !tall ? 7 : 0), w, d, h, round, turned, form };
}

/** The other way round: the face that is in the light stays the left one when a house is mirrored. */
const mirrored = (t: Tone): Tone => ({ front: t.side, side: t.front, top: t.top });

/** What a people has to build its walls and roof of, which no two households use quite alike. */
function materials(style: Style, p: Prop, age: Age) {
  const key = p.key, primitive = p.kind === 'hut';
  const own = roll(key, 95), cover = roll(key, 96);
  let wall = style.wall.front, roof = style.roof.front;
  if (primitive) {
    if (style.cover !== 'felt') wall = blend(wall, ['#8b6a44', '#9c7d52', '#755a3c', '#a98b66'][key % 4], 0.4);
    roof = blend(roof, ['#bf9c52', '#a98a48', '#8f7a45', '#c9ab68'][(key >>> 2) % 4], style.cover === 'felt' ? 0.14 : 0.4);
    return { wall: tone(wall), roof: weathered(tone(roof), key) };
  }
  const limed = style.walls === 'plaster' || style.walls === 'board';
  if (limed) {
    // Lime takes colour: white for most, ochre, rose or the people's own for some.
    if (own < 0.3) wall = blend(wall, '#fbf5e6', 0.5);
    else if (own < 0.44) wall = blend(wall, '#d9a45e', 0.32);
    else if (own < 0.54) wall = blend(wall, '#c98468', 0.3);
    else if (own < 0.64) wall = blend(wall, style.second, 0.24);
  } else if (own < 0.2) wall = blend(wall, '#f0e2c4', 0.24);
  else if (own < 0.4) wall = blend(wall, '#6e5238', 0.16);
  else if (own < 0.5 && style.walls === 'mud') wall = blend(wall, '#b4744c', 0.26);
  if (style.cover === 'tile' || style.cover === 'grey') {
    // A roof of thatch among the tiles, or of tiles from another kiln.
    if (cover < 0.16 && style.craft !== 'late') roof = blend(roof, '#b39552', 0.75);
    else if (cover < 0.32) roof = blend(roof, '#4f4a4c', 0.25);
    else if (cover < 0.44) roof = blend(roof, '#d08a5c', 0.25);
  }
  const woods = style.way === 'north' || style.way === 'pine' || style.way === 'bark';
  if (age === 'industrial') {
    if (own > (woods ? 0.5 : 0.78)) wall = blend(wall, ['#a8654c', '#94523f', '#b57a55'][key % 3], 0.65);
    if (cover > (woods ? 0.45 : 0.75)) roof = blend(roof, '#4d5663', 0.65);
  } else if (age === 'modern' || age === 'future') {
    if (own > 0.5) wall = blend(wall, ['#f1ede2', '#e8d9c0', '#cfdbe0', '#e6c3ac'][key % 4], 0.7);
    if (cover > 0.55) roof = blend(roof, ['#4a4f55', '#8c9296', '#6e4438'][(key >>> 3) % 3], 0.6);
  }
  return { wall: tone(wall), roof: weathered(tone(roof), key) };
}

/** What walls are made of shows in them: logs, courses of stone, boards or the weave of reeds. */
function grain(c: Brush, style: Style, w: number, d: number, h: number, wall: Tone, key: number) {
  if (style.walls === 'log') for (let y = 2.5; y < h; y += 2.6) line(c, wall.side, 0.7, -w, -w / 2 - y, 0, -y, d, -d / 2 - y);
  else if (style.walls === 'board') for (let y = 2; y < h; y += 2) line(c, blend(wall.side, wall.front, 0.45), 0.5, -w, -w / 2 - y, 0, -y, d, -d / 2 - y);
  else if (style.walls === 'reed' || style.walls === 'timber') {
    for (let i = 2; i < w; i += 2.6) line(c, blend(wall.side, wall.front, 0.4), 0.5, -i, -i / 2, -i, -i / 2 - h);
    for (let i = 2; i < d; i += 2.6) line(c, blend(wall.side, '#2c2a35', 0.12), 0.5, i, -i / 2, i, -i / 2 - h);
  } else if (style.walls === 'stone') {
    for (let i = 0; i < 9; i++) {
      const x = 1 + roll(key, i, 71) * (w - 3), y = 1 + roll(key, i, 72) * (h - 3);
      rect(c, i % 2 ? wall.top : blend(wall.front, '#5c564a', 0.35), -x - 1.6, -x / 2 - y - 1, 2, 1);
    }
  }
}

/** A shed against the side, a porch, a second wing or the things a household leaves about. */
function extras(c: Brush, style: Style, extra: Extra, w: number, d: number, h: number, wall: Tone, roof: Tone, key: number, age: Age) {
  const trim = style.trim;
  if (extra === 'leanto') {
    // Against the far end of the side face, under a single slope.
    c.save();
    c.translate(d + 1, -d / 2 - 0.5);
    const low = Math.max(4, h * 0.6);
    solid(c, 0, 0, 5, 6, low - 1, tone(blend(wall.front, trim, 0.25)));
    poly(c, roof.front, -6, -3 - low - 2, 1, -low + 1.5, 7.5, -3 - low + 1, 0.5, -6 - low - 2.5);
    c.restore();
  } else if (extra === 'porch') {
    const out = 4.5, high = Math.min(h - 1.5, 7);
    for (const i of [1, w / 2, w - 1]) line(c, trim, 1, -i - out, -i / 2 + out / 2, -i - out, -i / 2 + out / 2 - high + 1.5);
    const cover = style.climate === 'sunny' ? '#5f8446' : style.climate === 'rainforest' || age === 'early' ? roof.front : key % 2 ? style.accent : roof.front;
    poly(c, cover, 0, -high - 1.5, -w, -w / 2 - high - 1.5, -w - out - 0.5, -w / 2 - high + 2, -out - 0.5, -high + 2);
    line(c, trim, 0.8, -out - 0.5, -high + 2, -w - out - 0.5, -w / 2 - high + 2);
  } else if (extra === 'clutter') {
    const what = style.climate === 'snow' ? 0 : key % 3 + 1;
    if (what === 0) {
      // Wood stacked against the winter.
      for (let i = 0; i < 4; i++) for (let k = 0; k < 2; k++) oval(c, k ? '#a8825a' : '#8a6642', 4 + i * 2.6, -i * 1.3 - k * 2.2, 1.4, 1.3);
    } else if (what === 1) {
      for (let i = 0; i < 3; i++) {
        oval(c, '#a85f3f', 5 + i * 3, -1 - i * 1.6, 1.7, 2.1);
        rect(c, '#6f4030', 4.4 + i * 3, -4 - i * 1.6, 1.6, 1);
      }
    } else if (what === 2) {
      block(c, 8, -3, 4, 4, 3.5, '#a07c50', '#7f623f', '#bd9a68');
      rect(c, '#d8c48a', 3, -2.5, 3, 2.5);
    } else {
      line(c, '#6b5338', 1, 4, -1, 4, -8);
      oval(c, style.climate === 'desert' ? '#8a9a52' : '#4f7c46', 4, -9, 3, 3.4);
      oval(c, '#638a45', 8, -4, 2.6, 2.2);
    }
  }
}

/** A dwelling of timber, mud, stone or brick: the traditional building of a people. */
export function house(c: Brush, town: Style, p: Prop, weather: Weather, age: Age = 'old') {
  const key = p.key, style = mannerFor(town, p);
  const { w, d, h, family, round, turned, form, extra, rich, tall, primitive } = shapeOf(style, p);
  const snow = weather.temperature < 1 && style.climate !== 'desert';
  let { wall, roof } = materials(style, p, age);
  roof = snowed(roof, snow);
  const glass = age === 'modern' || age === 'future' ? '#55707e' : '#4a5258';
  // Doors and shutters are painted to the household's liking.
  const paint = roll(key, 97);
  const trim = primitive || paint < 0.6 ? style.trim : paint < 0.8 ? style.accent : style.second;
  if (turned) {
    c.scale(-1, 1);
    wall = mirrored(wall);
    roof = mirrored(roof);
  }
  c.translate((w - d) / 2, (w + d) / 4);
  top(c, '#2e2a1c30', 4, 2, w + 1, d + 3);
  if (style.stilts && !tall) stilts(c, w, d, style.trim);
  // A wing and a walled yard mark out a family with means.
  if (rich || extra === 'wing') solid(c, d * 0.75, -d * 0.2, 7, 9, rich ? h - 4 : h - 3, wall);
  if (extra === 'wing' && family !== 'flat' && family !== 'dome') gable(c, 7, 9, h - 3, 4 * style.pitch, roof, wall.front);

  if (round) {
    const r = (w + d) / 4.4, x = (d - w) / 2, y = -(w + d) / 4;
    const height = tall ? h : h + 1;
    cylinder(c, x, y, r, height, wall);
    if (!primitive && key % 4) line(c, key % 8 < 5 ? style.accent : style.second, 2, x - r, y - height + 4, x, y - height + 4 + r * 0.5, x + r, y - height + 4);
    for (let row = 0; row < height - 8; row += 6) for (let k = -1; k <= 1; k++) rect(c, pane(glass), x + k * r * 0.55 - 1, y - height + 7 + row, 2, 3);
    rect(c, pane(blend(trim, '#241a14', 0.5)), x - 3.5 + (key % 3 - 1) * 2.5, y + r * 0.5 - 6, 3.5, 6);
    const point = (style.cover === 'felt' ? 6 : 6 + (key >>> 3) % 6) * style.pitch;
    cone(c, x, y - height, r + 2 + key % 3, point, roof);
    // A knob, a second tier or a smoke hole tops it off.
    if (style.cover === 'felt') oval(c, style.accent, x, y - height - point, 2.4, 1.3);
    else if (primitive) return;
    else if (key % 5 === 1) cone(c, x, y - height - point * 0.6, r * 0.5, point * 0.6, roof);
    else if (key % 5 === 2) oval(c, style.accent, x, y - height - point, 1.6, 2);
    return;
  }

  if (family === 'flat') {
    const lean = tall ? 0.5 : 1.8;
    poly(c, wall.front, 0, 0, -w, -w / 2, -w + lean, -w / 2 - h, -lean * 0.4, -h);
    poly(c, wall.side, 0, 0, d, -d / 2, d - lean, -d / 2 - h, -lean * 0.4, -h);
    top(c, wall.top, 0, -h, w - lean, d - lean);
  } else solid(c, 0, 0, w, d, h, wall);
  if (!tall && !(age === 'industrial' && key % 2)) grain(c, style, w, d, h, wall, key);
  openings(c, w, d, h, glass, trim, form);

  if (family === 'gable') {
    if (style.frame && !primitive && age !== 'industrial' && key % 5 !== 3) {
      for (let i = 1; i < w; i += 5) line(c, style.trim, 0.9, -i, -i / 2, -i, -h - i / 2);
      line(c, style.trim, 0.9, -w, -w / 2 - h * 0.55, 0, -h * 0.55, d, -d / 2 - h * 0.55);
    }
    gable(c, w, d, h, (6 + (key >>> 3) % 6) * style.pitch, roof, style.walls === 'plaster' ? wall.top : wall.front);
    if (style.chimney && !primitive && !tall) solid(c, d * 0.45, -d * 0.2 - h - 4 * style.pitch, 2.4, 2.4, 5, tone('#8e6652'));
  } else if (family === 'eaves') {
    const post = blend(style.accent, '#a8322a', 0.6);
    for (const x of [-w + 0.5, -w * 0.62, -w * 0.3, -0.8]) line(c, post, 1.5, x, x / 2, x, x / 2 - h);
    for (const x of [d * 0.4, d - 0.8]) line(c, post, 1.5, x, -x / 2, x, -x / 2 - h);
    if (tall || (!primitive && key % 6 === 2)) eaves(c, w, d, h * 0.52, 2.5, roof, 3);
    eaves(c, w, d, h, (5 + (key >>> 3) % 5) * Math.max(0.75, style.pitch), roof);
  } else if (family === 'dome') {
    block(c, 0, -h, w + 0.5, d + 0.5, 1.6, wall.front, wall.side, wall.top);
    const x = (d - w) / 2, y = -(w + d) / 4 - h - 1.6, r = Math.min(w, d) * (key % 4 === 0 ? 0.3 : 0.4 + ((key >>> 3) % 3) * 0.07);
    const cap = turned ? mirrored(style.roof) : style.roof;
    // Not every household can pay for a dome of its own.
    if (key % 7 === 3 && !snow) flatTop(c, w, d, h - 0.4, style, roof, key >>> 2);
    else dome(c, x, y, r, snow ? roof : key % 5 === 1 ? tone(blend(cap.front, wall.top, 0.6)) : cap, style.climate === 'snow' ? 1.35 : 1, true);
    if (key % 4 === 0) dome(c, x + d * 0.36, y - d * 0.1 + 2, r * 0.8, roof, 1, true);
  } else if (family === 'flat') {
    for (let i = 3; i < w - 2; i += 4) rect(c, style.trim, -i - 0.5, -h - i / 2 + 2.5, 1.5, 2.5);
    flatTop(c, w, d, h, style, roof, key);
    // Horns of mud at the corners shed what little rain there is, south of the great desert.
    if (style.way === 'sahel' && !primitive) for (const [x, y] of [[0, 0], [-w, -w / 2], [d, -d / 2]]) poly(c, wall.front, x - 1.4, y - h - 1, x, y - h - 6.5, x + 1.4, y - h - 1);
  } else if (family === 'vault') {
    const rise = (6 + (key >>> 3) % 5) * Math.max(0.8, style.pitch * 0.8);
    vault(c, w, d, h - (primitive ? 3 : 1), rise, roof, wall.front);
    const peak = -w / 4 - h - rise + 1;
    if (style.cover === 'bark' || style.cover === 'reed') {
      // Bent poles hold the cover down.
      for (let i = 2.5; i < d; i += 3.4) line(c, blend(roof.front, '#3a2c1e', 0.3), 0.7, i, -i / 2 - h, i - w * 0.2, -i / 2 - h - w * 0.1 - rise * 0.6, i - w / 2, -i / 2 - w / 4 - h - rise);
      return extras(c, style, extra, w, d, h, wall, roof, key, age);
    }
    line(c, style.trim, 1.2, -w / 2 - 3, peak - 4, -w / 2 + 2, peak + 1);
    line(c, style.trim, 1.2, -w / 2 + 3, peak - 4, -w / 2 - 2, peak + 1);
    if (key % 4) oval(c, key % 8 < 5 ? style.accent : style.second, -w / 2, -w / 4 - h + 3, 2, 2);
  } else if (family === 'hip') {
    // Those who can pay for it stand a row of columns before the door.
    if (style.way === 'south' && (rich || key % 5 === 0)) {
      for (let i = 1.5; i < w; i += 3.8) block(c, -i, -i / 2 + 1.2, 1.3, 1.3, h, '#efe8d4', '#bdb49c', '#fff8e4');
    }
    hip(c, w, d, h, (5 + (key >>> 3) % 6) * style.pitch, roof);
  } else {
    // Stepped gables: the front wall climbs above the roof behind it.
    const rise = (7 + (key >>> 3) % 5) * style.pitch;
    gable(c, w, d, h, rise, roof, wall.front);
    for (let k = 0; k < 4; k++) {
      const inset = (w / 2) * (k / 4), y = -h - rise * (k / 3.4);
      for (const x of [-inset - 2.5, -w + inset]) poly(c, wall.front, x + 2.5, (x + 2.5) / 2 + y, x, x / 2 + y, x, x / 2 + y - 4, x + 2.5, (x + 2.5) / 2 + y - 4);
    }
    oval(c, style.wall.top, -w / 2, -w / 4 - h - rise * 0.35, 1.8, 2.2);
  }
  if (tall) {
    line(c, style.wall.top, 1.2, -w, -w / 2 - h * 0.5, 0, -h * 0.5, d, -d / 2 - h * 0.5);
    if (age === 'industrial' && style.chimney) for (let i = 0; i < 3; i++) solid(c, d * (0.2 + i * 0.3), -d * (0.1 + i * 0.15) - h - 2, 2, 2, 5 + (key >>> i) % 3, tone('#8e6652'));
  } else if (key % 3 === 0 && !primitive && extra !== 'porch') {
    poly(c, key % 2 ? style.accent : style.second, 2, -6.5, 9, -10, 11, -7.5, 4, -4);
    line(c, style.trim, 1, 4, -4, 4, 0);
  }
  extras(c, style, extra, w, d, h, wall, roof, key, age);
  if (age === 'future' && key % 2) {
    // Panels on the sunny side of the roof.
    for (let i = 0; i < 2; i++) poly(c, '#2f4a66', -4 - i * 5, -h - 5 - i * 2.5, -1 - i * 5, -h - 3 - i * 2.5, 3 - i * 5, -h - 6 - i * 2.5, -i * 5, -h - 8 - i * 2.5);
  } else if (age === 'modern' && key % 4 === 1) {
    line(c, '#5c6a64', 0.8, d * 0.5, -d * 0.25 - h - 2, d * 0.5, -d * 0.25 - h - 10);
    line(c, '#5c6a64', 0.8, d * 0.5 - 3, -d * 0.25 - h - 9, d * 0.5 + 3, -d * 0.25 - h - 9);
  } else if (age === 'modern' && key % 4 === 2) {
    block(c, d * 0.7, -d * 0.35 - h * 0.35, 1, 4, 3, '#e4e6e2', '#b9bdb9', '#f4f5f2');
  }
}

const SHACKS: readonly (readonly [number, number])[][] = [[[-5, 3], [8, -2]], [[0, 1]], [[-7, 1], [6, -4], [4, 5]], [[3, -3], [-4, 5]]];
/** How the sheds of one household stand: where each is, how big, and which way round the lot lies. */
export function shackPlan(key: number) {
  const kind = Math.floor(roll(key, 94) * SHACKS.length);
  return { kind, boxes: SHACKS[kind], size: SHACKS[kind].length === 1 ? 1.3 : 1, turned: roll(key, 92) < 0.5 };
}

/** How a tent is pitched: how big, and mirrored or not. */
export function tentPitch(key: number) {
  return { size: 0.86 + (key >>> 3) % 4 * 0.1, turned: roll(key, 92) < 0.5 };
}

export function shack(c: Brush, style: Style, p: Prop, early: boolean) {
  const key = p.key;
  // Before industry the poor build with earth, wattle and thatch; after it, with whatever is thrown away.
  const earth = blend(style.wall.front, '#8a6a48', 0.55);
  const walls = early
    ? [earth, blend(earth, '#4a3a28', 0.2), blend(earth, '#e0c89a', 0.2)]
    : ['#a98d6a', '#8c8f86', '#b0815c', '#7f9298', blend(style.wall.front, '#7a6650', 0.5)];
  const thatch = blend('#b89a58', style.roof.front, 0.18);
  const roofs = early
    ? [thatch, blend(thatch, '#5a4426', 0.25), blend(thatch, '#e8d59a', 0.2)]
    : ['#8d9496', '#a8654a', '#6c8592', '#b3a27c', blend(style.roof.front, '#808080', 0.4)];
  const { boxes, size, turned } = shackPlan(key);
  if (turned) c.scale(-1, 1);
  for (const [n, [x, y]] of boxes.entries()) {
    c.save();
    c.translate(x, y);
    c.scale(size, size);
    const w = 7 + (key >>> n) % 4, d = 7 + (key >>> (n + 3)) % 4, h = 5 + (key >>> (n + 5)) % 3;
    const wall = tone(walls[(key >>> (n * 2)) % walls.length]);
    solid(c, 0, 0, w, d, h, wall);
    rect(c, pane('#40342a'), -4.5, -6.5, 2.6, 4.5);
    const roof = roofs[(key >>> (n * 3 + 1)) % roofs.length];
    poly(c, roof, -w - 1.5, -w / 2 - h, 1, -h + 1, d + 1, -d / 2 - h - 2.5, d - w, -(w + d) / 2 - h - 2.5);
    for (let i = 2; i < d; i += 2.5) line(c, blend(roof, '#2c2a30', 0.3), 0.6, i, -i / 2 - h - i * 0.2, i - w, -(w + i) / 2 - h - i * 0.2);
    c.restore();
  }
}

type Modern = 'apartment' | 'office' | 'tower';

function glassSlab(c: Brush, w: number, d: number, h: number, glass: string, line_: string) {
  block(c, 0, 0, w, d, h, glass, blend(glass, '#1d2a3c', 0.35), blend(glass, '#eef6f4', 0.45));
  glazing(c, w, d, h);
  for (let y = 4; y < h; y += 4) line(c, line_, 0.7, -w, -w / 2 - y, 0, -y, d, -d / 2 - y);
  for (let i = 4; i < w; i += 5) line(c, line_, 0.5, -i, -i / 2, -i, -i / 2 - h);
  poly(c, '#ffffff38', -w * 0.75, -w * 0.375 - h * 0.15, -w * 0.45, -w * 0.225 - h * 0.15, -w * 0.15, -w * 0.075 - h * 0.85, -w * 0.45, -w * 0.225 - h * 0.85);
}

/** A block as they are built everywhere: a frame of concrete, brick or glass under a flat roof. */
function plainBlock(c: Brush, style: Style, w: number, d: number, h: number, kind: Modern, glass: string, key: number) {
  const woods = style.way === 'north' || style.way === 'pine' || style.way === 'bark';
  const pick = roll(key, 89);
  if (kind === 'tower' ? pick < 0.5 : kind === 'office' ? pick < 0.45 : false) return glassSlab(c, w, d, h, glass, '#e6efe6');
  const render = woods && pick > 0.6 ? ['#a8604a', '#b5795a', '#9a5a48'][key % 3] : ['#e4ded0', '#d4cdbd', '#dfe2e0', '#e8d7ba', '#cfc6b4'][(key >>> 2) % 5];
  const body = tone(blend(render, style.wall.front, 0.22));
  solid(c, 0, 0, w, d, h, body);
  openings(c, w, d, h, kind === 'office' ? glass : '#4f6a76', body.top, kind === 'office' || key % 3 === 0 ? 'band' : 'square');
  if (kind === 'apartment' && key % 2) {
    // A column of balconies, with the washing and the flower pots of those who live there.
    for (let y = 8; y < h - 2; y += 6) block(c, -w * 0.55, -w * 0.275 - y, 5, 2, 1.4, key % 4 === 1 ? style.accent : body.top, body.side, body.top);
  }
  block(c, 0, -h, w + 0.6, d + 0.6, 1.5, body.top, body.side, blend(body.front, '#8a8c88', 0.4));
  if (kind === 'tower') solid(c, (d - w) / 2, -(w + d) / 4 - h + 1, 5, 5, 5, body);
}

/** Apartment blocks, offices and towers. One in four keeps its people's habits in concrete and glass. */
export function modern(c: Brush, people: Style, p: Prop) {
  const key = p.key, kind = p.kind as Modern;
  // The same manner of building, in this one's own shade.
  const shade = ['#f2ecdc', '#c08a6c', '#8fa3ae', '#b9ad8c', '#d9b46e', '#7d7f86'][Math.floor(roll(key, 95) * 6)];
  const style: Style = { ...people, wall: tone(blend(people.wall.front, shade, 0.42)), roof: tone(blend(people.roof.front, ['#4a4f55', '#a8654a', '#d8d4c4'][(key >>> 3) % 3], roll(key, 96) * 0.45)) };
  const rich = p.quarter === 'rich';
  const h = kind === 'tower' ? 44 + key % 42 : kind === 'office' ? 22 + key % 19 : 13 + key % 17;
  const w = kind === 'tower' ? 13 : 13 + key % 6, d = kind === 'tower' ? 13 : 12 + (key >>> 5) % 6;
  const glass = blend(style.accent, '#a9d5de', kind === 'office' ? 0.55 : 0.68);
  c.translate((w - d) / 2, (w + d) / 4);
  top(c, '#2e2a1c35', 7, 3, w + 3, d + 6);
  const light = '#e6efe6', family = style.family;
  const cx = (d - w) / 2, cy = -(w + d) / 4;
  const plain = roll(key, 88) > (kind === 'apartment' ? 0.3 : 0.2);

  if (plain) plainBlock(c, style, w, d, h, kind, glass, key);
  else if (family === 'gable') {
    const brick = tone(blend(style.wall.front, ['#a8523c', '#b86a45', '#8d4a3c'][key % 3], 0.65));
    if (kind === 'office' && key % 2) return glassSlab(c, w, d, h, glass, light);
    solid(c, 0, 0, w, d, h, brick);
    openings(c, w, d, h, '#f1ead2', '#e8dcc0', 'square');
    if (kind === 'tower') {
      for (let y = 12; y < h; y += 14) line(c, style.wall.top, 1.4, -w, -w / 2 - y, 0, -y, d, -d / 2 - y);
      hip(c, w, d, h, 16, style.roof, 2);
    } else gable(c, w, d, h, 8 * style.pitch, style.roof, brick.front);
  } else if (family === 'eaves') {
    const body = tone(blend('#e9e2d2', style.wall.front, 0.3));
    const post = blend(style.accent, '#a8322a', 0.6);
    if (kind === 'tower') {
      let y = 0;
      for (let tier = 0; tier < 4; tier++) {
        const s = w - tier * 2, th = h / 4.2;
        c.save();
        c.translate(0, -y);
        c.translate(0, -(w - s) / 2);
        solid(c, 0, 0, s, s, th, body);
        openings(c, s, s, th, '#52707c', post, 'tall', false);
        eaves(c, s, s, th, tier === 3 ? 9 : 2, style.roof, 3);
        c.restore();
        y += th;
      }
      return;
    }
    solid(c, 0, 0, w, d, h, body);
    openings(c, w, d, h, kind === 'office' ? glass : '#52707c', post, 'band');
    for (let y = 11; y < h - 4; y += 11) eaves(c, w, d, y, 1, style.roof, 2.5);
    eaves(c, w, d, h, 6, style.roof);
    if (key % 3 === 0) {
      rect(c, '#c43b34', d * 0.55, -d * 0.28 - h + 6, 4, 12);
      for (let n = 0; n < 3; n++) rect(c, pane('#ffe8a0'), d * 0.55 + 1, -d * 0.28 - h + 8 + n * 3.5, 2, 2);
    }
  } else if (family === 'dome') {
    const white = tone(blend('#f3efe4', style.wall.front, 0.15));
    if (kind === 'tower') {
      cylinder(c, cx, cy, 8, h, white);
      for (let y = 5; y < h - 4; y += 6) line(c, pane('#4f7d91'), 2, cx - 8, cy - y, cx, cy - y + 4, cx + 8, cy - y);
      dome(c, cx, cy - h, 9, style.roof, 1.3);
      return;
    }
    solid(c, 0, 0, w, d, h, white);
    openings(c, w, d, h, kind === 'office' ? glass : '#3f6b80', style.roof.front, 'arch');
    block(c, 0, -h, w + 0.5, d + 0.5, 2, style.roof.front, style.roof.side, white.top);
    if (key % 2 === 0) dome(c, cx, cy - h - 2, 5.5, style.roof);
    else solid(c, 0, -h - 4, 6, 6, 4, white);
  } else if (family === 'flat') {
    const earth = tone(blend(['#c9875c', '#d6a56b', '#b87358'][key % 3], style.wall.front, 0.35));
    const steps = kind === 'tower' ? 5 : 3;
    let y = 0;
    for (let tier = 0; tier < steps; tier++) {
      const sw = w - tier * (kind === 'tower' ? 1.6 : 2.8), sd = d - tier * (kind === 'tower' ? 1.6 : 2.8), th = h / steps;
      c.save();
      c.translate((sd - sw - d + w) / 2, -y - (w + d - sw - sd) / 4);
      solid(c, 0, 0, sw, sd, th, earth);
      openings(c, sw, sd, th + 1, kind === 'office' ? glass : '#4d4038', earth.top, kind === 'office' ? 'band' : 'slit', false);
      if (tier < steps - 1) for (let i = 2; i < sw; i += 4) rect(c, '#4f7a3e', -i - 1, -i / 2 - th - 1, 2, 2);
      c.restore();
      y += th;
    }
  } else if (family === 'round') {
    const body = tone(kind === 'apartment' ? blend('#e8dfce', style.wall.front, 0.45) : glass);
    const r = kind === 'tower' ? 8 : 9 + key % 3;
    cylinder(c, cx, cy, r, h, body);
    for (let y = 5; y < h - 2; y += 6) line(c, kind === 'apartment' ? style.accent : light, kind === 'apartment' ? 2.2 : 0.8, cx - r, cy - y, cx, cy - y + r * 0.5, cx + r, cy - y);
    glazed(() => {
      for (let y = 8; y < h - 2; y += 6) for (let k = -2; k <= 2; k++) {
        const seen = pane('');
        if (seen) rect(c, seen, cx + k * r * 0.38 - 1, cy - y + r * (0.46 - Math.abs(k) * 0.14), 2, 2.4);
      }
    });
    cylinder(c, cx, cy - h, r + 1.5, 2.5, style.roof);
    if (kind === 'tower') cone(c, cx, cy - h - 2.5, r * 0.7, 12, style.roof);
  } else if (family === 'vault') {
    const body = tone(blend('#d8dce0', style.wall.front, 0.35));
    if (kind === 'tower') glassSlab(c, w, d, h, glass, light);
    else {
      solid(c, 0, 0, w, d, h, body);
      openings(c, w, d, h, '#42626f', style.accent, 'band');
      poly(c, style.accent, -w, -w / 2, -w + 3, -w / 2 + 1.5, -w + 3, -w / 2 - h + 1.5, -w, -w / 2 - h);
    }
    vault(c, w, d, h, kind === 'tower' ? 11 : 7, style.roof, kind === 'tower' ? glass : body.front);
  } else if (family === 'hip') {
    // Setbacks, pilasters and a mast.
    const stone = tone(blend(['#d9cdb0', '#c9c2b0', '#d0bfa2'][key % 3], style.wall.front, 0.25));
    const steps = kind === 'tower' ? 3 : kind === 'office' ? 2 : 1;
    let y = 0, sw = w, sd = d;
    for (let tier = 0; tier < steps; tier++) {
      const th = h * (steps === 1 ? 1 : tier === 0 ? 0.55 : 0.45 / (steps - 1));
      c.save();
      c.translate((sd - sw - d + w) / 2, -y - (w + d - sw - sd) / 4);
      solid(c, 0, 0, sw, sd, th, stone);
      openings(c, sw, sd, th, kind === 'office' ? glass : '#516570', stone.side, 'tall', tier === 0);
      for (let i = 1; i < sw; i += 4.5) line(c, stone.top, 1, -i, -i / 2, -i, -i / 2 - th);
      if (tier === steps - 1) {
        hip(c, sw, sd, th, steps === 1 ? 5 : 9, style.roof, 1);
        if (steps > 1) line(c, '#d9b65c', 1, (sd - sw) / 2, -(sw + sd) / 4 - th - 8, (sd - sw) / 2, -(sw + sd) / 4 - th - 18);
      }
      c.restore();
      y += th;
      sw -= 3.5;
      sd -= 3.5;
    }
  } else {
    const paints = [style.accent, style.second, style.roof.front, '#e9ddc0', blend(style.accent, '#ffffff', 0.35)];
    if (kind === 'tower') {
      // Boxes stacked off true.
      let y = 0;
      for (let tier = 0; tier < 5; tier++) {
        const th = h / 5, shift = ((key >>> tier) % 3 - 1) * 2.2;
        c.save();
        c.translate(shift, -y);
        solid(c, 0, 0, w, d, th - 1, tone(paints[(key + tier) % paints.length]));
        openings(c, w, d, th + 2, '#33505c', '#fff4d8', 'band', false);
        c.restore();
        y += th;
      }
      return;
    }
    const body = tone(paints[key % paints.length]);
    solid(c, 0, 0, w, d, h, body);
    openings(c, w, d, h, kind === 'office' ? glass : '#33505c', '#fff4d8', 'square');
    for (let y = 8; y < h; y += 6) block(c, 2, -y, 5, 6, 1.3, '#f6efdc', '#bcb6a2', '#fffaea');
    block(c, 0, -h, w + 1, d + 1, 1.4, '#f2ead4', '#b9b19a', '#fff8e4');
  }
  if (rich && kind === 'apartment' && family !== 'eaves') {
    for (let i = 3; i < w; i += 4) oval(c, '#547a43', -i, -i / 2 - h - 1, 2, 2);
  } else if (kind !== 'tower') {
    const on = Math.floor(roll(key, 98) * 5);
    if (on === 0) line(c, '#5c6a64', 1, cx + 2, cy - h - 3, cx + 2, cy - h - 10, cx + 5, cy - h - 11);
    else if (on === 1 && (plain || family === 'gable' || family === 'flat' || family === 'dome' || family === 'step')) {
      // A water tank on legs.
      line(c, '#5c5348', 0.8, cx - 7, cy - h - 2, cx - 7, cy - h - 7);
      line(c, '#5c5348', 0.8, cx - 3, cy - h - 2, cx - 3, cy - h - 7);
      cylinder(c, cx - 5, cy - h - 7, 3.4, 5, tone('#8a6a4c'));
    } else if (on === 2) {
      for (let i = 0; i < 2; i++) block(c, cx - 2 + i * 6, cy - h + 1 - i * 3, 3, 4, 2.4, '#c9ccc8', '#9da19e', '#e4e6e2');
    }
  }
}

export function villaGarden(c: Brush, p: Prop, style: Style) {
  for (let n = 0; n < 3; n++) {
    const x = -19 + n * 19, y = n === 1 ? 13 : 2;
    rect(c, '#6b5338', x - 0.5, y - 5, 1.5, 5);
    oval(c, p.key % 2 ? '#4f7c46' : '#638a45', x, y - 7, 3.6, style.climate === 'snow' ? 6 : 3.6);
  }
}
