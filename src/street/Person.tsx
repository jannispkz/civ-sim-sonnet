import { useMemo, useState } from 'preact/hooks';
import { formatYear } from '../shared/time.ts';
import type { ActResult, FateKind } from '../shared/world.ts';
import { paintFigure } from './art.ts';
import { clock, illYear, needs } from './day.ts';
import { DAY, declineOf, firstName, household, howDied, listed, today } from './family.ts';
import { ageAt, deadAt, type Life, livesAt, roadOf, serving, whereAt } from './lives.ts';
import type { Service } from './muster.ts';
import { buried } from './occasions.ts';
import { Fate, fateLine } from './Fate.tsx';
import type { Stage } from './stage.ts';
import { flightWords, heirsOf } from './tidings.ts';
import { careerChange, occupation, whereabout } from './work.ts';
import './street.css';

export function Person(
  { stage, p, at, lapse, choose, close, now, lay, march }: {
    stage: Stage;
    p: Life;
    /** How they are seen in a battle, if they are in one on show. */
    at?: { down: boolean; line: string } | null;
    lapse: boolean;
    choose: (p: Life) => void;
    close: () => void;
    /** The year history has reached, when a fate would be laid. */
    now: number;
    lay: (p: Life, fate: FateKind) => Promise<ActResult>;
    /** Shows their road to a war, or home from it. */
    march?: (service: Service, home: boolean) => void;
  },
) {
  const [tab, setTab] = useState('Now');
  const place = stage.place, year = stage.date, dead = deadAt(p, year), age = ageAt(p, year);
  const away = !dead && whereAt(p, year) !== place.cell, army = serving(p, year);
  const family = useMemo(() =>
    stage.families.kin(p, stage.register.culture(p, place.culture), year).map((k) => ({
      ...k,
      person: stage.register.get(k.person.id) ?? k.person,
    })), [p, stage, Math.floor(year), stage.families.signature]);
  const w = stage.people.get(p.id), work = w?.work ?? occupation(p, place);
  const current = w?.plan[w.index];
  // Those they live with: whether they are by their side just now, and if not what they are about.
  const mates = dead ? [] : household(stage.families, p, family, year).map(({ person, relation }) => {
    const other = stage.people.get(person.id);
    const doing = other?.plan[other.index];
    const together = !!doing && !!current && !!w && !!other && doing.kind !== 'travel' && current.kind !== 'travel' &&
      (doing.at === other.home ? current.at === w.home : !other.indoors && !w.indoors && Math.hypot(other.u - w.u, other.v - w.v) < 1.5);
    return { person, relation, together, doing: serving(person, year) ? 'Away with the army' : doing?.title ?? 'Out of these streets' };
  });
  const heirs = heirsOf(family, year);
  // Weddings and births of the family in the next two months. A death to come is never told.
  const ahead = useMemo(() => {
    const culture = stage.register.culture(p, place.culture);
    const soon = (moment: number) => moment > year && moment - year <= 60 * DAY;
    const found: { when: number; minute: number; text: string }[] = [];
    if (dead) return found;
    // The next day the town keeps, however far off it is.
    const next = stage.feasts().next;
    if (next && livesAt(p, year) === place.cell) {
      const name = next.feast.name;
      found.push({ when: year + (next.offset - stage.feasts().day - 0.45) * DAY, minute: 640, text: name[0].toUpperCase() + name.slice(1) });
    }
    if (p.notable) return found;
    const wed = (q: Life, text: (partner: string) => string) => {
      const partner = soon(q.marriage) && !deadAt(q, q.marriage) && stage.families.partnerOf(q, culture);
      if (partner && livesAt(q, q.marriage) === place.cell) found.push({ when: q.marriage, minute: 640, text: text(firstName(partner)) });
    };
    wed(p, (partner) => 'They are to marry ' + partner);
    for (const { person, relation } of stage.families.kin(p, culture, year + 2)) {
      if (deadAt(person, year) || livesAt(person, year) !== place.cell) continue;
      if (relation === 'Son' || relation === 'Daughter' || relation === 'Sister' || relation === 'Brother') {
        if (soon(person.born)) found.push({ when: person.born, minute: 700, text: relation === 'Son' || relation === 'Daughter' ? 'A child is on the way' : 'A new brother or sister is on the way' });
        else wed(person, (partner) => firstName(person) + ' is to marry ' + partner);
      }
    }
    return found.sort((a, b) => a.when - b.when);
  }, [p, stage, Math.floor(year / DAY), stage.families.signature]);
  const ailing = dead ? null : declineOf(p, year);
  const mourners = dead && today(p.death!, year)
    ? family.filter((k) => stage.people.get(k.person.id)?.plan.some((h) => h.rite?.key === p.key)).map((k) => firstName(k.person))
    : [];
  const fled = p.moves?.findLast((m) => m.year <= year && m.cell === livesAt(p, year));
  const back = !fled && !!p.served && year >= p.served.until && livesAt(p, year) !== place.cell;
  /** A way to watch them on the road, where there was one to speak of. */
  const road = (s: Service | null | undefined, home: boolean) => march && s && roadOf(p, s, home) ? () => march(s, home) : undefined;
  // Home again after the war they were called to, if they lived to be.
  const returned = p.served && year >= p.served.until && !deadAt(p, p.served.until) ? road(p.served, true) : undefined;
  const marching = road(army, false);
  const portrait = (el: HTMLCanvasElement | null) => {
    if (!el) return;
    const c = el.getContext('2d');
    if (!c) return;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, 36, 36);
    c.fillStyle = '#ced0a9';
    c.fillRect(0, 0, 36, 36);
    c.setTransform(2, 0, 0, 2, 16, 34);
    paintFigure(c, p.key % 36, work.tool, 'work', 0, false, p.female, stage.ground.modern, stage.ground.style);
  };
  const events: { date: number; text: string; watch?: () => void }[] = [{ date: p.born, text: 'Born into the ' + p.name.split(' ').slice(1).join(' ') + ' household.' }];
  if (age >= 12 && !p.notable) events.push({ date: p.born + 12, text: 'Began helping with the household’s work.' });
  const change = careerChange(p);
  if (change <= Math.min(year, p.death ?? year) && !p.notable) {
    const before = occupation(p, { ...place, year: change - .01 }), after = occupation(p, { ...place, year: change + .01 });
    if (before.title !== after.title) {
      events.push({ date: change, text: 'Changed work from ' + before.title.toLowerCase() + ' to ' + after.title.toLowerCase() + '.' });
    }
  }
  const deed = p.notable?.deed;
  if (deed) events.push({ date: Math.max(p.born, Math.min(year, p.death ?? year)), text: deed[0].toUpperCase() + deed.slice(1) + '.' });
  if (family.some((k) => k.relation === 'Partner')) {
    events.push({ date: p.marriage, text: 'Married ' + family.find((k) => k.relation === 'Partner')!.person.name + '.' });
    if (livesAt(p, p.marriage - .001) !== p.adultCell) events.push({ date: p.marriage, text: 'Moved to another district to share a home.' });
  }
  for (const m of p.moves ?? []) {
    if (m.year > year) continue;
    const words = flightWords(m.why, '', '', m.name);
    events.push({ date: m.year, text: words[0].toUpperCase() + words.slice(1) + '.' });
  }
  for (const b of p.bouts ?? []) {
    if (b.from > year || (p.struck === 'plague' && b.until === p.death)) continue;
    events.push({ date: b.from, text: 'Fell ill with ' + b.name + (b.until <= year && !deadAt(p, b.until) ? ', and came through it.' : '.') });
  }
  for (const s of p.led ?? []) {
    if (s.from > year) continue;
    events.push({ date: s.from, text: s.attacking ? 'Led an army to war.' : s.repelled ? 'Held the capital when the enemy came.' : 'Saw the capital fall to the enemy.', watch: road(s, false) });
  }
  if (p.served && p.served.from <= year) {
    events.push({ date: p.served.from, text: p.served.attacking ? 'Called up, and marched off to war.' : 'Called up to fight.', watch: road(p.served, false) });
    if (p.served.until <= year && !deadAt(p, p.served.until)) events.push({ date: p.served.until, text: 'Came home from the war.', watch: returned });
  }
  for (const k of family) {
    if (k.relation === 'Son' || k.relation === 'Daughter') events.push({ date: k.person.born, text: 'Welcomed ' + k.person.name + ' to the family.' });
    if (k.person.death !== null && k.person.death >= p.born && k.person.death <= Math.min(year, p.death ?? year)) {
      events.push({ date: k.person.death, text: 'Remembered ' + k.person.name + ', ' + k.relation.toLowerCase() + '.' });
    }
  }
  for (let y = Math.floor(p.born) + 1; y <= Math.min(year, p.death ?? year, p.born + 110); y++) {
    if (illYear(p, y)) events.push({ date: y, text: 'Had a spell of illness.' });
  }
  // What the user did is part of the story, at the moment they did it.
  for (const m of p.fates ?? []) if (m.year <= year) events.push({ date: m.year, text: fateLine(m) });
  if (dead) events.push({ date: p.death!, text: 'Died ' + howDied(p) + ', aged ' + age + '.' });
  events.sort((a, b) => a.date - b.date);
  return (
    <aside class='hs-dossier' aria-label='Person details' data-death={p.death ?? ''} data-children={family.filter((k) => k.relation === 'Son' || k.relation === 'Daughter').length}>
      <div class='hs-dossier-head'>
        <span class='hs-following'>
          <i />
          {dead ? 'Family register' : 'Following'}
        </span>
        <button class='hs-close' onClick={close} aria-label='Close person details'>×</button>
      </div>
      <div class='hs-person-id'>
        <canvas width='36' height='36' ref={portrait} aria-hidden='true' />
        <div>
          <h2>{p.name}</h2>
          <p>
            {dead ? stage.register.lastWork(p) || 'Household member' : work.title} <span>·</span> {dead ? 'Died at ' : 'Age '}
            {age}
          </p>
        </div>
      </div>
      <Fate key={p.id} p={p} year={now} lay={lay} />
      <div class='hs-tabs' role='tablist'>
        {['Now', 'Day', 'Family', 'Life'].map((t) => <button key={t} role='tab' aria-selected={tab === t} onClick={() => setTab(t)}>{t}</button>)}
      </div>
      <div class='hs-pane' role='tabpanel'>
        {tab === 'Now' && (at
          ? (
            <>
              <span class='hs-caption'>In the ranks</span>
              <h3>{p.name.split(' ')[0]} {at.down ? (dead ? 'fell here' : 'falls here') : dead ? 'fought here' : 'is in the fighting'}</h3>
              <p>{at.line}.</p>
              {!at.down && !dead && p.served && year >= p.served.until && <p>They came home from this war.</p>}
              {marching && <button class='hs-main-action' onClick={marching}>See the march that brought them</button>}
              {!at.down && returned && <button class='hs-main-action' onClick={returned}>Walk home with them</button>}
              {at.down && dead && heirs.length > 0 && <button class='hs-main-action' onClick={() => choose(heirs[0])}>Carry on with {heirs[0].name}</button>}
            </>
          )
          : dead
          ? (
            <>
              <span class='hs-caption'>In memory</span>
              <h3>{formatYear(p.born)} to {formatYear(p.death!)}</h3>
              <p>This household remembers {p.name.split(' ')[0]}, who died {howDied(p)}.</p>
              {today(p.death!, year) && buried(p) && (
                <>
                  <p>
                    {firstName(p)} is carried to the burial ground today{mourners.length ? ', with ' + listed(mourners) + ' walking behind' : ''}.
                  </p>
                  <button class='hs-main-action' onClick={() => stage.jumpTo(p.death!, 650)}>Watch the burial</button>
                </>
              )}
              {heirs.length
                ? (
                  <>
                    <button class='hs-main-action' onClick={() => choose(heirs[0])}>Carry on with {heirs[0].name}</button>
                    {heirs.length > 1 && <h4>Or with another child</h4>}
                    {heirs.slice(1).map((c) => (
                      <button class='hs-relative' key={c.id} onClick={() => choose(c)}>
                        <span>
                          <b>{c.name}</b>
                          <small>{c.female ? 'Daughter' : 'Son'} · Age {ageAt(c, year)}</small>
                        </span>
                        <i>›</i>
                      </button>
                    ))}
                  </>
                )
                : <p>No child of theirs is living to carry on with.</p>}
            </>
          )
          : away
          ? (
            <>
              <span class='hs-caption'>{army ? 'Gone to war' : back ? 'Home from the war' : 'Gone from here'}</span>
              <h3>{p.name.split(' ')[0]} {army ? 'is with the army' : back ? 'has gone home' : 'lives elsewhere now'}</h3>
              <p>{army ? 'They are away from home until the army lets them go.' : back ? 'The army has let them go, and they have gone back to their own people.' : fled ? 'They ' + flightWords(fled.why, '', undefined, fled.name) + ', and live in another district now.' : 'Their life goes on in another district.'}</p>
              {army && marching && <button class='hs-main-action' onClick={marching}>March with them</button>}
              {!army && back && returned && <button class='hs-main-action' onClick={returned}>Walk home with them</button>}
              <button class={(army ? marching : back && returned) ? 'hs-quiet-action' : 'hs-main-action'} onClick={() => choose(p)}>Go there</button>
            </>
          )
          : lapse
          ? (
            <>
              <div class='hs-caption'>{formatYear(year)}</div>
              <h3>{age < 13 ? 'Growing up' : work.title}, aged {age}</h3>
              <p>The years are going by. Slow time down to follow {p.name.split(' ')[0]} through a day.</p>
              {heirs.length > 0 && <button class='hs-main-action' onClick={() => choose(heirs[0])}>Follow {heirs[0].name}</button>}
            </>
          )
          : current && w
          ? (
            <>
              <div class='hs-caption'>
                {clock(stage.minute)} <span>·</span> {current.kind === 'travel' ? 'Journey' : current.kind === 'work' ? whereabout(work) : 'Daily life'}
              </div>
              <h3>{current.title}</h3>
              <p>{current.why}</p>
              <blockquote>“{current.thought}”</blockquote>
              {ailing && <p class='hs-with'>{ailing.ailment.signs}</p>}
              {mates.some((m) => m.together) && <p class='hs-with'>With {listed(mates.filter((m) => m.together).map((m) => firstName(m.person)))}.</p>}
              {mates.length > 0 && (
                <>
                  <h4>Household</h4>
                  {mates.map(({ person, relation, together, doing }) => (
                    <button class='hs-relative' key={person.id} onClick={() => choose(person)}>
                      <span>
                        <b>{person.name}</b>
                        <small>{relation} · Age {ageAt(person, year)} · {together ? 'With them' : doing}</small>
                      </span>
                      <i>›</i>
                    </button>
                  ))}
                </>
              )}
              {ahead.length > 0 && (
                <>
                  <h4>Coming days</h4>
                  {ahead.map(({ when, minute, text }) => (
                    <p key={text}>
                      {text}, {when - year < 1.5 * DAY ? 'tomorrow' : 'in ' + Math.round((when - year) / DAY) + ' days'}.{' '}
                      <button class='hs-watch' onClick={() => stage.jumpTo(when, minute)}>Go to that day</button>
                    </p>
                  ))}
                </>
              )}
              <h4>Needs</h4>
              {Object.entries(needs(w, stage.minute)).map(([label, v]) => (
                <div class='hs-need' key={label}>
                  <span>{label}</span>
                  <meter min={0} max={100} value={v} aria-label={label} />
                  <small>{v}%</small>
                </div>
              ))}
              <h4>Up next</h4>
              <p>{w.plan[w.index + 1] ? clock(w.plan[w.index + 1].start) + ' · ' + w.plan[w.index + 1].title : 'Sleeping until morning'}</p>
            </>
          )
          : <p>History no longer places this person in this neighbourhood.</p>)}
        {tab === 'Day' && (w && !dead && !lapse
          ? (
            <ol class='hs-agenda'>
              {w.plan.map((h, i) => (
                <li class={i === w.index ? 'active' : ''} key={h.start}>
                  <time>{clock(h.start)}</time>
                  <span>{h.title}</span>
                </li>
              ))}
            </ol>
          )
          : <p>{lapse ? 'Slow time down to see a single day.' : 'The record of this life is in the Life tab.'}</p>)}
        {tab === 'Family' && (
          <>
            {family.length === 0 && <p>No family connections are recorded for this person.</p>}
            {family.map(({ person, relation }) => (
              <button
                class='hs-relative'
                key={person.id}
                onClick={() => choose(person)}
              >
                <span>
                  <b>{person.name}</b>
                  <small>{relation} · {deadAt(person, year) ? 'Died aged ' : 'Age '}{ageAt(person, year)}</small>
                </span>
                <i>›</i>
              </button>
            ))}
          </>
        )}
        {tab === 'Life' && (
          <ol class='hs-life'>
            {events.map((e, i) => (
              <li key={i}>
                <time>{formatYear(e.date)}</time>
                <span>
                  {e.text}
                  {e.watch && <button class='hs-watch' onClick={e.watch}>{e.text.startsWith('Came home') ? 'Watch the way home' : 'Watch the march'}</button>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}
