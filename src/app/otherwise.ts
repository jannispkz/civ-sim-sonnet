/**
 * "What would have happened otherwise?": two copies of a world run side by side to the same year,
 * one as it is and one from just before an act with that act left out and every other one done
 * again. Neither touches the world being watched. `contrast` reads the two at the place the act
 * touched, and is a plain function so that it can be tested without a page.
 */
import { peek } from '../history/save.ts';
import { reachKm } from '../shared/acts.ts';
import { cellLat, cellLon, distanceKm } from '../shared/grid.ts';
import type { ActRecord, CityInfo, HistoryClient, PolityInfo, WorldSnapshot } from '../shared/world.ts';
import { redo } from './branch.ts';
import { count } from './format.ts';
import { Store, type Session } from './session.ts';

/** Years after an act that the two are run to, where the world has not got that far, and further at each asking. */
export const SPAN = 100;

/** The country round the place that is counted: as far as the act reached, within reason. */
export const radiusOf = (record: ActRecord): number => Math.min(2500, Math.max(150, reachKm(record.act)));

/** The cell an act touched, or -1 for one on the whole world. */
export const placeTouched = (record: ActRecord): number => ('cell' in record.act ? record.act.cell : -1);

export interface Contrast {
  year: number;
  /** The map cell touched, or -1. */
  cell: number;
  km: number;
  /** One sentence on what is different at the place. */
  said: string;
  /** What is compared: a label, with the act and without it. */
  rows: { label: string; with: string; without: string }[];
}

const living = (city: CityInfo | undefined): string => (!city ? 'Not there' : city.ruined ? 'In ruins' : `${count(city.population)} people`);

const ruledBy = (state: PolityInfo | undefined): string => (state ? `${count(state.population)} people under ${state.ruler}` : 'Gone');

const holding = (world: WorldSnapshot, cell: number): string => world.polities.find((p) => p.id === world.cells.polity[cell])?.name ?? 'No state';

function within(world: WorldSnapshot, land: Iterable<number>, cell: number, km: number): number {
  // Rows further than the radius are passed over without measuring.
  const lat = cellLat(cell);
  const span = km / 111 + 0.5;
  let people = 0;
  for (const c of land) {
    if (world.cells.population[c] > 0 && Math.abs(cellLat(c) - lat) <= span && distanceKm(c, cell) <= km) people += world.cells.population[c];
  }
  return people;
}

/** The town the act fell on: the greatest within a short walk of the place, in either world. */
function townOf(worlds: WorldSnapshot[], cell: number): number | null {
  let best: CityInfo | null = null;
  for (const world of worlds) {
    for (const city of world.cities) {
      if (Math.abs(cellLat(city.cell) - cellLat(cell)) > 1 || (city.cell !== cell && distanceKm(city.cell, cell) > 40)) continue;
      if (!best || (!city.ruined && (best.ruined || city.population > best.population))) best = city;
    }
  }
  return best?.id ?? null;
}

const clearly = (a: number, b: number): boolean => Math.abs(a - b) > 0.1 * Math.max(a, b, 1);

/**
 * The two worlds at the place. `targets` are the states the act was aimed at, as they were when it
 * was done: of meddling, what became of them is the answer.
 */
export function contrast(record: ActRecord, withIt: WorldSnapshot, without: WorldSnapshot, land: Iterable<number>, targets: readonly PolityInfo[] = []): Contrast {
  const cell = placeTouched(record);
  const km = radiusOf(record);
  const rows: Contrast['rows'] = [];
  let said = '';
  const state = (world: WorldSnapshot, id: number) => world.polities.find((p) => p.id === id);
  for (const target of targets) {
    const [a, b] = [state(withIt, target.id), state(without, target.id)];
    rows.push({ label: target.name, with: ruledBy(a), without: ruledBy(b) });
    if (!said && Boolean(a) !== Boolean(b)) said = a ? `Without it, ${target.name} would be gone by now. As things are it still stands.` : `Without it, ${target.name} would still stand. As things are it is gone.`;
    else if (!said && a && b && clearly(a.population, b.population)) said = `Without it, ${target.name} would rule ${count(b.population)} people. As things are it rules ${count(a.population)}.`;
  }
  if (cell >= 0) {
    const id = townOf([without, withIt], cell);
    if (id !== null) {
      const [a, b] = [withIt.cities.find((c) => c.id === id), without.cities.find((c) => c.id === id)];
      const name = (b ?? a)!.name;
      rows.push({ label: name, with: living(a), without: living(b) });
      const [here, there] = [a && !a.ruined ? a.population : 0, b && !b.ruined ? b.population : 0];
      if (!said && clearly(here, there)) {
        const now = here > 0 ? `holds ${count(here)}` : a ? 'lies in ruins' : 'is not there at all';
        said = there > 0 ? `Without it, ${name} would be home to ${count(there)} people. As things are it ${now}.` : `Without it, ${name} would ${b ? 'lie in ruins' : 'never have been'}. As things are it holds ${count(here)} people.`;
      }
    }
    rows.push({ label: 'The state there', with: holding(withIt, cell), without: holding(without, cell) });
    const [a, b] = [within(withIt, land, cell, km), within(without, land, cell, km)];
    rows.push({ label: `People within ${km.toLocaleString('en-US')} km`, with: count(a), without: count(b) });
    if (!said && clearly(a, b)) said = `Without it, ${count(b)} people would live within ${km.toLocaleString('en-US')} km of the place. As things are, ${count(a)} do.`;
  }
  rows.push({ label: 'People in the world', with: count(withIt.stats.population), without: count(without.stats.population) });
  rows.push({ label: 'States in the world', with: String(withIt.stats.states), without: String(without.stats.states) });
  if (!said) {
    const [a, b] = [withIt.stats.population, without.stats.population];
    if (cell >= 0) said = record.act.kind === 'fate' && record.act.notable === undefined ? 'That changed one life. The country round about looks much the same either way.' : 'The place looks much the same either way.';
    else said = clearly(a, b) ? `Without it, the world would hold ${count(b)} people. As things are it holds ${count(a)}.` : 'The world holds about as many people either way.';
  }
  return { year: withIt.year, cell, km, said, rows };
}

