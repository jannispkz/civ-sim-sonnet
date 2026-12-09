/**
 * The strip along the bottom: all of history from 10,000 BCE to today and on past it, with the number
 * of people as a curve and the turning points as pins. Dragging along it shows the world as it was.
 */
import { useRef, useState } from 'preact/hooks';
import { TODAY, formatYear } from '../shared/time.ts';
import type { ChronicleEvent } from '../shared/world.ts';
import { useMountEffect, useStore } from './hooks.ts';
import type { Session } from './session.ts';
import { positionOf, ticks, timelineEnd, yearAtPosition } from './timeline.ts';

const HEIGHT = 62;
/** Pins closer together than this many pixels are drawn as one. */
const PIN_GAP = 9;
const PIN_Y = 9;
const SERIF = "'Iowan Old Style', 'Palatino Linotype', Palatino, 'P052', 'C059', 'Century Schoolbook', 'Noto Serif', Georgia, serif";

interface Pin {
  x: number;
  event: ChronicleEvent;
}

/** What the user did is pinned in its own colour, apart from the turning points. */
export const ACT_PIN = '#ff7a59';
/** A blessing or a curse on one person: a violet that reads on the dark panels. */
export const FATE_PIN = '#b89cff';

/** Draws the strip and returns where the pins ended up, for the pointer to find. */
export function paintTimeline(canvas: HTMLCanvasElement, session: Session, width: number): Pin[] {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(width));
  if (canvas.width !== w * dpr || canvas.height !== HEIGHT * dpr) {
    canvas.width = w * dpr;
    canvas.height = HEIGHT * dpr;
  }
  const g = canvas.getContext('2d');
  if (!g) return [];
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, HEIGHT);
  const end = timelineEnd(session.status.year);
  const top = 18;
  const bottom = HEIGHT - 17;
  const nowX = positionOf(session.status.year, end) * w;

  // The line of years, solid where history has been and faint where it has yet to go.
  g.fillStyle = 'rgba(239, 231, 216, 0.34)';
  g.fillRect(0, bottom, nowX, 1);
  g.fillStyle = 'rgba(239, 231, 216, 0.12)';
  g.fillRect(nowX, bottom, w - nowX, 1);

  // The years after today stand on a cooler ground.
  const todayX = end > TODAY ? positionOf(TODAY, end) * w : w;
  if (end > TODAY) {
    g.fillStyle = 'rgba(112, 205, 235, 0.13)';
    g.fillRect(todayX, 4, w - todayX, bottom - 4);
    g.fillStyle = 'rgba(160, 228, 245, 0.8)';
    g.fillRect(Math.round(todayX), 4, 1, bottom + 2);
  }

  // People, on a scale where every step up is ten times as many.
  const { years, values } = session.series;
  const people = values.population;
  if (years.length > 1) {
    const y = (n: number) => bottom - Math.min(1, Math.max(0, (Math.log10(Math.max(n, 1)) - 5.6) / 4.4)) * (bottom - top);
    g.beginPath();
    g.moveTo(positionOf(years[0], end) * w, bottom);
    for (let i = 0; i < years.length; i++) g.lineTo(positionOf(years[i], end) * w, y(people[i]));
    g.lineTo(nowX, y(session.live.stats.population));
    const lastX = nowX;
    g.lineTo(lastX, bottom);
    g.closePath();
    const fill = g.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, 'rgba(255, 214, 107, 0.34)');
    fill.addColorStop(1, 'rgba(255, 214, 107, 0.04)');
    g.fillStyle = fill;
    g.fill();
    g.beginPath();
    for (let i = 0; i < years.length; i++) {
      const x = positionOf(years[i], end) * w;
      if (i === 0) g.moveTo(x, y(people[i]));
      else g.lineTo(x, y(people[i]));
    }
    g.lineTo(nowX, y(session.live.stats.population));
    g.strokeStyle = 'rgba(255, 214, 107, 0.85)';
    g.lineWidth = 1.2;
    g.stroke();
  }

  g.font = `11px ${SERIF}`;
  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  if (end > TODAY) {
    g.fillStyle = 'rgba(160, 228, 245, 0.95)';
    g.fillText('Today', Math.min(w - 24, todayX), HEIGHT - 2);
  }
  for (const year of ticks(end, 62 / w)) {
    // The label of today takes its own place.
    if (end > TODAY && Math.abs(positionOf(year, end) * w - todayX) < 44) continue;
    const x = Math.round(positionOf(year, end) * w) + 0.5;
    g.fillStyle = 'rgba(239, 231, 216, 0.3)';
    g.fillRect(x - 0.5, bottom - 3, 1, 7);
    g.fillStyle = 'rgba(239, 231, 216, 0.58)';
    g.fillText(formatYear(year), Math.min(w - 24, Math.max(24, x)), HEIGHT - 2);
  }

  // Turning points. Where several fall on the same few pixels, one pin stands for them.
  const pins: Pin[] = [];
  for (const event of session.turning) {
    if (event.act) continue;
    const x = positionOf(event.year, end) * w;
    if (pins.length > 0 && x - pins[pins.length - 1].x < PIN_GAP) continue;
    pins.push({ x, event });
  }
  for (const pin of pins) {
    g.beginPath();
    g.moveTo(pin.x, PIN_Y - 4.5);
    g.lineTo(pin.x + 3.6, PIN_Y);
    g.lineTo(pin.x, PIN_Y + 4.5);
    g.lineTo(pin.x - 3.6, PIN_Y);
    g.closePath();
    g.fillStyle = '#ffd66b';
    g.fill();
    g.fillStyle = 'rgba(255, 214, 107, 0.22)';
    g.fillRect(pin.x - 0.5, PIN_Y + 5, 1, bottom - PIN_Y - 5);
  }
  // The user's own acts: a larger mark, pointing down, and a line to the curve.
  const acts: Pin[] = [];
  for (const event of session.turning) {
    if (!event.act) continue;
    const x = positionOf(event.year, end) * w;
    if (acts.length > 0 && x - acts[acts.length - 1].x < 4) continue;
    acts.push({ x, event });
  }
  for (const pin of acts) {
    g.fillStyle = pin.event.fate ? 'rgba(184, 156, 255, 0.4)' : 'rgba(255, 122, 89, 0.4)';
    g.fillRect(pin.x - 0.5, PIN_Y + 4, 1, bottom - PIN_Y - 4);
    g.beginPath();
    g.moveTo(pin.x - 5, PIN_Y - 5);
    g.lineTo(pin.x + 5, PIN_Y - 5);
    g.lineTo(pin.x, PIN_Y + 5);
    g.closePath();
    g.fillStyle = pin.event.fate ? FATE_PIN : ACT_PIN;
    g.fill();
  }
  // Acts come first, so that a pointer near both finds the act.
  return [...acts, ...pins];
}

