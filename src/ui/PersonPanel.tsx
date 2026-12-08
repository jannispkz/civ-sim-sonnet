import { useState } from 'preact/hooks';
import { drawFigure } from '../render/sprites.ts';
import { A, ACTIVITIES, type ActivityCategory } from '../sim/activities.ts';
import { DISEASES } from '../sim/health.ts';
import { kinLabel, occupation } from '../sim/people.ts';
import { SKILL_NAMES } from '../sim/skills.ts';
import { TECHS } from '../sim/tech.ts';
import type { DeadRecord, Memory, Person, TimelineEntry } from '../sim/types.ts';
import { SERIES } from './charts.tsx';
import type { Game } from './game.ts';
import { CloseIcon, EyeIcon } from './icons.tsx';

export const clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m) % 60).padStart(2, '0')}`;

/** Groups of activities for the picture of a day. Rest is the quiet background. */
const GROUPS: { name: string; color: string; categories: ActivityCategory[] }[] = [
  { name: 'Work and craft', color: SERIES[0], categories: ['work', 'craft'] },
  { name: 'Food and water', color: SERIES[1], categories: ['food'] },
  { name: 'Company', color: SERIES[2], categories: ['social'] },
  { name: 'Learning and care', color: SERIES[3], categories: ['learn', 'care'] },
  { name: 'Journeys', color: SERIES[4], categories: ['travel', 'conflict'] },
  { name: 'Rest', color: '#575048', categories: ['rest'] },
];

const colorOf = (act: number) => GROUPS.find((g) => g.categories.includes(ACTIVITIES[act].category))?.color ?? '#575048';

export function moodWord(mood: number): string {
  if (mood > 0.65) return 'joyful';
  if (mood > 0.3) return 'content';
  if (mood > 0.05) return 'calm';
  if (mood > -0.2) return 'troubled';
  if (mood > -0.55) return 'unhappy';
  return 'in despair';
}

export function PersonLink({ game, id, note }: { game: Game; id: number; note?: string }) {
  const r = game.sim.record(id);
  if (!r) return null;
  const dead = 'died' in r;
  return (
    <button class={`link ${dead ? 'dead' : ''}`} onClick={() => game.follow(id)}>
      {r.name}
      <small>
        {note ? `${note}, ` : ''}
        {dead ? 'died' : Math.floor(game.sim.age(r))}
      </small>
    </button>
  );
}

function Portrait({ game, person }: { game: Game; person: Person }) {
  const paint = (canvas: HTMLCanvasElement | null) => {
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.width = 128;
    canvas.height = 160;
    ctx.scale(2, 2);
    ctx.fillStyle = '#4c5c3c';
    ctx.fillRect(0, 0, 64, 80);
    const young = game.sim.age(person) < 12;
    const h = young ? 100 : 122;
    const figure = game.renderer.figure(person, 32, young ? 118 : 127, { time: 0, alpha: 1, calm: true, selected: -1, selectedSettlement: -1, hover: null });
    drawFigure(ctx, { ...figure, h, facing: 1, pose: 'stand', detail: true, t: 0 });
  };
  return <canvas class="portrait" ref={paint} aria-hidden="true" />;
}

function Meter({ label, value, note }: { label: string; value: number; note?: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div class="meter" title={`${label}: ${Math.round(v * 100)}%`}>
      <span>{label}</span>
      <span class="bar-track">
        <span class={`bar-fill ${v < 0.28 ? 'low' : ''}`} style={{ width: `${v * 100}%` }} />
      </span>
      <span class="meter-note">{note ?? `${Math.round(v * 100)}%`}</span>
    </div>
  );
}

function conditions(game: Game, p: Person): string[] {
  const out: string[] = [];
  if (p.pregnantDay >= 0) out.push(`Expecting a child (month ${Math.max(1, Math.ceil((game.sim.day - p.pregnantDay) / 30))})`);
  if (p.disease >= 0) out.push(`Sick with ${DISEASES[p.disease].name}`);
  if (p.injury > 0.05) out.push(p.injuryCause ? p.injuryCause[0].toUpperCase() + p.injuryCause.slice(1) : 'Injured');
  if (p.nutrition < 0.3) out.push('Starving');
  else if (p.nutrition < 0.6) out.push('Underfed');
  if (p.warmth < 0.6) out.push('Cold');
  return out;
}

function nature(p: Person): string[] {
  const out: string[] = [];
  const word = (v: number, high: string, low: string) => {
    if (v > 0.66) out.push(high);
    else if (v < 0.34) out.push(low);
  };
  word(p.traits.openness, 'curious', 'set in their ways');
  word(p.traits.conscientiousness, 'diligent', 'easygoing');
  word(p.traits.extraversion, 'outgoing', 'quiet');
  word(p.traits.agreeableness, 'kind', 'sharp tongued');
  word(p.traits.neuroticism, 'anxious', 'steady');
  if (p.genes.intellect > 0.72) out.push('quick witted');
  if (p.genes.strength > 0.72) out.push('strong');
  if (p.genes.immunity > 0.75) out.push('rarely ill');
  if (p.genes.stamina > 0.75) out.push('tireless');
  return out;
}

const TOOLS = ['bare hands', 'a flint tool', 'a ground stone axe', 'a bronze tool', 'an iron tool', 'a steel tool'];

function DayPicture({ entries, yesterday, now }: { entries: TimelineEntry[]; yesterday: TimelineEntry[]; now: number }) {
  const [all, setAll] = useState(false);
  const spans = (list: TimelineEntry[], end: number) =>
    list.map((e, i) => ({ ...e, to: i + 1 < list.length ? list[i + 1].m : end })).filter((s) => s.to > s.m);
  const today = spans(entries, Math.max(now, 1));
  const before = spans(yesterday, 1440);
  const strip = (list: ReturnType<typeof spans>, label: string, marker?: number) => (
    <div class="day-row">
      <span>{label}</span>
      <div class="day-strip">
        {list.map((s) => (
          <i key={s.m} title={`${clock(s.m)} ${s.label}`} style={{ left: `${(s.m / 1440) * 100}%`, width: `${((s.to - s.m) / 1440) * 100}%`, background: colorOf(s.act) }} />
        ))}
        {marker !== undefined && <b style={{ left: `${(marker / 1440) * 100}%` }} />}
      </div>
    </div>
  );
  const recent = today.slice().reverse();
  const listed = all ? recent : recent.slice(0, 5);
  return (
    <section>
      <h3>Their day</h3>
      {before.length > 0 && strip(before, 'Yesterday')}
      {strip(today, 'Today', now)}
      <div class="day-axis">
        <span>midnight</span>
        <span>6:00</span>
        <span>noon</span>
        <span>18:00</span>
        <span />
      </div>
      <div class="legend">
        {GROUPS.map((g) => (
          <span key={g.name}>
            <i style={{ background: g.color }} />
            {g.name}
          </span>
        ))}
      </div>
      <ol class="timeline">
        {listed.map((s, i) => (
          <li key={s.m} class={i === 0 ? 'current' : ''}>
            <time>{clock(s.m)}</time>
            <i style={{ background: colorOf(s.act) }} />
            <span>{s.label}</span>
          </li>
        ))}
      </ol>
      {recent.length > 5 && (
        <button class="more" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show the whole day (${recent.length})`}
        </button>
      )}
    </section>
  );
}

