/**
 * Paints the Moon or Mars as a globe: one full screen pass over a picture of the surface, lit from
 * the side so that craters and mountains stand out, with stars behind, a skin of air round Mars and
 * the lamps of whoever lives there. The Earth's renderer is not involved.
 */
import { Shader, Texture, type GL } from '../atlas/gl.ts';
import { FULLSCREEN_VERTEX } from '../atlas/shaders.ts';
import type { OrbitCamera } from './camera.ts';
import { KM_PER_STEP, type Surface } from './surface.ts';
import type { Body } from './bodies.ts';

export const MAX_LAMPS = 24;

const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uSurface;
uniform vec2 uView;
/** The place in the middle: latitude and longitude in radians. */
uniform vec2 uCenter;
/** The radius of the planet in picture pixels. */
uniform float uRadius;
uniform float uKm;
uniform float uMars;
uniform vec3 uSun;
/** Settlements: latitude and longitude in radians, size in km, brightness. */
uniform vec4 uLamps[${MAX_LAMPS}];
uniform int uCount;
out vec4 outColor;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
vec3 stars(vec2 at, float size, float rare, float radius) {
  vec2 cell = floor(at / size);
  float pick = hash(cell + 17.3);
  if (pick < rare) return vec3(0.0);
  vec2 spot = 0.15 + 0.7 * vec2(hash(cell + 3.1), hash(cell + 8.7));
  float d = length(at - (cell + spot) * size);
  float bright = (pick - rare) / (1.0 - rare);
  return mix(vec3(0.70, 0.80, 1.0), vec3(1.0, 0.90, 0.74), hash(cell + 5.9)) * (1.0 - smoothstep(0.2, radius + bright, d)) * (0.25 + 0.75 * bright);
}
/** Little craters too small for the picture, one per cell of a lattice, as height. */
float pocks(vec3 p) {
  vec3 i = floor(p);
  float h = 0.0;
  for (int z = 0; z <= 1; z++) for (int y = 0; y <= 1; y++) for (int x = 0; x <= 1; x++) {
    vec3 c = i + vec3(x, y, z);
    float r = 0.15 + 0.3 * hash3(c + 5.0);
    if (hash3(c + 11.0) > 0.45) continue;
    float d = length(p - c - (vec3(hash3(c), hash3(c + 1.0), hash3(c + 2.0)) - 0.5) * 0.5) / r;
    if (d < 1.0) h -= (1.0 - d * d) * r;
    else if (d < 1.5) h += (1.5 - d) * 0.5 * r;
  }
  return h;
}

