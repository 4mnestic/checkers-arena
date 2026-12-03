// Plays whole games between two agents, one at a time. While a game runs it
// reports the position a few times a second, so the arena can show it live.
import type { AgentSpec } from '../agents';
import type { Board, Move } from '../engine/checkers';
import { playGame, type GameRecord } from '../engine/match';

export interface ArenaJob { index: number; blue: AgentSpec; white: AgentSpec }
export type ArenaMessage =
  | { type: 'move'; index: number; board: Board; plies: number; move: Move }
  | { type: 'done'; index: number; record: GameRecord; board: Board; move: Move | null };

const UPDATE_MS = 80; // fast agents make hundreds of moves a second; no need to send them all

self.onmessage = (e: MessageEvent<ArenaJob>) => {
  const { index, blue, white } = e.data;
  const post = (msg: ArenaMessage) => (self as unknown as Worker).postMessage(msg);
  let lastSent = 0;
  let latest: { board: Board; move: Move | null } = { board: [], move: null };
  const record = playGame(blue, white, Math.random, (after, move) => {
    latest = { board: after.board, move };
    const now = performance.now();
    if (now - lastSent < UPDATE_MS) return;
    lastSent = now;
    post({ type: 'move', index, board: after.board, plies: after.plies, move });
  });
  post({ type: 'done', index, record, ...latest });
};