function Story({ game, memories }: { game: Game; memories: Memory[] }) {
  const [all, setAll] = useState(false);
  const newest = memories.slice().reverse();
  const listed = all ? newest : newest.slice(0, 6);
  return (
    <section>
      <h3>Life so far</h3>
      {newest.length === 0 && <p class="muted">Nothing worth telling yet.</p>}
      <ol class="story">
        {listed.map((m) => (
          <li key={`${m.day}:${m.text}`}>
            <time>{m.day < 0 ? 'Before' : `Year ${game.sim.yearOf(m.day)}`}</time>
            <span>{m.text}</span>
          </li>
        ))}
      </ol>
      {newest.length > 6 && (
        <button class="more" onClick={() => setAll(!all)}>
          {all ? 'Show less' : `Show all ${newest.length}`}
        </button>
      )}
    </section>
  );
}

function Family({ game, ids, mother, father, spouse, children }: { game: Game; ids: number; mother: number; father: number; spouse: number; children: number[] }) {
  const sim = game.sim;
  const siblings = new Set<number>();
  for (const parent of [mother, father]) for (const c of sim.record(parent)?.children ?? []) if (c !== ids) siblings.add(c);
  const row = (label: string, list: number[]) => {
    const known = list.filter((id) => sim.record(id));
    return known.length ? (
      <div class="kin">
        <span>{label}</span>
        <div>
          {known.map((id) => (
            <PersonLink key={id} game={game} id={id} />
          ))}
        </div>
      </div>
    ) : null;
  };
  const any = [spouse, mother, father, ...children, ...siblings].some((id) => sim.record(id));
  return (
    <section>
      <h3>Family</h3>
      {!any && <p class="muted">No kin that anyone remembers.</p>}
      {row('Partner', [spouse])}
      {row('Parents', [mother, father])}
      {row('Children', children)}
      {row('Siblings', [...siblings])}
    </section>
  );
}

