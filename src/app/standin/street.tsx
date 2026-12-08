/**
 * Stand-ins for the street level: a register of followed people that lives in memory, and a
 * screen that names a few residents of a place so that following can be tried end to end.
 */
import { useState } from 'preact/hooks';
import { BIOME_NAMES } from '../../shared/earth.ts';
import { personName } from '../../shared/names.ts';
import { Rng, mix, hashString } from '../../shared/rng.ts';
import { formatYear } from '../../shared/time.ts';
import type { CreateRegister, FollowedPerson, Register, StreetScreenProps } from '../../shared/street.ts';
import type { PlaceContext } from '../../shared/world.ts';
import { useMountEffect } from '../hooks.ts';

interface StandinRegister extends Register {
  follow(person: FollowedPerson): void;
}

export const createRegister: CreateRegister = (seed, saved) => {
  let people: FollowedPerson[] = saved ? (JSON.parse(saved) as FollowedPerson[]) : [];
  const listeners = new Set<() => void>();
  const tell = () => listeners.forEach((l) => l());
  const register: StandinRegister = {
    seed,
    followed: () => people,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    forget(id) {
      people = people.filter((p) => p.id !== id);
      tell();
    },
    serialize: () => JSON.stringify(people),
    follow(person) {
      if (people.some((p) => p.id === person.id)) return;
      people = [...people, person];
      tell();
    },
  };
  return register;
};

const TRADES_OLD = ['forager', 'hunter', 'fisher', 'flint knapper', 'basket maker'];
const TRADES_FARM = ['farmer', 'herder', 'potter', 'weaver', 'miller', 'smith', 'porter', 'priest', 'trader', 'mason'];
const TRADES_NEW = ['nurse', 'teacher', 'driver', 'clerk', 'machinist', 'electrician', 'shopkeeper', 'programmer', 'farmer', 'cook'];

function residents(place: PlaceContext): FollowedPerson[] {
  const trades = place.techniques.includes('electricity') ? TRADES_NEW : place.techniques.includes('farming') ? TRADES_FARM : TRADES_OLD;
  const where = place.settlement?.name ?? 'the open country';
  return Array.from({ length: Math.min(8, Math.max(2, Math.round(place.population / 40))) }, (_, i) => {
    // Keyed to the place and the generation, so that the same people are met on a second visit.
    const rng = new Rng(mix(hashString(place.seed), place.cell, Math.floor(place.year / 30), i));
    const female = rng.chance(0.5);
    const age = 16 + rng.int(50);
    const trade = rng.pick(trades);
    return { id: `${place.cell}:${Math.floor(place.year / 30)}:${i}`, name: personName(rng, place.culture, female), cell: place.cell, born: Math.floor(place.year) - age, died: -1, note: `${trade}, ${age}, in ${where}` };
  });
}

export function StreetScreen({ earth, history, register, cell, follow, onExit }: StreetScreenProps) {
  const [place, setPlace] = useState<PlaceContext | null>(null);
  const [, redraw] = useState(0);
  const load = () => void history.place(cell).then(setPlace);
  useMountEffect(() => {
    load();
    return register.subscribe(() => redraw((v) => v + 1));
  });
  const followed = register.followed();
  const people = place ? residents(place) : [];
  const known = follow ? followed.find((p) => p.id === follow) : undefined;
  return (
    <div class="street">
      <div class="street-card">
        <p class="eyebrow">Street level, stand-in</p>
        <h1>{place ? (place.settlement?.name ?? 'Open country') : 'Arriving'}</h1>
        {place && (
          <p class="street-where">
            {formatYear(place.year)} · {place.population.toLocaleString('en-US')} people · {BIOME_NAMES[earth.biome[cell]]}
            {place.polity ? ` · ${place.polity.name}` : ''}
          </p>
        )}
        {known && (
          <p class="street-known">
            You came for <strong>{known.name}</strong>: {known.note}.
          </p>
        )}
        <p class="street-note">The streets, houses and days of these people are being built separately. Until they arrive, this page lists who lives here.</p>
        <ul class="street-people">
          {people.map((p) => {
            const is = followed.some((f) => f.id === p.id);
            return (
              <li key={p.id}>
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.note}</small>
                </span>
                <button class="quiet" disabled={is} onClick={() => (register as StandinRegister).follow(p)}>
                  {is ? 'Following' : 'Follow'}
                </button>
              </li>
            );
          })}
        </ul>
        <div class="street-actions">
          <button class="quiet" onClick={() => place && void history.advanceTo(place.year + 10).then(load)}>
            Skip ten years
          </button>
          <button class="primary" onClick={onExit}>
            Back to the map
          </button>
        </div>
      </div>
    </div>
  );
}
