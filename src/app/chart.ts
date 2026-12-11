/** The scales of the statistics charts: which round values to mark, and which sample is pointed at. */

export interface Axis {
  /** The values at the foot and the top of the plot. */
  low: number;
  high: number;
  /** Round values from foot to top to draw a line at and label. */
  ticks: number[];
  log: boolean;
}

/** How far up the plot a value stands, 0 to 1. */
export function heightOf(axis: Axis, value: number): number {
  const scale = (v: number) => (axis.log ? Math.log10(Math.max(v, axis.low)) : v);
  return (scale(value) - scale(axis.low)) / (scale(axis.high) - scale(axis.low));
}

/** The smallest of 1, 2, 2.5 and 5 times a power of ten that is at least `least`. Whole numbers skip the halves. */
function round(least: number, whole: boolean): number {
  const ten = 10 ** Math.floor(Math.log10(least));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * ten >= least * 0.999 && (!whole || Number.isInteger(m * ten)))! * ten;
  return whole ? Math.max(1, step) : step;
}

/**
 * The axis for a series. A plain one starts at nought, or below it where the values do; a
 * logarithmic one runs between powers of ten. Years with no value are left out.
 */
export function valueAxis(values: readonly number[], log: boolean, whole = false): Axis {
  let least = Infinity;
  let most = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < least) least = v;
    if (v > most) most = v;
  }
  if (least > most) least = most = 0;
  if (log) {
    const from = Math.floor(Math.log10(Math.max(least, 1)));
    const to = Math.max(from + 1, Math.ceil(Math.log10(Math.max(most, 1))));
    const every = Math.ceil((to - from) / 3);
    const ticks: number[] = [];
    // Counted down from the top, so that the top is always marked.
    for (let e = to; e > from; e -= every) ticks.unshift(10 ** e);
    ticks.unshift(10 ** from);
    // A step too near the foot would crowd it.
    if (ticks.length > 2 && Math.log10(ticks[1]) - from < every * 0.6) ticks.splice(1, 1);
    return { low: 10 ** from, high: 10 ** to, ticks, log };
  }
  const foot = Math.min(0, least);
  const top = most > foot ? most : foot + 1;
  const step = round((top - foot) / 3, whole);
  const low = Math.floor(foot / step) * step;
  const high = Math.ceil(top / step - 1e-9) * step;
  const ticks: number[] = [];
  for (let i = 0; low + i * step <= high + step / 1000; i++) ticks.push(Number((low + i * step).toPrecision(12)));
  return { low, high, ticks, log };
}

/** The sample whose year is nearest, in a list of years in order. */
export function nearestSample(years: readonly number[], year: number): number {
  let lo = 0;
  let hi = years.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (years[mid] < year) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && year - years[lo - 1] <= years[lo] - year ? lo - 1 : lo;
}
