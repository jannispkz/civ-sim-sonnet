/** The branch against the world it came from: one chart, a table at one year, and a sentence. */
import { useState } from 'preact/hooks';
import { START_YEAR, formatYear } from '../shared/time.ts';
import { actsIn, commonYear, compare, loadPair, showIncome, showLife, showPeople, showStates, showWarming, verdict, type Comparison, type Pair, type Side, type TechRow } from './compare.ts';
import { titleOf } from './branches.ts';
import { count } from './format.ts';
import { useMountEffect } from './hooks.ts';
import type { Session, Shell } from './session.ts';
import { Sheet } from './Sheets.tsx';

const W = 800;
const H = 190;

/** People over time for both worlds, from a little before the branch to the furthest either has gone. */
function PeopleChart({ pair, at }: { pair: Pair; at: number }) {
  const { original, branch } = pair;
  const point = at;
  const end = Math.max(branch.present, original?.present ?? 0);
  const start = Math.max(START_YEAR, point - 0.3 * (end - point));
  const x = (year: number) => ((year - start) / (end - start)) * W;
  // Both worlds' lines are drawn on one scale, which starts at nothing so that a gap looks as large as it is.
  const sides = [original, branch].filter((s): s is Side => s !== null);
  let top = 1;
  for (const side of sides) for (let i = 0; i < side.series.years.length; i++) if (side.series.years[i] >= start) top = Math.max(top, side.series.values.population[i]);
  const y = (people: number) => H - 2 - (people / top) * (H - 8);
  const line = (side: Side, from: number): string => {
    let d = '';
    let drawn = -Infinity;
    const { years, values } = side.series;
    for (let i = 0; i < years.length; i++) {
      if (years[i] < from || years[i] > end) continue;
      const px = x(years[i]);
      // A sample for every step is more than the chart has room for: the last one is always drawn.
      if (px - drawn < 0.5 && i < years.length - 1 && years[i + 1] <= end) continue;
      drawn = px;
      d += `${d ? 'L' : 'M'}${px.toFixed(1)} ${y(values.population[i]).toFixed(1)}`;
    }
    return d;
  };
  const share = (year: number) => `${(x(year) / W) * 100}%`;
  return (
    <figure class="cmp-chart">
      <figcaption>
        <span>
          <i class="swatch original" />
          The original
        </span>
        <span>
          <i class="swatch branch" />
          The branch
        </span>
        <strong>People</strong>
      </figcaption>
      <div class="cmp-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="People over time in both worlds">
          {[0.5, 1].map((f) => (
            <line key={f} x1="0" x2={W} y1={y(top * f)} y2={y(top * f)} class="guide" />
          ))}
          <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} class="axis" />
          <line x1={x(point)} x2={x(point)} y1="0" y2={H} class="fork" />
          {original && <path d={line(original, start)} class="line original" />}
          <path d={line(branch, point)} class="line branch" />
        </svg>
        <span class="cmp-fork" style={{ left: share(point) }}>
          Branched {formatYear(point)}
        </span>
        <span class="cmp-y" style={{ top: '0' }}>
          {count(top)}
        </span>
        <span class="cmp-y" style={{ top: '50%' }}>
          {count(top / 2)}
        </span>
      </div>
      <div class="cmp-x">
        <span>{formatYear(start)}</span>
        <span>{formatYear(end)}</span>
      </div>
    </figure>
  );
}

const when = (row: TechRow, side: 'original' | 'branch', year: number): string => {
  const v = row[side];
  if (v === null) return 'not so far';
  return v <= year ? formatYear(v) : `later, in ${formatYear(v)}`;
};