/** The two copies, and how far they have got. Disposed of by whoever made it. */
export class Twins extends Store {
  /** The year being run to, or reached. */
  until: number;
  /** 0 to 1 while running, null when done. */
  progress: number | null = 0;
  failed: string | null = null;
  result: Contrast | null = null;
  worlds: { with: WorldSnapshot; without: WorldSnapshot } | null = null;
  /** Later acts that could not be done again in the world without this one. */
  dropped = 0;
  private clients: { with: HistoryClient; without: HistoryClient } | null = null;
  private targets: PolityInfo[] = [];
  private disposed = false;

  constructor(
    private readonly session: Session,
    readonly record: ActRecord,
  ) {
    super();
    this.until = Math.max(session.history.status.year, record.year + SPAN);
  }

  /** Makes the two copies and runs them level. */
  async start(): Promise<void> {
    await this.guard(async () => {
      const session = this.session;
      const { shell, record } = { shell: session.shell, record: this.record };
      await session.checkpoints.settled();
      const same = (a: ActRecord): boolean => a.step === record.step && a.event === record.event;
      // The latest moment kept from before the act. One kept after a reload may already hold it, and will not do.
      let from: Uint8Array | null = null;
      for (const ref of session.checkpoints.list.filter((c) => c.step <= record.step).reverse()) {
        const packed = ref.bytes ?? (await shell.vault.blob(ref.blob));
        if (!packed) continue;
        const bytes = await shell.codec.unsqueeze(packed);
        if (!peek(bytes).acts.some(same)) {
          from = bytes;
          break;
        }
      }
      if (!from) throw new Error('This world kept no moment from before that, so it cannot be run again without it. Drag back along the timeline to rebuild its past, then ask again.');
      const have = peek(from).acts;
      const todo = session.acts.filter((a) => !same(a) && !have.some((h) => h.step === a.step && h.event === a.event));
      const make = (saved: Uint8Array) => shell.sources.createHistoryClient({ seed: session.seed, saved });
      const now = await session.history.save();
      const [withIt, without] = await Promise.all([make(now), make(from)]);
      this.clients = { with: withIt, without };
      if (this.disposed) return this.close();
      // What the copies sample and keep along the way is of no use to anyone.
      for (const client of [withIt, without]) {
        client.checkpoints(() => {});
        client.samples?.(() => {});
      }
      await this.run(async () => {
        for (const act of todo) {
          if (act.step >= record.step) break;
          await without.advanceTo(act.year);
          await redo(without, act);
        }
        await without.advanceTo(record.year);
        const world = without.snapshot;
        const act = record.act;
        if (act.kind === 'war' || act.kind === 'truce' || act.kind === 'breakup' || act.kind === 'merge') {
          const cells = [act.cell, ...('other' in act ? [act.other] : [])];
          this.targets = cells.map((c) => world.polities.find((p) => p.id === world.cells.polity[c])).filter((p) => p !== undefined);
        }
        for (const later of todo) {
          if (later.step < record.step) continue;
          await without.advanceTo(later.year);
          // The world is another one now: what was done in this one may have nothing to fall on there.
          await redo(without, later).catch(() => this.dropped++);
        }
      });
    });
  }

  /** Runs both another stretch of years. */
  async further(): Promise<void> {
    if (this.progress !== null || !this.clients) return;
    this.until += SPAN;
    this.progress = 0;
    this.emit();
    await this.guard(() => this.run());
  }

  private async run(first?: () => Promise<void>): Promise<void> {
    const { with: withIt, without } = this.clients!;
    const began = [withIt.status.year, without.status.year];
    const whole = Math.max(1, this.until - began[0] + (this.until - began[1]));
    const tell = () => {
      this.progress = Math.min(1, Math.max(0, (withIt.status.year - began[0] + (without.status.year - began[1])) / whole));
      this.emit();
    };
    const off = [withIt.subscribe(tell), without.subscribe(tell)];
    try {
      await Promise.all([
        withIt.advanceTo(this.until),
        (async () => {
          await first?.();
          await without.advanceTo(this.until);
        })(),
      ]);
    } finally {
      for (const stop of off) stop();
    }
    this.worlds = { with: withIt.snapshot, without: without.snapshot };
    this.until = withIt.status.year;
    this.result = contrast(this.record, this.worlds.with, this.worlds.without, this.session.keyframes.land, this.targets);
    this.progress = null;
    this.emit();
  }

  private async guard(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (this.disposed) return;
      this.failed = error instanceof Error ? error.message : String(error);
      this.progress = null;
      this.emit();
    }
  }

  private close(): void {
    this.clients?.with.dispose();
    this.clients?.without.dispose();
    this.clients = null;
  }

  dispose(): void {
    this.disposed = true;
    this.close();
  }
}

/** The corner of the world the two little maps show: a window round the place, in degrees. */
export function windowOf(cell: number, km: number, aspect: number): { lon: number; lat: number; width: number; height: number } {
  const lat = cellLat(cell);
  const height = Math.min(120, Math.max(9, (km / 111) * 3));
  return { lon: cellLon(cell), lat, width: (height * aspect) / Math.max(0.34, Math.cos((lat * Math.PI) / 180)), height };
}
