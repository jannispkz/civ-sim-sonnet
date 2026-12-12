/** What frames the map: the date and pace, the layer tabs with their legend, and the tool buttons. */
import { LAYERS, LAYER_HINTS, LAYER_TITLES, RAMPS, css, densityToUnit, incomeToUnit, type Layer } from '../atlas/layers.ts';
import { UNALIGNED, blocs } from '../atlas/camps.ts';
import { mapColours, type ColourKind } from '../atlas/colours.ts';
import { TODAY, ageOf, formatYear } from '../shared/time.ts';
import { Flag } from '../shared/earth.ts';
import { battlesNow } from '../shared/war.ts';
import type { Sound } from '../sound/sound.ts';
import type { CityInfo, Pace, RouteKind, WorldSnapshot } from '../shared/world.ts';
import { BranchOffer } from './Branching.tsx';
import { TradeKeys } from './Commerce.tsx';
import { count } from './format.ts';
import { useStore } from './hooks.ts';
import { FastIcon, FindIcon, FlatOutIcon, MenuIcon, PauseIcon, PlayIcon } from './icons.tsx';
import type { CardKind, Session } from './session.ts';
import { SitToggle } from './SitBar.tsx';
import { SoundControl } from './SoundControl.tsx';
import { placeOf } from './story.ts';
import { clock } from './wiring.ts';

const PACES: { pace: Pace; title: string; doing: string; icon: () => preact.JSX.Element }[] = [
  { pace: 'paused', title: 'Pause', doing: 'Paused', icon: PauseIcon },
  { pace: 'watch', title: 'Watch', doing: 'Watching', icon: PlayIcon },
  { pace: 'fast', title: 'Fast', doing: 'Fast', icon: FastIcon },
  { pace: 'max', title: 'Flat out', doing: 'Flat out', icon: FlatOutIcon },
];

export function Masthead({ session }: { session: Session }) {
  useStore(session.clock);
  useStore(session.world);
  useStore(session.near);
  const near = session.near;
  const year = near.close ? near.date : session.year;
  const [number, ...era] = formatYear(year).split(' ');
  const stats = session.shown.stats;
  const past = session.replay !== null;
  const active = past ? 'paused' : session.status.pace;
  const wild = session.shown.wild;
  const future = year > TODAY + 0.5 ? session.shown.future : undefined;
  // A wild world's sea and sky are worth saying whenever there is something to say, whatever the date.
  const beyond = wild ? session.shown.future : future;
  const said = beyond && (!wild || beyond.seaRise >= 0.3 || stats.warming >= 0.8 || beyond.moon > 0 || beyond.mars > 0);
  return (
    <div class={`masthead panel${past ? ' past' : ''}${future ? ' ahead' : ''}`} data-tour="date">
      <div class="date">
        <span class="date-number">{number}</span>
        {era.length > 0 && <span class="date-era">{era.join(' ')}</span>}
      </div>
      <div class="age">
        {wild ? wild.age : ageOf(year, future?.age)}
        <span class="dot" />
        {count(stats.population)} people
        {stats.states > 0 ? ` in ${stats.states} ${stats.states === 1 ? 'state' : 'states'}` : ''}
      </div>
      <div class={`mode-name${wild && !wild.freed ? ' wild' : ''}`}>{wild?.freed ? 'Like real history, until you stepped in' : wild ? 'Anything can happen' : 'Like real history'}</div>
      {said && (
        <div class="beyond">
          <span>Sea +{beyond.seaRise.toFixed(1)} m</span>
          <span>
            {stats.warming >= 0 ? '+' : ''}
            {stats.warming.toFixed(1)} °C
          </span>
          {beyond.moon > 0 && (
            <button class="link" onClick={() => session.travel('moon')} title="Go to the Moon">
              Moon {count(beyond.moon)}
            </button>
          )}
          {beyond.mars > 0 && (
            <button class="link" onClick={() => session.travel('mars')} title="Go to Mars">
              Mars {count(beyond.mars)}
            </button>
          )}
        </div>
      )}
      {past ? (
        <div class="pace">
          <button class="primary small" onClick={() => session.leaveReplay(true)}>
            Return to the present
          </button>
          <span class="pace-name">Looking back</span>
        </div>
      ) : near.close ? (
        <NearClock session={session} />
      ) : (
        <div class="pace" role="group" aria-label="Pace">
          <div class="segmented">
            {PACES.map(({ pace, title, icon: Icon }) => (
              <button key={pace} class={active === pace ? 'on' : ''} title={title} aria-label={title} aria-pressed={active === pace} onClick={() => session.setPace(pace)}>
                <Icon />
              </button>
            ))}
          </div>
          <span class="pace-name">{session.race ? 'Racing' : session.status.finished && active === 'paused' && year < TODAY + 0.5 ? 'Today' : PACES.find((p) => p.pace === active)?.doing}</span>
        </div>
      )}
      {!past && <Leap session={session} />}
      {past && <BranchOffer session={session} />}
    </div>
  );
}

