import { createAgent, type AgentSpec } from '../agents';
import { applyMove, initialState, legalMoves, result, type Move, type Result, type State } from './checkers';

export const MAX_GAME_PLIES = 300; // safety net; the 40-move rule normally ends long games first

export interface GameRecord {
  result: Exclude<Result, null>; // 1 blue won, 2 white won, 0 draw
  plies: number;
  /** total thinking time in ms, per player */
  time: [number, number];
}

/** Play one full game. `blue` moves first. `onMove` sees the position after every move. */
export function playGame(
  blue: AgentSpec, white: AgentSpec, rng: () => number = Math.random,
  onMove?: (after: State, move: Move) => void,
): GameRecord {
  const agents = [createAgent(blue), createAgent(white)];
  const time: [number, number] = [0, 0];
  let s = initialState();
  for (;;) {
    const moves = legalMoves(s);
    const r = result(s, moves);
    if (r !== null) return { result: r, plies: s.plies, time };
    if (s.plies >= MAX_GAME_PLIES) return { result: 0, plies: s.plies, time };
    const i = s.turn - 1;
    const d = agents[i].choose(s, { rng });
    time[i] += d.elapsed;
    s = applyMove(s, d.move);
    onMove?.(s, d.move);
  }
}

/** Elo difference implied by a score fraction (wins + draws/2) / games. */
export function eloDiff(score: number) {
  const s = Math.min(Math.max(score, 0.001), 0.999);
  return -400 * Math.log10(1 / s - 1);
}
