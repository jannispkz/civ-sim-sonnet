/**
 * How much what has just happened is worth watching, and so how fast time goes at the Watch pace.
 * Quiet centuries go by quickly; when there is news time slows for it, and then picks up again.
 *
 * It knows only what has happened, never what is to come, and it never touches the history: the
 * steps are the same steps in the same order however fast they are taken.
 */
import { counts, seenKinds } from './moments.ts';
import type { ChronicleEvent, EventKind } from './world.ts';

/** Seconds until another thing of the same kind is fully news again. The greatest are so sooner. */
const STALE = 38;
const STALE_GREAT = 14;
/** The least that time slows for. */
const NEWS = 0.35;
/** Local colour is news only after so many seconds with nothing better. */
const COLOUR_AFTER = 13;
/** Seconds time stays slow for the greatest news, and for the least. */
const LINGER = [1.2, 6.5] as const;
/** Seconds in which time slows, and in which it picks up again. */
const SLOWS = 0.22;
const QUICKENS = 2.2;
/** Seconds without news after which time goes faster and faster, and how many more to the fastest. */
const PATIENCE = 6;
const ROUSED = 10;
/** Until it has had its first state and its first war a world is only beginning, and goes by this much quicker. */
const YOUNG = 1.7;
/** Years a second that can still be followed on the map, and that the engine can keep up with. */
const FASTEST = 170;
/** The most seconds that are made up for, or given away, against the average pace. */
const BEHIND = 150;
const AHEAD = 45;
/** So far behind, news has to be worth twice as much, and has half the time. */
const CROWDED = 110;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

const COLOUR = 0.36;

/** How much an event is worth watching, 0 to 1, leaving aside what came before it. */
export function worthOf(event: ChronicleEvent, first: boolean): number {
  if (event.fork || event.act || event.importance === 3 || first) return 1;
  if (event.importance === 2) return 0.62;
  // Every war is worth a look; the rest of the local colour is so only when nothing else is going on.
  return event.kind === 'war' ? 0.5 : COLOUR;
}

/** Keeps watch over the news of one history, and says how fast its time should go. */
export class Attention {
  /** Seconds watched, and when each kind of thing was last told of. */
  private clock = 0;
  private readonly told = new Map<EventKind, number>();
  private readonly seen: Set<EventKind>;
  private until = 0;
  private aimed = 0;
  /** How much of the mind is on the news just now, 0 to 1. */
  private level = 0;
  private since = 0;
  /** Seconds by which the average pace has been fallen behind, or got ahead of if below nought. */
  private behind = 0;

  constructor(events: readonly ChronicleEvent[] = []) {
    this.seen = seenKinds(events);
  }

  /** Takes in what has just happened. Returns the one thing time slows for, or null. */
  hear(events: readonly ChronicleEvent[]): ChronicleEvent | null {
    let best: ChronicleEvent | null = null;
    let most = 0;
    for (const event of events) {
      const first = counts(event) && !this.seen.has(event.kind);
      if (counts(event)) this.seen.add(event.kind);
      const worth = worthOf(event, first);
      if (worth === COLOUR && (this.since < COLOUR_AFTER || event.cell < 0)) continue;
      const ago = this.clock - (this.told.get(event.kind) ?? -Infinity);
      const fresh = first || event.fork || event.act ? 1 : Math.min(1, ago / (event.importance === 3 ? STALE_GREAT : STALE));
      // Of two as great, the one that can be shown somewhere.
      const weight = worth * fresh + (event.cell >= 0 ? 0.01 : 0);
      if (worth * fresh < NEWS * this.crowded || weight <= most) continue;
      best = event;
      most = weight;
    }
    if (!best) return null;
    this.told.set(best.kind, this.clock);
    this.linger((LINGER[0] + (LINGER[1] - LINGER[0]) * Math.min(1, most)) / this.crowded / this.young, most);
    return best;
  }

  /** Takes in what happened while time went at some other pace: it is not news any more. */
  pass(events: readonly ChronicleEvent[]): void {
    for (const event of events) if (counts(event)) this.seen.add(event.kind);
  }

  /** Time stays slow for so many seconds from now, whatever happens. */
  linger(seconds: number, how = 1): void {
    this.aimed = this.clock < this.until ? Math.max(this.aimed, Math.min(1, how)) : Math.min(1, how);
    this.until = Math.max(this.until, this.clock + seconds);
    this.since = 0;
  }

  /** So many seconds were spent looking at something while time stood still: some of it is made up for. */
  lost(seconds: number): void {
    this.behind = clamp(this.behind + seconds, -AHEAD, BEHIND);
  }

  private get young(): number {
    return this.seen.has('state') && this.seen.has('war') ? 1 : YOUNG;
  }

  /** How much there is to see beyond what there is time for: 1 as a rule, more in an age with news every few seconds. */
  private get crowded(): number {
    return 1 + Math.max(0, this.behind) / CROWDED;
  }

  /** Years a second over the next `dt` seconds, where the average pace is `average`. */
  rate(average: number, dt: number): number {
    this.clock += dt;
    const busy = this.clock < this.until;
    const aim = busy ? this.aimed : 0;
    this.level += (aim - this.level) * (1 - Math.exp(-dt / (aim > this.level ? SLOWS : QUICKENS)));
    if (!busy) this.since += dt;
    const bored = clamp((this.since - PATIENCE) / ROUSED, 0, 1);
    const quick = Math.min(FASTEST, this.young * average * clamp(1.3 + this.behind / 25, 0.75, 3.2) * (1 + bored * 2));
    const slow = Math.min(quick, 0.35 * average ** 0.6);
    const rate = quick * (slow / quick) ** this.level;
    this.behind = clamp(this.behind + dt * (1 - rate / average), -AHEAD, BEHIND);
    return rate;
  }
}