/** Under the pace: a way past the quiet years, or what is being run to just now; and the way to sit back. */
function Leap({ session }: { session: Session }) {
  useStore(session.sitback);
  const race = session.race;
  if (session.near.close || session.sitback.on) {
    return (
      <div class="leap">
        <SitToggle session={session} />
      </div>
    );
  }
  if (!race) {
    return (
      <div class="leap">
        <button class="small quiet" onClick={() => session.skip()} title="Run ahead until something worth seeing happens, and stop there (N)">
          Skip to the next big moment
        </button>
        <SitToggle session={session} />
      </div>
    );
  }
  return (
    <div class="leap">
      <span>{race.moments ? 'Looking for the next big moment' : `Running to ${formatYear(race.to)}`}</span>
      <button class="small quiet" onClick={() => session.stopRace()}>
        Stop
      </button>
    </div>
  );
}

/** Among the people the date runs by their clock, or by the years the controls make go by. */
function NearClock({ session }: { session: Session }) {
  const near = session.near;
  const speed = near.speed;
  const focus = near.focus;
  const weather = focus?.stage.weather;
  const weekday = weather && focus.stage.place.techniques.includes('writing') ? `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][weather.weekday]} ` : '';
  const day = weather ? `${weekday}${weather.month} ${weather.date}` : '';
  const gone = Math.floor(near.date - near.arrived);
  return (
    <div class="pace near-clock">
      {speed.years >= 1 ? (
        <span class="pace-name">{gone >= 1 ? `${gone.toLocaleString('en-US')} ${gone === 1 ? 'year' : 'years'} have gone by` : 'Time is racing'}</span>
      ) : (
        <>
          {!speed.years && <b>{clock(near.minute)}</b>}
          <span class="pace-name">{speed.years ? `${day}, ${speed.years < 0.01 ? 'days' : 'months'} going by` : day}</span>
        </>
      )}
    </div>
  );
}

export function Toolbar({ session, sound }: { session: Session; sound: Sound }) {
  useStore(session.ui);
  const followed = session.register.followed().length;
  return (
    <div class="toolbar panel" data-tour="tools">
      <button class={`square${session.finding ? ' on' : ''}`} onClick={() => session.toggleFind()} title="Find a place or a year (/)" aria-label="Find a place or a year">
        <FindIcon />
      </button>
      <button class={session.chronicleOpen ? 'on' : ''} onClick={() => session.toggleChronicle()} title="Chronicle (C)">
        Chronicle
      </button>
      <button class={session.sheet === 'wars' ? 'on' : ''} onClick={() => session.openSheet('wars')} title="Wars (W)">
        Wars
      </button>
      <button class={session.sheet === 'stats' ? 'on' : ''} onClick={() => session.openSheet('stats')} title="World statistics (S)">
        Statistics
      </button>
      <button class={session.sheet === 'people' ? 'on' : ''} onClick={() => session.openSheet('people')} title="People you follow (P)">
        People{followed > 0 && <span class="badge">{followed}</span>}
      </button>
      <button class={session.powersOpen ? 'on' : ''} onClick={() => session.togglePowers()} title="Powers (G)">
        Powers
      </button>
      <SoundControl sound={sound} />
      <button class={`square${session.sheet === 'help' ? ' on' : ''}`} onClick={() => session.openSheet('help')} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts">
        ?
      </button>
      <button class={`square${session.sheet === 'menu' ? ' on' : ''}`} onClick={() => session.openSheet('menu')} title="Save and leave" aria-label="Menu">
        <MenuIcon />
      </button>
    </div>
  );
}

