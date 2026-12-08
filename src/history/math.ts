/**
 * Arithmetic that gives the same bits in every JavaScript engine. `Math.exp`, `Math.log`,
 * `Math.pow` and the trigonometry may round differently between engines, and one different bit
 * is a different world, so the history only uses these (built from + - * / and `Math.sqrt`,
 * which are exact everywhere).
 */

const LN2 = 0.6931471805599453;
const PI = 3.141592653589793;

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/** 0 below `a`, 1 above `b`, a straight line between. */
export function ramp(x: number, a: number, b: number): number {
  return x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Two to a whole power, exact. */
function pow2(k: number): number {
  let result = 1;
  let base = k < 0 ? 0.5 : 2;
  let n = k < 0 ? -k : k;
  while (n > 0) {
    if (n & 1) result *= base;
    base *= base;
    n >>= 1;
  }
  return result;
}

export function exp(x: number): number {
  if (x > 700) return Infinity;
  if (x < -700) return 0;
  const k = Math.round(x / LN2);
  const r = x - k * LN2;
  // |r| is at most 0.35, so twelve terms are far below one unit in the last place.
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= 12; i++) {
    term *= r / i;
    sum += term;
  }
  return sum * pow2(k);
}

const bits = new Float64Array(1);
const halves = new Uint32Array(bits.buffer);
/** Index of the word holding the exponent; depends on the byte order of the machine. */
const HIGH = (() => {
  bits[0] = 1;
  return halves[1] === 0x3ff00000 ? 1 : 0;
})();

export function ln(x: number): number {
  if (x <= 0) return -Infinity;
  if (x < 1e-300 || x > 1e300) return x < 1 ? -690 : 690;
  // Split into a power of two and a mantissa between 1 and 2, exactly.
  bits[0] = x;
  let e = ((halves[HIGH] >>> 20) & 0x7ff) - 1023;
  halves[HIGH] = (halves[HIGH] & 0x800fffff) | 0x3ff00000;
  let m = bits[0];
  if (m > 1.4142135623730951) {
    m *= 0.5;
    e++;
  }
  const t = (m - 1) / (m + 1);
  const t2 = t * t;
  let term = t;
  let sum = t;
  for (let i = 3; i <= 25; i += 2) {
    term *= t2;
    sum += term / i;
  }
  return 2 * sum + e * LN2;
}

export function pow(x: number, y: number): number {
  if (x <= 0) return 0;
  return exp(y * ln(x));
}

export function log10(x: number): number {
  return ln(x) / 2.302585092994046;
}

export function sin(x: number): number {
  let r = x - Math.round(x / (2 * PI)) * 2 * PI;
  // Fold into a quarter turn, where the series converges fast.
  if (r > PI / 2) r = PI - r;
  else if (r < -PI / 2) r = -PI - r;
  const r2 = r * r;
  let term = r;
  let sum = r;
  for (let i = 3; i <= 19; i += 2) {
    term *= -r2 / (i * (i - 1));
    sum += term;
  }
  return sum;
}

export function cos(x: number): number {
  return sin(x + PI / 2);
}

function atan(t: number): number {
  if (t < 0) return -atan(-t);
  if (t > 1) return PI / 2 - atan(1 / t);
  let shift = 0;
  let u = t;
  if (u > 0.2679491924311227) {
    // tan(15 degrees): bring the argument below it with the 30 degree identity.
    shift = PI / 6;
    u = (u * 1.7320508075688772 - 1) / (1.7320508075688772 + u);
  }
  const u2 = u * u;
  let term = u;
  let sum = u;
  for (let i = 3; i <= 21; i += 2) {
    term *= -u2;
    sum += term / i;
  }
  return shift + sum;
}

export function asin(x: number): number {
  if (x >= 1) return PI / 2;
  if (x <= -1) return -PI / 2;
  return atan(x / Math.sqrt(1 - x * x));
}

/** Great circle distance in kilometres between two points in degrees. */
export function greatCircleKm(lonA: number, latA: number, lonB: number, latB: number): number {
  const rad = PI / 180;
  const la = latA * rad;
  const lb = latB * rad;
  const sLat = sin((lb - la) / 2);
  const sLon = sin(((lonB - lonA) * rad) / 2);
  const h = sLat * sLat + cos(la) * cos(lb) * sLon * sLon;
  return 12742 * asin(Math.min(1, Math.sqrt(h)));
}

/** A smooth step from 0 to 1 around `mid`; `width` is where it reaches about a quarter and three quarters. */
export function sigmoid(x: number, mid: number, width: number): number {
  return 1 / (1 + exp(-(x - mid) / (width * 0.91)));
}
