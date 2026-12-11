/**
 * Lists of records turned on their side, for storing: the values of each field lie together, and
 * field names are written once, so that JSON of towns or states packs a good deal smaller. Turning
 * it back gives exactly what went in, down to the order of the fields.
 */

/** Marks a turned list, and holds the sets of fields its records have. */
const TABLE = '~table';
/** Shorter lists are left as they are. */
const LEAST = 4;

type Fields = Record<string, unknown>;

const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Takes what `JSON.stringify` takes; fields that are undefined are left out, as it would. */
export function toColumns(value: unknown): unknown {
  if (Array.isArray(value)) {
    if (value.length < LEAST || !value.every(isRecord)) return value.map(toColumns);
    const shapes: string[][] = [];
    const numbers = new Map<string, number>();
    const rows: number[] = [];
    const columns = new Map<string, unknown[]>();
    for (const record of value as Fields[]) {
      const keys = Object.keys(record).filter((key) => record[key] !== undefined);
      const mark = keys.join('\0');
      let shape = numbers.get(mark);
      if (shape === undefined) numbers.set(mark, (shape = shapes.push(keys) - 1));
      rows.push(shape);
      for (const key of keys) {
        const column = columns.get(key);
        if (column) column.push(record[key]);
        else columns.set(key, [record[key]]);
      }
    }
    return { [TABLE]: shapes, rows: shapes.length === 1 ? rows.length : rows, columns: [...columns].map(([key, column]) => [key, toColumns(column)]) };
  }
  if (!isRecord(value)) return value;
  const out: Fields = {};
  for (const key of Object.keys(value)) if (value[key] !== undefined) out[key] = toColumns(value[key]);
  return out;
}

/** The other way. What holds no turned list comes back unchanged, so JSON stored as it was reads too. */
export function fromColumns(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromColumns);
  if (!isRecord(value)) return value;
  const shapes = value[TABLE] as string[][] | undefined;
  if (!shapes) {
    const out: Fields = {};
    for (const key of Object.keys(value)) out[key] = fromColumns(value[key]);
    return out;
  }
  const columns = new Map((value.columns as [string, unknown][]).map(([key, column]) => [key, { values: fromColumns(column) as unknown[], at: 0 }]));
  const fields = shapes.map((keys) => keys.map((key) => ({ key, column: columns.get(key)! })));
  const rows = value.rows as number | number[];
  return Array.from({ length: typeof rows === 'number' ? rows : rows.length }, (_, i) => {
    const record: Fields = {};
    for (const { key, column } of fields[typeof rows === 'number' ? 0 : rows[i]]) record[key] = column.values[column.at++];
    return record;
  });
}
