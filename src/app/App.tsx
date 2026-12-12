/** The whole page: the map behind, and in front of it the start screen or the world being watched. */
import { LAYERS } from '../atlas/layers.ts';
import { Chronicle } from './Chronicle.tsx';
import { CompareSheet } from './CompareSheet.tsx';
import { BranchBanner, Working } from './Branching.tsx';
import { Herald, LayerBar, Legend, Masthead, Toolbar } from './Chrome.tsx';
import { Find } from './Find.tsx';
import { useMountEffect, useStore } from './hooks.ts';
import { JourneyBar, JourneyView } from './Journey.tsx';
import { MapView } from './MapView.tsx';
import { NearBar, NearNews, NearPerson } from './Near.tsx';
import { OtherwiseSheet } from './Otherwise.tsx';
import { PowerBar } from './Powers.tsx';
import { onSit, SitBar } from './SitBar.tsx';
import { SidePanel } from './Panels.tsx';
import { Choices, FollowStrip, WarQuestion } from './Rooting.tsx';
import { SoundControl } from './SoundControl.tsx';
import { SpacePanel, SpaceView, TravelBar } from './Space.tsx';
import { StartScreen, Today, Tour } from './Screens.tsx';
import type { Session, Shell } from './session.ts';
import { HelpSheet, MenuSheet, PeopleSheet, StatsSheet } from './Sheets.tsx';
import { TaleSheet } from './TaleSheet.tsx';
import { Timeline } from './Timeline.tsx';
import { WarsSheet } from './Wars.tsx';

/** What a key does. Returns false for keys that mean nothing here, which are left to the browser. */
export function pressKey(shell: Shell, key: string): boolean {
  if (key === 'm' || key === 'M') {
    shell.sound.toggle();
    return true;
  }
  const session = shell.session;
  if (!session || shell.progress) return false;
  if (key === 'b' || key === 'B') {
    session.sitback.toggle();
    return true;
  }
  const camera = shell.camera;
  const near = session.near;
  // On another world the arrows turn it, and what belongs to the Earth's map does nothing.
  if (session.away) {
    const there = session.spaceView;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-140, 0], ArrowRight: [140, 0], ArrowUp: [0, -110], ArrowDown: [0, 110] };
    if (arrows[key]) there?.pan(...arrows[key]);
    else if (key === '+' || key === '=') there?.zoom(1.7);
    else if (key === '-' || key === '_') there?.zoom(1 / 1.7);
    else if (key === '0') {
      session.land(null);
      there?.camera.flyTo(there.camera.lat, there.camera.lon, there.camera.whole);
    }
    if (arrows[key] || '+=-_0'.includes(key)) return true;
    if (key >= '1' && key <= '9') return false;
  }
  const layer = Number(key);
  if (layer >= 1 && layer <= LAYERS.length) {
    session.setLayer(LAYERS[layer - 1]);
    return true;
  }
  switch (key.length === 1 ? key.toLowerCase() : key) {
    case ' ':
      if (near.close) near.togglePause();
      else session.togglePause();
      return true;
    case ',':
    case '<':
      if (near.close) near.setPace(near.pace - 1);
      else session.shiftPace(-1);
      return true;
    case '.':
    case '>':
      if (near.close) near.setPace(near.pace + 1);
      else session.shiftPace(1);
      return true;
    case 'Enter':
      if (!near.close) return false;
      near.meet();
      return true;
    case '/':
      session.toggleFind(true);
      return true;
    case 'n':
      session.skip();
      return true;
    case 'c':
      session.toggleChronicle();
      return true;
    case 'w':
      session.openSheet('wars');
      return true;
    case 's':
      session.openSheet('stats');
      return true;
    case 'p':
      session.openSheet('people');
      return true;
    case 'g':
      session.togglePowers();
      return true;
    case 'f':
      void session.followAnyone();
      return true;
    case 't':
      session.sheet = null;
      session.tour = session.tour === null ? 0 : null;
      session.ui.emit();
      return true;
    case '?':
    case 'h':
      session.openSheet('help');
      return true;
    case '[':
      session.stepReplay(-1);
      return true;
    case ']':
      session.stepReplay(1);
      return true;
    case 'End':
      session.leaveReplay(true);
      return true;
    case 'Escape':
      return session.dismiss();
    case 'ArrowLeft':
      camera.panBy(-140, 0);
      return true;
    case 'ArrowRight':
      camera.panBy(140, 0);
      return true;
    case 'ArrowUp':
      camera.panBy(0, -110);
      return true;
    case 'ArrowDown':
      camera.panBy(0, 110);
      return true;
    case '+':
    case '=':
      camera.zoomAt(...camera.focus, 1.7);
      return true;
    case '-':
    case '_':
      camera.zoomAt(...camera.focus, 1 / 1.7);
      return true;
    case '0':
      camera.flyTo(camera.lon, 18, camera.minScale);
      return true;
  }
  return false;
}

