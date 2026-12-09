/**
 * The shaders of the map. One pass paints the ground for every layer; lines, settlements, moving
 * markers and labels are instanced quads on top.
 */

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** Shared by everything that places a point of the world on the screen. */
const PROJECT = `
uniform vec2 uCenter;
uniform vec2 uScale;
uniform vec2 uView;
/** Pixels from the middle of the view, for the copy of the world nearest to it. */
vec2 nearest(vec2 lonLat) {
  float dx = mod(lonLat.x - uCenter.x + 180.0, 360.0) - 180.0;
  return vec2(dx * uScale.x, (lonLat.y - uCenter.y) * uScale.y);
}
const vec2 CORNERS[4] = vec2[4](vec2(0.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(1.0, 1.0));
`;

export const FULLSCREEN_VERTEX = `${HEAD}
out vec2 vUv;
void main() {
  vec2 p = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0;
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const BLIT_FRAGMENT = `${HEAD}
uniform sampler2D uImage;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(texture(uImage, vUv).rgb, 1.0);
}`;

export const GROUND_FRAGMENT = `${HEAD}
precision highp usampler2D;
uniform vec2 uCenter;
uniform vec2 uScale;
uniform vec2 uView;
/** Screen pixels per degree of latitude, whatever size the picture is drawn at. */
uniform float uPx;
/** Picture pixels per screen pixel. */
uniform float uQuality;
uniform int uLayer;
uniform float uEra;
uniform vec3 uRamp[5];
uniform sampler2D uMask;
uniform sampler2D uBase;
uniform sampler2D uTerrain;
uniform sampler2D uHuman;
uniform sampler2D uSocial;
uniform sampler2D uDensity;
uniform sampler2D uNoise;
uniform sampler2D uPalette;
uniform usampler2D uPolity;
uniform usampler2D uCategory;
/** Share under the risen sea, and how far the future has taken hold. */
uniform sampler2D uAhead;
out vec4 outColor;

const vec2 GRID = vec2(1440.0, 720.0);
const int NATURAL = 0, POLITICAL = 1, POPULATION = 2, FAITH = 3, CULTURE = 4, WEALTH = 5, NIGHT = 6;

vec3 ramp(float t) {
  float x = clamp(t, 0.0, 0.9999) * 4.0;
  int i = int(x);
  return mix(uRamp[i], uRamp[i + 1], x - float(i));
}

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// The id that holds most of the weight of the four cells around a point, and how clear its lead
// is. Borders come out as straight cuts and diagonals instead of stairs.
uint majority(usampler2D ids, vec2 g, out float lead) {
  vec2 b = floor(g - 0.5);
  vec2 f = g - 0.5 - b;
  int x0 = int(mod(b.x, 1440.0));
  int x1 = int(mod(b.x + 1.0, 1440.0));
  int y0 = clamp(int(b.y), 0, 719);
  int y1 = clamp(int(b.y) + 1, 0, 719);
  uint i0 = texelFetch(ids, ivec2(x0, y0), 0).r;
  uint i1 = texelFetch(ids, ivec2(x1, y0), 0).r;
  uint i2 = texelFetch(ids, ivec2(x0, y1), 0).r;
  uint i3 = texelFetch(ids, ivec2(x1, y1), 0).r;
  if (i0 == i1 && i1 == i2 && i2 == i3) {
    lead = 1.0;
    return i0;
  }
  float w0 = (1.0 - f.x) * (1.0 - f.y);
  float w1 = f.x * (1.0 - f.y);
  float w2 = (1.0 - f.x) * f.y;
  float w3 = f.x * f.y;
  float s0 = w0 + (i1 == i0 ? w1 : 0.0) + (i2 == i0 ? w2 : 0.0) + (i3 == i0 ? w3 : 0.0);
  float s1 = w1 + (i0 == i1 ? w0 : 0.0) + (i2 == i1 ? w2 : 0.0) + (i3 == i1 ? w3 : 0.0);
  float s2 = w2 + (i0 == i2 ? w0 : 0.0) + (i1 == i2 ? w1 : 0.0) + (i3 == i2 ? w3 : 0.0);
  float s3 = w3 + (i0 == i3 ? w0 : 0.0) + (i1 == i3 ? w1 : 0.0) + (i2 == i3 ? w2 : 0.0);
  uint best = i0;
  float top = s0;
  if (s1 > top) { best = i1; top = s1; }
  if (s2 > top) { best = i2; top = s2; }
  if (s3 > top) { best = i3; top = s3; }
  float second = 0.0;
  if (i0 != best) second = max(second, s0);
  if (i1 != best) second = max(second, s1);
  if (i2 != best) second = max(second, s2);
  if (i3 != best) second = max(second, s3);
  lead = top - second;
  return best;
}

