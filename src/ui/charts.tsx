/** Small charts for the side panels. Colours are validated for the dark panel surface. */
import { useState } from 'preact/hooks';

export const SERIES = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];

export interface Line {
  label: string;
  color: string;
  values: number[];
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const unit = Math.pow(10, Math.floor(Math.log10(v)));
  for (const step of [1, 2, 2.5, 5, 10]) if (v <= step * unit) return step * unit;
  return 10 * unit;
}

export function compact(v: number): string {
  return v >= 10000 ? `${(v / 1000).toFixed(0)}K` : v >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(Math.round(v * 10) / 10);
}

export function LineChart({
  lines,
  labels,
  height = 96,
  format = compact,
}: {
  lines: Line[];
  /** Name of each sample, shown on hover and at both ends of the axis. */
  labels: string[];
  height?: number;
  format?: (v: number) => string;
}) {
  const [at, setAt] = useState(-1);
  const n = labels.length;
  if (n < 2) return <p class="muted">Not enough history yet.</p>;
  const W = 300;
  const left = 34;
  const right = 8;
  const top = 6;
  const bottom = 4;
  const max = niceMax(Math.max(...lines.flatMap((l) => l.values)));
  const x = (i: number) => left + (i / (n - 1)) * (W - left - right);
  const y = (v: number) => top + (1 - v / max) * (height - top - bottom);
  const shown = at >= 0 && at < n ? at : n - 1;

  return (
    <div class="chart">
      {lines.length > 1 && (
        <div class="legend">
          {lines.map((l) => (
            <span key={l.label}>
              <i style={{ background: l.color }} />
              {l.label}
            </span>
          ))}
        </div>
      )}
      <div class="chart-readout">
        <span>{labels[shown]}</span>
        <strong>{lines.map((l) => format(l.values[shown])).join(' / ')}</strong>
      </div>
      <svg
        viewBox={`0 0 ${W} ${height}`}
        role="img"
        aria-label={`${lines.map((l) => l.label).join(' and ')} over time`}
        onPointerMove={(e) => {
          const box = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - box.left) / box.width) * W;
          setAt(Math.max(0, Math.min(n - 1, Math.round(((px - left) / (W - left - right)) * (n - 1)))));
        }}
        onPointerLeave={() => setAt(-1)}
      >
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line class="grid" x1={left} x2={W - right} y1={y(max * t)} y2={y(max * t)} />
            <text class="tick" x={left - 5} y={y(max * t) + 3} text-anchor="end">
              {compact(max * t)}
            </text>
          </g>
        ))}
        {lines.map((l) => (
          <g key={l.label}>
            {lines.length === 1 && <path d={`M${x(0)},${y(0)} ${l.values.map((v, i) => `L${x(i)},${y(v)}`).join(' ')} L${x(n - 1)},${y(0)}Z`} fill={l.color} opacity="0.1" />}
            <polyline points={l.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={l.color} stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
          </g>
        ))}
        {at >= 0 && <line class="cross" x1={x(shown)} x2={x(shown)} y1={top} y2={height - bottom} />}
        {lines.map((l) => (
          <circle key={l.label} class="dot" cx={x(shown)} cy={y(l.values[shown])} r="4" fill={l.color} />
        ))}
      </svg>
      <div class="chart-axis">
        <span>{labels[0]}</span>
        <span>{labels[n - 1]}</span>
      </div>
    </div>
  );
}

/** Horizontal bars for one measure across named things. */
export function Bars({ rows, format = compact }: { rows: { label: string; value: number }[]; format?: (v: number) => string }) {
  const max = Math.max(1e-9, ...rows.map((r) => r.value));
  return (
    <div class="bars">
      {rows.map((r) => (
        <div class="bar-row" key={r.label} title={`${r.label}: ${format(r.value)}`}>
          <span class="bar-label">{r.label}</span>
          <span class="bar-track">
            <span class="bar-fill" style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} />
          </span>
          <span class="bar-value">{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}

/** Ages of a community, women to the left and men to the right. */
export function Pyramid({ female, male }: { female: number[]; male: number[] }) {
  const max = Math.max(1, ...female, ...male);
  const rows = female.length;
  return (
    <div class="pyramid">
      <div class="legend">
        <span>
          <i style={{ background: SERIES[0] }} />
          Women and girls
        </span>
        <span>
          <i style={{ background: SERIES[1] }} />
          Men and boys
        </span>
      </div>
      {Array.from({ length: rows }, (_, k) => rows - 1 - k).map((i) => {
        const label = i === rows - 1 ? `${i * 10}+` : `${i * 10} to ${i * 10 + 9}`;
        return (
          <div class="pyramid-row" key={i} title={`Aged ${label}: ${female[i]} female, ${male[i]} male`}>
            <span class="half left">
              <b style={{ width: `${(female[i] / max) * 100}%`, background: SERIES[0] }} />
            </span>
            <span class="band">{label}</span>
            <span class="half">
              <b style={{ width: `${(male[i] / max) * 100}%`, background: SERIES[1] }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}
