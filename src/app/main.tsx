import { render } from 'preact';
import { App } from './App.tsx';
import { Shell } from './session.ts';
import { workerCodec } from './squeeze.ts';
import { openVault } from './storage.ts';
import './styles.css';
import { secondsAt, yearAtSeconds } from './timeline.ts';
import { loadEarth } from './wiring.ts';

const root = document.getElementById('app')!;
root.innerHTML = '<p class="loading">Drawing the Earth</p>';
const earth = await loadEarth();
const shell = new Shell(earth, openVault(), undefined, workerCodec());
root.textContent = '';
render(<App shell={shell} />, root);

// For screenshots and measurements: earth.html?seed=hearth&year=1500 opens a world and runs it
// to that year in steps, so that the timeline and its keyframes fill as they would by watching.
const query = new URLSearchParams(location.search);
const seed = query.get('seed');
if (seed) {
  const session = await shell.begin(seed);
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
