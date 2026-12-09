/** The map canvas, and how the pointer, the wheel and the frame clock drive it. */
import { useRef } from 'preact/hooks';
import { AtlasMap, webgl2 } from '../atlas/map.ts';
import { useMountEffect } from './hooks.ts';
import type { Shell } from './session.ts';

/** Pixels the pointer may wander and still count as a click. */
const CLICK_SLOP = 5;

export function MapView({ shell }: { shell: Shell }) {
  const holder = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);

  useMountEffect(() => {
    const canvas = holder.current?.querySelector('canvas');
    const gl = canvas ? webgl2(canvas) : null;
    // Without WebGL2 the interface still works; there is only no picture behind it.
    if (!canvas || !gl) return;
    const map = new AtlasMap(canvas, shell.earth, gl);
    shell.attach(map);
    let last = 0;
    let frame = requestAnimationFrame(function loop(now) {
      // Behind the start screen the Earth turns slowly, unless this machine finds that hard work.
      if (!shell.session && !shell.busy && !press.current && last && map.stats.quality === 1) map.camera.panBy(Math.min(50, now - last) * 0.004, 0);
      last = now;
      map.frame(now);
      frame = requestAnimationFrame(loop);
    });
    return () => {
      cancelAnimationFrame(frame);
      shell.attach(null);
      map.dispose();
    };
  });

  const at = (event: MouseEvent): [number, number] => {
    const box = holder.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !shell.map) return;
    const [x, y] = at(event);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    press.current = { x, y, at: performance.now(), moved: false };
    shell.map.camera.grab(x, y);
  };

  const onPointerMove = (event: PointerEvent) => {
    const held = press.current;
    if (!held || !shell.map) return;
    const [x, y] = at(event);
    if (Math.hypot(x - held.x, y - held.y) > CLICK_SLOP) held.moved = true;
    const now = performance.now();
    shell.map.camera.drag(x, y, (now - held.at) / 1000);
    held.at = now;
  };

  const onPointerUp = (event: PointerEvent) => {
    const held = press.current;
    const map = shell.map;
    press.current = null;
    if (!held || !map) return;
    map.camera.release();
    const session = shell.session;
    if (held.moved || !session || event.type === 'pointercancel') return;
    const [x, y] = at(event);
    const pick = map.pick(x, y);
    // While a power waits for a place, the click is its target and nothing else.
    if (session.aim && session.aimAt(pick)) return;
    if (pick.city) session.selectCity(pick.city.city, false);
    else if (pick.land) session.select(pick.cell, pick.lon, pick.lat);
    else session.clearSelection();
  };

  const onWheel = (event: WheelEvent) => {
    const map = shell.map;
    if (!map) return;
    event.preventDefault();
    const [x, y] = at(event);
    // A pinch on a trackpad arrives as a wheel with the control key, in much smaller steps.
    const delta = event.deltaY * (event.deltaMode === 1 ? 33 : 1) * (event.ctrlKey ? 6 : 1);
    const session = shell.session;
    if (delta < 0 && map.camera.atClosest && session) {
      // Already as close as the map goes: further turns lead down into the street.
      const pick = map.pick(x, y);
      if (pick.land) session.push(Math.min(0.3, -delta * 0.002), pick.cell);
      return;
    }
    map.camera.zoomAt(x, y, Math.exp(-delta * 0.0016));
  };

  const onDblClick = (event: MouseEvent) => {
    const [x, y] = at(event);
    shell.map?.camera.zoomAt(x, y, 2.2);
  };

  return (
    <div class="map" ref={holder} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel} onDblClick={onDblClick}>
      <canvas />
    </div>
  );
}
