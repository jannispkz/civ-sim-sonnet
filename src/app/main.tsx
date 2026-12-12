import { render } from 'preact';
import { App } from './App.tsx';
import { Shell } from './session.ts';
import { workerCodec } from './squeeze.ts';
import { openVault } from './storage.ts';
import './styles.css';
import { sharedIn } from './share.ts';
import { secondsAt, yearAtSeconds } from './timeline.ts';
import { loadEarth } from './wiring.ts';

const root = document.getElementById('app')!;
root.innerHTML = '<p class="loading">Drawing the Earth</p>';
const earth = await loadEarth();
const codec = workerCodec();
const shell = new Shell(earth, openVault(codec), undefined, codec);
// A link someone was sent (see `share.ts`): the start screen offers its world.
shell.invited = sharedIn(location.search);
root.textContent = '';
render(<App shell={shell} />, root);

// For screenshots and measurements: /?seed=hearth&year=1500 opens a world and runs it
// to that year in steps, so that the timeline and its keyframes fill as they would by watching.
// Add &mode=real for a world like real history; without it anything can happen.
const query = new URLSearchParams(location.search);
const seed = query.get('seed');
if (seed) {
  const session = await shell.begin(seed, query.get('mode') === 'real' ? 'real' : 'wild');
  const target = Number(query.get('year') ?? NaN);
  if (session && Number.isFinite(target)) {
    session.setPace('paused');
    while (session.status.year < target && shell.session === session) {
      await session.history.advanceTo(Math.min(target, yearAtSeconds(secondsAt(session.status.year) + 10)));
    }
  }
}
// The page's own handle for the same purpose.
Object.assign(window, { hearth: shell });
