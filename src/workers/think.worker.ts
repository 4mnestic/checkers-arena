// Runs one agent's search off the main thread, streaming progress reports.
import { createAgent, type AgentSpec, type SearchInfo } from '../agents';
import type { Move, State } from '../engine/checkers';

export interface ThinkRequest { id: number; spec: AgentSpec; state: State }
export type ThinkReply =
  | { type: 'progress'; id: number; info: SearchInfo }
  | { type: 'done'; id: number; move: Move; info: SearchInfo; elapsed: number };

self.onmessage = (e: MessageEvent<ThinkRequest>) => {
  const { id, spec, state } = e.data;
  const post = (msg: ThinkReply) => (self as unknown as Worker).postMessage(msg);
  const d = createAgent(spec).choose(state, { onProgress: info => post({ type: 'progress', id, info }) });
  post({ type: 'done', id, move: d.move, info: d.info, elapsed: d.elapsed });
};
