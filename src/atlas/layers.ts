/** The map layers, and the colour scales that the shader and the legends share. */

export const LAYERS = ['natural', 'political', 'population', 'faith', 'culture', 'wealth', 'night'] as const;
export type Layer = (typeof LAYERS)[number];

export const LAYER_TITLES: Record<Layer, string> = {
  natural: 'Natural',
  political: 'Political',
  population: 'Population',
  faith: 'Faith',
  culture: 'Culture',
  wealth: 'Wealth',
  night: 'Night',
};

export const LAYER_HINTS: Record<Layer, string> = {
  natural: 'Land, water and what people have made of them',
  political: 'States and their borders',
  population: 'Where people live',
  faith: 'What people believe',
  culture: 'Peoples and their languages',
  wealth: 'Income a head',
  night: 'The lights people burn after dark',
};

export type Rgb = [number, number, number];

export function hex(color: string): Rgb {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function css(rgb: Rgb): string {
  return `rgb(${rgb[0] | 0}, ${rgb[1] | 0}, ${rgb[2] | 0})`;
}

/** Hue in degrees, saturation and lightness 0 to 1. */
export function hsl(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/** The fill colour of a state, a faith or a culture on its layer. */
export function tint(hue: number, kind: 'political' | 'faith' | 'culture' = 'political'): Rgb {
  // Hues near yellow look washed out at the same lightness as blues; pull them down a little.
  const yellowish = Math.max(0, 1 - Math.abs((((hue % 360) + 360) % 360) - 62) / 50);
  if (kind === 'political') return hsl(hue, 0.36, 0.66 - yellowish * 0.05);
  if (kind === 'faith') return hsl(hue, 0.38, 0.63 - yellowish * 0.05);
  return hsl(hue, 0.3, 0.64 - yellowish * 0.05);
}

/** Five stops, light to dark, read left to right in the legend. */
export const RAMPS = {
  population: ['#efe6cf', '#f0cd8b', '#e59a55', '#c95f3c', '#7a2b2b'].map(hex),
  wealth: ['#ece6d2', '#c5dcc0', '#7fbfae', '#3f8f9c', '#1f4f77'].map(hex),
} as const;

/** People per square kilometre as a byte: 0 is one person in 16 km2, 255 is 4096 to the km2. */
export const densityToUnit = (perKm2: number): number => Math.min(1, Math.max(0, (Math.log2(Math.max(perKm2, 1e-6)) + 4) / 16));

/**
 * Income per head as the contract's wealth byte. The contract fixes 255 as 100,000 dollars; this
 * side assumes 0 is 100 dollars.
 */
export const incomeToUnit = (income: number): number => Math.min(1, Math.max(0, Math.log10(Math.max(income, 1) / 100) / 3));
export const unitToIncome = (unit: number): number => 100 * 10 ** (unit * 3);

export function rampColor(stops: readonly Rgb[], t: number): Rgb {
  const x = Math.min(0.9999, Math.max(0, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  return [0, 1, 2].map((k) => stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f) as Rgb;
}
