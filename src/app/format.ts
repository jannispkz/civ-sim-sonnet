/** Numbers as a reader wants them: round, with words for the big ones. */

const digits = (value: number, most: number): string => value.toLocaleString('en-US', { maximumFractionDigits: most });

/** A count of people or things: 812, 14,300, 2.4 million, 7.8 billion. */
export function count(value: number): string {
  const v = Math.max(0, value);
  if (v < 100_000) return digits(v < 1000 ? Math.round(v) : Math.round(v / 100) * 100, 0);
  if (v < 1e6) return digits(Math.round(v / 1000) * 1000, 0);
  if (v < 1e9) return `${digits(v / 1e6, v < 1e7 ? 1 : 0)} million`;
  return `${digits(v / 1e9, 2)} billion`;
}

/** The same, short enough for a chart or a table: 812, 14k, 2.4M, 7.8B. */
export function short(value: number): string {
  const v = Math.abs(value);
  if (v < 1000) return digits(value, v < 10 ? 1 : 0);
  if (v < 1e6) return `${digits(value / 1e3, v < 1e4 ? 1 : 0)}k`;
  if (v < 1e9) return `${digits(value / 1e6, v < 1e7 ? 1 : 0)}M`;
  return `${digits(value / 1e9, 1)}B`;
}

export const percent = (share: number): string => (share > 0 && share < 0.01 ? 'under 1%' : `${Math.round(share * 100)}%`);

export const money = (dollars: number): string => `$${digits(dollars < 1000 ? Math.round(dollars / 10) * 10 : Math.round(dollars / 100) * 100, 0)}`;

export function area(km2: number): string {
  if (km2 < 1e6) return `${digits(Math.round(km2 / 1000) * 1000, 0)} km²`;
  return `${digits(km2 / 1e6, 1)} million km²`;
}

/** 41.9° N, 12.5° E */
export function coordinates(lon: number, lat: number): string {
  return `${Math.abs(lat).toFixed(1)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(1)}° ${lon >= 0 ? 'E' : 'W'}`;
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "a", "a and b", "a, b and c" */
export function list(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** How long ago a save was made, in words. */
export function ago(time: number, now = Date.now()): string {
  const minutes = Math.round((now - time) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
