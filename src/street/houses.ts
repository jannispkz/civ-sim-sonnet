/** Where people live and work, from thatch to curtain glass, each in the manner of its builders. */
import { block, type Brush, cone, cylinder, dome, eaves, gable, glazed, glazing, hip, line, type Opening, openings, oval, pane, poly, rect, solid, top, vault } from './draw.ts';
import type { Prop, Weather } from './place.ts';
import { blend, type Style, type Tone, tone } from './style.ts';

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

/** Where smoke leaves a house, from the spot it stands on, before it is scaled up (see `paintProp`). */
export function smokeAt(style: Style, p: Prop): { x: number; y: number } {
  const key = p.key, rich = p.kind === 'villa', tall = p.kind === 'terrace', primitive = p.kind === 'hut';
  const grow = rich ? 1.22 : 1;
  const w = Math.round((12 + key % 6) * grow), d = Math.round((11 + (key >>> 5) % 6) * grow);
  const h = tall ? 15 + key % 7 : rich ? 12 : primitive ? 7 : 8 + (key % 3);
  // A gabled house has its chimney; the others let the smoke out through the roof.
  if (style.family === 'gable' && !primitive && !tall) return { x: (w - d) / 2 + d * 0.45, y: (w + d) / 4 - d * 0.2 - h - 4 * style.pitch - 7 };
  return { x: 0, y: -h - 5 - 3 * style.pitch };
}

/**
 * The walls of a traditional house as `house` builds them, for painting on afterwards: where its
 * nearest corner stands from its spot, before it is scaled up, and how big its faces are.
 */
export function walls(style: Style, p: Prop) {
  const key = p.key, rich = p.kind === 'villa', tall = p.kind === 'terrace', primitive = p.kind === 'hut';
  const grow = rich ? 1.22 : 1;
  const w = Math.round((12 + key % 6) * grow), d = Math.round((11 + (key >>> 5) % 6) * grow);
  const h = tall ? 15 + key % 7 : rich ? 12 : primitive ? 7 : 8 + (key % 3);
  const family = primitive && (style.family === 'dome' || style.family === 'step' || style.family === 'hip') ? 'gable' : style.family;
  const round = family === 'round' && !(tall && key % 3 === 0);
  const form: Opening = family === 'dome' ? 'arch' : family === 'flat' ? 'slit' : family === 'eaves' ? 'tall' : 'square';
  return { x: (w - d) / 2, y: (w + d) / 4 - (style.stilts && !tall ? 7 : 0), w, d, h, round, form };
}