export function LayerBar({ session }: { session: Session }) {
  useStore(session.ui);
  return (
    <div class="layers panel" role="tablist" aria-label="Map layer" data-tour="layers">
      {LAYERS.map((layer, i) => (
        <button key={layer} role="tab" aria-selected={session.layer === layer} class={session.layer === layer ? 'on' : ''} title={`${LAYER_HINTS[layer]} (${i + 1})`} onClick={() => session.setLayer(layer)}>
          {LAYER_TITLES[layer]}
        </button>
      ))}
    </div>
  );
}

const gradient = (stops: readonly [number, number, number][]): string => `linear-gradient(90deg, ${stops.map((s) => css(s)).join(', ')})`;

function Scale({ stops, marks }: { stops: readonly [number, number, number][]; marks: [number, string][] }) {
  return (
    <div class="scale">
      <div class="scale-bar" style={{ background: gradient(stops) }} />
      <div class="scale-marks">
        {marks.map(([at, label]) => (
          <span key={label} style={{ left: `${at * 100}%` }}>
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** People by state, faith and culture, counted once for each snapshot the legend is asked about. */
const tallies = new WeakMap<WorldSnapshot, Partial<Record<CardKind, [number, number][]>>>();

export function tally(session: Session, kind: CardKind): [number, number][] {
  const snapshot = session.shown;
  let known = tallies.get(snapshot);
  if (!known) tallies.set(snapshot, (known = {}));
  let ranked = known[kind];
  if (!ranked) {
    const cells = snapshot.cells;
    const ids = kind === 'state' ? cells.polity : kind === 'faith' ? cells.faith : cells.culture;
    const sums = new Map<number, number>();
    for (const c of session.keyframes.land) {
      const id = ids[c];
      if (id !== 0) sums.set(id, (sums.get(id) ?? 0) + cells.population[c]);
    }
    ranked = known[kind] = [...sums].sort((a, b) => b[1] - a[1]);
  }
  return ranked;
}

const LINE_NAMES: Record<RouteKind, string> = { track: 'Track', road: 'Road', rail: 'Railway', sea: 'Sea lane', air: 'Flight', maglev: 'Maglev', space: 'To orbit' };

function kindsOfRoute(snapshot: WorldSnapshot): RouteKind[] {
  const seen = new Set<RouteKind>();
  for (const route of snapshot.routes) seen.add(route.kind);
  return (['track', 'road', 'rail', 'sea', 'air', 'maglev', 'space'] as const).filter((k) => seen.has(k));
}

/** The signs of the future that are on the map just now. */
/** Whether any byte of a layer is above a level, remembered for each snapshot. */
const scanned = new WeakMap<Uint8Array, Map<number, boolean>>();
function anyAbove(layer: Uint8Array | undefined, level: number): boolean {
  if (!layer) return false;
  let known = scanned.get(layer);
  if (!known) scanned.set(layer, (known = new Map()));
  let found = known.get(level);
  if (found === undefined) {
    found = false;
    for (let i = 0; i < layer.length; i++) {
      if (layer[i] > level) {
        found = true;
        break;
      }
    }
    known.set(level, found);
  }
  return found;
}

function futureMarks(snapshot: WorldSnapshot): [string, string][] {
  const out: [string, string][] = [];
  if (snapshot.wild || snapshot.future) {
    if (snapshot.cities.some((c) => c.scorched && !c.struck)) out.push(['bombed', 'Bombed']);
    if (snapshot.cities.some((c) => c.scorched && c.struck)) out.push(['bombed', 'Burnt']);
  }
  if ((snapshot.future && snapshot.future.seaRise > 0.2) || anyAbove(snapshot.cells.flood, 8)) out.push(['flood', 'Lost to the sea']);
  if (anyAbove(snapshot.cells.ash, 8)) out.push(['ash', 'Poisoned ground']);
  if (!snapshot.future) return out;
  if (snapshot.cities.some((c) => c.spaceport)) out.push(['spaceport', 'Spaceport']);
  if (snapshot.cities.some((c) => c.seawall)) out.push(['seawall', 'Sea wall']);
  if (snapshot.cities.some((c) => c.afloat)) out.push(['afloat', 'Floating city']);
  if (snapshot.cities.some((c) => c.arcology)) out.push(['arcology', 'Arcology']);
  return out;
}

/** Ranked legends are counted afresh at most this often, however fast snapshots arrive. */
const RANK_EVERY_MS = 1500;
const ranks = new WeakMap<Session, { at: number; layer: Layer; rows: { id: number; name: string; hue: number }[] }>();

function ranking(session: Session, kind: CardKind): { id: number; name: string; hue: number }[] {
  const now = performance.now();
  const known = ranks.get(session);
  if (known && known.layer === session.layer && now - known.at < RANK_EVERY_MS && !session.replay) return known.rows;
  const rows = tally(session, kind)
    .slice(0, 5)
    .map(([id]) => (kind === 'state' ? session.polity(id) : kind === 'faith' ? session.faith(id) : session.culture(id)))
    .filter((item) => item !== undefined);
  ranks.set(session, { at: now, layer: session.layer, rows });
  return rows;
}

/**
 * Where to look for those of the legend whose colours could be mistaken for each other: the largest
 * town of each, which the map names too, or failing one the real name of the country.
 */
export function whereabouts(session: Session, kind: ColourKind, rows: readonly { id: number; name: string; hue: number }[]): Map<number, string> {
  const found = new Map<number, string>();
  const unclear = rows.filter((row) => rows.some((other) => other !== row && mapColours.alike(kind, row, other)));
  if (!unclear.length) return found;
  const { cells, cities } = session.shown;
  const ids = kind === 'political' ? cells.polity : kind === 'faith' ? cells.faith : cells.culture;
  const largest = new Map<number, CityInfo>();
  for (const city of cities) if (!city.ruined && city.population > (largest.get(ids[city.cell])?.population ?? 0)) largest.set(ids[city.cell], city);
  for (const { id } of unclear) {
    const town = largest.get(id);
    if (town) {
      found.set(id, town.name);
      continue;
    }
    let heart = -1;
    for (const c of session.keyframes.land) if (ids[c] === id && (heart < 0 || cells.population[c] > cells.population[heart])) heart = c;
    const country = heart < 0 ? '' : placeOf(session, heart);
    if (country) found.set(id, country);
  }
  return found;
}

/** The keys to the war art there is something of on the map. */
function warKeys(world: WorldSnapshot, flags: Uint8Array): [string, string][] {
  const now = battlesNow(world.battles, world.year);
  const afloat = new Set(now.flatMap((b) => (b.met === undefined ? [] : [(flags[b.met] & Flag.Land) === 0])));
  const towns = new Set(world.cities.map((c) => c.cell));
  const keys: [string, string, boolean][] = [
    ['battle', 'Battle (click to watch)', now.length > 0],
    ['held', 'Attack held off', now.some((b) => b.repelled)],
    ['field', 'Fight in the open', afloat.has(false)],
    ['sea', 'Fight at sea', afloat.has(true)],
    ['flight', 'People fleeing', now.some((b) => !b.repelled && towns.has(b.cell))],
  ];
  return keys.filter(([, , there]) => there).map(([mark, name]) => [mark, name]);
}

/** The keys to what comes and goes on the map as history moves, while there is some or was a moment ago. */
function LiveKeys({ session }: { session: Session }) {
  const map = session.shell.map;
  if (!map) return null;
  const keys: [string, string, string | undefined, boolean][] = [
    ['taken', 'Just taken', undefined, session.layer === 'political' && map.lately('taken')],
    ['settlers', 'Settlers on their way', undefined, map.lately('streams')],
    ['news', 'News (click to read)', 'Each kind has its own picture. Point at one on the map to read it', map.lately('news')],
  ];
  const there = keys.filter(([, , , on]) => on);
  if (there.length === 0) return null;
  return (
    <div class="legend-keys">
      {there.map(([mark, name, title]) => (
        <span key={mark} class="key" title={title}>
          <i class={`mark mark-${mark}`} />
          {name}
        </span>
      ))}
    </div>
  );
}

/** So many camps are named in the legend. */
const CAMPS_SHOWN = 5;

/** The keys to the map of camps: the largest of them, each named for the state that leads it. */
function CampKeys({ session }: { session: Session }) {
  const camps = blocs(session.shown);
  if (!camps.length) return <span class="legend-note">No state has sworn to another</span>;
  return (
    <div class="legend-keys">
      {camps.slice(0, CAMPS_SHOWN).map((camp) => (
        <button key={camp.lead.id} class="key" onClick={() => session.openCard('state', camp.lead.id)} title={camp.members.map((p) => p.name).join(', ')}>
          <i style={{ background: css(camp.color) }} />
          {camp.lead.name} and {camp.members.length - 1} {camp.members.length === 2 ? 'other' : 'others'}
        </button>
      ))}
      {camps.length > CAMPS_SHOWN && <span class="legend-note">{camps.length - CAMPS_SHOWN} smaller camps</span>}
      <span class="key">
        <i style={{ background: css(UNALIGNED) }} />
        No camp
      </span>
    </div>
  );
}

export function Legend({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  const layer = session.layer;
  const ranked = layer === 'political' ? 'state' : layer === 'faith' || layer === 'culture' ? layer : null;
  let body: preact.ComponentChildren;
  if (ranked) {
    const rows = ranking(session, ranked);
    const colourKind = ranked === 'state' ? 'political' : ranked;
    // The map does the same with the same world, so that the two always agree.
    mapColours.settle(session.shown, colourKind, session.keyframes.land);
    const camps = layer === 'political' && session.camps;
    const places = camps ? null : whereabouts(session, colourKind, rows);
    body = camps ? (
      <CampKeys session={session} />
    ) : rows.length === 0 ? (
        <span class="legend-note">{layer === 'political' ? 'No states yet' : layer === 'faith' ? 'No faiths yet' : 'Nobody here yet'}</span>
      ) : (
        <div class="legend-keys">
          {rows.map((row) => (
            <button key={row.id} class="key" onClick={() => session.openCard(ranked, row.id)} title="Show its card">
              <i style={{ background: css(mapColours.rgb(colourKind, row)) }} />
              {row.name}
              {places?.has(row.id) && <span class="legend-note">{places.get(row.id)}</span>}
            </button>
          ))}
        </div>
      );
  } else if (layer === 'population') {
    body = (
      <Scale
        stops={RAMPS.population}
        marks={[
          [densityToUnit(1), '1'],
          [densityToUnit(10), '10'],
          [densityToUnit(100), '100'],
          [densityToUnit(1000), '1,000 to the km²'],
        ]}
      />
    );
  } else if (layer === 'wealth') {
    body = (
      <Scale
        stops={RAMPS.wealth}
        marks={[
          [incomeToUnit(300), '$300'],
          [incomeToUnit(3000), '$3,000'],
          [incomeToUnit(30000), '$30,000 a head'],
        ]}
      />
    );
  } else if (layer === 'trade') {
    body = <TradeKeys session={session} />;
  } else if (layer === 'night') {
    body = (
      <Scale
        stops={[
          [17, 21, 29],
          [150, 96, 40],
          [255, 214, 143],
        ]}
        marks={[
          [0.04, 'Dark'],
          [0.74, 'Lit after dark'],
        ]}
      />
    );
  } else {
    const lines = kindsOfRoute(session.shown);
    const marks = futureMarks(session.shown);
    body = (
      <div class="legend-keys">
        <span class="key">
          <i class="mark mark-fields" />
          Farmland
        </span>
        <span class="key">
          <i class="mark mark-cleared" />
          Newly cleared
        </span>
        <span class="key">
          <i style={{ background: '#5f8a4e' }} />
          Forest
        </span>
        <span class="key">
          <i style={{ background: '#b3a797' }} />
          Built up
        </span>
        {marks.map(([mark, name]) => (
          <span key={name} class="key">
            <i class={`mark mark-${mark}`} />
            {name}
          </span>
        ))}
        {lines.map((kind) => (
          <span key={kind} class="key">
            <i class={`line line-${kind}`} />
            {LINE_NAMES[kind]}
          </span>
        ))}
        <span class="key">
          <i class="hatch hatch-war" />
          War
        </span>
        {warKeys(session.shown, session.shell.earth.flags).map(([mark, name]) => (
          <span key={mark} class="key" title={mark === 'flight' ? undefined : 'Click one on the map to go there'}>
            <i class={`mark mark-${mark}`} />
            {name}
          </span>
        ))}
        <span class="key">
          <i class="hatch hatch-plague" />
          Plague
        </span>
        <span class="key">
          <i class="hatch hatch-famine" />
          Famine
        </span>
      </div>
    );
  }
  return (
    <div class="legend panel" aria-label={`Legend: ${LAYER_TITLES[layer]}`}>
      <span class="legend-title">{layer === 'political' && session.camps ? 'Who stands with whom' : LAYER_HINTS[layer]}</span>
      {layer === 'political' ? (
        // The switch comes before the keys, so that a low legend on a phone does not scroll it out of sight.
        <div class="legend-political">
          <button class="quiet small legend-camps" aria-pressed={session.camps} onClick={() => session.setCamps(!session.camps)} title="Colour the states by the camp they are in">
            Camps
          </button>
          {body}
        </div>
      ) : (
        body
      )}
      <LiveKeys session={session} />
    </div>
  );
}

/** A turning point that has just happened, said once in a quiet line. */
export function Herald({ session }: { session: Session }) {
  useStore(session.ui);
  const event = session.herald;
  if (!event) return null;
  const act = session.actOf(event);
  const told = (
    <>
      {event.fork && <span class="eyebrow">The world takes a turn</span>}
      {event.act && <span class="eyebrow">What you did</span>}
      <span class="herald-year">{formatYear(event.year)}</span>
      {event.text}
    </>
  );
  const kind = `herald panel${event.fork ? ' fork' : ''}${event.act ? ` you g-${event.group ?? 'wrath'}` : ''}`;
  // What the user did can also be asked about, so there are two things to press.
  if (act) {
    return (
      <div class={kind}>
        <button class="herald-text" onClick={() => session.visit(event)} title="See what happened">
          {told}
        </button>
        <button class="small quiet" onClick={() => session.askOtherwise(act)} title="Run the history again without it, and compare the two here">
          What would have happened otherwise?
        </button>
      </div>
    );
  }
  return (
    <button class={kind} onClick={() => session.visit(event)} title="See what happened">
      {told}
    </button>
  );
}
