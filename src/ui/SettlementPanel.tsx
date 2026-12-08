import { useState } from 'preact/hooks';
import { hsl, css } from '../render/color.ts';
import { BUILDINGS } from '../sim/buildings.ts';
import { GOODS } from '../sim/goods.ts';
import { leaderTitle, occupation } from '../sim/people.ts';
import { TECHS } from '../sim/tech.ts';
import type { Person, Settlement } from '../sim/types.ts';
import { Bars, compact, LineChart, Pyramid, SERIES } from './charts.tsx';
import type { Game } from './game.ts';
import { CloseIcon } from './icons.tsx';
import { moodWord, PersonLink } from './PersonPanel.tsx';

export function sizeWord(s: Settlement): string {
  const n = s.members.length;
  if (s.nomadic) return n > 40 ? 'Band' : 'Small band';
  if (n > 600) return 'City';
  if (n > 220) return 'Town';
  if (n > 60) return 'Village';
  return 'Hamlet';
}

export const cultureColor = (game: Game, s: Settlement) => css(hsl(game.sim.cultures[s.cultureId]?.hue ?? 30, 75, 62));

function attitude(v: number): string {
  if (v > 0.5) return 'close allies';
  if (v > 0.15) return 'friendly';
  if (v > -0.15) return 'wary';
  if (v > -0.5) return 'hostile';
  return 'at war';
}

function Residents({ game, people }: { game: Game; people: Person[] }) {
  const [all, setAll] = useState(false);
  const sorted = people.slice().sort((a, b) => a.born - b.born);
  const listed = all ? sorted : sorted.slice(0, 12);
  return (
    <section>
      <h3>Who lives here</h3>
      <div class="people-list">
        {listed.map((p) => (
          <PersonLink key={p.id} game={game} id={p.id} note={occupation(game.sim, p)} />
        ))}
      </div>
      {sorted.length > 12 && (
        <button class="more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${sorted.length}`}
        </button>
      )}
    </section>
  );
}

function Details({ game, s }: { game: Game; s: Settlement }) {
  const sim = game.sim;
  const people = s.members.map((id) => sim.people.get(id)!).filter(Boolean);
  const culture = sim.cultures[s.cultureId];
  const faith = sim.religions.find((r) => r.id === s.religionId);
  const leader = sim.people.get(s.leaderId);

  const female = new Array(8).fill(0);
  const male = new Array(8).fill(0);
  const jobs = new Map<string, number>();
  let mood = 0;
  let health = 0;
  for (const p of people) {
    (p.female ? female : male)[Math.min(7, Math.floor(sim.age(p) / 10))]++;
    mood += p.mood;
    health += p.health;
    if (sim.age(p) >= 14) {
      const job = occupation(sim, p).replace(/^elder /, '');
      jobs.set(job, (jobs.get(job) ?? 0) + 1);
    }
  }
  const counts = new Map<string, number>();
  for (const id of s.buildings) {
    const b = sim.buildings.get(id);
    if (b) counts.set(BUILDINGS[b.type].name, (counts.get(BUILDINGS[b.type].name) ?? 0) + 1);
  }
  const stores = GOODS.map((g, i) => ({ name: g.name, amount: s.stores[i] }))
    .filter((g) => g.amount >= 1)
    .sort((a, b) => b.amount - a.amount);
  const knows = TECHS.filter((t) => s.knows[t.id]);
  const others = [...s.relations.entries()]
    .map(([id, v]) => ({ o: sim.settlements.get(id), v }))
    .filter((x): x is { o: Settlement; v: number } => !!x.o)
    .sort((a, b) => b.v - a.v);
  const history = s.popHistory.concat(s.members.length);
  const overlord = sim.settlements.get(s.overlordId);

  return (
    <>
      <header>
        <div>
          <h2>
            <i class="swatch" style={{ background: cultureColor(game, s) }} />
            {s.name}
          </h2>
          <p>
            {sizeWord(s)} of {people.length}, founded in year {sim.yearOf(s.founded)}
          </p>
          <p class="muted">
            {culture ? `The ${culture.name} people. ` : ''}
            {faith ? `They follow ${faith.name}.` : ''}
            {overlord ? ` Pays tribute to ${overlord.name}.` : ''}
          </p>
        </div>
        <button class="icon" onClick={() => game.deselect()} aria-label="Close">
          <CloseIcon />
        </button>
      </header>

      <section class="now">
        {leader && (
          <div class="kin">
            <span class="capital">{leaderTitle(sim, s, leader.female)}</span>
            <div>
              <PersonLink game={game} id={leader.id} />
            </div>
          </div>
        )}
        <dl class="facts">
          <div>
            <dt>Food stored</dt>
            <dd>{compact(Math.floor(s.foodDays))} days</dd>
          </div>
          <div>
            <dt>Mood</dt>
            <dd>{moodWord(mood / Math.max(1, people.length))}</dd>
          </div>
          <div>
            <dt>Health</dt>
            <dd>{Math.round((health / Math.max(1, people.length)) * 100)}%</dd>
          </div>
          <div>
            <dt>Livestock</dt>
            <dd>{compact(s.livestock)}</dd>
          </div>
        </dl>
      </section>

      <section>
        <h3>People over time</h3>
        <LineChart lines={[{ label: 'People', color: SERIES[0], values: history }]} labels={history.map((_, i) => (i === history.length - 1 ? 'Now' : `${history.length - 1 - i} years ago`))} height={74} />
      </section>

      <section>
        <h3>Ages</h3>
        <Pyramid female={female} male={male} />
      </section>

      <section>
        <h3>Work</h3>
        <Bars
          rows={[...jobs.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8)
            .map(([label, value]) => ({ label, value }))}
        />
      </section>

      <section>
        <h3>In the stores</h3>
        {stores.length === 0 && <p class="muted">Nothing at all.</p>}
        <ul class="chips">
          {stores.map((g) => (
            <li key={g.name}>
              {g.name} <b>{compact(Math.round(g.amount))}</b>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>Built</h3>
        <ul class="chips">
          {[...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => (
            <li key={name}>
              {name} <b>{n}</b>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>
          Knows <small>{knows.length} techniques</small>
        </h3>
        <ul class="chips">
          {knows.map((t) => (
            <li key={t.id} title={t.benefit}>
              {t.name}
            </li>
          ))}
        </ul>
      </section>

      {others.length > 0 && (
        <section>
          <h3>Neighbours</h3>
          {others.slice(0, 8).map(({ o, v }) => (
            <button class="list-row" key={o.id} onClick={() => game.showSettlement(o.id)}>
              <i class="swatch" style={{ background: cultureColor(game, o) }} />
              <span>{o.name}</span>
              <small>{attitude(v)}</small>
            </button>
          ))}
        </section>
      )}

      <Residents game={game} people={people} />
    </>
  );
}

export function SettlementPanel({ game }: { game: Game }) {
  const s = game.sim.settlements.get(game.settlement);
  if (!s) return null;
  return (
    <aside class="inspector" aria-label="Settlement">
      <Details key={s.id} game={game} s={s} />
    </aside>
  );
}
