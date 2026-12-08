import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { Game } from './game.ts';
import { useMountEffect } from './hooks.ts';
import { CloseIcon } from './icons.tsx';

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const box = useRef<HTMLDivElement>(null);
  useMountEffect(() => box.current?.focus());
  return (
    <div class="veil" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} class="dialog" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <header>
          <h2>{title}</h2>
          <button class="icon" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

const PACES = [
  { value: 0.35, label: 'Slow', note: 'Many generations in each age' },
  { value: 1, label: 'Steady', note: 'Farming in decades, industry in a couple of centuries' },
  { value: 3, label: 'Quick', note: 'Ideas come fast' },
];

export function NewWorld({ game, onClose }: { game: Game; onClose: () => void }) {
  const [seed, setSeed] = useState(() => Math.random().toString(36).slice(2, 8));
  const [population, setPopulation] = useState(game.sim.opts.population);
  const [pace, setPace] = useState(game.sim.opts.pace);
  const [busy, setBusy] = useState(false);
  const create = () => {
    setBusy(true);
    // Let the button repaint before the world is shaped.
    setTimeout(() => {
      game.newWorld({ seed: seed.trim() || 'hearth', population, pace });
      onClose();
    }, 30);
  };
  return (
    <Dialog title="A new world" onClose={onClose}>
      <p class="muted">The current world will be replaced.</p>
      <label>
        Seed
        <input type="text" value={seed} onInput={(e) => setSeed((e.target as HTMLInputElement).value)} />
        <small>The same seed shapes the same land and the same first people.</small>
      </label>
      <label>
        People at the start: <b>{population}</b>
        <input type="range" min="60" max="1500" step="20" value={population} onInput={(e) => setPopulation(Number((e.target as HTMLInputElement).value))} />
      </label>
      <fieldset>
        <legend>Pace of invention</legend>
        {PACES.map((p) => (
          <label class="check" key={p.value}>
            <input type="radio" name="pace" checked={pace === p.value} onChange={() => setPace(p.value)} />
            <span>
              {p.label}
              <small>{p.note}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <button class="primary" onClick={create} disabled={busy}>
        {busy ? 'Shaping the land' : 'Begin'}
      </button>
    </Dialog>
  );
}

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="How this works" onClose={onClose}>
      <p>
        Every dot on this map is a person with a body, a temperament, a family and a memory. They fetch water, forage, hunt, farm, build, court, teach their children and grieve. Nobody is steering them, and neither are you.
      </p>
      <p>
        Knowledge lives in people's heads. Someone has to think of a new technique, and then teach it. If the last person who knows it dies before writing exists, it is gone.
      </p>
      <p>
        At the slower speeds you watch minute by minute. From <b>1 day</b> a second upward, time fast forwards: work, birth, death and discovery carry on, but nobody walks around.
      </p>
      <dl class="keys">
        <div>
          <dt>Click a person</dt>
          <dd>Follow them</dd>
        </div>
        <div>
          <dt>Drag, scroll</dt>
          <dd>Move and zoom</dd>
        </div>
        <div>
          <dt>Space</dt>
          <dd>Pause</dd>
        </div>
        <div>
          <dt>1 to 8</dt>
          <dd>Speed of time</dd>
        </div>
        <div>
          <dt>R</dt>
          <dd>Meet someone new</dd>
        </div>
        <div>
          <dt>F</dt>
          <dd>Follow or let go</dd>
        </div>
        <div>
          <dt>Esc</dt>
          <dd>Close the panel</dd>
        </div>
        <div>
          <dt>W A S D, arrows</dt>
          <dd>Move the map</dd>
        </div>
      </dl>
      <p class="muted">
        It is a model, not the real past. Discoveries come far faster than they did in history, and the world is capped at about five thousand people so that your computer can keep each one of them. The world saves itself in this browser every few minutes and when you leave the tab.
      </p>
    </Dialog>
  );
}

export function Welcome({ game, onClose }: { game: Game; onClose: () => void }) {
  return (
    <div class="welcome" role="dialog" aria-label="Welcome">
      <h2>{game.sim.population.toLocaleString('en-US')} people are waking up</h2>
      <p>They live in small bands that follow the food. Click anyone to follow them through their day, or let the years run and see what their descendants build.</p>
      <div class="row">
        <button
          class="primary"
          onClick={() => {
            onClose();
            game.randomPerson();
          }}
        >
          Follow someone
        </button>
        <button onClick={onClose}>Look around first</button>
      </div>
    </div>
  );
}
