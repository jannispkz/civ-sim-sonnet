/** Messages between the page (client.ts) and the worker that runs the history (host.ts). */
import type { Act, ActPreview, ActResult, Checkpoint, ChronicleEvent, HistoryStatus, Mode, Notable, Obituary, Pace, PlaceContext, StatsSample, TeachOption, Watching, WorldSnapshot } from '../shared/world.ts';

export type Request =
  | { type: 'start'; seed: string; mode?: Mode; saved?: Uint8Array }
  | ({ type: 'pace'; pace: Pace } & Watching)
  | { type: 'advance'; id: number; year: number }
  /** Like `advance`, but `halt` may stop it on the way. With `moments` it also stops at the next thing worth seeing, and answers with it. */
  | { type: 'seek'; id: number; year: number; moments?: boolean }
  | { type: 'halt' }
  | { type: 'place'; id: number; cell: number }
  | { type: 'somewhere'; id: number; salt: number }
  | { type: 'notable'; id: number; notable: number }
  | { type: 'obituary'; id: number; polity: number }
  | { type: 'save'; id: number }
  | { type: 'act'; id: number; act: Act }
  | { type: 'preview'; id: number; act: Act }
  | { type: 'teachable'; id: number; cell: number }
  | { type: 'fingerprint'; id: number };

export type Reply =
  /** The world moved on, or its pace changed. The first one after `start` always carries a snapshot. */
  | { type: 'update'; status: HistoryStatus; snapshot?: WorldSnapshot; events?: ChronicleEvent[] }
  | { type: 'answer'; id: number; value: PlaceContext | ChronicleEvent | ActResult | ActPreview | TeachOption[] | Notable | Obituary | number | Uint8Array | { year: number; hash: number } | null }
  /** Statistics of the steps taken since the last of these. Sent before any update or answer that follows those steps. */
  | { type: 'samples'; samples: StatsSample[] }
  /** An engine save taken between two steps. */
  | ({ type: 'checkpoint' } & Checkpoint)
  /** `id` is absent when the worker could not start at all. */
  | { type: 'failed'; id?: number; message: string };

/** The part of a Worker the client needs, so that tests can hand in one of their own. */
export interface WorkerLike {
  postMessage(message: Request, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: { data: Reply }) => void): void;
  addEventListener(type: 'error', listener: (event: { message?: string }) => void): void;
  terminate(): void;
}
