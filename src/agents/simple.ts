import { applyMove, evaluate, legalMoves, moveToString, scoreToProbability, type State } from '../engine/checkers';
import type { Agent, Candidate, ThinkOptions } from './types';
import { fmtScore, now, pick } from './util';

/** Picks any legal move at random. The baseline every other agent should crush. */
export class RandomAgent implements Agent {
  choose(state: State, { rng = Math.random }: ThinkOptions = {}) {
    const t0 = now();
    const moves = legalMoves(state);
    const move = pick(moves, rng);
    const candidates: Candidate[] = moves.map(m => ({ move: m, weight: 1 / moves.length, label: 'coin flip', value: null }));
    return {
      move,
      elapsed: now() - t0,
      info: {
        estimate: null,
        candidates,
        stats: [['legal moves', String(moves.length)]] as [string, string][],
        summary: `picked ${moveToString(move)} at random out of ${moves.length} legal move${moves.length === 1 ? '' : 's'}.`,
      },
    };
  }
}

/** Looks one move ahead: plays whatever leaves the best position right now. */
export class GreedyAgent implements Agent {
  choose(state: State, { rng = Math.random }: ThinkOptions = {}) {
    const t0 = now();
    const moves = legalMoves(state);
    const scored = moves.map(m => ({ move: m, score: -evaluate(applyMove(state, m)) }));
    const best = Math.max(...scored.map(s => s.score));
    const move = pick(scored.filter(s => s.score === best), rng).move;
    const lo = Math.min(...scored.map(s => s.score));
    const candidates: Candidate[] = scored
      .sort((a, b) => b.score - a.score)
      .map(s => ({
        move: s.move,
        weight: best === lo ? 1 : (s.score - lo) / (best - lo),
        label: fmtScore(s.score),
        value: scoreToProbability(s.score),
      }));
    return {
      move,
      elapsed: now() - t0,
      info: {
        estimate: scoreToProbability(best),
        candidates,
        stats: [['positions looked at', String(moves.length)]] as [string, string][],
        summary: `${moveToString(move)} leaves the best-looking board (${fmtScore(best)}), ignoring any reply.`,
      },
    };
  }
}
