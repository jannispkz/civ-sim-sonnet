import { useState } from 'preact/hooks';
import { SPECIES } from '../sim/animals.ts';
import type { EventType } from '../sim/chronicle.ts';
import { knowerCounts } from '../sim/knowledge.ts';
import { ERAS, TECHS } from '../sim/tech.ts';
import { Bars, compact, LineChart, SERIES } from './charts.tsx';
import type { Game } from './game.ts';
import { CloseIcon, GlobeIcon, HomesIcon, ScrollIcon, SparkIcon } from './icons.tsx';
import { cultureColor, sizeWord } from './SettlementPanel.tsx';

export type Tab = 'chronicle' | 'peoples' | 'knowledge' | 'world';

const TABS: { id: Tab; name: string; icon: () => preact.JSX.Element }[] = [
  { id: 'chronicle', name: 'Chronicle', icon: ScrollIcon },
  { id: 'peoples', name: 'Peoples', icon: HomesIcon },
  { id: 'knowledge', name: 'Knowledge', icon: SparkIcon },
  { id: 'world', name: 'World', icon: GlobeIcon },
];

const FILTERS: { name: string; types: EventType[] | null }[] = [
  { name: 'History', types: null },
  { name: 'Ideas', types: ['discovery', 'lost'] },
  { name: 'Places', types: ['settlement', 'rule', 'faith', 'trade'] },
  { name: 'Hardship', types: ['disaster', 'disease', 'war', 'death'] },
  { name: 'Families', types: ['birth', 'union'] },
];

