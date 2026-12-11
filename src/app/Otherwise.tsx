/** What would have happened otherwise: the place an act touched, with it and without it, side by side. */
import { useRef, useState } from 'preact/hooks';
import { mapColours } from '../atlas/colours.ts';
import { Flag, type Earth } from '../shared/earth.ts';
import { cellAt, cellLat, cellLon } from '../shared/grid.ts';
import { formatYear } from '../shared/time.ts';
import type { ActRecord, WorldSnapshot } from '../shared/world.ts';
import { inSentence } from './compare.ts';
import { capital } from './format.ts';
import { useMountEffect, useStore } from './hooks.ts';
import { SPAN, Twins, windowOf } from './otherwise.ts';
import { GROUP_HEX, groupOf } from './powers.ts';
import type { Session } from './session.ts';
import { Sheet } from './Sheets.tsx';

const W = 360;
const H = 240;

/** A small picture of the country round a place: who holds it, where people are, and its towns. */
function paint(canvas: HTMLCanvasElement, earth: Earth, world: WorldSnapshot, cell: number, km: number, mark: string): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const view = windowOf(cell, km, W / H);
  const x = (lon: number) => (((((lon - view.lon + 540) % 360) - 180) / view.width + 0.5) * W);
  const y = (lat: number) => ((view.lat - lat) / view.height + 0.5) * H;
  const hues = new Map(world.polities.map((p) => [p.id, mapColours.rgb('political', p)]));
  const image = g.createImageData(W, H);
  const { cells } = world;
  for (let j = 0; j < H; j++) {
    const lat = view.lat - ((j + 0.5) / H - 0.5) * view.height;
    for (let i = 0; i < W; i++) {
      const c = cellAt(((((view.lon + ((i + 0.5) / W - 0.5) * view.width + 540) % 360) + 360) % 360) - 180, lat);
      let rgb = [32, 52, 68];
      if (earth.flags[c] & Flag.Land && lat < 90 && lat > -90) {
        const base = hues.get(cells.polity[c]) ?? [112, 104, 88];
        // Brighter where more people live; ash greys the ground and the sea takes it.
        const lit = 0.45 + 0.55 * Math.min(1, Math.log10(1 + cells.population[c]) / 4.5);
        rgb = base.map((v) => v * lit);
        const ash = (cells.ash?.[c] ?? 0) / 255;
        rgb = rgb.map((v) => v + (96 - v) * ash * 0.8);
        if ((cells.flood?.[c] ?? 0) > 128) rgb = [33, 140, 160];
      }
      const at = (j * W + i) * 4;
      image.data[at] = rgb[0];
      image.data[at + 1] = rgb[1];
      image.data[at + 2] = rgb[2];
      image.data[at + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);

  const inside = world.cities
    .map((city) => ({ city, x: x(cellLon(city.cell)), y: y(cellLat(city.cell)) }))
    .filter((t) => t.x > 4 && t.x < W - 4 && t.y > 4 && t.y < H - 4)
    .sort((a, b) => b.city.population - a.city.population)
    .slice(0, 40);
  g.font = "11px 'Iowan Old Style', Palatino, 'P052', Georgia, serif";
  g.textBaseline = 'middle';
  const named: { x: number; y: number }[] = [];
  for (const { city, x: px, y: py } of inside) {
    if (city.ruined) {
      g.strokeStyle = '#f3b7a8';
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(px - 3, py - 3);
      g.lineTo(px + 3, py + 3);
      g.moveTo(px + 3, py - 3);
      g.lineTo(px - 3, py + 3);
      g.stroke();
    } else {
      g.fillStyle = '#fdf8ec';
      g.beginPath();
      g.arc(px, py, Math.max(1.5, Math.min(4.5, Math.log10(city.population + 1) - 2)), 0, Math.PI * 2);
      g.fill();
    }
    // A few names, none on top of another.
    if (named.length >= 6 || named.some((n) => Math.abs(n.x - px) < 70 && Math.abs(n.y - py) < 14)) continue;
    named.push({ x: px, y: py });
    g.fillStyle = 'rgba(12, 10, 8, 0.75)';
    const wide = g.measureText(city.name).width;
    const left = px + 7 + wide > W - 3 ? px - 7 - wide : px + 7;
    g.fillRect(left - 2, py - 7, wide + 4, 14);
    g.fillStyle = city.ruined ? '#f3b7a8' : '#fdf8ec';
    g.fillText(city.name, left, py + 0.5);
  }
  g.strokeStyle = mark;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(W / 2, H / 2, 11, 0, Math.PI * 2);
  g.stroke();
}

function Picture({ earth, world, cell, km, mark, title }: { earth: Earth; world: WorldSnapshot; cell: number; km: number; mark: string; title: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // A new world is a new picture: the key below sees to that.
  useMountEffect(() => {
    if (canvas.current) paint(canvas.current, earth, world, cell, km, mark);
  });
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <canvas ref={canvas} width={W} height={H} role="img" aria-label={`${title}: the country round the place`} />
    </figure>
  );
}

function Compared({ session, record }: { session: Session; record: ActRecord }) {
  const [twins] = useState(() => new Twins(session, record));
  useStore(twins);
  useMountEffect(() => {
    // Time stands still while the question is open, and goes on after as it was. Among the people it is theirs already.
    const pace = session.near.close ? 'paused' : session.status.pace;
    if (pace !== 'paused') session.setPace('paused');
    void twins.start();
    return () => {
      twins.dispose();
      if (pace !== 'paused') session.setPace(pace);
    };
  });
  const { result, worlds, progress, failed } = twins;
  const what = capital(inSentence(record));
  const close = () => session.openSheet(null);
  // Older versions ended the steering of a world like real history with its first act, and worlds
  // saved then are still free. An act done now leaves the steering on, so nothing is said.
  const freed = session.live.wild?.freed === record.year && session.acts[0]?.event === record.event;
  return (
    <Sheet title="What would have happened otherwise?" sub={`${what}, ${formatYear(record.year)}.${result ? ` Compared in ${formatYear(result.year)}.` : ''}`} onClose={close} wide>
      <div class="compare otherwise">
        {failed && <p class="error">{failed}</p>}
        {progress !== null && (
          <>
            <p class="note">Running the history again without it, up to {formatYear(twins.until)}.</p>
            <div class="bar">
              <i style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          </>
        )}
        {result && worlds && (
          <>
            <p class="verdict">{result.said}</p>
            {result.cell >= 0 && (
              <div class="otherwise-maps" key={result.year}>
                <Picture earth={session.shell.earth} world={worlds.with} cell={result.cell} km={result.km} mark={GROUP_HEX[groupOf(record.act.kind)]} title="As things are" />
                <Picture earth={session.shell.earth} world={worlds.without} cell={result.cell} km={result.km} mark={GROUP_HEX[groupOf(record.act.kind)]} title="Without it" />
              </div>
            )}
            <table class="cmp-table">
              <thead>
                <tr>
                  <th />
                  <th>As things are</th>
                  <th>Without it</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{row.with}</td>
                    <td>{row.without}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p class="note">
              Both share everything up to the moment you acted. After it chance falls differently, so not every difference is your doing.
              {freed ? ' Your act also ended the steering that kept this world near the real calendar, which makes some of the difference.' : ''}
              {twins.dropped > 0 ? ' Something you did later had nothing to fall on without it, and was left out there.' : ''}
            </p>
          </>
        )}
        <div class="actions">
          {result && (
            <button class="primary" disabled={progress !== null} onClick={() => void twins.further()} title="Run both on. The world you are watching stays where it is">
              Look {SPAN} years further
            </button>
          )}
          <button class="quiet" onClick={close}>
            Close
          </button>
        </div>
      </div>
    </Sheet>
  );
}

export function OtherwiseSheet({ session }: { session: Session }) {
  useStore(session.ui);
  const record = session.questioned;
  return record ? <Compared key={record.event} session={session} record={record} /> : null;
}
