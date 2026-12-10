/**
 * The page's sound: on or off and how loud (remembered), waiting for the first click or key before
 * anything may play, quiet while the tab is hidden. Where there is no Web Audio all of it does
 * nothing.
 */
import type { SoundName } from './bank.ts';
import { Buffers } from './buffers.ts';
import { Engine } from './engine.ts';
import { Ear, type Listening } from './listen.ts';
import { soundscape } from './mix.ts';
import { SILENT } from './scape.ts';

const KEY = 'hearth2.sound';
/** Milliseconds between one look at the view and the next. */
const EVERY = 70;

export type Cue = Extract<SoundName, `cue:${string}`> extends `cue:${infer K}` ? K : never;

export class Sound {
  muted = false;
  volume = 0.7;
  private context: AudioContext | null = null;
  private engine: Engine | null = null;
  private readonly ear = new Ear();
  private readonly listeners = new Set<() => void>();
  private last = 0;
  private resting: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { muted?: unknown; volume?: unknown } | null;
      if (saved) {
        this.muted = saved.muted === true;
        if (typeof saved.volume === 'number' && saved.volume >= 0 && saved.volume <= 1) this.volume = saved.volume;
      }
    } catch {
      // No storage: the choice lasts as long as the page.
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify({ muted: this.muted, volume: this.volume }));
    } catch {
      // As above.
    }
    for (const listener of [...this.listeners]) listener();
  }

  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    this.settle();
    this.changed();
  }

  toggle(): void {
    this.setMuted(!this.muted);
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    // Turning it up is asking to hear it.
    if (this.volume > 0) this.muted = false;
    this.settle();
    this.changed();
  }

  /** Whether sound should be coming out now. */
  private get wanted(): boolean {
    return !this.muted && !(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  }

  /** Fades out and lets the sound card rest, or wakes it and fades in. */
  private settle(): void {
    const { context, engine } = this;
    if (!context || !engine) return;
    clearTimeout(this.resting);
    if (this.wanted) {
      void context.resume().catch(() => {});
      engine.setVolume(this.volume);
    } else {
      engine.setVolume(0);
      this.resting = setTimeout(() => {
        if (!this.wanted) void context.suspend().catch(() => {});
      }, 250);
    }
  }

  /** The user has clicked or typed, which is when a browser lets sound begin. */
  wake = (): void => {
    if (this.context) {
      if (this.wanted && this.context.state !== 'running') this.settle();
      return;
    }
    if (this.muted || typeof AudioContext === 'undefined') return;
    try {
      const context = new AudioContext({ latencyHint: 'interactive' });
      let worker: Worker | null = null;
      try {
        worker = new Worker(new URL('./buffers.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        // Then sounds are made here, a few milliseconds each.
      }
      this.context = context;
      this.engine = new Engine(context, new Buffers(context, worker));
      this.engine.setVolume(0, context.currentTime);
      this.settle();
    } catch {
      this.context = null;
      this.engine = null;
    }
  };

  /** Listens for the first gesture and for the tab being hidden. Returns how to stop. */
  listen(): () => void {
    const hidden = () => this.settle();
    window.addEventListener('pointerdown', this.wake, true);
    window.addEventListener('keydown', this.wake, true);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('pointerdown', this.wake, true);
      window.removeEventListener('keydown', this.wake, true);
      document.removeEventListener('visibilitychange', hidden);
      this.dispose();
    };
  }

  /** One frame of the page: what the view shows is what is heard. */
  frame(now: number, source: Listening | null): void {
    const { context, engine } = this;
    if (!context || !engine || context.state !== 'running' || !this.wanted || now - this.last < EVERY) return;
    this.last = now;
    engine.update(source ? soundscape(this.ear.view(source, now)) : SILENT, context.currentTime);
  }

  /** The user used a power. `weight` below 1 makes it smaller and higher, above 1 larger and lower. */
  cue(kind: Cue, weight = 1): void {
    if (this.context?.state !== 'running' || !this.wanted) return;
    this.engine?.cue(`cue:${kind}`, 1 / weight);
  }

  /** What is going on inside, for looking at from outside. */
  get stats() {
    return this.engine ? { state: this.context!.state, ...this.engine.stats } : null;
  }

  dispose(): void {
    clearTimeout(this.resting);
    this.engine?.buffers.dispose();
    void this.context?.close().catch(() => {});
    this.context = null;
    this.engine = null;
  }
}
