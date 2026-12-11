/** The panel on the right: what is at a place, or the card of a state, a faith or a culture. */
import type { ComponentChildren } from 'preact';
import { mapColours } from '../atlas/colours.ts';
import { css } from '../atlas/layers.ts';
import { BIOME_NAMES } from '../shared/earth.ts';
import { personName, placeName } from '../shared/names.ts';
import { Rng } from '../shared/rng.ts';
import { formatYear } from '../shared/time.ts';
import type { CityInfo, PlaceContext } from '../shared/world.ts';
import { Standing } from './Diplomacy.tsx';
import { KIND_NAMES } from './Chronicle.tsx';
import { area, capital, coordinates, count, list, money, percent } from './format.ts';
import { useStore } from './hooks.ts';
import { CloseIcon } from './icons.tsx';
import type { CardKind, Session } from './session.ts';
import { StoryCard } from './Story.tsx';
import { warBetween } from './wars.ts';

function Row({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    <div class="row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Shares of a whole as one bar with its parts named underneath. */
function Shares({ parts }: { parts: { label: string; share: number; color: string }[] }) {
  const shown = parts.filter((p) => p.share > 0.004);
  return (
    <div class="shares">
      <div class="shares-bar">
        {shown.map((p) => (
          <i key={p.label} style={{ width: `${p.share * 100}%`, background: p.color }} />
        ))}
      </div>
      <div class="shares-key">
        {shown.map((p) => (
          <span key={p.label}>
            <i style={{ background: p.color }} />
            {p.label} {percent(p.share)}
          </span>
        ))}
      </div>
    </div>
  );
}

function Events({ session, cell }: { session: Session; cell: number }) {
  const events = session.eventsNear(cell);
  if (events.length === 0) return null;
  return (
    <section>
      <h3>What happened here</h3>
      <ul class="happenings">
        {events.map((event) => (
          <li key={event.id} class={`importance-${event.importance}`}>
            <span class="event-year">{formatYear(event.year)}</span>
            <span class="event-kind">{KIND_NAMES[event.kind]}</span>
            <p>{event.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SETTLEMENT: Record<CityInfo['kind'], string> = { camp: 'Camp', village: 'Village', town: 'Town', city: 'City', metropolis: 'Great city' };

function describeCity(city: CityInfo): string {
  const marks = [city.capital ? 'capital' : '', city.port ? 'port' : '', city.walled && !city.seawall ? 'walled' : '', city.spaceport ? 'spaceport' : '', city.seawall ? 'behind a sea wall' : '', city.afloat ? 'afloat' : '', city.arcology ? 'arcologies' : '', city.ruined ? 'in ruins' : ''].filter(Boolean);
  return `${SETTLEMENT[city.kind]}${marks.length ? `, ${list(marks)}` : ''}`;
}

function Detail({ place }: { place: PlaceContext }) {
  const { economy, health, land, transport, has } = place;
  const ways = [transport.road ? 'road' : '', transport.rail ? 'railway' : '', transport.port ? 'port' : '', transport.airport ? 'airport' : ''].filter(Boolean);
  const homes = (
    [
      ['electricity', has.electricity],
      ['a telephone', has.phone],
      ['a car', has.car],
      ['the internet', has.internet],
    ] as const
  ).filter(([, share]) => share >= 0.005);
  // The newest things people here know say most about the time.
  const knows = place.techniques.slice(-6).reverse();
  return (
    <>
      <section>
        <h3>Life</h3>
        <dl>
          <Row label="Income a head">{money(economy.incomePerHead)} a year</Row>
          <Row label="Life expectancy">{Math.round(health.lifeExpectancy)} years</Row>
          <Row label="Children lost">{percent(health.childMortality)} before the age of five</Row>
          <Row label="Births">{health.birthsPerWoman.toFixed(1)} to a woman</Row>
          <Row label="Can read">{percent(health.literacy)}</Row>
        </dl>
        <h4>Work</h4>
        <Shares
          parts={[
            { label: 'Land', share: economy.farmShare, color: '#b9a85c' },
            { label: 'Industry', share: economy.industryShare, color: '#a8623f' },
            { label: 'Services', share: economy.serviceShare, color: '#6f93a6' },
          ]}
        />
        <h4>Ground</h4>
        <Shares
          parts={[
            { label: 'Farmed', share: land.farmed, color: '#cdbf78' },
            { label: 'Forest', share: land.forest, color: '#5f8a4e' },
            { label: 'Built up', share: land.urban, color: '#b3a797' },
            { label: 'Wild', share: Math.max(0, 1 - land.farmed - land.forest - land.urban), color: '#6f6657' },
          ]}
        />
      </section>
      {(ways.length > 0 || homes.length > 0 || place.grows.length > 0 || place.keeps.length > 0 || knows.length > 0) && (
        <section>
          <h3>Means</h3>
          <dl>
            {ways.length > 0 && <Row label="Reached by">{capital(list(ways))}</Row>}
            {place.future && place.future.flooded > 0.01 && <Row label="Lost to the sea">{percent(place.future.flooded)} of the land here</Row>}
            {homes.length > 0 && <Row label="Homes with">{list(homes.map(([what, share]) => `${what} ${percent(share)}`))}</Row>}
            {place.grows.length > 0 && <Row label="Grows">{capital(list(place.grows))}</Row>}
            {place.keeps.length > 0 && <Row label="Keeps">{capital(list(place.keeps))}</Row>}
            {knows.length > 0 && <Row label="Newest skills">{capital(list(knows.map((t) => t.replace(/-/g, ' '))))}</Row>}
          </dl>
        </section>
      )}
      {place.notables.length > 0 && (
        <section>
          <h3>Notable people</h3>
          <ul class="notables">
            {place.notables.slice(0, 5).map((person) => (
              <li key={person.id}>
                <strong>{person.name}</strong>
                <span class="role">
                  {capital(person.role)}, born {formatYear(person.born)}
                </span>
                <p>{person.deed}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export function PlacePanel({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  const chosen = session.selection;
  if (!chosen) return null;
  const { cell, place } = chosen;
  const cells = session.shown.cells;
  const past = session.replay !== null;
  const city = (!past && place?.settlement) || session.cityAt(cell) || null;
  const polity = session.polity(cells.polity[cell]);
  const culture = session.culture(cells.culture[cell]);
  const faith = session.faith(cells.faith[cell]);
  const people = !past && place ? place.population : cells.population[cell];
  const biome = BIOME_NAMES[session.shell.earth.biome[cell]];
  const near = !past && !city ? place?.nearestCity : null;
  const strife = cells.strife[cell];
  const troubles = [strife & 1 ? 'War' : '', strife & 2 ? 'Plague' : '', strife & 4 ? 'Famine' : ''].filter(Boolean);
  return (
    <aside class="place side right panel" aria-label="Place">
      <header>
        <div>
          <p class="eyebrow">{city ? describeCity(city) : people >= 1 ? 'Open country' : 'Empty land'}</p>
          <h2>{city ? city.name : near ? `Near ${near.name}` : capital(biome)}</h2>
          <p class="sub">
            {city ? `${capital(biome)}, ` : ''}
            {coordinates(chosen.lon, chosen.lat)}
          </p>
        </div>
        <button class="square quiet" onClick={() => session.clearSelection()} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      <div class="side-body">
        {troubles.length > 0 && <p class="troubles">{list(troubles)} in this country</p>}
        <div class="actions">
          <button class="primary" disabled={people < 1} onClick={() => session.meet(cell)} title={past ? 'Returns to the present first' : undefined}>
            Follow someone here
          </button>
        </div>
        <section>
          <h3>People</h3>
          <dl>
            <Row label={city ? 'In the district' : 'Living here'}>{people >= 1 ? `${past ? 'About ' : ''}${count(people)}` : 'Nobody'}</Row>
            {city && (
              <Row label={`In ${city.name}`}>
                {count(city.population)}, founded {formatYear(city.founded)}
              </Row>
            )}
            {near && (
              <Row label="Nearest town">
                {near.name}, {Math.round(near.distanceKm)} km away
              </Row>
            )}
            <Row label="State">
              {polity ? (
                <>
                  <button class="link" onClick={() => session.openCard('state', polity.id)}>
                    {polity.name}
                  </button>
                  <span class="minor">
                    {capital(polity.government)} under {polity.ruler}
                  </span>
                </>
              ) : (
                'No state rules here'
              )}
            </Row>
            <Row label="Culture">
              {culture ? (
                <button class="link" onClick={() => session.openCard('culture', culture.id)}>
                  {culture.name}
                </button>
              ) : (
                'None'
              )}
            </Row>
            <Row label="Faith">
              {faith ? (
                <button class="link" onClick={() => session.openCard('faith', faith.id)}>
                  {faith.name}
                </button>
              ) : (
                'The old ways of each household'
              )}
            </Row>
          </dl>
        </section>
        {past ? <p class="note">You are looking at the past. The map remembers who lived where; the detail of daily life is kept only for the present.</p> : place ? <Detail place={place} /> : <p class="note">Asking after this place.</p>}
        <Events session={session} cell={cell} />
      </div>
    </aside>
  );
}

function CardFrame({ session, kind, entity, eyebrow, children }: { session: Session; kind: CardKind; entity: { id: number; name: string; hue: number }; eyebrow: string; children: ComponentChildren }) {
  const { id, name: title } = entity;
  return (
    <aside class="card side right panel" aria-label={title}>
      <header>
        <div>
          <p class="eyebrow">{eyebrow}</p>
          <h2>
            <i class="swatch" style={{ background: css(mapColours.rgb(kind === 'state' ? 'political' : kind, entity)) }} />
            {title}
          </h2>
        </div>
        <button class="square quiet" onClick={() => session.closeCard()} aria-label="Close">
          <CloseIcon />
        </button>
      </header>
      <div class="side-body">
        <div class="actions">
          <button class="primary" onClick={() => session.showOnMap(kind, id)}>
            Show on the map
          </button>
          {session.selection && (
            <button class="quiet" onClick={() => session.closeCard()}>
              Back to the place
            </button>
          )}
        </div>
        {children}
      </div>
    </aside>
  );
}

const gone = (session: Session, what: string) => (
  <aside class="card side right panel">
    <header>
      <div>
        <p class="eyebrow">{what}</p>
        <h2>Gone</h2>
      </div>
      <button class="square quiet" onClick={() => session.closeCard()} aria-label="Close">
        <CloseIcon />
      </button>
    </header>
    <div class="side-body">
      <p class="note">It no longer exists in the year on show.</p>
    </div>
  </aside>
);

function StateCard({ session, id }: { session: Session; id: number }) {
  const state = session.polity(id);
  if (!state) return gone(session, 'State');
  // The capital is a map cell. Its town may have fallen, leaving only ruins or open country.
  const town = session.cityAt(state.capital);
  const seat = town?.ruined ? undefined : town;
  const overlord = session.polity(state.overlord);
  const cities = session.shown.cities
    .filter((c) => c.polity === id && !c.ruined)
    .sort((a, b) => b.population - a.population)
    .slice(0, 6);
  const subjects = session.shown.polities.filter((p) => p.overlord === id);
  const foes = state.atWarWith.map((foe) => session.polity(foe)).filter((p) => p !== undefined);
  const world = session.shown.stats.population;
  return (
    <CardFrame session={session} kind="state" entity={state} eyebrow={capital(state.government)}>
      <section>
        <dl>
          <Row label="Ruler">{state.ruler}</Row>
          <Row label="Capital">
            {seat ? (
              <button class="link" onClick={() => session.selectCity(seat)}>
                {seat.name}
              </button>
            ) : (
              'No town'
            )}
          </Row>
          <Row label="Founded">{formatYear(state.founded)}</Row>
          <Row label="People">
            {count(state.population)}
            {world > 0 && <span class="minor">{percent(state.population / world)} of the world</span>}
          </Row>
          <Row label="Land">{area(state.areaKm2)}</Row>
          {overlord && (
            <Row label="Answers to">
              <button class="link" onClick={() => session.openCard('state', overlord.id)}>
                {overlord.name}
              </button>
            </Row>
          )}
          <Row label="At war with">
            {foes.length === 0
              ? 'Nobody'
              : foes.map((foe, i) => (
                  <>
                    {i > 0 && ', '}
                    <button class="link" onClick={() => session.openWar(warBetween(session.shown, id, foe.id)!.id)} title="Show this war">
                      {foe.name}
                    </button>
                  </>
                ))}
          </Row>
          {subjects.length > 0 && (
            <Row label="Rules over">
              {subjects.slice(0, 6).map((subject, i) => (
                <>
                  {i > 0 && ', '}
                  <button class="link" onClick={() => session.openCard('state', subject.id)}>
                    {subject.name}
                  </button>
                </>
              ))}
              {subjects.length > 6 && ` and ${subjects.length - 6} more`}
            </Row>
          )}
        </dl>
      </section>
      <Standing session={session} id={id} />
      {cities.length > 0 && (
        <section>
          <h3>Largest towns</h3>
          <ol class="ranked">
            {cities.map((city) => (
              <li key={city.id}>
                <button class="link" onClick={() => session.selectCity(city)}>
                  {city.name}
                </button>
                <span>{count(city.population)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </CardFrame>
  );
}

export const FAITH_KINDS = { ancestral: 'Ancestral faith', temple: 'Temple faith', prophetic: 'Prophetic faith', philosophical: 'Philosophy', secular: 'Secular creed' } as const;

function FaithCard({ session, id }: { session: Session; id: number }) {
  const faith = session.faith(id);
  if (!faith) return gone(session, 'Faith');
  const world = session.shown.stats.population;
  return (
    <CardFrame session={session} kind="faith" entity={faith} eyebrow={FAITH_KINDS[faith.kind]}>
      <section>
        <dl>
          <Row label="Began">{formatYear(faith.founded)}</Row>
          {faith.founder && <Row label="Founder">{faith.founder}</Row>}
          {faith.deity && <Row label="Looks to">{faith.deity}</Row>}
          <Row label="Followers">
            {count(faith.followers)}
            {world > 0 && <span class="minor">{percent(faith.followers / world)} of the world</span>}
          </Row>
        </dl>
      </section>
    </CardFrame>
  );
}

function CultureCard({ session, id }: { session: Session; id: number }) {
  const culture = session.culture(id);
  if (!culture) return gone(session, 'Culture');
  const parent = session.culture(culture.parent);
  const daughters = session.shown.cultures.filter((c) => c.parent === id);
  const extent = session.extent('culture', id);
  // The same names every time the card opens: they belong to the culture, not to the moment.
  const rng = new Rng(culture.id * 7919 + 17);
  const names = [personName(rng, culture, true), personName(rng, culture, false), personName(rng, culture, true), personName(rng, culture, false)];
  const places = [placeName(rng, culture), placeName(rng, culture)];
  return (
    <CardFrame session={session} kind="culture" entity={culture} eyebrow="Culture">
      <section>
        <dl>
          <Row label="Arose">{formatYear(culture.born)}</Row>
          {parent && (
            <Row label="Grew out of">
              <button class="link" onClick={() => session.openCard('culture', parent.id)}>
                {parent.name}
              </button>
            </Row>
          )}
          <Row label="People">{extent ? count(extent.people) : 'None left'}</Row>
          <Row label="A new couple">{culture.patrilocal ? "Lives with the husband's people" : "Lives with the wife's people"}</Row>
          {daughters.length > 0 && (
            <Row label="Gave rise to">
              {daughters.slice(0, 6).map((daughter, i) => (
                <>
                  {i > 0 && ', '}
                  <button class="link" onClick={() => session.openCard('culture', daughter.id)}>
                    {daughter.name}
                  </button>
                </>
              ))}
            </Row>
          )}
        </dl>
      </section>
      <section>
        <h3>How it sounds</h3>
        <p class="sounds">{names.join(', ')}</p>
        <p class="sounds minor">Places such as {list(places)}</p>
      </section>
    </CardFrame>
  );
}

export function SidePanel({ session }: { session: Session }) {
  useStore(session.ui);
  useStore(session.world);
  const card = session.card;
  if (card?.kind === 'state') return <StateCard session={session} id={card.id} />;
  if (card?.kind === 'faith') return <FaithCard session={session} id={card.id} />;
  if (card?.kind === 'culture') return <CultureCard session={session} id={card.id} />;
  if (session.story) return <StoryCard session={session} />;
  return <PlacePanel session={session} />;
}
