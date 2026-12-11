/** The shaders of the news marks: a parchment disc with its picture, and the way each kind arrives. */
import { NEWS, STIR_SECONDS, Stir } from './news.ts';
import { PROJECT, HEAD } from './shaders.ts';
import { SPRITE_COLUMNS } from './warArt.ts';

const ROWS = Math.ceil(NEWS.length / SPRITE_COLUMNS);

export const NEWS_VERTEX = `${HEAD}
${PROJECT}
/** lon, lat, and how far the mark floats from there in screen pixels. */
layout(location = 0) in vec4 aPlace;
/** Picture, when it came, opacity, radius. */
layout(location = 1) in vec4 aLook;
/** Colour of the rim, and how it moves. */
layout(location = 2) in vec4 aColor;
uniform float uTime;
uniform float uDpr;
uniform float uSize;
uniform float uAlpha;
/** 1 where things are to change without moving. */
uniform float uStill;
out vec2 vLocal;
out vec2 vGround;
out vec3 vColor;
flat out vec4 vArgs;
flat out int vPicture;
flat out int vStir;
out float vAlpha;
void main() {
  float u = uDpr * uSize;
  vec3 here = place(east(aPlace.x), aPlace.y, 0.0);
  float age = uTime - aLook.y;
  vStir = int(aColor.w);
  vec2 lift = aPlace.zw * u;
  // It springs up from its place, or comes down on it.
  float come = 1.0 - pow(1.0 - clamp(age / 0.5, 0.0, 1.0), 3.0);
  float grown = mix(0.4 + 0.6 * come + 0.22 * sin(clamp(age / 0.6, 0.0, 1.0) * 3.1416), 1.0, uStill);
  vec2 from = vStir == ${Stir.Drop} ? lift + vec2(0.0, 26.0 * u) : lift * 0.35;
  vec2 middle = mix(mix(from, lift, come), lift, uStill);
  if (vStir == ${Stir.Shake}) middle.x += sin(age * 34.0) * 2.2 * u * exp(-age * 3.2) * (1.0 - uStill);
  float R = aLook.w * u * grown;
  vec2 corner = CORNERS[gl_VertexID & 3] * 2.0 - 1.0;
  float reach = aLook.w * u * 4.2;
  vLocal = corner * reach;
  vGround = vLocal + middle;
  vColor = aColor.rgb;
  vArgs = vec4(R, u, age, atan(middle.x, middle.y));
  vPicture = int(aLook.x);
  vAlpha = aLook.z * uAlpha * horizon(here.z);
  vec2 p = here.xy + middle + vLocal;
  gl_Position = vAlpha <= 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p / (0.5 * uView), 0.0, 1.0);
}`;

