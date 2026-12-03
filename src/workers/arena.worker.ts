// Plays whole games between two agents, one at a time, and reports each result.
import type { AgentSpec } from '../agents';
import { playGame, type GameRecord } from '../engine/match';

export interface ArenaJob { index: number; blue: AgentSpec; white: AgentSpec }
export interface ArenaResult { index: number; record: GameRecord }

self.onmessage = (e: MessageEvent<ArenaJob>) => {
  const { index, blue, white } = e.data;
  const record = playGame(blue, white);
  (self as unknown as Worker).postMessage({ index, record } satisfies ArenaResult);
};