vec4 swatch(uint id) {
  return texelFetch(uPalette, ivec2(int(id & 255u), int(id >> 8u)), 0);
}

void main() {
  vec2 d = gl_FragCoord.xy - 0.5 * uView;
  float lat = uCenter.y + d.y / uScale.y;
  if (abs(lat) > 90.0) {
    outColor = vec4(0.052, 0.066, 0.082, 1.0);
    return;
  }
  float lon = mod(uCenter.x + d.x / uScale.x + 180.0, 360.0) - 180.0;
  vec2 uv = vec2((lon + 180.0) / 360.0, (90.0 - lat) / 180.0);
  vec2 q = vec2(lon, lat);
  float cellPx = 0.25 * uPx;
  bool night = uLayer == NIGHT;

  // Noise at three sizes. Mipmaps let each one fade to nothing when it would be finer than a pixel.
  vec4 broad = texture(uNoise, q / 6.0);
  vec4 middle = texture(uNoise, q / 1.2);
  vec4 fine = texture(uNoise, q / 0.15 + 0.37);
  float midFade = smoothstep(2.0, 12.0, cellPx);
  float fineFade = smoothstep(30.0, 120.0, cellPx);

  // Coast: the drawn outline of the land, made ragged close up so that it never turns into a blur.
  vec2 mask = texture(uMask, uv).rg;
  float nearCoast = 4.0 * mask.r * (1.0 - mask.r);
  float cover = mask.r + ((middle.b - 0.5) * 0.5 * midFade + (fine.b - 0.5) * 0.35 * fineFade) * nearCoast;
  float soft = max(fwidth(cover) * 0.8, 0.0005);
  float land = smoothstep(0.5 - soft, 0.5 + soft, cover);
  float nearLake = 4.0 * mask.g * (1.0 - mask.g);
  float lakeCover = mask.g + ((middle.a - 0.5) * 0.4 * midFade + (fine.a - 0.5) * 0.3 * fineFade) * nearLake;
  float lakeSoft = max(fwidth(lakeCover) * 0.8, 0.0005);
  float lake = smoothstep(0.5 - lakeSoft, 0.5 + lakeSoft, lakeCover);

  // The same wobble moves colours and borders together, so cells never show as squares.
  vec2 wobble = (middle.ba - 0.5) * 0.85 * midFade + (fine.ba - 0.5) * 0.22 * fineFade;
  vec2 at = uv + wobble / GRID;
  vec4 terrain = texture(uTerrain, uv);
  vec4 base = texture(uBase, at);
  vec4 human = texture(uHuman, at);

  float shade = (terrain.r - 0.502) * 2.0;
  float rugged = terrain.a;
  vec2 light = vec2(-1.0, 1.0);
  shade += dot(middle.rg - 0.5, light) * (0.08 + rugged * 1.5) * midFade;
  shade += dot(fine.rg - 0.5, light) * (0.1 + rugged * 0.9) * fineFade;
  shade = clamp(shade, -1.0, 1.0);

  // Sea: darker with depth, paler in a band along every coast.
  float depth = terrain.b;
  vec3 sea = mix(vec3(0.255, 0.43, 0.52), vec3(0.125, 0.235, 0.325), smoothstep(0.05, 0.8, depth));
  float haloLod = clamp(log2(18.0 * 11.38 / uPx), 0.0, 7.0);
  float shallows = smoothstep(0.02, 0.5, textureLod(uMask, uv, haloLod).r);
  sea = mix(sea, vec3(0.40, 0.60, 0.66), shallows * 0.5);
  sea *= 1.0 + shade * 0.22 + (broad.b - 0.5) * 0.05;
  vec3 lakeColor = vec3(0.31, 0.52, 0.62);

  vec3 ground = base.rgb;
  float farmed = human.r;
  float cleared = max(0.0, base.a - human.g);
  float built = human.b;
  float standing = min(base.a, human.g);
  vec2 ahead = texture(uAhead, at).rg;

  vec3 color;
  if (uLayer == NATURAL) {
    ground *= 1.0 + (broad.b - 0.5) * 0.07 + (fine.a - 0.5) * 0.06 * fineFade;
    ground = mix(ground, vec3(0.74, 0.73, 0.51), cleared * 0.7);
    vec3 farmTone = mix(vec3(0.80, 0.75, 0.48), vec3(0.68, 0.74, 0.44), broad.a);
    vec3 distant = mix(ground, farmTone, min(1.0, farmed * 1.15) * 0.8);
    if (uPx > 150.0) {
      // Close up: fields as a patchwork, each one farmed or not, so that a half farmed cell
      // reads as scattered plots and not as a paler green. Plots gather in clumps, the way
      // fields lie round villages, instead of being strewn like confetti.
      float patchFade = smoothstep(150.0, 420.0, uPx);
      vec2 fp = mat2(0.94, -0.34, 0.34, 0.94) * (q + (middle.rg - 0.5) * 0.03) * vec2(40.0, 56.0);
      vec2 id = floor(fp);
      vec2 fr = fp - id;
      float clump = texture(uNoise, (id + 0.5) / vec2(40.0, 56.0) / 0.22).a;
      float pick = clamp(mix(hash(id), clump, 0.7) * 1.25 - 0.125, 0.0, 1.0);
      float kind = hash(id + 91.7);
      vec3 plot = kind < 0.4 ? vec3(0.80, 0.75, 0.48) : kind < 0.7 ? vec3(0.68, 0.74, 0.45) : kind < 0.88 ? vec3(0.74, 0.68, 0.49) : vec3(0.83, 0.80, 0.58);
      plot = mix(farmTone, plot, 0.6);
      float furrow = 0.97 + 0.03 * sin((kind < 0.5 ? fr.x : fr.y) * 40.0);
      vec2 edgePx = min(fr, 1.0 - fr) / vec2(40.0, 56.0) * uPx;
      float hedge = 1.0 - smoothstep(0.3, 1.3, min(edgePx.x, edgePx.y));
      float sown = step(pick, farmed * 1.08);
      vec3 close = mix(ground, plot * furrow, sown * 0.9);
      close = mix(close, close * 0.84, hedge * sown * 0.6);
      // Trees as a stipple of crowns over what forest still stands.
      // Two sizes turned against each other, so that the repeat of the noise never shows as a weave.
      float crowns = texture(uNoise, q / 0.035 + 0.11).b * 0.6 + texture(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * q / 0.083).a * 0.5;
      close = mix(close, close * 0.86, smoothstep(0.5, 0.66, crowns) * standing * (1.0 - sown));
      distant = mix(distant, close, patchFade);
    }
    ground = distant;
    vec3 builtTone = mix(vec3(0.69, 0.60, 0.50), vec3(0.70, 0.69, 0.68), uEra);
    builtTone = mix(builtTone, vec3(0.72, 0.84, 0.92), ahead.g);
    ground = mix(ground, builtTone * (0.92 + (fine.a - 0.5) * 0.3 * fineFade), clamp(built * 1.8, 0.0, 0.85));
    ground = shade > 0.0 ? mix(ground, vec3(1.0, 0.98, 0.92), shade * 0.38) : ground * (1.0 + shade * 0.62);
    color = ground;
  } else if (night) {
    vec3 dark = vec3(0.066, 0.082, 0.112) * (1.0 + shade * 0.7);
    float glow = textureLod(uHuman, uv, 2.5).a;
    // From far off, light is a wash that only crowded country fills. Closer in it breaks into
    // points: the more light a cell has, the more of them are lit, and open country stays dark.
    float lit = human.a;
    float wash = pow(lit, 1.6) * 1.5;
    float grain = mix(middle.a, middle.a * 0.45 + fine.a * 0.55, fineFade);
    float edge = 0.92 - 0.74 * lit;
    float points = smoothstep(edge, edge + 0.16, grain) * (0.55 + 1.1 * lit) + pow(lit, 2.2) * 0.35;
    // The lamps of the future burn cooler and bluer than the old orange ones.
    float cool = smoothstep(0.1, 0.75, ahead.g);
    vec3 lamp = mix(vec3(1.0, 0.84, 0.56), vec3(0.66, 0.9, 1.0), cool);
    vec3 haze = mix(vec3(1.0, 0.58, 0.24), vec3(0.3, 0.6, 1.0), cool);
    vec3 lights = lamp * mix(wash, points, midFade) + haze * glow * glow * 0.8;
    color = dark + lights;
    sea = vec3(0.030, 0.043, 0.066) + haze * glow * 0.12;
    lakeColor = vec3(0.035, 0.05, 0.075);
  } else {
    // Thematic layers sit on pale paper that keeps the relief.
    vec3 paper = vec3(0.855, 0.83, 0.765) * (1.0 + shade * 0.34);
    if (uLayer == POPULATION) {
      color = ramp(texture(uDensity, at).r) * (1.0 + shade * 0.3);
    } else if (uLayer == WEALTH) {
      float peopled = smoothstep(0.0, 0.03, texture(uDensity, at).r);
      color = mix(paper, ramp(texture(uSocial, at).a) * (1.0 + shade * 0.3), peopled);
    } else {
      color = paper;
    }
  }

  // States. On the political layer they are the picture; elsewhere a fine line.
  float lead = 1.0;
  uint state = 0u;
  vec2 cellAt = uv * GRID + wobble;
  if (!night) state = majority(uPolity, cellAt, lead);
  float toBorder = lead * 0.5 * cellPx;
  float lineFade = smoothstep(1.2, 3.5, cellPx);
  if (uLayer == POLITICAL) {
    vec4 fill = swatch(state);
    float band = 1.0 - smoothstep(0.0, 9.0, toBorder);
    color = mix(color, fill.rgb * (1.0 + shade * 0.3), fill.a * (0.66 + 0.26 * band * lineFade));
    float line = (1.0 - smoothstep(0.5, 1.5, toBorder)) * lineFade;
    color = mix(color, fill.a > 0.0 ? fill.rgb * 0.45 : vec3(0.35, 0.32, 0.3), line * 0.9);
  } else if (uLayer == FAITH || uLayer == CULTURE) {
    float own;
    uint group = majority(uCategory, cellAt, own);
    vec4 fill = swatch(group);
    float edge = 1.0 - smoothstep(0.0, 5.0, own * 0.5 * cellPx);
    color = mix(color, fill.rgb * (1.0 + shade * 0.3), fill.a * (0.72 + 0.2 * edge * lineFade));
    float line = (1.0 - smoothstep(0.3, 1.2, toBorder)) * lineFade;
    color = mix(color, vec3(0.2, 0.18, 0.17), line * 0.45);
  } else if (!night) {
    float line = (1.0 - smoothstep(0.35, 1.25, toBorder)) * lineFade;
    float band = (1.0 - smoothstep(0.0, 5.5, toBorder)) * lineFade;
    color = mix(color, vec3(0.52, 0.30, 0.56), band * 0.13);
    color = mix(color, vec3(0.27, 0.17, 0.33), line * 0.62);
  }

  // War, plague and famine as quiet hatching, the way a printed atlas would mark them.
  if (!night) {
    vec4 social = texture(uSocial, at);
    vec2 sp = gl_FragCoord.xy / uQuality;
    float war = smoothstep(0.2, 0.55, social.r);
    float plague = smoothstep(0.2, 0.55, social.g);
    float famine = smoothstep(0.2, 0.55, social.b);
    float stroke = 1.0 - smoothstep(0.5, 1.3, abs(fract((sp.x + sp.y) / 7.0) - 0.5) * 7.0);
    color = mix(color, vec3(0.66, 0.13, 0.11), stroke * war * 0.78);
    float dotMark = 1.0 - smoothstep(1.0, 1.9, length(fract(sp / 6.0) - 0.5) * 6.0);
    color = mix(color, vec3(0.17, 0.10, 0.24), dotMark * plague * 0.8);
    float row = floor(sp.y / 6.0);
    float dash = (1.0 - smoothstep(0.5, 1.2, abs(fract(sp.y / 6.0) - 0.5) * 6.0)) * step(0.45, fract(sp.x / 11.0 + row * 0.5));
    color = mix(color, vec3(0.42, 0.29, 0.08), dash * famine * 0.75);
  }

  // Land the sea has taken since today: bright shallow water, with the last dry ground in patches.
  if (ahead.r > 0.004) {
    float grain = mix(middle.b, middle.b * 0.5 + fine.b * 0.5, fineFade);
    float pool = smoothstep(-0.07, 0.07, ahead.r * 1.15 + 0.12 - grain);
    float drown = smoothstep(0.012, 0.1, ahead.r) * mix(0.88, 0.25 + 0.7 * pool, midFade);
    color = mix(color, night ? vec3(0.03, 0.34, 0.42) : vec3(0.13, 0.80, 0.86), drown);
  }

  color = mix(sea, color, land);
  color = mix(color, lakeColor, lake * land);
  if (!night) {
    float outline = 1.0 - smoothstep(0.0, 1.6, abs(cover - 0.5) / max(fwidth(cover), 0.00001));
    color = mix(color, vec3(0.13, 0.22, 0.28), outline * 0.55 * smoothstep(0.5, 1.6, cellPx));
  }
  outColor = vec4(color, 1.0);
}`;

/** Rivers and routes: one instance per segment, widened on screen. */
export const LINE_VERTEX = `${HEAD}
${PROJECT}
layout(location = 0) in vec4 aEnds;
/** Distance along the path at the start in degrees, weight, spare, spare. */
layout(location = 1) in vec4 aInfo;
uniform float uOffset;
uniform float uWidth;
uniform float uWeightWidth;
uniform float uMinWeight;
out float vAcross;
out float vHalf;
out float vAlong;
void main() {
  vec2 corner = CORNERS[gl_VertexID & 3];
  vec2 a = vec2((aEnds.x + uOffset - uCenter.x) * uScale.x, (aEnds.y - uCenter.y) * uScale.y);
  vec2 b = vec2((aEnds.z + uOffset - uCenter.x) * uScale.x, (aEnds.w - uCenter.y) * uScale.y);
  vec2 along = b - a;
  float len = max(length(along), 0.0001);
  vec2 dir = along / len;
  vec2 normal = vec2(-dir.y, dir.x);
  float halfWidth = 0.5 * (uWidth + uWeightWidth * aInfo.y);
  float side = corner.y * 2.0 - 1.0;
  // Segments overlap by half a width so that bends have no gaps.
  vec2 p = mix(a, b, corner.x) + dir * (corner.x * 2.0 - 1.0) * halfWidth * 0.5 + normal * side * (halfWidth + 1.0);
  vAcross = side * (halfWidth + 1.0);
  vHalf = halfWidth;
  vAlong = aInfo.x * uScale.y + corner.x * len;
  gl_Position = aInfo.y < uMinWeight ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const LINE_FRAGMENT = `${HEAD}
uniform vec4 uColor;
uniform vec4 uColor2;
/** Period in pixels (0 for a solid line) and the share of it that is drawn. */
uniform vec2 uDash;
in float vAcross;
in float vHalf;
in float vAlong;
out vec4 outColor;
void main() {
  float alpha = clamp(vHalf + 0.5 - abs(vAcross), 0.0, 1.0);
  vec4 color = uColor;
  if (uDash.x > 0.0) {
    float t = fract(vAlong / uDash.x);
    float on = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(uDash.y, uDash.y + 0.08, t));
    color = mix(uColor2, uColor, on);
  }
  outColor = vec4(color.rgb, 1.0) * (color.a * alpha);
}`;

/** How many points every route is resampled to for the markers that travel along it. */
export const PATH_SAMPLES = 24;

/** Ships, caravans, trains and planes. Each finds its own place along its route from the clock. */
export const MARKER_VERTEX = `${HEAD}
${PROJECT}
/** Route row, phase, speed, kind. */
layout(location = 0) in vec4 aTrip;
uniform sampler2D uPaths;
uniform float uClock[7];
uniform float uSize[7];
uniform float uShow[7];
/** The share of each kind drawn: from far off only some, or they read as noise. */
uniform float uKeep[7];
out vec2 vLocal;
flat out int vKind;
out float vAlpha;
void main() {
  int kind = int(aTrip.w);
  float t = fract(aTrip.y + uClock[kind] * abs(aTrip.z));
  float way = aTrip.z < 0.0 ? -1.0 : 1.0;
  if (way < 0.0) t = 1.0 - t;
  float f = t * float(${PATH_SAMPLES - 1});
  int i = min(int(f), ${PATH_SAMPLES - 2});
  vec2 p0 = texelFetch(uPaths, ivec2(i, int(aTrip.x)), 0).rg;
  vec2 p1 = texelFetch(uPaths, ivec2(i + 1, int(aTrip.x)), 0).rg;
  vec2 here = nearest(mix(p0, p1, f - float(i)));
  vec2 dir = normalize((p1 - p0) * uScale * way + vec2(0.0001, 0.0));
  vec2 corner = CORNERS[gl_VertexID & 3] * 2.0 - 1.0;
  float size = uSize[kind];
  vec2 p = here + (dir * corner.x + vec2(-dir.y, dir.x) * corner.y) * size;
  vLocal = corner;
  vKind = kind;
  vAlpha = uShow[kind] * step(aTrip.y, uKeep[kind]) * smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.96, 1.0, t));
  gl_Position = vAlpha <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const MARKER_FRAGMENT = `${HEAD}
uniform vec3 uTint[7];
uniform float uSize[7];
uniform float uGlow;
in vec2 vLocal;
flat in int vKind;
in float vAlpha;
out vec4 outColor;
void main() {
  float px = uSize[vKind];
  vec2 p = vLocal;
  float d;
  if (vKind == 3) {
    // A hull: pointed at the bow.
    d = abs(p.y) * 2.4 + max(p.x, 0.0) * 1.1 + max(-p.x - 0.55, 0.0) * 3.0 - 0.78;
  } else if (vKind == 4) {
    // A dart with swept wings.
    d = min(abs(p.y) * 3.2 + abs(p.x) * 0.25 - 0.3, abs(p.x + 0.1 + abs(p.y) * 0.5) * 2.6 + abs(p.y) * 0.4 - 0.55);
    d = max(d, length(p) - 0.95);
  } else if (vKind == 2) {
    d = max(abs(p.x) - 0.85, abs(p.y) * 2.6 - 0.8);
  } else if (vKind == 5) {
    // A capsule on a floating line.
    d = length(vec2(max(abs(p.x) - 0.5, 0.0), p.y * 1.7)) - 0.42;
  } else if (vKind == 6) {
    // A rocket: a pointed body.
    d = max(abs(p.y) * 2.6 + max(p.x - 0.35, 0.0) * 1.8 - 0.62, max(-p.x, p.x - 0.8));
  } else {
    d = length(p) - 0.62;
  }
  float body = clamp(-d * px + 0.5, 0.0, 1.0);
  float rim = clamp((0.42 - d) * px * 0.5, 0.0, 1.0);
  vec3 color = mix(vec3(0.10, 0.09, 0.08) * (1.0 - uGlow) + uTint[vKind] * uGlow * 0.4, uTint[vKind], body);
  float alpha = max(body, rim * (0.55 + 0.25 * uGlow)) * vAlpha;
  if (vKind == 6 && p.x < 0.0) {
    // And its flame trailing behind.
    float flame = clamp((0.55 + p.x * 0.6 - abs(p.y) * 3.0) * px * 0.5, 0.0, 1.0) * vAlpha;
    color = mix(color, mix(vec3(1.0, 0.35, 0.1), vec3(1.0, 0.9, 0.4), 1.0 + p.x), step(alpha, flame));
    alpha = max(alpha, flame);
  }
  outColor = vec4(color, 1.0) * alpha;
}`;

/** Settlements, the ring round a chosen place, and the ripples that mark fresh events. */
export const SPRITE_VERTEX = `${HEAD}
${PROJECT}
layout(location = 0) in vec4 aPlace;
layout(location = 1) in vec4 aLook;
layout(location = 2) in vec4 aColor;
uniform float uPx;
uniform float uDpr;
out vec2 vLocal;
out vec4 vLook;
out vec4 vColor;
out float vRadius;
out float vGrown;
out float vAlpha;
void main() {
  // aPlace: lon, lat, symbol radius in screen pixels, footprint radius in degrees.
  // aLook: kind, flags, seed, the zoom at which it appears.
  float symbol = aPlace.z * uDpr;
  float foot = aPlace.w * uScale.y;
  float kind = aLook.x;
  float radius = kind >= 8.0 ? symbol : max(symbol, foot * 1.25);
  vec2 corner = CORNERS[gl_VertexID & 3] * 2.0 - 1.0;
  vec2 p = nearest(aPlace.xy) + corner * (radius + 2.0);
  vLocal = corner * (radius + 2.0);
  vLook = aLook;
  vColor = aColor;
  vRadius = radius;
  vGrown = kind >= 8.0 ? 0.0 : smoothstep(1.15, 2.2, foot * 1.25 / symbol);
  vAlpha = kind >= 8.0 ? 1.0 : smoothstep(aLook.w * 0.86, aLook.w, uPx);
  gl_Position = vAlpha <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const SPRITE_FRAGMENT = `${HEAD}
uniform float uEra;
uniform float uDpr;
uniform float uGlow;
in vec2 vLocal;
in vec4 vLook;
in vec4 vColor;
in float vRadius;
in float vGrown;
in float vAlpha;
out vec4 outColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** Filled where d is negative, with a soft pixel at the edge. */
float fill(float d) { return clamp(0.5 - d, 0.0, 1.0); }
float ring(float d, float width) { return clamp(width * 0.5 + 0.5 - abs(d), 0.0, 1.0); }

void main() {
  float kind = vLook.x;
  int flags = int(vLook.y);
  bool capital = (flags & 1) != 0;
  bool walled = (flags & 4) != 0;
  bool ruined = (flags & 8) != 0;
  float r = length(vLocal);
  float u = uDpr;

  if (kind >= 9.0) {
    // A ripple: vLook.z is its age from 0 to 1.
    float age = vLook.z;
    float d = r - vRadius * (0.25 + 0.75 * age);
    float a = ring(d, 1.6 * u) * (1.0 - age) * (1.0 - age);
    outColor = vec4(vColor.rgb, 1.0) * a;
    return;
  }
  if (kind >= 8.0) {
    float a = max(ring(r - (vRadius - 2.0 * u), 1.8 * u), ring(r - (vRadius - 5.5 * u), 0.9 * u) * 0.6);
    outColor = vec4(vColor.rgb, 1.0) * a;
    return;
  }

  vec3 ink = mix(vec3(0.17, 0.13, 0.10), vec3(0.9, 0.86, 0.74), uGlow);
  vec3 paper = mix(vec3(0.97, 0.94, 0.86), vec3(1.0, 0.9, 0.62), uGlow);
  vec3 accent = vec3(0.70, 0.17, 0.13);

  // The map symbol, for when the place is too small on screen to show its streets.
  vec4 symbol;
  {
    float s = vRadius - ((flags & 496) != 0 ? 3.0 * u : 0.0);
    if (vGrown > 0.0) s = min(s, 7.0 * u);
    float d = r - (s - 1.0 * u);
    float a;
    vec3 c;
    if (ruined) {
      a = ring(d + 1.0 * u, 1.1 * u) * step(0.3, fract(atan(vLocal.y, vLocal.x) * 1.2732));
      c = mix(vec3(0.34, 0.31, 0.28), ink, uGlow);
    } else if (kind < 0.5) {
      a = ring(d + 0.8 * u, 1.0 * u);
      c = ink;
    } else if (kind < 1.5) {
      a = fill(d + 0.6 * u);
      c = ink;
    } else if (kind < 3.5) {
      a = fill(d);
      float inner = fill(d + (kind < 2.5 ? 1.2 : 1.5) * u);
      c = mix(ink, paper, inner);
      float core = fill(r - (kind < 2.5 ? 0.0 : s * 0.28));
      if (kind > 2.5) c = mix(c, capital ? accent : ink, core);
      else if (capital) c = mix(c, accent, fill(r - s * 0.3));
    } else {
      vec2 b = abs(vLocal);
      float box = max(b.x, b.y) - (s - 1.5 * u);
      a = fill(box);
      c = mix(ink, paper, fill(box + 1.6 * u));
      c = mix(c, capital ? accent : ink, fill(max(b.x, b.y) - s * 0.36));
    }
    symbol = vec4(c, a);
  }

  // The town itself: blocks and streets that thin out towards the edge.
  vec4 town = vec4(0.0);
  if (vGrown > 0.0) {
    float seed = vLook.z;
    float angle = atan(vLocal.y, vLocal.x);
    float outline = vRadius * (0.80 + 0.11 * sin(angle * 3.0 + seed * 40.0) + 0.07 * sin(angle * 7.0 + seed * 91.0));
    float rr = r / outline;
    float turn = seed * 6.283;
    mat2 rot = mat2(cos(turn), -sin(turn), sin(turn), cos(turn));
    float blockPx = clamp(vRadius / 9.0, 5.0 * u, 12.0 * u);
    // A town is made of quarters, each with its own lie of the streets and an avenue round it,
    // so that a great city never shows as one sheet of squared paper.
    float quarterPx = blockPx * 5.0;
    vec2 dg = rot * vLocal / quarterPx + seed * 17.0;
    vec2 quarter = floor(dg);
    vec2 dfr = dg - quarter;
    float lean = (hash(quarter + seed * 3.0) - 0.5) * 1.2;
    vec2 g = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * (dfr - 0.5) * 5.0 + hash(quarter + 1.7);
    vec2 id = floor(g) + quarter * 16.0;
    vec2 fr = g - floor(g);
    vec2 avenueEdge = min(dfr, 1.0 - dfr) * quarterPx;
    float avenue = clamp(min(avenueEdge.x, avenueEdge.y) - 1.3 * u, 0.0, 1.0);
    // Now and then a quarter is left green.
    float park = step(hash(quarter + 9.3), 0.08) * step(0.35, rr);
    float keep = step(hash(id + seed * 7.0), 1.7 - rr * rr * 1.6) * (1.0 - park);
    vec2 edge = min(fr, 1.0 - fr) * blockPx;
    float block = clamp(min(edge.x, edge.y) - 0.9 * u, 0.0, 1.0) * keep * avenue;
    float core = 1.0 - smoothstep(0.0, 0.55, rr);
    vec3 old = mix(vec3(0.72, 0.60, 0.44), vec3(0.62, 0.40, 0.30), smoothstep(0.25, 0.5, uEra));
    vec3 late = mix(vec3(0.50, 0.44, 0.42), vec3(0.60, 0.57, 0.55), smoothstep(0.75, 0.95, uEra));
    vec3 roof = mix(old, late, smoothstep(0.55, 0.8, uEra));
    roof *= (0.80 + 0.32 * hash(id + 3.1) - core * 0.08) * (0.94 + 0.12 * hash(quarter + 4.4));
    if (ruined) roof = vec3(0.52, 0.5, 0.46) * (0.8 + 0.3 * hash(id));
    roof = mix(roof, vec3(1.0, 0.86, 0.55) * (0.5 + hash(id + 5.0)), uGlow * 0.85);
    float a = block * (1.0 - smoothstep(0.95, 1.1, rr)) * (ruined ? 0.6 : 0.96);
    vec3 c = roof;
    // A pale haze of yards and lanes under the blocks ties them into one place.
    // Streets show as the paler ground between the blocks.
    float haze = (1.0 - smoothstep(0.6, 1.02, rr)) * 0.78 * (1.0 - uGlow);
    vec3 yard = mix(mix(vec3(0.82, 0.76, 0.64), vec3(0.80, 0.78, 0.75), uEra), vec3(0.62, 0.71, 0.50), park * (1.0 - uGlow));
    c = mix(yard, c, a);
    a = max(a, haze);
    if (walled && !ruined) {
      float wall = ring(r - outline * 0.66, 2.2 * u);
      float teeth = step(0.5, fract(angle * 9.0));
      c = mix(c, vec3(0.24, 0.19, 0.15), wall);
      a = max(a, wall * (0.75 + 0.25 * teeth));
    }
    if (capital && !ruined) {
      float keepMark = fill(max(abs(vLocal.x), abs(vLocal.y)) - 3.2 * u);
      c = mix(c, accent, keepMark);
      a = max(a, keepMark);
    }
    town = vec4(c, a);
  }

  vec4 mixed = mix(symbol, town, vGrown);

  // Marks of the future, over the symbol or the streets.
  if ((flags & 240) != 0 && !ruined) {
    float edge = vRadius - 1.4 * u;
    float turn = atan(vLocal.y, vLocal.x);
    if ((flags & 32) != 0) {
      // A sea wall: a solid pale ring, dark outside.
      mixed = mix(mixed, vec4(0.05, 0.22, 0.30, 1.0), ring(r - edge, 3.2 * u));
      mixed = mix(mixed, vec4(0.93, 0.97, 0.98, 1.0), ring(r - edge, 1.4 * u));
    }
    if ((flags & 16) != 0) {
      // Afloat: a broken ring of bright water.
      float beads = step(0.35, fract(turn * 1.91));
      mixed = mix(mixed, vec4(0.04, 0.2, 0.3, 1.0), ring(r - edge, 3.4 * u) * beads);
      mixed = mix(mixed, vec4(0.25, 0.93, 0.95, 1.0), ring(r - edge, 2.0 * u) * beads);
    }
    if ((flags & 64) != 0) {
      // An arcology: a violet diamond.
      float d = (abs(vLocal.x) + abs(vLocal.y)) - min(vRadius, 11.0 * u) * 0.82;
      mixed = mix(mixed, vec4(1.0, 0.98, 1.0, 1.0), fill(d - 1.2 * u));
      mixed = mix(mixed, vec4(0.52, 0.28, 0.86, 1.0), fill(d + 0.4 * u));
    }
    if ((flags & 128) != 0) {
      // A spaceport: a four pointed star, the largest mark on the map.
      float arm = min(vRadius, 13.0 * u) + 1.0 * u;
      float d = (pow(sqrt(abs(vLocal.x)) + sqrt(abs(vLocal.y)), 2.0) - arm) * 0.6;
      mixed = mix(mixed, vec4(0.20, 0.09, 0.02, 1.0), fill(d - 1.6 * u));
      mixed = mix(mixed, vec4(1.0, 0.76, 0.22, 1.0), fill(d));
      mixed = mix(mixed, vec4(1.0, 0.98, 0.9, 1.0), fill(r - 1.6 * u));
    }
  }
  if ((flags & 256) != 0) {
    // A bombed town: black ground with a ragged edge and a burnt orange rim.
    float turn = atan(vLocal.y, vLocal.x);
    float reach = (vRadius - 1.6 * u) * (0.86 + 0.14 * sin(turn * 9.0 + vLook.z * 50.0));
    mixed = mix(mixed, vec4(0.10, 0.08, 0.07, 1.0), fill(r - reach) * 0.82);
    mixed = mix(mixed, vec4(0.93, 0.45, 0.14, 1.0), ring(r - reach, 1.5 * u));
  }
  outColor = vec4(mixed.rgb, 1.0) * (mixed.a * vAlpha);
}`;

/** Names: quads cut from a picture of rendered text. */
export const LABEL_VERTEX = `${HEAD}
${PROJECT}
/** lon, lat, then the offset of the label's middle from that point in pixels. */
layout(location = 0) in vec4 aAnchor;
/** Where the text sits in the picture, in pixels: x, y, width, height. */
layout(location = 1) in vec4 aRect;
/** Opacity, rotation in radians. */
layout(location = 2) in vec2 aStyle;
uniform vec2 uAtlas;
out vec2 vUv;
out float vAlpha;
void main() {
  vec2 corner = CORNERS[gl_VertexID & 3];
  vec2 local = (corner - 0.5) * aRect.zw;
  float c = cos(aStyle.y);
  float s = sin(aStyle.y);
  vec2 middle = nearest(aAnchor.xy) + aAnchor.zw;
  // Upright text is snapped to whole pixels so that it stays sharp.
  if (aStyle.y == 0.0) middle = floor(middle + 0.5 * uView - 0.5 * aRect.zw + 0.5) - 0.5 * uView + 0.5 * aRect.zw;
  vec2 p = middle + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vUv = (aRect.xy + vec2(corner.x, 1.0 - corner.y) * aRect.zw) / uAtlas;
  vAlpha = aStyle.x;
  gl_Position = vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const LABEL_FRAGMENT = `${HEAD}
uniform sampler2D uText;
in vec2 vUv;
in float vAlpha;
out vec4 outColor;
void main() {
  outColor = texture(uText, vUv) * vAlpha;
}`;