void main() {
  vec2 d = gl_FragCoord.xy - 0.5 * uView;
  float off = length(d) / uRadius;
  float covers = clamp((1.0 - off) * uRadius + 0.5, 0.0, 1.0);
  vec3 sky = vec3(0.012, 0.016, 0.031) + stars(gl_FragCoord.xy, 23.0, 0.9, 0.7) * 0.6 + stars(gl_FragCoord.xy + 400.0, 67.0, 0.82, 1.1) * 0.9;
  float above = max(0.0, off - 1.0);
  float sunward = smoothstep(-0.7, 0.7, dot(normalize(d + 0.0001), normalize(uSun.xy)));
  sky += uMars * vec3(0.85, 0.55, 0.42) * exp(-above / 0.016) * (0.15 + 0.5 * sunward);
  if (covers <= 0.0) {
    outColor = vec4(sky, 1.0);
    return;
  }
  vec2 p = d / uRadius;
  if (off > 1.0) p /= off;
  vec3 n = vec3(p, sqrt(max(0.0, 1.0 - dot(p, p))));
  float c = uCenter.x;
  // From the view back to the body: tip by the latitude, then turn by the longitude.
  vec3 tipped = vec3(n.x, n.y * cos(c) + n.z * sin(c), n.z * cos(c) - n.y * sin(c));
  float lat = asin(clamp(tipped.y, -1.0, 1.0));
  float lon = atan(tipped.x, tipped.z) + uCenter.y;
  vec2 uv = vec2(fract(lon / 6.2831853 + 0.5), 0.5 - lat / 3.14159265);
  vec2 texel = 1.0 / vec2(textureSize(uSurface, 0));
  vec4 ground = textureLod(uSurface, uv, 0.0);
  float east = textureLod(uSurface, uv + vec2(texel.x, 0.0), 0.0).a - textureLod(uSurface, uv - vec2(texel.x, 0.0), 0.0).a;
  float north = textureLod(uSurface, uv - vec2(0.0, texel.y), 0.0).a - textureLod(uSurface, uv + vec2(0.0, texel.y), 0.0).a;
  float spanKm = 6.2831853 * uKm * texel.x;
  float km = 255.0 * ${KM_PER_STEP.toFixed(3)};
  // Slopes are drawn steeper than they are, or a planet would look as smooth as a ball.
  vec2 slope = vec2(east * km / (2.0 * spanKm * max(0.12, cos(lat))), north * km / (2.0 * spanKm)) * 3.2;
  // Close in, where the picture runs out, the ground is roughened with finer stuff.
  float magnified = uRadius * 6.2831853 * texel.x;
  vec3 body = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
  vec3 colour = ground.rgb;
  float fine = smoothstep(1.4, 4.0, magnified);
  if (fine > 0.0) {
    float scale = uRadius / 14.0;
    vec3 q = body * scale;
    float h = pocks(q);
    vec3 de = vec3(-sin(lon), cos(lon), 0.0) * 0.12;
    vec3 dn = vec3(-sin(lat) * cos(lon), -sin(lat) * sin(lon), cos(lat)) * 0.12;
    slope += vec2(pocks(q + de) - h, pocks(q + dn) - h) * fine * mix(3.0, 1.6, uMars);
    colour *= 1.0 + (noise(q * 0.7) - 0.5) * 0.16 * fine + (noise(q * 3.1) - 0.5) * 0.1 * fine;
  }
  // The same tilt, from the ground back into the view.
  vec3 tangentE = vec3(cos(lon - uCenter.y), 0.0, -sin(lon - uCenter.y));
  vec3 tangentN = vec3(-sin(lat) * sin(lon - uCenter.y), cos(lat), -sin(lat) * cos(lon - uCenter.y));
  vec3 tilted = normalize(tipped - tangentE * slope.x - tangentN * slope.y);
  vec3 seen = vec3(tilted.x, tilted.y * cos(c) - tilted.z * sin(c), tilted.y * sin(c) + tilted.z * cos(c));
  float day = smoothstep(-0.12, 0.2, dot(n, uSun));
  float direct = max(0.0, dot(seen, uSun));
  // Grey dust throws light straight back, so the disk stays bright to its edge.
  float seeliger = direct / max(0.18, direct + max(0.1, n.z)) * 1.7;
  float lit = mix(seeliger, direct * 1.25, uMars);
  vec3 shaded = colour * (mix(0.07, 0.12, uMars) + lit * day);
  // The night side is lit a little by the sky, so that it can still be read.
  shaded = max(shaded, colour * mix(0.075, 0.1, uMars) * (0.5 + 0.5 * n.z));
  float rim = pow(1.0 - n.z, 2.6) * uMars;
  shaded = mix(shaded, vec3(0.88, 0.62, 0.48), rim * (0.1 + 0.55 * day));
  // Mars has blue sunsets.
  shaded += uMars * vec3(0.01, 0.025, 0.07) * exp(-pow(dot(n, uSun), 2.0) * 60.0) * (1.0 - n.z * 0.6);
  for (int i = 0; i < uCount; i++) {
    vec4 lamp = uLamps[i];
    vec3 there = vec3(cos(lamp.x) * cos(lamp.y), cos(lamp.x) * sin(lamp.y), sin(lamp.x));
    float far = acos(clamp(dot(body, there), -1.0, 1.0)) * uKm;
    float size = max(lamp.z, 1.6 * uKm / uRadius);
    if (far > size * 4.0) continue;
    float grain = 0.45 + 0.9 * noise(body * uKm / max(1.5, size * 0.18));
    float glow = exp(-pow(far / size, 2.0)) * grain + exp(-pow(far / (size * 2.5), 2.0)) * 0.18;
    shaded += vec3(1.0, 0.8, 0.5) * glow * lamp.w * (1.0 - day * 0.75);
  }
  outColor = vec4(mix(sky, shaded, covers), 1.0);
}`;

export interface Lamp {
  lat: number;
  lon: number;
  /** Across, in km. */
  size: number;
  /** 0 to 1. */
  bright: number;
}

export class GlobePainter {
  private readonly shader: Shader;
  private texture: Texture | null = null;
  private readonly lamps = new Float32Array(MAX_LAMPS * 4);

  constructor(
    private readonly gl: GL,
    private readonly body: Body,
    private readonly km: number,
  ) {
    this.shader = new Shader(gl, FULLSCREEN_VERTEX, FRAGMENT);
  }

  setSurface(surface: Surface): void {
    const gl = this.gl;
    this.texture?.dispose();
    this.texture = new Texture(gl, { width: surface.width, height: surface.height, internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, repeatX: true }, surface.pixels);
  }

  draw(camera: OrbitCamera, sun: readonly [number, number, number], lamps: readonly Lamp[]): void {
    const gl = this.gl;
    const { width, height } = gl.canvas;
    gl.viewport(0, 0, width, height);
    if (!this.texture) {
      gl.clearColor(0.012, 0.016, 0.031, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    const dpr = width / camera.width;
    const rad = Math.PI / 180;
    const count = Math.min(MAX_LAMPS, lamps.length);
    for (let i = 0; i < count; i++) this.lamps.set([lamps[i].lat * rad, lamps[i].lon * rad, lamps[i].size, lamps[i].bright], i * 4);
    const s = this.shader.use();
    this.texture.bind(0);
    s.i('uSurface', 0)
      .f('uView', width, height)
      .f('uCenter', camera.lat * rad, camera.lon * rad)
      .f('uRadius', camera.radius * dpr)
      .f('uKm', this.km)
      .f('uMars', this.body === 'mars' ? 1 : 0)
      .f('uSun', sun[0], sun[1], sun[2])
      .i('uCount', count)
      .fv('uLamps', 4, this.lamps);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