function World({ session, shell }: { session: Session; shell: Shell }) {
  useStore(session.ui);
  const away = session.away;
  return (
    <>
      {away && <SpaceView key={away.body} session={session} />}
      <JourneyView session={session} />
      <div class="top">
        <Masthead session={session} />
        <div class="top-middle">
          {!away && <LayerBar session={session} />}
          {(away || session.outThere) && <TravelBar session={session} />}
          {!away && <FollowStrip session={session} />}
          {!away && <Choices session={session} />}
          <WarQuestion session={session} />
          <Herald session={session} />
          {!away && <NearNews session={session} />}
          <BranchBanner session={session} />
        </div>
        <Toolbar session={session} sound={shell.sound} />
      </div>
      {session.chronicleOpen && <Chronicle session={session} />}
      {away ? <SpacePanel session={session} /> : <SidePanel session={session} />}
      {!away && <NearPerson session={session} />}
      <div class="foot">
        {!away && (
          <>
            <Legend session={session} />
            <PowerBar session={session} />
            <JourneyBar session={session} />
            <NearBar session={session} />
          </>
        )}
        <SitBar session={session} />
        <Timeline session={session} />
      </div>
      {session.sheet === 'wars' && <WarsSheet session={session} />}
      {session.sheet === 'stats' && <StatsSheet session={session} />}
      {session.sheet === 'people' && <PeopleSheet session={session} />}
      {session.sheet === 'tale' && <TaleSheet session={session} />}
      {session.sheet === 'help' && <HelpSheet session={session} />}
      {session.sheet === 'compare' && <CompareSheet session={session} shell={shell} />}
      {session.sheet === 'otherwise' && <OtherwiseSheet session={session} />}
      {session.sheet === 'menu' && <MenuSheet session={session} shell={shell} />}
      <Find session={session} />
      <Today session={session} shell={shell} />
      <Tour session={session} />
    </>
  );
}

export function App({ shell }: { shell: Shell }) {
  useStore(shell.store);
  useMountEffect(() => {
    // The button last pressed with a mouse or finger, until the keyboard takes the focus elsewhere.
    let clicked: Element | null = null;
    const onPointer = (event: Event) => {
      clicked = (event.target as Element).closest('button');
      wake(event);
    };
    // Whoever touches anything while the app has the camera has it back at once.
    const wake = (event: Event) => {
      if (!onSit(event.target)) shell.session?.sitback.stop(event.timeStamp);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Tab') clicked = null;
      if (event.metaKey || event.ctrlKey || event.altKey || event.key === 'Shift') return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const sitback = shell.session?.sitback;
      // Enter or Space on the button that gives it back is left to the button.
      if (sitback?.on && !(onSit(target) && (event.key === ' ' || event.key === 'Enter'))) {
        sitback.stop();
        if (event.key === 'Escape' || event.key.toLowerCase() === 'b') return event.preventDefault();
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // A button reached by keyboard answers to Space and Enter. After a click, Space is for time again.
      if (tag === 'BUTTON' && (event.key === ' ' || event.key === 'Enter')) {
        if (event.key !== ' ' || target !== clicked) return;
        // Some browsers press the focused button when Space is let go, whatever was done on the way down.
        target!.blur();
      }
      if (pressKey(shell, event.key)) event.preventDefault();
    };
    // A hidden page is saved at once. A reload cuts this off, so the session also saves as it goes.
    const onHide = () => {
      if (document.visibilityState === 'hidden') void shell.session?.save();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('wheel', wake, { capture: true, passive: true });
    document.addEventListener('visibilitychange', onHide);
    const deafen = shell.sound.listen();
    void shell.refresh();
    return () => {
      deafen();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('wheel', wake, true);
      document.removeEventListener('visibilitychange', onHide);
    };
  });
  const session = shell.session;
  return (
    <div class={session ? 'app' : 'app starting'}>
      <MapView shell={shell} />
      <Working shell={shell} />
      {session ? (
        <World key={session.id} session={session} shell={shell} />
      ) : (
        <>
          <StartScreen shell={shell} />
          <div class="start-tools panel">
            <SoundControl sound={shell.sound} />
          </div>
        </>
      )}
    </div>
  );
}