function Friends({ game, p }: { game: Game; p: Person }) {
  const known = [...p.relations.entries()]
    .filter(([id]) => game.sim.people.has(id) && id !== p.spouseId && id !== p.motherId && id !== p.fatherId && !p.children.includes(id))
    .sort((a, b) => b[1].aff - a[1].aff);
  const friends = known.filter(([, r]) => r.aff > 0.15).slice(0, 4);
  const rivals = known.filter(([, r]) => r.aff < -0.2).slice(-3);
  if (!friends.length && !rivals.length) return null;
  return (
    <section>
      <h3>Friends and rivals</h3>
      <div class="people-list">
        {[...friends, ...rivals].map(([id]) => (
          <PersonLink key={id} game={game} id={id} note={kinLabel(game.sim, p, id)} />
        ))}
      </div>
    </section>
  );
}

function Living({ game, p }: { game: Game; p: Person }) {
  const sim = game.sim;
  const s = sim.settlements.get(p.settlementId);
  const age = sim.age(p);
  const culture = s ? sim.cultures[s.cultureId] : undefined;
  const faith = sim.religions.find((r) => r.id === p.religionId);
  const t = p.task;
  const doing = t.act === A.Idle ? 'Between things' : t.label;
  const stage = t.act === A.Sleep || t.act === A.Idle || t.act === A.Carried ? '' : t.phase === 'go' ? 'on the way there' : t.phase === 'back' ? 'heading home with it' : '';
  const ailments = conditions(game, p);
  const skills = Array.from(p.skills)
    .map((v, i) => ({ v, name: SKILL_NAMES[i] }))
    .sort((a, b) => b.v - a.v)
    .slice(0, 5)
    .filter((k) => k.v > 0.08);
  const knows = TECHS.filter((x) => p.known[x.id]);

  return (
    <>
      <header>
        <Portrait game={game} person={p} />
        <div>
          <h2>{p.name}</h2>
          <p>
            {Math.floor(age) === 0 ? 'Not yet one' : `${Math.floor(age)} years old`}, {occupation(sim, p)}
          </p>
          <p class="muted">
            {s && (
              <button class="inline" onClick={() => game.showSettlement(s.id)}>
                {s.name}
              </button>
            )}
            {culture ? `, of the ${culture.name} people` : ''}
          </p>
        </div>
        <button class="icon" onClick={() => game.deselect()} aria-label="Close">
          <CloseIcon />
        </button>
      </header>

      <section class="now">
        <p class="doing">
          {doing}
          {stage && <small> ({stage})</small>}
        </p>
        {p.thought && <p class="thought">“{p.thought}”</p>}
        <div class="row">
          <button class={`toggle ${game.following ? 'on' : ''}`} onClick={() => (game.following ? game.stopFollowing() : game.follow(p.id))}>
            <EyeIcon />
            {game.following ? 'Following' : 'Follow'}
          </button>
          <label class="check">
            <input
              type="checkbox"
              checked={game.skipSleep}
              onChange={(e) => {
                game.skipSleep = (e.target as HTMLInputElement).checked;
                game.publish();
              }}
            />
            Hurry through their nights
          </label>
        </div>
      </section>

      <section>
        <h3>
          Body and mind <small>feeling {moodWord(p.mood)}</small>
        </h3>
        <Meter label="Fed" value={p.satiety} />
        <Meter label="Water" value={p.hydration} />
        <Meter label="Rested" value={p.energy} />
        <Meter label="Warmth" value={p.warmth} />
        <Meter label="Company" value={p.company} />
        <Meter label="Health" value={p.health} />
        {ailments.length > 0 && (
          <ul class="chips warn">
            {ailments.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        )}
        <p class="muted">
          Works with {TOOLS[p.tool]}.{faith ? ` Follows ${faith.name}.` : ''}
        </p>
      </section>

      <DayPicture entries={p.timeline} yesterday={p.prevTimeline} now={sim.minute} />
      <Family game={game} ids={p.id} mother={p.motherId} father={p.fatherId} spouse={p.spouseId} children={p.children} />
      <Friends game={game} p={p} />

      <section>
        <h3>Character</h3>
        {nature(p).length > 0 && (
          <ul class="chips">
            {nature(p).map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        {skills.length === 0 && <p class="muted">Still too young to be good at anything.</p>}
        {skills.map((k) => (
          <Meter key={k.name} label={k.name} value={k.v} note={k.v > 0.75 ? 'master' : k.v > 0.5 ? 'skilled' : k.v > 0.25 ? 'able' : 'novice'} />
        ))}
      </section>

      <section>
        <h3>
          Knows <small>{knows.length} techniques</small>
        </h3>
        <ul class="chips">
          {knows.map((x) => (
            <li key={x.id} title={x.benefit}>
              {x.name}
            </li>
          ))}
        </ul>
      </section>

      <Story game={game} memories={p.memories} />
    </>
  );
}

function Departed({ game, r }: { game: Game; r: DeadRecord }) {
  const sim = game.sim;
  const age = Math.floor((r.died - r.born) / 365);
  const heirs = [...r.children, r.spouseId].filter((id) => sim.people.has(id)).slice(0, 5);
  return (
    <>
      <header>
        <div>
          <h2>{r.name}</h2>
          <p>
            Died in year {sim.yearOf(r.died)}, aged {age}, of {r.cause}.
          </p>
          <p class="muted">
            {r.job}
            {r.settlementName ? ` of ${r.settlementName}` : ''}
          </p>
        </div>
        <button class="icon" onClick={() => game.deselect()} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      {heirs.length > 0 && (
        <section class="now">
          <p>Life goes on. Follow someone they loved:</p>
          <div class="people-list">
            {heirs.map((id) => (
              <PersonLink key={id} game={game} id={id} note={id === r.spouseId ? 'partner' : 'child'} />
            ))}
          </div>
        </section>
      )}
      <Family game={game} ids={r.id} mother={r.motherId} father={r.fatherId} spouse={r.spouseId} children={r.children} />
      <Story game={game} memories={r.story} />
    </>
  );
}

export function PersonPanel({ game }: { game: Game }) {
  const sim = game.sim;
  const p = sim.people.get(game.selected);
  const departed = p ? undefined : sim.dead.get(game.selected);
  if (!p && !departed) return null;
  return (
    <aside class="inspector" aria-label="Person">
      {p ? <Living key={p.id} game={game} p={p} /> : <Departed key={departed!.id} game={game} r={departed!} />}
    </aside>
  );
}
