/**
 * The shaders of the map. One pass paints the ground for every layer; lines, settlements, moving
 * markers and labels are instanced quads on top.
 *
 * Zoomed far out the map curls into a planet. The sums that do it are the ones in `globe.ts`:
 * `place` below puts a point on screen, and the ground shader works the same way backwards.
 */
import { FADE_SECONDS, FLIP_BACK, FLIP_SPAN, FRESH_SECONDS } from './borders.ts';
import { FLAT } from './globe.ts';
import { FIELD_GAIN, FIELD_POWER, FLOURISH_SECONDS } from './growth.ts';
import { ORBIT_HEIGHT } from './scene.ts';
import { MARK_LIFT, MarkLook, Quad, RIBBON_PIECES, Ribbon, SPRITES, WAY_SAMPLES } from './war.ts';
import { SPRITE_COLUMNS } from './warArt.ts';

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** Shared by everything that places a point of the world on the screen. */
export const PROJECT = `
uniform vec2 uCenter;
uniform vec2 uScale;
uniform vec2 uView;
/** 0 for the flat map, 1 for the planet. */
uniform float uCurl;
/** Towards the sun, as the viewer sees it. */
uniform vec3 uSun;
/** Which way the ground faces at the last point placed. */
vec3 facing = vec3(0.0, 0.0, 1.0);
/** Degrees east of the middle of the view, the short way round. */
float east(float lon) {
  return mod(lon - uCenter.x + 180.0, 360.0) - 180.0;
}
/**
 * Pixels from the middle of the view, and how squarely the point faces the viewer (below zero it
 * is behind the planet). The lift is a height above the ground as a share of the planet's radius.
 */
vec3 place(float dx, float lat, float lift) {
  facing = vec3(0.0, 0.0, 1.0);
  if (uCurl < ${FLAT}) return vec3(dx * uScale.x, (lat - uCenter.y) * uScale.y, 1.0);
  float a = uCurl * radians(dx) * uScale.x / uScale.y;
  float b = uCurl * radians(lat);
  float c = uCurl * radians(uCenter.y);
  vec3 p = vec3(cos(b) * sin(a), sin(b), cos(b) * cos(a));
  facing = vec3(p.x, p.y * cos(c) - p.z * sin(c), p.y * sin(c) + p.z * cos(c));
  vec2 q = facing.xy + facing.xy * lift * uCurl;
  float seen = facing.z;
  // High enough, a thing behind the planet still shows past its edge.
  if (lift > 0.0 && seen < 0.2 && length(q) > 1.0) seen = 0.2;
  return vec3(q * degrees(uScale.y) / uCurl, seen);
}
/** Things fade as they go over the edge of the planet. */
float horizon(float seen) {
  return smoothstep(0.0, 0.16, seen);
}
/** How far into the planet's night the last point placed is. */
float nightfall() {
  return uCurl * (1.0 - smoothstep(-0.1, 0.25, dot(facing, uSun)));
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

/** The ground laid over the screen. uEdge is the middle of its last painted pixel: past it is what an older, sharper painting left behind. */
export const BLIT_FRAGMENT = `${HEAD}
uniform sampler2D uImage;
uniform vec2 uEdge;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = vec4(texture(uImage, min(vUv, uEdge)).rgb, 1.0);
}`;

/** A picture drawn on a 2D canvas, laid over the map. Its first row is the top of the screen. */
export const COVER_FRAGMENT = `${HEAD}
uniform sampler2D uImage;
uniform float uAlpha;
in vec2 vUv;
out vec4 outColor;
void main() {
  outColor = texture(uImage, vec2(vUv.x, 1.0 - vUv.y)) * uAlpha;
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
/** Share under the risen sea, how far the future has taken hold, poisoned ground, and the glow of new fields. */
uniform sampler2D uAhead;
/** Land changing hands (see borders.ts): who held it, when it goes over, and seconds since that was written, or -1 for none. */
uniform usampler2D uBefore;
uniform sampler2D uFlip;
uniform float uSince;
uniform float uStill;
uniform float uCurl;
uniform vec3 uSun;
/** How far the stars have drifted as the planet was turned, in screen pixels. */
uniform vec2 uSky;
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

vec3 stars(vec2 at, float size, float rare, float radius) {
  vec2 cell = floor(at / size);
  float pick = hash(cell + 17.3);
  if (pick < rare) return vec3(0.0);
  vec2 spot = 0.15 + 0.7 * vec2(hash(cell + 3.1), hash(cell + 8.7));
  float d = length(at - (cell + spot) * size);
  float bright = (pick - rare) / (1.0 - rare);
  vec3 tone = mix(vec3(0.70, 0.80, 1.0), vec3(1.0, 0.90, 0.74), hash(cell + 5.9));
  return tone * (1.0 - smoothstep(0.2, radius + bright, d)) * (0.25 + 0.75 * bright);
}

/** What is round the map: plain dark by the flat one, stars and a rim of air round the planet. */
vec3 around(vec2 d) {
  vec3 backdrop = vec3(0.052, 0.066, 0.082);
  if (uCurl <= 0.0) return backdrop;
  vec2 at = d / uQuality + uSky;
  vec3 space = vec3(0.012, 0.016, 0.031) + stars(at, 23.0, 0.9, 0.7) * 0.6 + stars(at + 400.0, 67.0, 0.82, 1.1) * 0.9;
  vec3 color = mix(backdrop, space, smoothstep(0.0, 0.5, uCurl));
  float radius = degrees(uScale.y) / max(uCurl, ${FLAT});
  float above = max(0.0, length(d) / radius - 1.0);
  float sunward = smoothstep(-0.7, 0.7, dot(normalize(d + 0.0001), normalize(uSun.xy)));
  float air = (exp(-above / 0.022) * 0.7 + exp(-above / 0.11) * 0.22) * (0.2 + 0.8 * sunward);
  return color + vec3(0.30, 0.56, 1.0) * air * smoothstep(0.75, 1.0, uCurl);
}

/** The lamps of a cell: warm points that crowd together, bluer in the future. */
vec3 lamps(float lit, float glow, float grain, float advanced, float midFade, out vec3 haze) {
  // From far off, light is a wash that only crowded country fills. Closer in it breaks into
  // points: the more light a cell has, the more of them are lit, and open country stays dark.
  float wash = pow(lit, 1.6) * 1.5;
  float edge = 0.92 - 0.74 * lit;
  float points = smoothstep(edge, edge + 0.16, grain) * (0.55 + 1.1 * lit) + pow(lit, 2.2) * 0.35;
  // The lamps of the future burn cooler and bluer than the old orange ones.
  float cool = smoothstep(0.1, 0.75, advanced);
  vec3 lamp = mix(vec3(1.0, 0.84, 0.56), vec3(0.66, 0.9, 1.0), cool);
  haze = mix(vec3(1.0, 0.58, 0.24), vec3(0.3, 0.6, 1.0), cool);
  return lamp * mix(wash, points, midFade) + haze * glow * glow * 0.8;
}

void main() {
  vec2 d = gl_FragCoord.xy - 0.5 * uView;
  float lat;
  float dLon;
  vec3 normal = vec3(0.0, 0.0, 1.0);
  /** Share of the pixel the planet covers, for a smooth edge. */
  float covers = 1.0;
  if (uCurl < ${FLAT}) {
    lat = uCenter.y + d.y / uScale.y;
    dLon = d.x / uScale.x;
    if (abs(lat) > 90.0) {
      outColor = vec4(around(d), 1.0);
      return;
    }
  } else {
    float radius = degrees(uScale.y) / uCurl;
    vec2 p = d / radius;
    float off = length(p);
    covers = clamp((1.0 - off) * radius + 0.5, 0.0, 1.0);
    if (off > 1.0) p /= off;
    normal = vec3(p, sqrt(max(0.0, 1.0 - dot(p, p))));
    float c = uCurl * radians(uCenter.y);
    lat = degrees(asin(clamp(normal.y * cos(c) + normal.z * sin(c), -1.0, 1.0))) / uCurl;
    dLon = degrees(atan(normal.x, normal.z * cos(c) - normal.y * sin(c))) / uCurl * uScale.y / uScale.x;
    if (covers <= 0.0 || abs(dLon) > 180.0 || (abs(lat) > 90.0 && uCurl < 0.35)) {
      outColor = vec4(around(d), 1.0);
      return;
    }
    // Until the sheet has closed there is a hole at the pole. The last row of the map fills it.
    if (abs(lat) > 90.0) {
      covers *= smoothstep(0.35, 0.7, uCurl);
      lat = clamp(lat, -89.9, 89.9);
    }
  }
  float lon = mod(uCenter.x + dLon + 180.0, 360.0) - 180.0;
  vec2 uv = vec2((lon + 180.0) / 360.0, (90.0 - lat) / 180.0);
  vec2 q = vec2(lon, lat);
  // How far the place moves from one pixel to the next, taken before the longitude is wrapped:
  // after it, the step over the date line is the whole world, and the smallest mipmap drew a crack there.
  vec2 run = vec2(uCenter.x + dLon, lat);
  vec2 qx = dFdx(run);
  vec2 qy = dFdy(run);
  vec2 ux = qx * vec2(1.0 / 360.0, -1.0 / 180.0);
  vec2 uy = qy * vec2(1.0 / 360.0, -1.0 / 180.0);
  float cellPx = 0.25 * uPx;
  bool night = uLayer == NIGHT;

  // Noise at three sizes. Mipmaps let each one fade to nothing when it would be finer than a pixel.
  vec4 broad = textureGrad(uNoise, q / 6.0, qx / 6.0, qy / 6.0);
  vec4 middle = textureGrad(uNoise, q / 1.2, qx / 1.2, qy / 1.2);
  vec4 fine = textureGrad(uNoise, q / 0.15 + 0.37, qx / 0.15, qy / 0.15);
  float midFade = smoothstep(2.0, 12.0, cellPx);
  float fineFade = smoothstep(30.0, 120.0, cellPx);

  // Coast: the drawn outline of the land, made ragged close up so that it never turns into a blur.
  vec2 mask = textureGrad(uMask, uv, ux, uy).rg;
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
  vec4 human = textureGrad(uHuman, at, ux, uy);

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
  vec4 ahead = texture(uAhead, at);

  vec3 color;
  if (uLayer == NATURAL) {
    ground *= 1.0 + (broad.b - 0.5) * 0.07 + (fine.a - 0.5) * 0.06 * fineFade;
    ground = mix(ground, vec3(0.74, 0.73, 0.51), cleared * 0.7);
    vec3 farmTone = mix(vec3(0.80, 0.75, 0.48), vec3(0.68, 0.74, 0.44), broad.a);
    // From afar a few fields to a square already show, as a warm gold of their own that no
    // steppe or desert has; a country all under the plough is as pale as it ever was.
    float fields = min(1.0, ${FIELD_GAIN.toFixed(3)} * pow(farmed, ${FIELD_POWER.toFixed(3)}));
    vec3 firstFields = mix(vec3(0.93, 0.66, 0.16), vec3(0.88, 0.71, 0.20), broad.a);
    vec3 distant = mix(ground, mix(firstFields, farmTone, smoothstep(0.05, 0.4, farmed)), fields * mix(0.9, 0.72, smoothstep(0.05, 0.4, farmed)));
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
    // Land cleared a moment ago glows until it has settled in.
    color = mix(ground, vec3(1.0, 0.90, 0.55), ahead.a * 0.72 * (0.75 + 0.5 * mix(0.5, middle.b, midFade)));
  } else if (night) {
    vec3 dark = vec3(0.066, 0.082, 0.112) * (1.0 + shade * 0.7);
    float glow = textureLod(uHuman, uv, 2.5).a;
    float grain = mix(middle.a, middle.a * 0.45 + fine.a * 0.55, fineFade);
    vec3 haze;
    color = dark + lamps(human.a, glow, grain, ahead.g, midFade, haze);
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
    float standsOut = 0.0;
    if (uSince >= 0.0) {
      float leadBefore;
      uint before = majority(uBefore, cellAt, leadBefore);
      if (before != state) {
        // The new colour comes over it like a tide; land without a state fades.
        float age = uSince + ${FLIP_BACK.toFixed(2)} - texture(uFlip, at).r * ${FLIP_SPAN.toFixed(2)};
        float taken = state == 0u ? smoothstep(0.0, ${FADE_SECONDS.toFixed(2)}, age) : smoothstep(-0.03, mix(0.12, 0.9, uStill), age);
        vec4 old = swatch(before);
        vec4 both = mix(vec4(old.rgb * old.a, old.a), vec4(fill.rgb * fill.a, fill.a), taken);
        fill = vec4(both.rgb / max(both.a, 0.001), both.a);
        if (taken < 0.5) toBorder = leadBefore * 0.5 * cellPx;
        if (state != 0u) standsOut = taken * (1.0 - smoothstep(0.35, ${FRESH_SECONDS.toFixed(2)}, age)) * (0.42 + 0.4 * exp(-max(age, 0.0) * 9.0));
      }
    }
    float band = 1.0 - smoothstep(0.0, 9.0, toBorder);
    color = mix(color, fill.rgb * (1.0 + shade * 0.25), fill.a * (0.78 + 0.16 * band * lineFade));
    // Borders are what the map is about: they show from further off than elsewhere.
    float line = (1.0 - smoothstep(0.5, 1.5, toBorder)) * smoothstep(0.5, 2.2, cellPx);
    color = mix(color, fill.a > 0.0 ? fill.rgb * 0.38 : vec3(0.35, 0.32, 0.3), line * 0.92);
    // Land just taken is brighter for a moment.
    color = mix(color, vec3(1.0, 0.97, 0.86), standsOut);
  } else if (uLayer == FAITH || uLayer == CULTURE) {
    float own;
    uint group = majority(uCategory, cellAt, own);
    vec4 fill = swatch(group);
    float edge = 1.0 - smoothstep(0.0, 5.0, own * 0.5 * cellPx);
    color = mix(color, fill.rgb * (1.0 + shade * 0.25), fill.a * (0.78 + 0.16 * edge * lineFade));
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

  // Ground poisoned by the user's meteors and volcanoes: grey, mottled, with the fields gone.
  if (ahead.b > 0.004) {
    float mottle = mix(middle.b, middle.b * 0.5 + fine.b * 0.5, fineFade);
    vec3 dust = mix(vec3(0.46, 0.44, 0.42), vec3(0.30, 0.29, 0.29), smoothstep(0.25, 0.8, mottle));
    if (night) dust *= 0.45;
    color = mix(color, dust, smoothstep(0.0, 0.6, ahead.b) * 0.62);
  }

  color = mix(sea, color, land);
  color = mix(color, lakeColor, lake * land);
  if (!night) {
    float outline = 1.0 - smoothstep(0.0, 1.6, abs(cover - 0.5) / max(fwidth(cover), 0.00001));
    color = mix(color, vec3(0.13, 0.22, 0.28), outline * 0.55 * smoothstep(0.5, 1.6, cellPx));
  }

  // The planet's own day and night, and the air seen edgewise round its rim.
  if (uCurl >= ${FLAT}) {
    float sun = dot(normal, uSun);
    float day = smoothstep(-0.14, 0.26, sun);
    if (!night) {
      float dusk = (1.0 - day) * uCurl;
      color *= mix(1.0, 0.86 + 0.22 * max(sun, 0.0), uCurl * day);
      // Maps of states, faiths and numbers keep more of their colour in the dark, to be read.
      bool countries = uLayer == POLITICAL || uLayer == FAITH || uLayer == CULTURE;
      vec3 dim = color * (uLayer == NATURAL ? vec3(0.17, 0.21, 0.34) : countries ? vec3(0.50, 0.52, 0.62) : vec3(0.27, 0.30, 0.43));
      float grain = mix(middle.a, middle.a * 0.45 + fine.a * 0.55, fineFade);
      vec3 haze;
      vec3 lit = lamps(human.a, textureLod(uHuman, uv, 2.5).a, grain, ahead.g, midFade, haze);
      color = mix(color, dim + lit * land * (1.0 - lake), dusk);
      // A thin red band where the sun is setting.
      color += vec3(0.09, 0.035, 0.0) * exp(-sun * sun * 90.0) * uCurl;
    }
    float rim = pow(1.0 - normal.z, 2.4) * smoothstep(0.75, 1.0, uCurl);
    color = mix(color, vec3(0.42, 0.66, 1.0), rim * (0.1 + 0.62 * day));
    if (covers < 1.0) color = mix(around(d), color, covers);
  }
  outColor = vec4(color, 1.0);
}`;

/** Rivers and routes: one instance per segment, widened on screen. */
export const LINE_VERTEX = `${HEAD}
${PROJECT}
layout(location = 0) in vec4 aEnds;
/** Distance along the path at the start in degrees, weight, height at each end (as in place below). */
layout(location = 1) in vec4 aInfo;
uniform float uOffset;
uniform float uWidth;
uniform float uWeightWidth;
uniform float uMinWeight;
out float vAcross;
out float vHalf;
out float vAlong;
out float vSeen;
out float vNight;
void main() {
  vec2 corner = CORNERS[gl_VertexID & 3];
  // The flat map draws three copies of the world side by side; the planet has only one.
  float from = uCurl < ${FLAT} ? aEnds.x + uOffset - uCenter.x : east(aEnds.x);
  vec3 start = place(from, aEnds.y, aInfo.z);
  vNight = nightfall();
  vec3 end = place(from + aEnds.z - aEnds.x, aEnds.w, aInfo.w);
  vec2 a = start.xy;
  vec2 b = end.xy;
  vSeen = horizon(mix(start.z, end.z, corner.x));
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
  gl_Position = aInfo.y < uMinWeight || max(start.z, end.z) <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const LINE_FRAGMENT = `${HEAD}
uniform vec4 uColor;
uniform vec4 uColor2;
/** Period in pixels (0 for a solid line) and the share of it that is drawn. */
uniform vec2 uDash;
/** How far the dashes have moved along the line, in periods. */
uniform float uShift;
/** How much the line dims on the planet's night side. */
uniform float uDim;
in float vAcross;
in float vHalf;
in float vAlong;
in float vSeen;
in float vNight;
out vec4 outColor;
void main() {
  float alpha = clamp(vHalf + 0.5 - abs(vAcross), 0.0, 1.0);
  vec4 color = uColor;
  if (uDash.x > 0.0) {
    float t = fract(vAlong / uDash.x - uShift);
    float on = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(uDash.y, uDash.y + 0.08, t));
    color = mix(uColor2, uColor, on);
  }
  outColor = vec4(color.rgb * (1.0 - uDim * vNight), 1.0) * (color.a * alpha * vSeen);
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
  vec2 at = mix(p0, p1, f - float(i));
  float dx = east(at.x);
  // Rockets climb, along the same curve as their lines.
  float lift = kind == 6 ? ${ORBIT_HEIGHT} * sin(t * 1.5708) : 0.0;
  vec3 here = place(dx, at.y, lift);
  float step0 = float(i) / float(${PATH_SAMPLES - 1});
  vec3 a = place(dx + p0.x - at.x, p0.y, kind == 6 ? ${ORBIT_HEIGHT} * sin(step0 * 1.5708) : 0.0);
  vec3 b = place(dx + p1.x - at.x, p1.y, kind == 6 ? ${ORBIT_HEIGHT} * sin((step0 + 1.0 / float(${PATH_SAMPLES - 1})) * 1.5708) : 0.0);
  vec2 dir = normalize((b.xy - a.xy) * way + vec2(0.0001, 0.0));
  vec2 corner = CORNERS[gl_VertexID & 3] * 2.0 - 1.0;
  float size = uSize[kind];
  vec2 p = here.xy + (dir * corner.x + vec2(-dir.y, dir.x) * corner.y) * size;
  vLocal = corner;
  vKind = kind;
  vAlpha = uShow[kind] * step(aTrip.y, uKeep[kind]) * smoothstep(0.0, 0.04, t) * (1.0 - smoothstep(0.96, 1.0, t)) * horizon(here.z);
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

/** Settlements, the ring round a chosen place, the mark where a power is aimed, and the ripples that mark fresh events. */
export const SPRITE_VERTEX = `${HEAD}
${PROJECT}
layout(location = 0) in vec4 aPlace;
layout(location = 1) in vec4 aLook;
layout(location = 2) in vec4 aColor;
uniform float uPx;
uniform float uDpr;
/** The map's clock, and 1 where things are to change without moving. */
uniform float uTime;
uniform float uStill;
out vec2 vLocal;
out vec4 vLook;
out vec4 vColor;
out float vRadius;
out float vGrown;
out float vAlpha;
out float vNight;
/** For a settlement: the radius it has as a mere dot, how much more than that it is, and how far its arrival and its growth have got (1 is over). */
out vec4 vLife;
void main() {
  // aPlace: lon, lat, symbol radius in screen pixels, footprint radius in degrees.
  // aLook: kind, flags, seed, the zoom at which it appears.
  // aColor, for a settlement: the radius of its dot from afar, when it arrived and when it grew, or 0, and how small to draw it from afar.
  float symbol = aPlace.z * uDpr;
  float foot = aPlace.w * uScale.y;
  float kind = aLook.x;
  bool settled = kind < 8.0;
  float shown = settled ? smoothstep(aLook.w * 0.86, aLook.w + 0.001, uPx) : 1.0;
  float came = settled && aColor.y > 0.0 ? clamp((uTime - aColor.y) / ${FLOURISH_SECONDS.toFixed(1)}, 0.0, 1.0) : 1.0;
  float rose = settled && aColor.z > 0.0 ? clamp((uTime - aColor.z) / ${FLOURISH_SECONDS.toFixed(1)}, 0.0, 1.0) : 1.0;
  // Over the whole world only the rise of a city is told, not of every market town.
  if (shown <= 0.0 && kind < 2.5) rose = 1.0;
  // From afar a place is a dot. It grows a little as the view comes nearer, until its symbol has room.
  float speck = settled ? aColor.x * uDpr * mix(aColor.w, 1.0, smoothstep(5.0, 18.0, uPx)) * (1.0 + 0.15 * clamp(log2(uPx / 3.5), 0.0, 4.0)) : 0.0;
  // A town that has become a greater one swells for a moment.
  if (settled) symbol *= 1.0 + 0.55 * sin(min(1.0, rose * 1.6) * 3.1416) * (1.0 - rose) * (1.0 - uStill);
  float radius = !settled ? symbol : max(symbol, foot * 1.25);
  vec2 corner = CORNERS[gl_VertexID & 3] * 2.0 - 1.0;
  vec3 here = place(east(aPlace.x), aPlace.y, 0.0);
  vNight = nightfall();
  float most = shown > 0.0 ? radius : speck;
  if (came < 1.0) most = max(most, 13.0 * uDpr);
  if (rose < 1.0) most = max(most, radius + 11.0 * uDpr);
  vec2 p = here.xy + corner * (most + 2.0);
  vLocal = corner * (most + 2.0);
  vLife = vec4(speck, shown, came, rose);
  vLook = aLook;
  vColor = aColor;
  vRadius = radius;
  vGrown = kind >= 8.0 ? 0.0 : smoothstep(1.15, 2.2, foot * 1.25 / symbol);
  vAlpha = (shown > 0.0 || speck > 0.0 ? 1.0 : 0.0) * horizon(here.z);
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
in float vNight;
in vec4 vLife;
uniform float uStill;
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

  if (kind >= 10.0) {
    // Where a power is aimed: a ring, four ticks and a dot, edged dark so that it shows on any ground.
    float axis = min(abs(vLocal.x), abs(vLocal.y));
    float tick = abs(r - 17.0 * u);
    float a = max(ring(r - 12.0 * u, 2.6 * u), max(fill(r - 3.0 * u), fill(max(axis - 1.3 * u, tick - 5.0 * u))));
    float edge = max(ring(r - 12.0 * u, 5.6 * u), max(fill(r - 4.6 * u), fill(max(axis - 2.8 * u, tick - 6.5 * u))));
    float cover = max(a, edge * 0.8);
    outColor = vec4(mix(vec3(0.08, 0.06, 0.04), vColor.rgb, a), 1.0) * (cover * vAlpha);
    return;
  }
  if (kind >= 9.0) {
    // A ripple: vLook.z is its age from 0 to 1.
    float age = vLook.z;
    float d = r - vRadius * (0.25 + 0.75 * age);
    float a = ring(d, 1.6 * u) * (1.0 - age) * (1.0 - age);
    outColor = vec4(vColor.rgb, 1.0) * (a * vAlpha);
    return;
  }
  if (kind >= 8.0) {
    float a = max(ring(r - (vRadius - 2.0 * u), 1.8 * u), ring(r - (vRadius - 5.5 * u), 0.9 * u) * 0.6);
    outColor = vec4(vColor.rgb, 1.0) * (a * vAlpha);
    return;
  }

  // On the night layer, and on the night side of the planet, a settlement is a light.
  float lamp = max(uGlow, vNight);
  vec3 ink = mix(vec3(0.17, 0.13, 0.10), vec3(0.9, 0.86, 0.74), lamp);
  vec3 paper = mix(vec3(0.97, 0.94, 0.86), vec3(1.0, 0.9, 0.62), lamp);
  vec3 accent = vec3(0.70, 0.17, 0.13);

  // Underneath: the light a new place arrives in, and the ring of one that has become a greater one.
  vec4 under = vec4(0.0);
  if (vLife.z < 1.0) {
    float t = vLife.z;
    float left = (1.0 - t) * (1.0 - t);
    float warm = (1.0 - smoothstep(0.0, 8.0 * u, r)) * 0.75 * left;
    float round_ = ring(r - mix(11.0 * u * (1.0 - (1.0 - t) * (1.0 - t)), 6.0 * u, uStill), 1.5 * u) * left * 0.9;
    under = vec4(mix(vec3(1.0, 0.82, 0.42), vec3(1.0, 0.95, 0.78), round_), 1.0) * max(warm, round_);
  }
  if (vLife.w < 1.0) {
    float t = vLife.w;
    float d = r - vRadius - mix(1.5 + 6.0 * (1.0 - (1.0 - t) * (1.0 - t)), 3.0, uStill) * u;
    float gold = ring(d, 1.9 * u) * (1.0 - t * t);
    float rim = ring(d, 3.6 * u) * (1.0 - t * t) * 0.55;
    under = mix(under, vec4(0.16, 0.11, 0.06, 1.0), rim * (1.0 - gold));
    under = mix(under, vec4(1.0, 0.83, 0.36, 1.0), gold);
  }
  if (vLife.y <= 0.0) {
    // Too small for a symbol at this zoom: a dot, so that the many add up to a country filling with people.
    float dot_ = clamp(vLife.x + 0.5 - r, 0.0, 1.0) * min(1.0, vLife.x * 1.1) * (1.0 - uGlow) * 0.7;
    outColor = (under * (1.0 - dot_) + vec4(ink, 1.0) * dot_) * vAlpha;
    return;
  }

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
      c = mix(vec3(0.34, 0.31, 0.28), ink, lamp);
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
    roof = mix(roof, vec3(1.0, 0.86, 0.55) * (0.5 + hash(id + 5.0)), lamp * 0.85);
    float a = block * (1.0 - smoothstep(0.95, 1.1, rr)) * (ruined ? 0.6 : 0.96);
    vec3 c = roof;
    // A pale haze of yards and lanes under the blocks ties them into one place.
    // Streets show as the paler ground between the blocks.
    float haze = (1.0 - smoothstep(0.6, 1.02, rr)) * 0.78 * (1.0 - lamp);
    vec3 yard = mix(mix(vec3(0.82, 0.76, 0.64), vec3(0.80, 0.78, 0.75), uEra), vec3(0.62, 0.71, 0.50), park * (1.0 - lamp));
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
  float covers = mixed.a * vLife.y;
  outColor = (under * (1.0 - covers) + vec4(mixed.rgb, 1.0) * covers) * vAlpha;
}`;

/** Names: quads cut from a picture of rendered text. */
export const LABEL_VERTEX = `${HEAD}
${PROJECT}
/** lon, lat, then the offset of the label's middle from that point in pixels. */
layout(location = 0) in vec4 aAnchor;
/** Where the text sits in the picture, in pixels: x, y, width, height. */
layout(location = 1) in vec4 aRect;
/** Opacity, rotation in radians, and how large it is against its picture. */
layout(location = 2) in vec3 aStyle;
uniform vec2 uAtlas;
out vec2 vUv;
out float vAlpha;
void main() {
  vec2 corner = CORNERS[gl_VertexID & 3];
  vec2 size = aRect.zw * aStyle.z;
  vec2 local = (corner - 0.5) * size;
  float c = cos(aStyle.y);
  float s = sin(aStyle.y);
  vec3 here = place(east(aAnchor.x), aAnchor.y, 0.0);
  vec2 middle = here.xy + aAnchor.zw;
  // Upright text is snapped to whole pixels so that it stays sharp.
  if (aStyle.y == 0.0 && aStyle.z == 1.0) middle = floor(middle + 0.5 * uView - 0.5 * aRect.zw + 0.5) - 0.5 * uView + 0.5 * aRect.zw;
  vec2 p = middle + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vUv = (aRect.xy + vec2(corner.x, 1.0 - corner.y) * aRect.zw) / uAtlas;
  vAlpha = aStyle.x * horizon(here.z);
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

/**
 * War: arrows of advance, armies marching and standing, the battle mark with its smoke and flashes,
 * fleets standing off and people fleeing. One buffer is built for each snapshot; all the movement is
 * worked out here from the clock. What follows a way reads it from a row of `uWays`.
 */
export const WAR_VERTEX = `${HEAD}
${PROJECT}
/** lon, lat, then the way back to where the army comes from, in degrees; or the row and length of a way. */
layout(location = 0) in vec4 aPlace;
/** Kind of quad, picture, size in pixels, seed. */
layout(location = 1) in vec4 aKind;
/** The army's colour, and the zoom at which it appears. */
layout(location = 2) in vec4 aColor;
/** Pixels along and across the way, then when it appeared and when it goes. */
layout(location = 3) in vec4 aOff;
uniform sampler2D uWays;
uniform float uTime;
uniform float uPx;
uniform float uDpr;
/** How large war is drawn at this zoom. */
uniform float uSize;
uniform float uAlpha;
out vec2 vLocal;
out vec2 vUv;
out vec3 vColor;
out vec4 vArgs;
out float vAlpha;
flat out int vKind;

float rnd(float n) { return fract(sin(n * 91.7 + 13.1) * 43758.5453); }

/** The way this quad follows: its row, its end on screen, and how many pixels of it there are. */
int row;
vec2 end_;
float ex;
float stretch;
float total;

/**
 * The point of the way so many pixels short of its end: where on screen, how squarely it faces the
 * viewer, and whether it is over water. From far off the way is drawn larger than life, from its end.
 */
vec4 onWay(float d) {
  float f = clamp(1.0 - d / total, 0.0, 1.0);
  // The points lie closer where the way bends: find the two this far along falls between.
  int i = 0;
  int high = ${WAY_SAMPLES - 2};
  while (i < high) {
    int mid = (i + high + 1) / 2;
    if (texelFetch(uWays, ivec2(mid, row), 0).w <= f) i = mid;
    else high = mid - 1;
  }
  vec4 a = texelFetch(uWays, ivec2(i, row), 0);
  vec4 b = texelFetch(uWays, ivec2(i + 1, row), 0);
  float from = i == 0 ? 0.0 : a.w;
  float to = i == ${WAY_SAMPLES - 2} ? 1.0 : b.w;
  vec3 w = mix(a.xyz, b.xyz, clamp((f - from) / max(to - from, 1e-6), 0.0, 1.0));
  vec3 q = place(ex + w.x, w.y, 0.0);
  return vec4(end_ + (q.xy - end_) * stretch, q.z, w.z);
}

vec2 heading(vec2 from, vec2 to) {
  vec2 d = to - from;
  float far = length(d);
  return far > 0.001 ? d / far : vec2(1.0, 0.0);
}

void main() {
  int kind = int(aKind.x);
  float u = uDpr * uSize;
  float seed = aKind.w;
  float x = east(aPlace.x);
  vec3 here = place(x, aPlace.y, 0.0);
  bool follows = kind == ${Quad.Arrow} || kind == ${Quad.March} || kind == ${Quad.Return} || kind == ${Quad.Settle};

  float age = uTime - aOff.z;
  float alive = 1.0 - smoothstep(aOff.w - 1.0, aOff.w, uTime);
  float least = aColor.w;
  float alpha = uAlpha * alive * smoothstep(0.0, 0.3, age) * (least <= 0.0 ? 1.0 : smoothstep(least * 0.86, least, uPx));
  // A new battle springs up.
  float pop = 1.0 + 0.6 * (1.0 - smoothstep(0.0, 0.7, age));

  vec2 corner = CORNERS[gl_VertexID & 3] * 2.0 - 1.0;
  // Settlers are small figures over the whole world, where their row of beads tells the way.
  float half_ = 0.5 * aKind.z * u * (kind == ${Quad.Settle} ? mix(0.62, 1.0, smoothstep(5.0, 16.0, uPx)) : 1.0);
  vec2 mid = here.xy;
  vec2 local = corner * half_;
  vec2 p;
  float face = 1.0;
  float picture_ = aKind.y;
  vArgs = vec4(half_, seed, u, 0.0);

  if (follows) {
    int look = kind == ${Quad.Arrow} ? int(aKind.y) : -1;
    row = int(aPlace.z);
    end_ = here.xy;
    ex = x;
    float long_ = max(1.0, aPlace.w * uScale.y);
    // The way is drawn at least long enough to be seen, and no longer than the eye can follow.
    stretch = max(1.0, (kind == ${Quad.Settle} || (kind == ${Quad.Arrow} && int(aKind.y) == ${Ribbon.Settle}) ? 38.0 : 54.0) * u / long_);
    total = long_ * stretch;
    // Those who flee are followed only for the start of their road.
    bool settlers = look == ${Ribbon.Settle} || kind == ${Quad.Settle};
    bool civil = look == ${Ribbon.Flight} || (look < 0 && (int(aKind.y) == ${SPRITES.indexOf('walker')} || int(aKind.y) == ${SPRITES.indexOf('cart')}));
    float reach = texelFetch(uWays, ivec2(0, row), 0).w * uScale.y * stretch;
    // Where fights crowd, an arrow and its column are no longer than there is room for.
    float room = texelFetch(uWays, ivec2(${WAY_SAMPLES - 1}, row), 0).w * uScale.y * 1.5;
    float most = look == ${Ribbon.War} || settlers ? 2600.0 * u : civil ? 190.0 * u : clamp(room, 80.0 * u, 560.0 * u);
    float shown = min(total, max(most, reach + 140.0 * u));
    if (kind == ${Quad.Arrow}) {
      // Close enough to show the clash, the arrow stops short of it.
      float tip = look == ${Ribbon.War} ? 2.0 * u : look == ${Ribbon.Flight} ? 14.0 * u : look == ${Ribbon.Settle} ? 5.0 * u : mix(9.0, 24.0, smoothstep(6.0, 11.0, uPx)) * u;
      float span = max(1.0, shown - tip);
      float hw = aKind.z * u;
      if (look == ${Ribbon.Flight}) alpha *= smoothstep(8.0, 14.0, uPx);
      if (aOff.x >= 0.0) {
        vec2 c = CORNERS[gl_VertexID & 3];
        float n = aOff.x + c.x;
        vec4 at = onWay(shown - span * n / ${RIBBON_PIECES}.0);
        vec4 a = onWay(shown - span * max(n - 1.0, 0.0) / ${RIBBON_PIECES}.0);
        vec4 b = onWay(shown - span * min(n + 1.0, ${RIBBON_PIECES}.0) / ${RIBBON_PIECES}.0);
        vec2 dir = heading(a.xy, b.xy);
        float side_ = c.y * 2.0 - 1.0;
        p = at.xy + vec2(-dir.y, dir.x) * side_ * (hw + 2.0 * u);
        local = vec2(span * n / ${RIBBON_PIECES}.0, side_ * (hw + 2.0 * u));
        alpha *= horizon(at.z);
        vArgs = vec4(span, hw, u, float(look));
      } else {
        // The head, or the bar where an advance was stopped.
        float head = 11.0 * u * aKind.z / 7.0;
        vec4 at = onWay(tip);
        vec2 dir = heading(onWay(tip + 14.0 * u).xy, at.xy);
        local = corner * vec2(head * 0.5 + 2.0 * u, hw * 1.15 + 2.0 * u);
        p = at.xy + dir * (local.x - head * 0.5) + vec2(-dir.y, dir.x) * local.y;
        alpha *= horizon(at.z);
        vArgs = vec4(head, hw, u, float(look + 10));
      }
    } else {
      // The column stops short of the fighting, so that the two do not pile up.
      float span = max(1.0, shown - (settlers ? 4.0 : 32.0) * u);
      // One clear of the next, and only as many as the way has room for.
      float gap = min(aKind.z * 0.8 * u / span, 0.45);
      if (aOff.x > 1.0 && aOff.x * gap > 0.7) alpha = 0.0;
      // A steady pace on screen. A beaten army and those who flee go back along the way.
      bool back = kind == ${Quad.Return};
      float t = back ? fract(seed - uTime * 12.0 * u / span + aOff.x * gap) : fract(uTime * (settlers ? 13.0 + span / u * 0.05 : 15.0) * u / span + seed - aOff.x * gap);
      float d = shown - t * span;
      vec4 at = onWay(d);
      vec2 dir = heading(onWay(d + 5.0 * u).xy, onWay(max(0.0, d - 5.0 * u)).xy);
      mid = at.xy + vec2(-dir.y, dir.x) * aOff.y * u;
      mid.y += half_ * 0.45 + abs(sin(uTime * 8.0 + seed * 40.0 + aOff.x * 2.1)) * 1.2 * u;
      face = (back ? -dir.x : dir.x) < -0.05 ? -1.0 : 1.0;
      // Far out an army is only its arrow.
      alpha *= horizon(at.z) * smoothstep(0.0, 0.1, t) * (1.0 - smoothstep(0.9, 1.0, t)) * (settlers ? 1.0 : smoothstep(6.0, 11.0, uPx));
      // Over water everyone goes by ship.
      if (at.w > 0.5) picture_ = ${SPRITES.indexOf('ship')}.0;
      p = mid + local;
    }
  } else {
    vec3 behind = place(x + aPlace.z, aPlace.y + aPlace.w, 0.0);
    vec2 dir = heading(behind.xy, here.xy);
    vec2 side = vec2(-dir.y, dir.x);
    alpha *= horizon(here.z);
    if (kind == ${Quad.Fly}) {
      float reach = clamp(length(here.xy - behind.xy), 90.0 * u, 200.0 * u);
      float t = fract(uTime * 46.0 * u / reach + seed);
      mid = mix(here.xy - dir * reach, here.xy + dir * 34.0 * u, t) + side * aOff.y * u;
      alpha *= smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.86, 1.0, t)) * smoothstep(6.0, 11.0, uPx);
      mid.y += 17.0 * u;
      face = dir.x < -0.05 ? -1.0 : 1.0;
      p = mid + local;
    } else if (kind == ${Quad.Stand}) {
      float toward = aOff.x < 0.0 ? 1.0 : -1.0;
      // Along a border they face across it. In a battle they face each other side by side, under the
      // mark, whichever way the army came.
      bool fighting = aOff.z > -1000.0;
      vec2 axis = fighting ? vec2(dir.x < 0.0 ? -1.0 : 1.0, 0.0) : dir;
      mid += axis * aOff.x * u + vec2(-axis.y, axis.x) * aOff.y * u * (fighting ? axis.x : 1.0);
      // They sway at each other.
      mid += axis * toward * max(0.0, sin(uTime * (fighting ? 6.0 : 3.2) + seed * 30.0)) * 2.4 * u;
      // The clash stands below the town's name.
      mid.y += fighting ? -half_ * 0.95 : half_ * 0.35;
      face = axis.x * toward < -0.05 ? -1.0 : 1.0;
      // Far out a battle is only its mark; a border is still seen to have soldiers on it.
      if (fighting) alpha *= smoothstep(6.0, 11.0, uPx);
      p = mid + local;
    } else if (kind == ${Quad.Mark}) {
      mid.y += ${MARK_LIFT}.0 * u;
      local = corner * half_ * 1.9 * pop;
      vArgs = vec4(half_ * pop, seed, u, aKind.y);
      p = mid + local;
    } else if (kind == ${Quad.Smoke}) {
      float t = fract(uTime * 0.32 + seed);
      mid += vec2(aOff.x + t * 10.0 + sin(seed * 20.0) * 3.0, 4.0 + t * 38.0) * u;
      half_ *= 0.55 + t * 0.85;
      local = corner * half_;
      alpha *= smoothstep(0.0, 0.18, t) * (1.0 - t) * smoothstep(5.0, 9.0, uPx);
      vArgs = vec4(half_, seed, u, t);
      p = mid + local;
    } else if (kind == ${Quad.Flash}) {
      float beat = uTime * 1.7 + seed * 7.0;
      float n = floor(beat) + seed * 17.0;
      mid += vec2(rnd(n) - 0.5, rnd(n + 3.0) - 0.5) * vec2(40.0, 18.0) * u;
      alpha *= step(fract(beat), 0.2) * smoothstep(5.0, 9.0, uPx);
      p = mid + local;
    } else {
      // The line two armies face each other across.
      local = corner * vec2(0.18, 0.62) * half_ * 2.0;
      p = mid + dir * local.x + side * local.y;
    }
  }

  vec2 cell = vec2(mod(picture_, ${SPRITE_COLUMNS}.0), floor(picture_ / ${SPRITE_COLUMNS}.0));
  vec2 uv = vec2(face * corner.x, -corner.y) * 0.5 + 0.5;
  vUv = (cell + uv) / vec2(${SPRITE_COLUMNS}.0, ${Math.ceil(SPRITES.length / SPRITE_COLUMNS)}.0);
  vLocal = local;
  vColor = aColor.rgb;
  vAlpha = alpha;
  vKind = kind;
  gl_Position = alpha <= 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const WAR_FRAGMENT = `${HEAD}
uniform sampler2D uSprites;
uniform float uTime;
uniform float uStill;
in vec2 vLocal;
in vec2 vUv;
in vec3 vColor;
in vec4 vArgs;
in float vAlpha;
flat in int vKind;
out vec4 outColor;

const vec3 INK = vec3(0.10, 0.07, 0.05);
const vec3 PALE = vec3(0.98, 0.95, 0.87);

float fill(float d) { return clamp(0.5 - d, 0.0, 1.0); }

/** A picture's three inks coloured in, premultiplied. */
vec4 picture(vec2 uv, vec3 team) {
  vec4 t = texture(uSprites, uv);
  return vec4(team * t.r + PALE * t.g + INK * max(0.0, t.a - t.r - t.g), t.a);
}

/** A shape in a colour with a dark edge round it. */
vec4 inked(float d, vec3 color, float edge) {
  return vec4(mix(INK, color, fill(d)), 1.0) * fill(d - edge);
}

void ribbon() {
  float u = vArgs.z;
  float x = vLocal.x, y = abs(vLocal.y);
  int look = int(vArgs.w);
  if (look >= 10) {
    float head = vArgs.x, hw = vArgs.y;
    float tx = vLocal.x + head * 0.5;
    if (look - 10 == ${Ribbon.Beaten}) {
      // Held: a bar across the way, where it was stopped.
      outColor = inked(max(abs(tx - head + 2.4 * u) - 2.2 * u, y - hw * 1.1), vColor, 1.6 * u) * vAlpha;
    } else {
      outColor = inked(max((y - hw * (head - tx) / head) * 0.8, max(-tx, tx - head)), vColor, 1.5 * u) * (vAlpha * 0.95);
    }
    return;
  }
  float span = vArgs.x, hw = vArgs.y;
  if (look == ${Ribbon.Advance}) {
    float scale = hw / (7.0 * u);
    // The shaft widens towards the head.
    float wide = mix(0.8, 2.6, clamp(x / span, 0.0, 1.0)) * u * scale;
    float d = max(y - wide, x - (span - 9.0 * u * scale));
    float flow = smoothstep(0.55, 0.75, fract((x - uTime * 17.0 * u) / (13.0 * u)));
    outColor = inked(d, mix(vColor, PALE, flow * 0.45), 1.5 * u) * (vAlpha * smoothstep(0.0, min(span * 0.28, 110.0 * u), x) * 0.95);
    return;
  }
  if (look == ${Ribbon.Settle}) {
    // A row of small beads that run on to the new land, with a ring waiting at the end.
    float bead = mod(x - uTime * 9.0 * u * (1.0 - uStill), 7.0 * u) - 3.5 * u;
    float d = length(vec2(bead, y)) - 1.25 * u;
    outColor = inked(d, mix(vColor, PALE, 0.35), 1.0 * u) * (vAlpha * smoothstep(0.0, span * 0.25, x) * (1.0 - smoothstep(span - 3.0 * u, span, x)) * 0.92);
    return;
  }
  if (look == ${Ribbon.Flight}) {
    // A track of footsteps leading away.
    float step_ = mod(x + uTime * 7.0 * u, 9.0 * u) - 4.5 * u;
    outColor = inked(length(vec2(step_, y)) - 1.7 * u, vColor, 1.2 * u) * (vAlpha * smoothstep(0.0, span * 0.2, x) * 0.95);
    return;
  }
  // Broken lines: an advance beaten back, running home, and a war that has not yet come to a fight.
  bool beaten = look == ${Ribbon.Beaten};
  float every = (beaten ? 11.0 : 13.0) * u;
  float travel = beaten ? uTime * 11.0 * u : -uTime * 6.0 * u;
  float dash = abs(mod(x + travel, every) - every * 0.5) - every * 0.3;
  float wide = (beaten ? 1.9 * hw / (7.0 * u) : 1.5) * u;
  float d = max(max(y - wide, dash), x - (span - (beaten ? 4.0 * u : 0.0)));
  vec3 c = beaten ? mix(vColor, PALE, 0.25) : vColor;
  outColor = inked(d, c, 1.3 * u) * (vAlpha * smoothstep(0.0, beaten ? min(span * 0.28, 110.0 * u) : 12.0 * u, x) * 0.9);
}

void mark() {
  float u = vArgs.z;
  float R = vArgs.x;
  int look = int(vArgs.w);
  float r = length(vLocal);
  bool field = look == ${MarkLook.Field} || look == ${MarkLook.FieldHeld};
  bool sea = look == ${MarkLook.Sea} || look == ${MarkLook.SeaHeld};
  bool town = look == ${MarkLook.Town};
  float body;
  if (field) {
    // A fight in the open country: a diamond.
    body = (abs(vLocal.x) + abs(vLocal.y)) * 0.7071 - R * 0.97;
  } else if (look == ${MarkLook.Held}) {
    // A town that held: a shield, whose point is down at it.
    vec2 q = vec2(abs(vLocal.x), vLocal.y);
    body = q.y > 0.0 ? max(q.x - R * 0.98, q.y - R * 0.92) : length(q + vec2(R * 0.62, 0.0)) - R * 1.6;
  } else {
    // A little tail points down at the place.
    float tailY = -vLocal.y - R * 0.7;
    float tail = max(abs(vLocal.x) - (R * 0.8 - tailY) * 0.55, max(-tailY, tailY - R * 0.85));
    body = min(r - R, tail);
  }
  float beat = fract(uTime * 0.8 + vArgs.y);
  float fighting = look == ${MarkLook.Town} || look == ${MarkLook.Field} || look == ${MarkLook.Sea} ? 1.0 : 0.0;
  float ringed = clamp(1.5 * u - abs(r - R * (1.05 + 0.75 * beat)), 0.0, 1.0) * (1.0 - beat) * fighting;
  vec4 c = vec4(vec3(1.0, 0.36, 0.2), 1.0) * ringed;
  float dark = fill(body - 1.8 * u);
  c = c * (1.0 - dark) + vec4(INK, 1.0) * dark;
  c = mix(c, vec4(vColor, 1.0), fill(body));
  vec3 inner = sea ? vec3(0.07, 0.27, 0.49) : field ? vec3(0.35, 0.30, 0.10) : look == ${MarkLook.Held} ? vec3(0.19, 0.26, 0.35) : vec3(0.55, 0.09, 0.06);
  c = mix(c, vec4(inner, 1.0), town || sea ? fill(r - (R - 2.4 * u)) : fill(body + 2.4 * u));
  int glyph = look == ${MarkLook.Town} || look == ${MarkLook.Field} ? ${SPRITES.indexOf('swords')} : look == ${MarkLook.Sea} ? ${SPRITES.indexOf('ship')} : ${SPRITES.indexOf('shield')};
  vec2 at = vLocal / (R * (field ? 0.8 : 0.9)) * 0.5;
  if (abs(at.x) < 0.5 && abs(at.y) < 0.5) {
    float g = float(glyph);
    vec2 cell = vec2(mod(g, ${SPRITE_COLUMNS}.0), floor(g / ${SPRITE_COLUMNS}.0));
    vec4 s = textureLod(uSprites, (cell + vec2(at.x, -at.y) + 0.5) / vec2(${SPRITE_COLUMNS}.0, ${Math.ceil(SPRITES.length / SPRITE_COLUMNS)}.0), 1.0);
    c = c * (1.0 - s.a) + vec4(PALE * min(1.0, s.g + s.r) + INK * max(0.0, s.a - s.g - s.r), s.a);
  }
  if (sea) {
    float wave = abs(vLocal.y + R * 0.6 - sin(vLocal.x / (R * 0.14)) * R * 0.08) - 0.8 * u;
    c = mix(c, vec4(PALE, 1.0), fill(wave) * fill(r - (R - 2.4 * u)));
  }
  outColor = c * vAlpha;
}

void main() {
  float u = vArgs.z;
  float r = length(vLocal);
  if (vKind == ${Quad.March} || vKind == ${Quad.Settle} || vKind == ${Quad.Return} || vKind == ${Quad.Stand} || vKind == ${Quad.Fly}) {
    outColor = picture(vUv, vColor) * vAlpha;
    return;
  }
  if (vKind == ${Quad.Arrow}) {
    ribbon();
    return;
  }
  if (vKind == ${Quad.Mark}) {
    mark();
    return;
  }
  if (vKind == ${Quad.Smoke}) {
    float soft = 1.0 - smoothstep(0.55, 1.0, r / vArgs.x);
    vec3 c = mix(vColor, vec3(0.78, 0.75, 0.70), vArgs.w);
    c = mix(vec3(1.0, 0.55, 0.15), c, smoothstep(0.0, 0.22, vArgs.w));
    outColor = vec4(c, 1.0) * (soft * min(1.0, vAlpha * 1.6) * 0.85);
    return;
  }
  if (vKind == ${Quad.Flash}) {
    // A four pointed spark.
    vec2 q = abs(vLocal) / vArgs.x;
    float d = pow(sqrt(q.x) + sqrt(q.y), 2.0);
    float a = 1.0 - smoothstep(0.7, 1.05, d);
    float glow = (1.0 - smoothstep(0.0, 0.8, r / vArgs.x)) * 0.5;
    outColor = vec4(mix(vColor, vec3(1.0), 1.0 - smoothstep(0.0, 0.45, d)), 1.0) * (max(a, glow) * vAlpha);
    return;
  }
  // A broken red line between two armies.
  vec2 half_ = vec2(0.18, 0.62) * vArgs.x * 2.0;
  float wave = vLocal.x - sin(vLocal.y / (2.2 * u) + uTime * 2.0 + vArgs.y * 6.0) * 1.3 * u;
  float line_ = clamp(1.6 * u - abs(wave), 0.0, 1.0);
  float edge = clamp(2.9 * u - abs(wave), 0.0, 1.0);
  float ends = 1.0 - smoothstep(0.75, 1.0, abs(vLocal.y) / half_.y);
  outColor = vec4(mix(INK, vColor, line_), 1.0) * (edge * ends * vAlpha);
}`;
