/** The map canvas, and how the pointer, the wheel and the frame clock drive it. */
import { useRef } from 'preact/hooks';
import { whatIsCarried, whatIsThere, type Told } from './hover.ts';
import { AtlasMap, webgl2 } from '../atlas/map.ts';
import { battleWords, standoffWords } from '../atlas/war.ts';
import { prefersStill } from './backdrop.ts';
import { formatYear } from '../shared/time.ts';
import { useMountEffect } from './hooks.ts';
import type { Shell } from './session.ts';

/** Pixels the pointer may wander and still count as a click. */
const CLICK_SLOP = 5;
/** What the pointer rests on is read again this often, as history and the map move under it. */
const REREAD_MS = 250;
/** Degrees a second the planet behind the start screen turns: once round in two minutes. */
const TURNING = 3;

/** What is under a resting pointer, or nothing: other things say their own piece. */
function under(shell: Shell, x: number, y: number): Told | null {
  const session = shell.session;
  const map = shell.map;
  if (!session || !map || session.aim || session.near.close || map.battleAt(x, y) || map.newsAt(x, y) || map.standoffAt(x, y)) return null;
  if (session.layer === 'trade') return whatIsCarried(session, map.tradeAt(x, y));
  const land = map.landUnder(x, y);
  return land && whatIsThere(session, session.layer, land.cell, land.city?.city ?? null);
}

/** Puts the words beside the pointer, or takes them away. */
function tell(tip: HTMLElement, told: Told | null, x: number, y: number): void {
  tip.hidden = !told;
  if (!told) return;
  const text = JSON.stringify(told);
  if (tip.dataset.told !== text) {
    tip.dataset.told = text;
    const title = document.createElement('strong');
    if (told.color) {
      const swatch = document.createElement('i');
      swatch.className = 'swatch';
      swatch.style.background = told.color;
      title.append(swatch);
    }
    title.append(told.title);
    tip.replaceChildren(
      title,
      ...told.lines.map((line) => {
        const row = document.createElement('span');
        row.textContent = line;
        return row;
      }),
    );
  }
  // To the lower right of the pointer, or on its other side near an edge.
  const room = tip.parentElement!.getBoundingClientRect();
  const left = x + 16 + tip.offsetWidth > room.width - 8 ? x - 12 - tip.offsetWidth : x + 16;
  const top = y + 18 + tip.offsetHeight > room.height - 8 ? y - 12 - tip.offsetHeight : y + 18;
  tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
}

