/** The followed person's road to a war, or home from it, walked on the map before the view goes to them. */
import { useRef } from 'preact/hooks';
import { wrapLon } from '../atlas/camera.ts';
import { canalsOf } from '../atlas/canal.ts';
import { Router, type Way } from '../atlas/route.ts';
import { Flag } from '../shared/earth.ts';
import { cellAt } from '../shared/grid.ts';
import { useMountEffect, useStore } from './hooks.ts';
import { along, framing, joined, measure, travel, walkSeconds, type Journey, type Road } from './journey.ts';
import type { Session } from './session.ts';
import { APPEAR } from './wiring.ts';

/** Seconds they are seen standing at the end of the road. */
const ARRIVED = 0.8;

function Walk({ session, journey }: { session: Session; journey: Journey }) {
  const svg = useRef<SVGSVGElement>(null);

  useMountEffect(() => {
    const { camera, earth } = session.shell;
    const router = new Router(earth, (lon, lat) => (earth.flags[cellAt(lon, lat)] & Flag.Land) !== 0);
    router.setRoads(session.shown.routes, canalsOf(session.shown));
    let road: Road | null = null;
    let walked = 0;
    let stood = 0;
    let last = 0;

    /** The way from point `from` to `to` of the road as an SVG path, leaving out the far side of the planet. */
    const path = (points: [number, number][]): string => {
      let d = '';
      let down = false;
      for (const [lon, lat] of points) {
        const at = camera.locate(wrapLon(lon), lat);
        if (at.facing <= 0) {
          down = false;
          continue;
        }
        d += `${down ? 'L' : 'M'}${at.x.toFixed(1)} ${at.y.toFixed(1)}`;
        down = true;
      }
      return d;
    };

    const draw = ({ way, km }: Road, share: number): void => {
      const root = svg.current;
      if (!root || !road) return;
      const here = along(road, km * share);
      const points: [number, number][] = [];
      for (let i = 0; i < way.length; i += 3) points.push([way[i], way[i + 1]]);
      root.querySelector('.journey-way')!.setAttribute('d', path(points));
      root.querySelector('.journey-done')!.setAttribute('d', path([...points.slice(0, here.passed + 1), [here.lon, here.lat]]));
      const place = (selector: string, lon: number, lat: number): void => {
        const at = camera.locate(wrapLon(lon), lat);
        const mark = root.querySelector(selector)!;
        mark.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
        mark.setAttribute('visibility', at.facing > 0 ? 'visible' : 'hidden');
      };
      place('.journey-from', ...points[0]);
      place('.journey-to', ...points[points.length - 1]);
      place('.journey-walker', here.lon, here.lat);
      root.querySelector('.journey-walker')!.classList.toggle('at-sea', here.wet);
    };

    let frame = requestAnimationFrame(function loop(now) {
      frame = requestAnimationFrame(loop);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (!road) {
        const find = () => journey.legs.map((leg) => router.way(leg, journey.arms));
        if (find().includes(undefined)) router.work(8);
        const ways = find();
        if (ways.includes(undefined)) return;
        const way = joined(ways as Way[], journey.home);
        road = measure(way);
        const view = framing(way, camera.width, camera.height, camera.inset, APPEAR * 0.75, camera.minScale);
        camera.flyTo(view.lon, view.lat, view.scale, 1.2);
        journey.told = travel(road.km, road.wet, journey.arms);
        session.ui.emit();
      }
      // They set off once the whole way is in view.
      if (!camera.flying) walked = Math.min(1, walked + dt / walkSeconds(road.km));
      draw(road, walked);
      if (walked >= 1 && (stood += dt) > ARRIVED && session.journey === journey) session.endJourney(true);
    });
    return () => cancelAnimationFrame(frame);
  });

  return (
    <svg class="journey-map" ref={svg} aria-hidden="true">
      <path class="journey-way" />
      <path class="journey-done" />
      <circle class="journey-from" r="4" />
      <circle class="journey-to" r="4" />
      <g class="journey-walker">
        <circle r="11" />
        <path class="afoot" d="M0 -7.5a2.6 2.6 0 1 1 -.1 0zM-3.6 7l1.4 -8.5h4.4l1.4 8.5h-2.4l-1.2 -4.5l-1.2 4.5z" />
        <path class="aboard" d="M-8 2h16l-3.5 5h-9zM-1 -8l7 8.5h-7zM-2.5 -5v5.5h-4z" />
        <text y="-17">{journey.name}</text>
      </g>
    </svg>
  );
}

export function JourneyView({ session }: { session: Session }) {
  useStore(session.ui);
  const journey = session.journey;
  return journey && <Walk key={journey.serial} session={session} journey={journey} />;
}

/** What is said of the journey on show, among the other panels at the foot. */
export function JourneyBar({ session }: { session: Session }) {
  useStore(session.ui);
  const journey = session.journey;
  if (!journey) return null;
  const { from, to } = journey;
  // A battle in open country, or a hamlet, has no name to give.
  const where = from && to ? `From ${from} to ${to}. ` : from ? `From ${from}. ` : to ? `To ${to}. ` : '';
  return (
    <section class="journey-told panel" aria-live="polite">
      <div>
        <b>{journey.home ? `${journey.name} comes home from the war` : `${journey.name} marches to war`}</b>
        <small>{journey.told ? where + journey.told : 'Finding the way.'}</small>
      </div>
      <button class="primary small" onClick={() => session.endJourney(true)}>
        Skip
      </button>
    </section>
  );
}
