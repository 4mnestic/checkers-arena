import type { AgentSpec, SearchInfo } from '../agents';
import type { Move, State } from '../engine/checkers';
import type { ThinkReply, ThinkRequest } from '../workers/think.worker';

export interface ThinkResult { move: Move; info: SearchInfo; elapsed: number }

/** Asks a worker to pick a move. `cancel()` throws the search away. */
export class Thinker {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending: { id: number; reject: (e: Error) => void } | null = null;

  private get w() {
    if (!this.worker) this.worker = new Worker(new URL('../workers/think.worker.ts', import.meta.url), { type: 'module' });
    return this.worker;
  }

  think(spec: AgentSpec, state: State, onProgress?: (info: SearchInfo) => void): Promise<ThinkResult> {
    this.cancel();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending = { id, reject };
      const w = this.w;
      w.onmessage = (e: MessageEvent<ThinkReply>) => {
        const msg = e.data;
        if (msg.id !== id) return;
        if (msg.type === 'progress') onProgress?.(msg.info);
        else {
          this.pending = null;
          resolve({ move: msg.move, info: msg.info, elapsed: msg.elapsed });
        }
      };
      w.postMessage({ id, spec, state } satisfies ThinkRequest);
    });
  }

  /** Stop the current search, if any. The worker is replaced, since a search can't be interrupted. */
  cancel() {
    if (!this.pending) return;
    this.pending.reject(new Cancelled());
    this.pending = null;
    this.worker?.terminate();
    this.worker = null;
  }

  get busy() { return this.pending !== null; }
}

export class Cancelled extends Error {}