export function MapView({ shell }: { shell: Shell }) {
  const holder = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  /** Where a mouse or pen rests over the map. A finger covers what it points at, and gets no words. */
  const resting = useRef<{ x: number; y: number } | null>(null);

  useMountEffect(() => {
    const element = holder.current;
    const canvas = element?.querySelector('canvas');
    if (!element || !canvas) return;
    const gl = webgl2(canvas);
    const camera = shell.camera;
    // Without WebGL2 the interface still works; there is only no picture behind it.
    const map = gl ? new AtlasMap(canvas, shell.earth, gl, camera) : null;
    if (map) {
      map.closeUp = (now) => shell.session?.near.frame(now) ?? null;
      shell.attach(map);
      if (!shell.session) shell.toPlanet(0);
    }
    const still = prefersStill();
    let last = 0;
    let told = -Infinity;
    let read = -Infinity;
    let frame = requestAnimationFrame(function loop(now) {
      // Asked for first, so that nothing going wrong below can stop the frames for good.
      frame = requestAnimationFrame(loop);
      const dt = last ? Math.min(100, now - last) : 16;
      // Behind the start screen the Earth turns slowly, unless this machine finds that hard work.
      if (!shell.session && !shell.busy && !press.current && last && !still && map?.stats.quality === 1 && !camera.flying) camera.panBy((-Math.min(50, dt) / 1000) * TURNING * camera.px, 0);
      last = now;
      // While another world is on screen the Earth is not painted, and costs nothing.
      const away = Boolean(shell.session?.away);
      try {
        if (map && !away) map.frame(now);
        else {
          const box = element.getBoundingClientRect();
          camera.resize(box.width, box.height);
          camera.update(dt / 1000);
          shell.session?.near.frame(now);
        }
      } catch (error) {
        // A picture that fails on every frame would bury the console.
        if (now - told > 10_000) {
          told = now;
          console.error(error);
        }
      }
      const session = shell.session;
      const at = resting.current;
      if (away) onPointerLeave();
      else if (at && tip.current && now - read > REREAD_MS) {
        read = now;
        tell(tip.current, under(shell, at.x, at.y), at.x, at.y);
      }
      session?.tick();
      shell.sound.frame(now, session && !away ? { earth: shell.earth, camera, near: session.near, shown: session.shown, layer: session.layer } : null);
    });
    return () => {
      cancelAnimationFrame(frame);
      shell.attach(null);
      map?.dispose();
    };
  });

  const at = (event: MouseEvent): [number, number] => {
    const box = holder.current!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    // Taking hold of the map calls off a journey being shown.
    shell.session?.endJourney(false);
    const [x, y] = at(event);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    onPointerLeave();
    // The click that takes the camera back from the app does only that.
    press.current = { x, y, at: performance.now(), moved: shell.session?.sitback.wokeAt === event.timeStamp };
    shell.camera.grab(x, y);
  };

  const onPointerMove = (event: PointerEvent) => {
    const held = press.current;
    const [x, y] = at(event);
    if (!held) {
      // A battle mark asks to be clicked. While a power is being aimed the click is the power's.
      const element = holder.current!;
      const session = shell.session && !shell.session.aim ? shell.session : null;
      const battle = session && shell.map?.battleAt(x, y);
      const news = session && !battle ? shell.map?.newsAt(x, y) : null;
      const war = session && !battle && !news ? shell.map?.standoffAt(x, y) : null;
      element.style.cursor = battle || news ? 'pointer' : '';
      element.title = news ? `${formatYear(news.year)}: ${news.text} Click for its story.` : battle ? `${battleWords(session!.shown, battle)}. Click to watch.` : war ? `${standoffWords(session!.shown, war.war, war.wet)}.` : '';
      resting.current = event.pointerType === 'touch' ? null : { x, y };
      if (tip.current) tell(tip.current, resting.current && under(shell, x, y), x, y);
      return;
    }
    if (Math.hypot(x - held.x, y - held.y) > CLICK_SLOP) held.moved = true;
    const now = performance.now();
    shell.camera.drag(x, y, (now - held.at) / 1000);
    held.at = now;
  };

  const onPointerUp = (event: PointerEvent) => {
    const held = press.current;
    press.current = null;
    if (!held) return;
    shell.camera.release();
    const session = shell.session;
    if (held.moved || !session || event.type === 'pointercancel') return;
    const [x, y] = at(event);
    const near = session.near;
    // Close up, a town's streets reach beyond its own square of the grid.
    const town = near.townAt(x, y);
    const map = shell.map;
    // While a power waits for a place, the click is its target and nothing else.
    if (session.aim) {
      if (map) {
        const pick = map.pick(x, y);
        session.aimAt(town === null ? pick : { ...pick, cell: town, land: true });
      }
      return;
    }
    const person = near.pick(x, y);
    if (person) return near.choose(person.p, person.cell);
    const soldier = near.pickSoldier(x, y);
    if (soldier) return void near.enlist(soldier);
    // A click beside the person followed does not lose them.
    if (near.following) return;
    if (!map) return;
    const battle = map.battleAt(x, y);
    if (battle) return session.watchBattle(battle);
    const news = map.newsAt(x, y);
    if (news) return session.visit(news);
    const pick = map.pick(x, y);
    const city = town === null ? pick.city?.city : session.cityAt(town);
    if (city) session.selectCity(city, false);
    else if (town !== null) session.select(town, pick.lon, pick.lat);
    else if (pick.land) session.select(pick.cell, pick.lon, pick.lat);
    else session.clearSelection();
  };

  const onPointerLeave = () => {
    resting.current = null;
    if (tip.current) tip.current.hidden = true;
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    // The planet behind the start screen can be turned by hand, and stays where it is.
    if (!shell.session) return;
    shell.session.endJourney(false);
    const [x, y] = at(event);
    // A pinch on a trackpad arrives as a wheel with the control key, in much smaller steps.
    const delta = event.deltaY * (event.deltaMode === 1 ? 33 : 1) * (event.ctrlKey ? 6 : 1);
    shell.camera.zoomAt(x, y, Math.exp(-delta * 0.0016));
  };

  const onDblClick = (event: MouseEvent) => {
    if (!shell.session) return;
    const [x, y] = at(event);
    shell.camera.zoomAt(x, y, 2.2);
  };

  return (
    <div class="map" ref={holder} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onPointerLeave={onPointerLeave} onWheel={onWheel} onDblClick={onDblClick}>
      <canvas />
      <div class="map-tip panel" ref={tip} role="tooltip" hidden />
    </div>
  );
}
