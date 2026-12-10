/**
 * The sounds as buffers ready to play. Each is made the first time it is wanted: in a worker on the
 * page, so that no frame is held up, and on the spot where there is none (offline rendering).
 */
import { recipe, render, type SoundName } from './bank.ts';
import { RATE } from './dsp.ts';

export interface Order {
  name: SoundName;
  take: number;
}

export interface Delivery extends Order {
  channels: Float32Array[];
}

export class Buffers {
  private readonly made = new Map<SoundName, AudioBuffer[]>();
  private readonly asked = new Set<string>();
  private readonly waiting = new Map<string, ((buffer: AudioBuffer) => void)[]>();
  private last = new Map<SoundName, number>();

  constructor(private readonly context: BaseAudioContext, private readonly worker: Worker | null = null) {
    if (worker) worker.onmessage = (event: MessageEvent<Delivery>) => this.take(event.data);
  }

  private take({ name, take, channels }: Delivery): void {
    const buffer = this.context.createBuffer(channels.length, channels[0].length, RATE);
    for (let i = 0; i < channels.length; i++) buffer.getChannelData(i).set(channels[i]);
    let takes = this.made.get(name);
    if (!takes) this.made.set(name, (takes = []));
    takes[take] = buffer;
    const key = `${name}:${take}`;
    for (const then of this.waiting.get(key) ?? []) then(buffer);
    this.waiting.delete(key);
  }

  private ask(name: SoundName, take: number): void {
    const key = `${name}:${take}`;
    if (this.asked.has(key)) return;
    this.asked.add(key);
    if (this.worker) this.worker.postMessage({ name, take } satisfies Order);
    else this.take({ name, take, channels: render(name, take) });
  }

  /**
   * One take of a sound, not the same as the last time where there is a choice. Null while the
   * first is still being made.
   */
  get(name: SoundName, random: number): AudioBuffer | null {
    const count = recipe(name).variants ?? 1;
    let want = Math.floor(random * count) % count;
    if (count > 1 && want === this.last.get(name)) want = (want + 1) % count;
    this.ask(name, want);
    const takes = this.made.get(name);
    if (!takes) return null;
    // Until the one asked for is ready, any other will do.
    const got = takes[want] ? want : takes.findIndex(Boolean);
    this.last.set(name, got);
    return takes[got] ?? null;
  }

  /** Hands over a sound as soon as it exists. */
  when(name: SoundName, then: (buffer: AudioBuffer) => void): void {
    const ready = this.made.get(name)?.[0];
    if (ready) return then(ready);
    const key = `${name}:0`;
    this.waiting.set(key, [...(this.waiting.get(key) ?? []), then]);
    this.ask(name, 0);
  }

  get size(): number {
    let n = 0;
    for (const takes of this.made.values()) for (const buffer of takes) if (buffer) n += buffer.length * buffer.numberOfChannels;
    return n * 4;
  }

  dispose(): void {
    this.worker?.terminate();
    this.waiting.clear();
  }
}
