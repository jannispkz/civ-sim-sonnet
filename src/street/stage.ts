import type { Earth } from '../shared/earth.ts';
import type { Spot } from '../shared/geography.ts';
import { mix } from '../shared/rng.ts';
import type { ActRecord, Battle, ChronicleEvent, PlaceContext, WorldSnapshot } from '../shared/world.ts';
import { planDay, resident, type Walker } from './day.ts';
import { deadAt, Families, type Life, livesAt, whereAt } from './lives.ts';
import type { Ordeal } from './ordeal.ts';
import { conditions, Ground, type Past, type Weather, yearDays } from './place.ts';
import type { StreetRegister } from './register.ts';
import type { Siege } from './siege.ts';

export class Stage {
  readonly families: Families;
  readonly ground: Ground;
  readonly walkers: Walker[] = [];
  readonly people = new Map<string, Walker>();
  minute = 8 * 60 + 32;
  day = 0;
  rate = 1;
  selected: Life | undefined;
  weather: Weather;
  /** The war the town is in just now, as it is seen and heard (see `siege.ts`). */
  war: Siege | null = null;
  /** The sickness or famine the town is living through, as it is seen and heard (see `ordeal.ts`). */
  ordeal: Ordeal | null = null;
  private choice = 0;

  constructor(
    readonly place: PlaceContext,
    readonly earth: Earth,
    readonly register: StreetRegister,
    private readonly follow?: string,
    /** `unpeopled` leaves the residents for `populate`, which can be run a few at a time. */
    kept: { past?: Past; families?: Families; acts?: readonly ActRecord[]; events?: readonly ChronicleEvent[]; battles?: readonly Battle[]; world?: Pick<WorldSnapshot, 'year' | 'scourges'>; spot?: Spot; unpeopled?: boolean } = {},
  ) {
    this.ground = new Ground(place, earth, kept.past, kept.spot);
    this.families = kept.families ?? new Families(place.seed, earth);
    if (kept.acts) this.families.use(kept.acts);
    if (kept.events) this.families.recall(kept.events, kept.acts, kept.battles, kept.world);
    this.weather = conditions(place, earth);
    register.observe(place);
    // The acts of the world decide what people's lives are, and the register is brought into line with them.
    if (kept.acts) register.reconcile(this.families);
    if (!kept.unpeopled) for (const _ of this.populate());
  }
  /** Gives the town its residents, yielding between handfuls. */
  *populate(): Generator<void, void> {
    const { place, register, follow } = this;
    const count = Math.max(0, Math.min(this.ground.capacity, Math.round(place.population)));
    const present = new Set(place.notables.map((n) => n.id));
    const existing = register.locals(place.cell, place.year).filter((p) => !p.notable || present.has(p.notable.id));
    const known = new Map(existing.map((p) => [p.id, p]));
    const all = this.families.residents(place, count).map((p) => known.get(p.id) ?? p);
    yield;
    const ids = new Set(all.map((p) => p.id));
    const extra = existing.filter((p) => !ids.has(p.id));
    // Keep room for remembered households when a later census has a different age structure.
    const lives = [...all.filter((p) => p.notable), ...extra, ...all.filter((p) => !p.notable)].slice(0, count);
    for (const p of lives) {
      const w = resident(p, this.families, this.ground, this.weather);
      this.walkers.push(w);
      this.people.set(w.p.id, w);
      if (this.walkers.length % 20 === 0) yield;
    }
    if (follow) {
      const p = register.get(follow) ?? this.people.get(follow)?.p;
      if (p) this.select(p);
    }
  }
  /** The date on show, in years. It can sit a little before or after the year history has reached. */
  get date() {
    return this.place.year + this.day / yearDays(this.place.year);
  }
  set date(year: number) {
    this.day = Math.round((year - this.place.year) * yearDays(this.place.year));
  }
  /** Brings the sky up to the date on show. */
  look() {
    this.weather = conditions(this.place, this.earth, this.day);
  }
  select(p: Life) {
    this.selected = this.register.get(p.id) ?? p;
    p = this.selected;
    // Whoever lives here by the date on show, which can run a little ahead of the town as it was asked about.
    const year = Math.max(this.place.year, this.date);
    if (!p.notable && !deadAt(p, year) && livesAt(p, year) === this.place.cell && whereAt(p, year) === this.place.cell && !this.people.has(p.id) && this.walkers.length) {
      const w = resident(p, this.families, this.ground, this.weather), i = this.walkers.length - 1;
      this.people.delete(this.walkers[i].p.id);
      this.walkers[i] = w;
      this.people.set(p.id, w);
    }
    this.register.remember(this.selected, this.families, this.place);
  }
  interesting() {
    if (!this.walkers.length) return;
    const target = this.place.transport.rail && this.ground.modern
      ? 'Nurse'
      : this.place.transport.port
      ? 'Porter'
      : this.ground.industrial
      ? 'Mill hand'
      : this.place.techniques.includes('pottery')
      ? 'Potter'
      : 'Forager';
    // An ordinary life first; then each person history remembers here, one after another, so that
    // none of them is out of reach (someone great the user sent comes after the local ruler).
    const remembered = this.choice > 0 ? this.walkers.filter((w) => w.p.notable)[this.choice - 1] : undefined;
    if (remembered) {
      this.choice++;
      return remembered.p;
    }
    // Someone up and about is worth watching; sleepers and the sick are not a first choice.
    // The plan is read by the clock because nobody has taken a step yet when the street opens.
    const doing = (w: Walker) => w.plan.findLast((hour) => hour.start <= this.minute) ?? w.plan[0];
    const busy = (w: Walker) => doing(w).kind === 'work' || doing(w).kind === 'travel';
    const others = this.walkers.filter((w) => w.p.id !== this.selected?.id);
    const jobs = others.filter((w) => w.work.title === target && busy(w));
    const riding = jobs.filter((w) => doing(w).ride === 'rail');
    const active = others.filter(busy);
    const pool = this.choice++ % 2 === 0 && jobs.length ? (riding.length ? riding : jobs) : active.length ? active : this.walkers;
    return pool[mix(this.ground.key, this.choice) % pool.length].p;
  }
  tick(seconds: number) {
    if (!this.rate) return false;
    this.minute += seconds * this.rate;
    if (this.minute < 1440) return false;
    this.day += Math.floor(this.minute / 1440);
    this.minute %= 1440;
    this.look();
    for (const w of this.walkers) planDay(w, this.ground, this.weather);
    return true;
  }
}
