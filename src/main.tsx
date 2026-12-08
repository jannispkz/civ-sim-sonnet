import { render } from 'preact';
import { Sim } from './sim/sim.ts';
import { App } from './ui/App.tsx';
import { Game } from './ui/game.ts';
import { loadWorld } from './ui/save.ts';
import './ui/styles.css';

async function start(): Promise<void> {
  const root = document.getElementById('app')!;
  const saved = await loadWorld();
  const sim = saved ?? Sim.create({ seed: 'hearth', population: 480, pace: 1 });
  const game = new Game(sim);
  root.textContent = '';
  render(<App game={game} fresh={!saved} />, root);
  // Handy for looking around from the browser console.
  Object.assign(window, { game });
}

start().catch((error) => {
  console.error(error);
  document.getElementById('app')!.textContent = `Something went wrong while shaping the world: ${error.message}`;
});