export function Timeline({ session }: { session: Session }) {
  useStore(session.ui);
  const strip = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const pins = useRef<Pin[]>([]);
  const dragging = useRef(false);
  const [tip, setTip] = useState<{ x: number; year: number; event: ChronicleEvent | null } | null>(null);

  const width = (): number => strip.current?.getBoundingClientRect().width || 1;

  useMountEffect(() => {
    const draw = () => {
      if (canvas.current) pins.current = paintTimeline(canvas.current, session, width());
    };
    const place = () => {
      const end = timelineEnd(session.status.year);
      if (cursor.current) cursor.current.style.left = `${positionOf(session.year, end) * 100}%`;
      if (head.current) head.current.style.left = `${positionOf(session.status.year, end) * 100}%`;
    };
    const both = () => {
      draw();
      place();
    };
    both();
    const offs = [session.world.subscribe(both), session.chronicle.subscribe(draw), session.clock.subscribe(place)];
    window.addEventListener('resize', both);
    return () => {
      for (const off of offs) off();
      window.removeEventListener('resize', both);
    };
  });

  const where = (event: PointerEvent): { x: number; y: number } => {
    const box = strip.current!.getBoundingClientRect();
    return { x: Math.min(box.width, Math.max(0, event.clientX - box.left)), y: event.clientY - box.top };
  };
  const pinAt = (x: number, y: number): Pin | null => (y > PIN_Y + 9 ? null : (pins.current.find((p) => Math.abs(p.x - x) <= 6) ?? null));
  const yearAt = (x: number): number => yearAtPosition(x / width(), timelineEnd(session.status.year));

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const { x, y } = where(event);
    const pin = pinAt(x, y);
    dragging.current = true;
    if (pin) {
      // A pin shows the world as it was when the thing happened, and where.
      session.scrub(pin.event.year);
      session.visit(pin.event);
      dragging.current = false;
    } else {
      session.scrub(yearAt(x));
    }
  };
  const onPointerMove = (event: PointerEvent) => {
    const { x, y } = where(event);
    if (dragging.current) session.scrub(yearAt(x));
    const pin = dragging.current ? null : pinAt(x, y);
    setTip({ x: pin ? pin.x : x, year: pin ? pin.event.year : yearAt(x), event: pin?.event ?? null });
  };
  const onPointerUp = () => {
    dragging.current = false;
  };

  const past = session.replay !== null;
  const tipWidth = tip?.event ? 280 : 120;
  return (
    <div class={`timeline panel${past ? ' past' : ''}`} data-tour="timeline">
      <div class="timeline-strip" ref={strip} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onPointerLeave={() => !dragging.current && setTip(null)} role="slider" aria-label="Timeline: drag to look back" aria-valuetext={formatYear(session.year)}>
        <canvas ref={canvas} />
        <div class="timeline-head" ref={head} />
        <div class="timeline-cursor" ref={cursor} />
        {tip && (
          <div class={`timeline-tip${tip.event ? ' wide' : ''}`} style={{ left: `${Math.min(width() - tipWidth / 2, Math.max(tipWidth / 2, tip.x))}px`, width: `${tipWidth}px` }}>
            <strong>{formatYear(tip.year)}</strong>
            {tip.event ? <span>{tip.event.text}</span> : tip.year < session.status.year ? <span>Drag to look back</span> : <span>Not yet</span>}
          </div>
        )}
      </div>
    </div>
  );
}