function Chronicle({ game }: { game: Game }) {
  const [filter, setFilter] = useState(0);
  const types = FILTERS[filter].types;
  const events = game.sim.chronicle.events;
  const listed = [];
  for (let i = events.length - 1; i >= 0 && listed.length < 120; i--) {
    const e = events[i];
    // The main history leaves out everyday matters unless a filter asks for them.
    if (types ? types.includes(e.type) : e.weight > 0) listed.push(e);
  }
  return (
    <>
      <div class="filters" role="tablist">
        {FILTERS.map((f, i) => (
          <button key={f.name} role="tab" aria-selected={i === filter} class={i === filter ? 'on' : ''} onClick={() => setFilter(i)}>
            {f.name}
          </button>
        ))}
      </div>
      {listed.length === 0 && <p class="muted pad">Nothing has happened yet that anyone remembers. Let some time pass.</p>}
      <ol class="events">
        {listed.map((e) => (
          <li key={e.id} class={`w${e.weight}`}>
            <button onClick={() => game.showEvent(e)}>
              <time>{game.sim.dateLabel(e.day)}</time>
              <span>{e.text}</span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}

function Peoples({ game }: { game: Game }) {
  const sim = game.sim;
  const towns = [...sim.settlements.values()].sort((a, b) => b.members.length - a.members.length);
  return (
    <div class="list">
      {towns.map((s) => (
        <button class={`list-row ${game.settlement === s.id ? 'on' : ''}`} key={s.id} onClick={() => game.showSettlement(s.id)}>
          <i class="swatch" style={{ background: cultureColor(game, s) }} />
          <span>
            {s.name}
            <small>
              {sizeWord(s)}, {sim.cultures[s.cultureId]?.name} people
            </small>
          </span>
          <b>{s.members.length}</b>
        </button>
      ))}
    </div>
  );
}

function Knowledge({ game }: { game: Game }) {
  const sim = game.sim;
  const counts = knowerCounts(sim);
  const reached = sim.era();
  return (
    <div class="knowledge">
      {ERAS.map((era, i) => {
        const techs = TECHS.filter((t) => t.era === i);
        const found = techs.filter((t) => sim.discoveries[t.id] || counts[t.id] > 0);
        // Only show what lies just ahead, so that the future keeps some mystery.
        const ahead = techs.filter((t) => !found.includes(t) && t.pre.every((p) => sim.alive[p]));
        if (!found.length && !ahead.length) return null;
        return (
          <section key={era}>
            <h3>
              {era}
              <small>{i === reached ? 'the world now' : `${found.length} of ${techs.length}`}</small>
            </h3>
            {found.map((t) => {
              const d = sim.discoveries[t.id];
              const lost = !sim.alive[t.id];
              const alive = !!d && sim.people.has(d.personId);
              return (
                <button
                  class={`tech ${lost ? 'lost' : ''}`}
                  key={t.id}
                  onClick={() => d && sim.record(d.personId) && game.follow(d.personId)}
                  title={t.benefit}
                >
                  <span>
                    {t.name}
                    <small>
                      {d ? `Year ${sim.yearOf(d.day)}, ${d.personName} of ${d.settlementName}${alive ? ' (alive)' : ''}` : 'Known since the beginning'}
                    </small>
                  </span>
                  <b>{lost ? 'lost' : compact(counts[t.id])}</b>
                </button>
              );
            })}
            {ahead.map((t) => (
              <div class="tech unknown" key={t.id}>
                <span>
                  {t.name}
                  <small>Within reach: {t.benefit.toLowerCase()}</small>
                </span>
              </div>
            ))}
          </section>
        );
      })}
      <p class="muted pad">The number is how many living people understand each technique.</p>
    </div>
  );
}

function World({ game }: { game: Game }) {
  const sim = game.sim;
  const samples = sim.stats.samples;
  const labels = samples.map((s) => `Year ${sim.yearOf(s.day)}`);
  const causes = Object.entries(sim.stats.causes)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 9)
    .map(([label, value]) => ({ label, value }));
  const animals = SPECIES.map((sp, i) => ({ label: sp.name, value: sim.animals.filter((a) => a.species === i).length }));
  // Single months swing wildly, so birth and death rates are running five year averages.
  const span = Math.max(1, Math.round((5 * 365) / sim.stats.every));
  const smooth = (values: number[]) => {
    let sum = 0;
    return values.map((v, i) => {
      sum += v - (i >= span ? values[i - span] : 0);
      return sum / Math.min(i + 1, span);
    });
  };
  return (
    <div class="world">
      <section class="now">
        <dl class="facts">
          <div>
            <dt>Alive now</dt>
            <dd>{sim.population.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>Ever born here</dt>
            <dd>{sim.stats.totalBorn.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt>Life expectancy</dt>
            <dd>{sim.stats.lifeExpectancy().toFixed(0)} years</dd>
          </div>
          <div>
            <dt>Settlements</dt>
            <dd>{sim.settlements.size}</dd>
          </div>
        </dl>
      </section>
      <section>
        <h3>Population</h3>
        <LineChart lines={[{ label: 'People', color: SERIES[0], values: samples.map((s) => s.population) }]} labels={labels} />
      </section>
      <section>
        <h3>
          Births and deaths <small>per thousand a year, 5 year average</small>
        </h3>
        <LineChart
          lines={[
            { label: 'Births', color: SERIES[0], values: smooth(samples.map((s) => s.birthRate)) },
            { label: 'Deaths', color: SERIES[1], values: smooth(samples.map((s) => s.deathRate)) },
          ]}
          labels={labels}
          format={(v) => v.toFixed(0)}
        />
      </section>
      <section>
        <h3>
          Life expectancy <small>years at birth</small>
        </h3>
        <LineChart lines={[{ label: 'Life expectancy', color: SERIES[0], values: samples.map((s) => s.lifeExpectancy) }]} labels={labels} format={(v) => v.toFixed(1)} />
      </section>
      <section>
        <h3>Causes of death</h3>
        {causes.length ? <Bars rows={causes} /> : <p class="muted">No one has died yet.</p>}
      </section>
      <section>
        <h3>Wild animals</h3>
        <Bars rows={animals} />
      </section>
      {sim.religions.length > 0 && (
        <section>
          <h3>Faiths</h3>
          {sim.religions.map((r) => {
            let followers = 0;
            for (const p of sim.people.values()) if (p.religionId === r.id) followers++;
            return (
              <div class="tech" key={r.id}>
                <span>
                  {r.name[0].toUpperCase() + r.name.slice(1)}
                  <small>
                    First preached by {r.founderName} in year {sim.yearOf(r.founded)}.
                  </small>
                </span>
                <b>{compact(followers)}</b>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

export function SidePanel({ game, tab, onTab }: { game: Game; tab: Tab | null; onTab: (tab: Tab | null) => void }) {
  return (
    <>
      <nav class="rail" aria-label="Panels">
        {TABS.map((t) => (
          <button key={t.id} class={tab === t.id ? 'on' : ''} aria-pressed={tab === t.id} onClick={() => onTab(tab === t.id ? null : t.id)}>
            <t.icon />
            <span>{t.name}</span>
          </button>
        ))}
      </nav>
      {tab && (
        <aside class="side" aria-label={tab}>
          <header>
            <h2>{TABS.find((t) => t.id === tab)!.name}</h2>
            <button class="icon" onClick={() => onTab(null)} aria-label="Close">
              <CloseIcon />
            </button>
          </header>
          <div class="side-body">
            {tab === 'chronicle' && <Chronicle game={game} />}
            {tab === 'peoples' && <Peoples game={game} />}
            {tab === 'knowledge' && <Knowledge game={game} />}
            {tab === 'world' && <World game={game} />}
          </div>
        </aside>
      )}
    </>
  );
}