/** A dwelling of timber, mud, stone or brick: the traditional building of a people. */
export function house(c: Brush, style: Style, p: Prop, weather: Weather) {
  const key = p.key, rich = p.kind === 'villa', tall = p.kind === 'terrace';
  const primitive = p.kind === 'hut';
  const snow = weather.temperature < 1 && style.climate !== 'desert';
  let wall = style.wall, roof = weathered(style.roof, key);
  if (primitive) {
    wall = tone(blend(style.wall.front, '#8b6a44', 0.55));
    roof = weathered(tone(blend(style.roof.front, '#bf9c52', 0.68)), key);
  } else if (style.family === 'step' && key % 3 === 1) wall = tone(blend(style.wall.front, style.second, 0.5));
  else if (key % 5 === 4) wall = tone(blend(style.wall.front, '#f4ecd8', 0.2));
  roof = snowed(roof, snow);
  const glass = '#4a5258', trim = style.trim;
  const grow = rich ? 1.22 : 1;
  const w = Math.round((12 + key % 6) * grow), d = Math.round((11 + (key >>> 5) % 6) * grow);
  const h = tall ? 15 + key % 7 : rich ? 12 : primitive ? 7 : 8 + (key % 3);
  c.translate((w - d) / 2, (w + d) / 4);
  top(c, '#2e2a1c30', 4, 2, w + 1, d + 3);
  if (style.stilts && !tall) stilts(c, w, d, trim);
  // A wing and a walled yard mark out a family with means.
  if (rich) solid(c, d * 0.75, -d * 0.2, 7, 9, h - 4, wall);

  const family = primitive && (style.family === 'dome' || style.family === 'step' || style.family === 'hip') ? 'gable' : style.family;
  if (family === 'round' && !(tall && key % 3 === 0)) {
    const r = (w + d) / 4.4, x = (d - w) / 2, y = -(w + d) / 4;
    const height = tall ? h : h + 1;
    cylinder(c, x, y, r, height, wall);
    if (!primitive) line(c, style.accent, 2, x - r, y - height + 4, x, y - height + 4 + r * 0.5, x + r, y - height + 4);
    for (let row = 0; row < height - 8; row += 6) for (let k = -1; k <= 1; k++) rect(c, pane(glass), x + k * r * 0.55 - 1, y - height + 7 + row, 2, 3);
    rect(c, pane(blend(trim, '#241a14', 0.5)), x - 3.5, y + r * 0.5 - 6, 3.5, 6);
    cone(c, x, y - height, r + 3, (9 + key % 5) * style.pitch + (style.climate === 'desert' ? 4 : 0), roof);
    return;
  }

  const { form } = walls(style, p);
  if (family === 'flat') {
    const lean = tall ? 0.5 : 1.8;
    poly(c, wall.front, 0, 0, -w, -w / 2, -w + lean, -w / 2 - h, -lean * 0.4, -h);
    poly(c, wall.side, 0, 0, d, -d / 2, d - lean, -d / 2 - h, -lean * 0.4, -h);
    top(c, wall.top, 0, -h, w - lean, d - lean);
  } else solid(c, 0, 0, w, d, h, wall);
  openings(c, w, d, h, glass, trim, form);

  if (family === 'gable') {
    if (!primitive) {
      for (let i = 1; i < w; i += 5) line(c, trim, 0.9, -i, -i / 2, -i, -h - i / 2);
      line(c, trim, 0.9, -w, -w / 2 - h * 0.55, 0, -h * 0.55, d, -d / 2 - h * 0.55);
    }
    gable(c, w, d, h, (7 + key % 4) * style.pitch, roof, primitive ? wall.front : style.wall.top);
    if (!primitive && !tall) solid(c, d * 0.45, -d * 0.2 - h - 4 * style.pitch, 2.4, 2.4, 5, tone('#8e6652'));
  } else if (family === 'eaves') {
    const post = blend(style.accent, '#a8322a', 0.6);
    for (const x of [-w + 0.5, -w * 0.62, -w * 0.3, -0.8]) line(c, post, 1.5, x, x / 2, x, x / 2 - h);
    for (const x of [d * 0.4, d - 0.8]) line(c, post, 1.5, x, -x / 2, x, -x / 2 - h);
    if (tall) eaves(c, w, d, h * 0.52, 2.5, roof, 3);
    eaves(c, w, d, h, (6 + key % 3) * Math.max(0.75, style.pitch), roof);
  } else if (family === 'dome') {
    block(c, 0, -h, w + 0.5, d + 0.5, 1.6, wall.front, wall.side, wall.top);
    const x = (d - w) / 2, y = -(w + d) / 4 - h - 1.6, r = Math.min(w, d) * (key % 4 === 0 ? 0.3 : 0.52);
    dome(c, x, y, r, snow ? roof : style.roof, style.climate === 'snow' ? 1.35 : 1);
    if (key % 4 === 0) dome(c, x + d * 0.36, y - d * 0.1 + 2, r * 0.8, roof);
  } else if (family === 'flat') {
    for (let i = 3; i < w - 2; i += 4) rect(c, trim, -i - 0.5, -h - i / 2 + 2.5, 1.5, 2.5);
    if (style.climate === 'snow' || style.climate === 'rainforest') gable(c, w, d, h, 6 * style.pitch, roof, wall.front);
    else flatTop(c, w, d, h, style, roof, key);
  } else if (family === 'vault') {
    vault(c, w, d, h - (primitive ? 3 : 1), (8 + key % 3) * Math.max(0.8, style.pitch * 0.8), roof, wall.front);
    const peak = -w / 4 - h - (8 + key % 3) * Math.max(0.8, style.pitch * 0.8) + 1;
    line(c, trim, 1.2, -w / 2 - 3, peak - 4, -w / 2 + 2, peak + 1);
    line(c, trim, 1.2, -w / 2 + 3, peak - 4, -w / 2 - 2, peak + 1);
    oval(c, style.accent, -w / 2, -w / 4 - h + 3, 2, 2);
  } else if (family === 'hip') {
    if (!primitive) {
      for (let i = 1.5; i < w; i += 3.8) block(c, -i, -i / 2 + 1.2, 1.3, 1.3, h, '#efe8d4', '#bdb49c', '#fff8e4');
    }
    hip(c, w, d, h, (7 + key % 3) * style.pitch, roof);
  } else {
    // Stepped gables: the front wall climbs above the roof behind it.
    const rise = (8 + key % 3) * style.pitch;
    gable(c, w, d, h, rise, roof, wall.front);
    for (let k = 0; k < 4; k++) {
      const inset = (w / 2) * (k / 4), y = -h - rise * (k / 3.4);
      for (const x of [-inset - 2.5, -w + inset]) poly(c, wall.front, x + 2.5, (x + 2.5) / 2 + y, x, x / 2 + y, x, x / 2 + y - 4, x + 2.5, (x + 2.5) / 2 + y - 4);
    }
    oval(c, style.wall.top, -w / 2, -w / 4 - h - rise * 0.35, 1.8, 2.2);
  }
  if (tall) {
    line(c, style.wall.top, 1.2, -w, -w / 2 - h * 0.5, 0, -h * 0.5, d, -d / 2 - h * 0.5);
  } else if (key % 3 === 0 && !primitive) {
    poly(c, key % 2 ? style.accent : style.second, 2, -6.5, 9, -10, 11, -7.5, 4, -4);
    line(c, trim, 1, 4, -4, 4, 0);
  }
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
  for (let n = 0; n < 2; n++) {
    c.save();
    c.translate(n ? 8 : -5, n ? -2 : 3);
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

/** Apartment blocks, offices and towers keep their people's habits in concrete and glass. */
export function modern(c: Brush, style: Style, p: Prop) {
  const key = p.key, kind = p.kind as Modern;
  const rich = p.quarter === 'rich';
  const h = kind === 'tower' ? 48 + key % 34 : kind === 'office' ? 24 + key % 14 : 15 + key % 12;
  const w = kind === 'tower' ? 13 : 13 + key % 6, d = kind === 'tower' ? 13 : 12 + (key >>> 5) % 6;
  const glass = blend(style.accent, '#a9d5de', kind === 'office' ? 0.55 : 0.68);
  c.translate((w - d) / 2, (w + d) / 4);
  top(c, '#2e2a1c35', 7, 3, w + 3, d + 6);
  const light = '#e6efe6', family = style.family;
  const cx = (d - w) / 2, cy = -(w + d) / 4;

  if (family === 'gable') {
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
  } else if (kind !== 'tower' && key % 3 === 0) line(c, '#5c6a64', 1, cx + 2, cy - h - 3, cx + 2, cy - h - 10, cx + 5, cy - h - 11);
}

export function villaGarden(c: Brush, p: Prop, style: Style) {
  for (let n = 0; n < 3; n++) {
    const x = -19 + n * 19, y = n === 1 ? 13 : 2;
    rect(c, '#6b5338', x - 0.5, y - 5, 1.5, 5);
    oval(c, p.key % 2 ? '#4f7c46' : '#638a45', x, y - 7, 3.6, style.climate === 'snow' ? 6 : 3.6);
  }
}
