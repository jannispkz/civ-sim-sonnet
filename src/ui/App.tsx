import { useRef, useState } from 'preact/hooks';
import { Help, NewWorld, Welcome } from './Dialogs.tsx';
import type { Game } from './game.ts';
import { useGame, useMountEffect } from './hooks.ts';
import { PersonPanel } from './PersonPanel.tsx';
import { SettlementPanel } from './SettlementPanel.tsx';
import { SidePanel, type Tab } from './SidePanel.tsx';
import { TopBar } from './TopBar.tsx';

/** A passing notice when something history-making happens. */
function Headline({ game }: { game: Game }) {
  const events = game.sim.chronicle.events;
  let latest = events[events.length - 1];
  for (let i = events.length - 1; i >= 0 && i > events.length - 200; i--) {
    latest = events[i];
    if (latest.weight === 2) break;
  }
  const id = latest?.weight === 2 ? latest.id : -1;
  // Whatever had already happened when we arrived is old news.
  const seen = useRef({ id, since: -Infinity });
  const now = performance.now();
  if (id !== seen.current.id && now - seen.current.since > 2500) seen.current = { id, since: now };
  if (seen.current.id < 0 || now - seen.current.since > 9000) return null;
  const shown = events.find((e) => e.id === seen.current.id);
  if (!shown) return null;
  return (
    <button class="headline" onClick={() => game.showEvent(shown)}>
      <time>Year {game.sim.yearOf(shown.day)}</time>
      <span>{shown.text}</span>
    </button>
  );
}

export function App({ game, fresh }: { game: Game; fresh: boolean }) {
  useGame(game);
  const [tab, setTab] = useState<Tab | null>(null);
  const [dialog, setDialog] = useState<'new' | 'help' | null>(null);
  const [welcome, setWelcome] = useState(fresh);
  const map = useRef<HTMLCanvasElement>(null);
  const minimap = useRef<HTMLCanvasElement>(null);
  useMountEffect(() => {
    game.attach(map.current!, minimap.current);
    return () => game.detach();
  });
  const watching = game.selected >= 0 || game.settlement >= 0;
  // A button clicked with the mouse should not keep the space bar for itself.
  const release = (e: MouseEvent) => {
    if (e.detail > 0) (e.target as Element).closest('button')?.blur();
  };

  return (
    <div class={tab ? 'side-open' : ''} onClick={release}>
      <canvas class="map" ref={map} aria-label="Map of the world" />
      <TopBar game={game} onNewWorld={() => setDialog('new')} onHelp={() => setDialog('help')} />
      <SidePanel game={game} tab={tab} onTab={setTab} />
      {game.selected >= 0 && <PersonPanel game={game} />}
      {game.settlement >= 0 && <SettlementPanel game={game} />}
      <div class="minimap">
        <canvas ref={minimap} width={432} height={288} aria-label="Overview map" />
      </div>
      <Headline key={game.sim.opts.seed} game={game} />
      {welcome && !watching && <Welcome game={game} onClose={() => setWelcome(false)} />}
      {dialog === 'new' && <NewWorld game={game} onClose={() => setDialog(null)} />}
      {dialog === 'help' && <Help onClose={() => setDialog(null)} />}
    </div>
  );
}