function Rows({ c }: { c: Comparison }) {
  const cities = (side: 'original' | 'branch') => {
    const found = c.cities[side];
    if (!found) return 'not known';
    // The pictures of the past are a few years apart: say which one this is when it is not this year.
    return Math.abs(found.year - c.year) > 3 ? `${found.count}, as in ${formatYear(found.year)}` : String(found.count);
  };
  const rows: [string, string, string][] = [
    ['People', showPeople(c.people[0]), showPeople(c.people[1])],
    ['States', showStates(c.states[0]), showStates(c.states[1])],
    ['Towns over a million', cities('original'), cities('branch')],
    ['What you did', actsIn(c.acts[0]), actsIn(c.acts[1])],
    ['Income a head', showIncome(c.income[0]), showIncome(c.income[1])],
    ['Life expectancy', showLife(c.life[0]), showLife(c.life[1])],
    ['Warming', showWarming(c.warming[0]), showWarming(c.warming[1])],
  ];
  return (
    <table class="cmp-table">
      <thead>
        <tr>
          <th />
          <th>The original</th>
          <th>The branch</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, a, b]) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>{a}</td>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Techs({ c }: { c: Comparison }) {
  const shown = c.lacks.slice(0, 12);
  const apart = c.both.filter((row) => Math.abs(row.branch! - row.original!) >= 20).slice(0, 6);
  if (shown.length === 0 && apart.length === 0) return <p class="note">The same things have been worked out in both worlds, within a few years of each other.</p>;
  return (
    <>
      {shown.length > 0 && (
        <>
          <h3>One has it, the other does not</h3>
          <table class="cmp-table techs">
            <tbody>
              {shown.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  <td>{when(row, 'original', c.year)}</td>
                  <td>{when(row, 'branch', c.year)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {c.lacks.length > shown.length && <p class="note">And {c.lacks.length - shown.length} more.</p>}
        </>
      )}
      {apart.length > 0 && (
        <>
          <h3>Worked out in both, but years apart</h3>
          <table class="cmp-table techs">
            <tbody>
              {apart.map((row) => (
                <tr key={row.name}>
                  <th scope="row">{row.name}</th>
                  <td>{formatYear(row.original!)}</td>
                  <td>{formatYear(row.branch!)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

export function CompareSheet({ session, shell }: { session: Session; shell: Shell }) {
  const [pair, setPair] = useState<Pair | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [result, setResult] = useState<Comparison | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const parent = session.parent;

  const show = async (loaded: Pair, year: number): Promise<void> => {
    setAt(year);
    if (!loaded.original) return;
    setResult(await compare(loaded.original, loaded.branch, year));
  };
  useMountEffect(() => {
    void loadPair(shell, session)
      .then((loaded) => {
        setPair(loaded);
        return show(loaded, loaded.original ? commonYear(loaded.original, loaded.branch) : loaded.branch.present);
      })
      .catch((error) => setFailed(error instanceof Error ? error.message : String(error)));
  });

  const original = pair?.original ?? null;
  const first = parent?.year ?? START_YEAR;
  const last = pair && original ? commonYear(original, pair.branch) : first;
  // The original may be a branch too: say which one, as its seed alone would name the first world.
  const line = pair?.line ?? parent?.line ?? [];
  const named = parent && shell.worlds.find((w) => w.id === parent.id)?.name;
  const from = parent && (named || line.length > 0 ? `Branched at ${formatYear(parent.year)} from "${named ?? titleOf(session.seed, line)}"` : `${session.seed}, branched at ${formatYear(parent.year)}`);
  const sub = from ? `${from}${at !== null && result ? `. Compared in ${formatYear(at)}.` : '.'}` : '';
  return (
    <Sheet title="The branch and the original" sub={sub} onClose={() => session.openSheet(null)} wide>
      <div class="compare">
        {failed && <p class="error">{failed}</p>}
        {!pair && !failed && <p class="note">Reading both worlds.</p>}
        {pair && !original && (
          <p class="note">
            The world this one was branched from has been deleted from this browser, so there is nothing to compare with. This branch has its own copy of everything up to {formatYear(first)}.
          </p>
        )}
        {pair && original && result && (
          <>
            <p class="verdict">{verdict(result)}</p>
            {pair.branch.present > original.present + 1 && <p class="note">The original has only got as far as {formatYear(original.present)}, so the two are compared there.</p>}
            <PeopleChart pair={pair} at={first} />
            {last > first + 1 && (
              <label class="cmp-year">
                <span>Compare at</span>
                <input type="range" min={first} max={last} step={1} value={at ?? last} onInput={(e) => void show(pair, Number((e.target as HTMLInputElement).value))} aria-label="Year to compare at" />
                <strong>{formatYear(at ?? last)}</strong>
              </label>
            )}
            <div class="cmp-columns">
              <section>
                <Rows c={result} />
              </section>
              <section>
                <Techs c={result} />
              </section>
            </div>
          </>
        )}
        <div class="actions">
          {parent && original && (
            <button class="primary" onClick={() => void shell.switchTo(parent.id)}>
              Open the original
            </button>
          )}
          <button class="quiet" onClick={() => session.openSheet(null)}>
            Close
          </button>
        </div>
      </div>
    </Sheet>
  );
}