export const NEWS_FRAGMENT = `${HEAD}
uniform sampler2D uFaces;
uniform float uStill;
in vec2 vLocal;
in vec2 vGround;
in vec3 vColor;
flat in vec4 vArgs;
flat in int vPicture;
flat in int vStir;
in float vAlpha;
out vec4 outColor;

const vec3 INK = vec3(0.15, 0.11, 0.08);
const vec3 PALE = vec3(1.0, 0.985, 0.93);
const vec3 PARCHMENT = vec3(0.95, 0.90, 0.78);

float fill(float d) { return clamp(0.5 - d, 0.0, 1.0); }
float ring(float d, float width) { return clamp(width * 0.5 + 0.5 - abs(d), 0.0, 1.0); }
vec2 turned(vec2 p, float a) { return vec2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)); }

/** What stirs round the mark as it arrives, in the colour of the light or the sickness it brings. */
float stirring(float age, float R, float u, out vec3 tone) {
  float t = clamp(age / ${STIR_SECONDS.toFixed(1)}, 0.0, 1.0);
  float ease = 1.0 - (1.0 - t) * (1.0 - t);
  float gone = (1.0 - t) * (1.0 - t);
  float r = length(vLocal);
  float g = length(vGround * vec2(1.0, 1.35));
  tone = mix(vColor, vec3(1.0, 0.93, 0.72), 0.45);
  if (vStir == ${Stir.Glow}) {
    float flicker = 0.8 + 0.2 * sin(age * 9.0) * sin(age * 5.3 + 1.0);
    return (1.0 - smoothstep(R * 0.8, R * (1.7 + 0.5 * ease), r)) * gone * flicker;
  }
  if (vStir == ${Stir.Spread}) {
    tone = vColor;
    float a = 0.0;
    for (int k = 0; k < 3; k++) {
      float s = clamp(age / 1.9 - float(k) * 0.32, 0.0, 1.0);
      if (s <= 0.0) continue;
      float dots = step(0.4, fract(atan(vGround.y, vGround.x) * 2.55 + float(k) * 0.4));
      a = max(a, ring(g - R * (0.3 + 2.3 * s), 2.4 * u) * dots * (1.0 - s));
    }
    return a;
  }
  if (vStir == ${Stir.Halo}) {
    return (1.0 - smoothstep(0.0, R * 0.9, abs(r - R * (1.0 + 1.7 * ease)))) * gone * 0.7;
  }
  if (vStir == ${Stir.Shine}) {
    float ray = pow(max(0.0, cos(atan(vLocal.y, vLocal.x) * 4.0 + age * 0.5)), 5.0);
    return ray * smoothstep(R * 0.9, R * 1.2, r) * (1.0 - smoothstep(R * 1.3, R * (1.5 + 1.1 * ease), r)) * (1.0 - t * t);
  }
  if (vStir == ${Stir.Join}) {
    // Two halves of a ring that close.
    float open = (1.0 - smoothstep(0.0, 1.2, age)) * 1.1;
    float a = abs(abs(atan(vLocal.x, vLocal.y)) - 1.5708);
    return ring(r - R * 1.42, 2.4 * u) * step(a, 1.58 - open) * (1.0 - smoothstep(1.8, 3.0, age));
  }
  if (vStir == ${Stir.Climb}) {
    // A light that climbs away from the place, with its trail.
    float top = R * (1.2 + 2.8 * t * t * 1.4);
    float line_ = (1.0 - smoothstep(0.6 * u, 2.2 * u, abs(vLocal.x))) * step(R, vLocal.y) * step(vLocal.y, top) * clamp(1.0 - (top - vLocal.y) / (R * 1.6), 0.0, 1.0);
    return max(line_, 1.0 - smoothstep(1.2 * u, 3.0 * u, length(vLocal - vec2(0.0, top)))) * (1.0 - smoothstep(0.75, 1.0, t));
  }
  if (vStir == ${Stir.Rock}) {
    float s = fract(age * 0.8);
    float wake = ring(g - R * (0.25 + 1.2 * s), 1.6 * u) * (1.0 - s) * gone;
    return wake;
  }
  if (vStir == ${Stir.Topple}) {
    // Dust settling.
    tone = vec3(0.72, 0.67, 0.60);
    return (1.0 - smoothstep(R * 0.2, R * (0.7 + 1.1 * ease), length(vGround * vec2(1.0, 2.2)))) * gone * 0.65;
  }
  float s = clamp(age / 1.5, 0.0, 1.0);
  return ring(g - R * (0.2 + 1.5 * s), 2.0 * u) * (1.0 - s);
}

void main() {
  float R = vArgs.x, u = vArgs.y, age = vArgs.z;
  vec3 tone;
  float around = uStill > 0.5 ? 0.0 : stirring(age, R, u, tone);
  vec4 c = vec4(tone, 1.0) * clamp(around, 0.0, 1.0);

  // A disc with a little tail that points down at its place.
  vec2 q = turned(vLocal, vArgs.w);
  float down = -q.y - R * 0.7;
  float tail = max(abs(q.x) - (R * 0.8 - down) * 0.55, max(-down, down - R * 0.85));
  float r = length(vLocal);
  float body = min(r - R, tail);
  // A soft shadow lifts it off the map.
  float shadow = (1.0 - smoothstep(0.0, 5.0 * u, length(vLocal + vec2(0.0, 1.6 * u)) - R)) * 0.34;
  c = c * (1.0 - shadow) + vec4(0.0, 0.0, 0.0, shadow);
  float dark = fill(body - 1.3 * u);
  c = c * (1.0 - dark) + vec4(INK, 1.0) * dark;
  c = mix(c, vec4(vColor, 1.0), fill(body));
  c = mix(c, vec4(PARCHMENT, 1.0), fill(r - (R - 2.3 * u)));

  float live = 1.0 - uStill;
  float lean = vStir == ${Stir.Topple} ? -0.5 * (1.0 - exp(-age * 2.2)) * (1.0 - smoothstep(1.4, 2.6, age)) * live : vStir == ${Stir.Rock} ? 0.24 * sin(age * 4.2) * exp(-age * 0.9) * live : 0.0;
  vec2 at = turned(vLocal, lean) / (R * 0.76) * 0.5;
  if (vStir == ${Stir.Climb}) at.y += 0.28 * exp(-age * 2.4) * live;
  if (abs(at.x) < 0.5 && abs(at.y) < 0.5) {
    float g = float(vPicture);
    vec2 cell = vec2(mod(g, ${SPRITE_COLUMNS}.0), floor(g / ${SPRITE_COLUMNS}.0));
    vec4 s = texture(uFaces, (cell + vec2(at.x, -at.y) + 0.5) / vec2(${SPRITE_COLUMNS}.0, ${ROWS}.0));
    // It grows out of the ground line.
    if (vStir == ${Stir.Rise}) s *= mix(smoothstep(0.0, 0.12, age * 1.5 - 0.1 - (at.y + 0.5)), 1.0, uStill);
    s *= fill(r - (R - 2.3 * u));
    c = c * (1.0 - s.a) + vec4(vColor * s.r + PALE * s.g + INK * max(0.0, s.a - s.r - s.g), s.a);
  }
  outColor = c * vAlpha;
}`;
