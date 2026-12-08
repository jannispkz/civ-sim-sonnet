import { useState } from 'preact/hooks';
import { airTemp } from '../sim/environment.ts';
import { ERAS } from '../sim/tech.ts';
import type { Person, Settlement } from '../sim/types.ts';
import { SPEEDS, type Game } from './game.ts';
import { HelpIcon, PauseIcon, PersonIcon, SearchIcon, WorldNewIcon } from './icons.tsx';
import { clock } from './PersonPanel.tsx';

const SKIES = { clear: 'Clear', cloudy: 'Cloudy', rain: 'Rain', storm: 'Storm', snow: 'Snow' };

function Clock({ game }: { game: Game }) {
  const sim = game.sim;
  const camera = game.renderer.camera;
  const here = sim.world.at(camera.x, camera.y);
  const fast = sim.mode === 'macro';
  const drought = sim.weather.droughtDays > 0;
  return (
    <div class="clock">
      <strong>{fast ? `Year ${sim.year}` : clock(sim.minute)}</strong>
      <span>
        {sim.dateLabel()}
        <small>
          {fast
            ? `${sim.season()}${drought ? ', drought' : ''}`
            : `${sim.season()}, ${SKIES[sim.weather.kind].toLowerCase()}, ${Math.round(airTemp(sim, here))}°C${drought ? ', drought' : ''}`}
        </small>
      </span>
    </div>
  );
}

function Search({ game }: { game: Game }) {
  const [query, setQuery] = useState('');
  const sim = game.sim;
  const q = query.trim().toLowerCase();
  const people: Person[] = [];
  const towns: Settlement[] = [];
  if (q.length >= 2) {
    for (const s of sim.settlements.values()) if (s.name.toLowerCase().includes(q) && towns.length < 3) towns.push(s);
    for (const p of sim.people.values()) {
      if (p.name.toLowerCase().startsWith(q)) people.push(p);
      if (people.length >= 7) break;
    }
  }
  const choose = (act: () => void) => {
    act();
    setQuery('');
    (document.activeElement as HTMLElement | null)?.blur();
  };
  return (
    <div class="search">
      <SearchIcon />
      <input
        type="search"
        placeholder="Find a person or place"
        aria-label="Find a person or place"
        value={query}
        onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') choose(() => {});
          if (e.key === 'Enter') {
            if (towns.length) choose(() => game.showSettlement(towns[0].id));
            else if (people.length) choose(() => game.follow(people[0].id));
          }
        }}
      />
      {q.length >= 2 && (
        <ul>
          {towns.map((s) => (
            <li key={s.id}>
              <button onClick={() => choose(() => game.showSettlement(s.id))}>
                {s.name}
                <small>{s.members.length} people</small>
              </button>
            </li>
          ))}
          {people.map((p) => (
            <li key={p.id}>
              <button onClick={() => choose(() => game.follow(p.id))}>
                {p.name}
                <small>
                  {Math.floor(sim.age(p))}, {sim.settlementOf(p)?.name}
                </small>
              </button>
            </li>
          ))}
          {!towns.length && !people.length && <li class="muted pad">Nobody by that name.</li>}
        </ul>
      )}
    </div>
  );
}

export function TopBar({ game, onNewWorld, onHelp }: { game: Game; onNewWorld: () => void; onHelp: () => void }) {
  const sim = game.sim;
  return (
    <header class="topbar">
      <h1>Hearth</h1>
      <Clock game={game} />
      <div class="speeds" role="group" aria-label="Speed of time">
        {SPEEDS.map((speed, i) => (
          <button
            key={speed.label}
            class={`${game.speed === i ? 'on' : ''} ${i === 5 ? 'divide' : ''}`}
            aria-pressed={game.speed === i}
            aria-label={speed.hint}
            title={i === 0 ? `${speed.hint} (space)` : `${speed.hint} (key ${i})`}
            onClick={() => game.setSpeed(i)}
          >
            {i === 0 ? <PauseIcon /> : speed.label}
          </button>
        ))}
        {game.behind && <span class="behind" title="This computer cannot keep up with that speed">at full effort</span>}
      </div>
      <div class="tally">
        <strong>{sim.population.toLocaleString('en-US')}</strong>
        <span>
          people
          <small>{ERAS[sim.era()]}</small>
        </span>
      </div>
      <Search game={game} />
      <button class="tool" onClick={() => game.randomPerson()} title="Follow a random person (R)">
        <PersonIcon />
        <span>Meet someone</span>
      </button>
      <button class="tool" onClick={onNewWorld} title="Start a new world">
        <WorldNewIcon />
        <span>New world</span>
      </button>
      <button class="tool" onClick={onHelp} title="How this works" aria-label="How this works">
        <HelpIcon />
      </button>
    </header>
  );
}
