import {
  applyMove, DRAW_QUIET_PLIES, evaluate, legalMoves, moveToString, sameMove, scoreToProbability, WIN,
  type Move, type State,
} from '../engine/checkers';
import type { Agent, Candidate, Decision, SearchInfo, ThinkOptions } from './types';
import { fmtInt, fmtScore, now, pick, throttle } from './util';

const INF = 1e9;
const QUIESCENCE_LIMIT = 8; // extra plies allowed for forced captures past the depth limit

function candidatesFrom(scores: { move: Move; score: number; bound?: boolean }[]): Candidate[] {
  // Moves that alpha-beta only proved "no better than the best" (bounds) sort
  // after exact scores and get a faint bar: the search didn't measure them.
  const sorted = [...scores].sort((a, b) => b.score - a.score || Number(!!a.bound) - Number(!!b.bound));
  const exact = sorted.filter(s => !s.bound);
  const best = sorted[0].score;
  const worst = exact[exact.length - 1].score;
  return sorted.map(s => ({
    move: s.move,
    weight: s.bound ? 0.08 : best === worst ? 1 : Math.max(0.05, (s.score - worst) / (best - worst)),
    label: (s.bound ? '≤ ' : '') + fmtScore(s.score),
    value: s.bound ? null : scoreToProbability(s.score),
  }));
}

const pvText = (pv: Move[]) => pv.slice(0, 6).map(moveToString).join(' ');

/**
 * Textbook minimax (written as negamax) to a fixed depth, with no pruning:
 * every position up to `depth` moves ahead is visited.
 */
export class MinimaxAgent implements Agent {
  private nodes = 0;
  /** Score of the move it played, from its own side (for tests). */
  lastScore = 0;
  constructor(private depth: number) {}

  private search(s: State, depth: number, ply: number, pv: Move[][]): number {
    this.nodes++;
    pv[ply] = [];
    const moves = legalMoves(s);
    if (moves.length === 0) return -(WIN - ply);
    if (s.quiet >= DRAW_QUIET_PLIES) return 0;
    if (depth === 0) return evaluate(s);
    let best = -INF;
    for (const m of moves) {
      const v = -this.search(applyMove(s, m), depth - 1, ply + 1, pv);
      if (v > best) {
        best = v;
        pv[ply] = [m, ...(pv[ply + 1] ?? [])];
      }
    }
    return best;
  }

  choose(state: State, { rng = Math.random, onProgress }: ThinkOptions = {}): Decision {
    const t0 = now();
    this.nodes = 0;
    const tick = throttle(150);
    const moves = legalMoves(state);
    const scores: { move: Move; score: number; pv: Move[] }[] = [];
    for (const m of moves) {
      const pv: Move[][] = [];
      const score = -this.search(applyMove(state, m), this.depth - 1, 1, pv);
      scores.push({ move: m, score, pv: [m, ...(pv[1] ?? [])] });
      if (onProgress) tick(() => onProgress(this.info(scores, t0, null)));
    }
    const best = Math.max(...scores.map(s => s.score));
    const choice = pick(scores.filter(s => s.score === best), rng);
    this.lastScore = best;
    return { move: choice.move, elapsed: now() - t0, info: this.info(scores, t0, choice) };
  }

  private info(scores: { move: Move; score: number; pv: Move[] }[], t0: number,
    choice: { move: Move; score: number; pv: Move[] } | null): SearchInfo {
    const elapsed = now() - t0;
    const best = choice ?? scores.reduce((a, b) => (b.score > a.score ? b : a));
    return {
      estimate: scoreToProbability(best.score),
      candidates: candidatesFrom(scores),
      pv: best.pv,
      stats: [
        ['depth', `${this.depth} plies`],
        ['positions', fmtInt(this.nodes)],
        ['speed', `${fmtInt(this.nodes / Math.max(elapsed, 1) * 1000)}/s`],
      ],
      summary: choice
        ? `looked at every line ${this.depth} plies deep (${fmtInt(this.nodes)} positions). ${moveToString(choice.move)} is worth ${fmtScore(choice.score)} if both sides play the expected line: ${pvText(choice.pv)}.`
        : `searching… ${scores.length} move${scores.length === 1 ? '' : 's'} scored so far.`,
    };
  }
}

class Timeout extends Error {}

/**
 * Minimax with alpha-beta pruning, iterative deepening and move ordering.
 * It searches 1 ply deep, then 2, then 3… until its time runs out, and keeps
 * the answer from the deepest search it finished. Forced captures at the
 * horizon are searched out (quiescence) so it doesn't stop mid-exchange.
 */
export class AlphaBetaAgent implements Agent {
  private nodes = 0;
  private deadline = 0;
  private canStop = false;
  private pv: Move[][] = [];
  private killers: (Move | undefined)[] = [];

  /** Score and depth of the last finished search (for tests). */
  lastScore = 0;
  lastDepth = 0;

  /**
   * @param quiescence keep searching forced captures past the depth limit.
   *   Turning it off makes the result identical to plain minimax at the same depth.
   */
  constructor(private timeMs: number, private maxDepth = 40, private quiescence = true) {}

  private order(moves: Move[], ply: number) {
    const killer = this.killers[ply];
    const rank = (m: Move) => (killer && sameMove(m, killer) ? 1000 : 0) + m.caps.length;
    return moves.sort((a, b) => rank(b) - rank(a));
  }

  private search(s: State, depth: number, ply: number, alpha: number, beta: number): number {
    this.nodes++;
    if (this.canStop && (this.nodes & 1023) === 0 && now() > this.deadline) throw new Timeout();
    this.pv[ply] = [];
    const moves = legalMoves(s);
    if (moves.length === 0) return -(WIN - ply);
    if (s.quiet >= DRAW_QUIET_PLIES) return 0;
    if (depth <= 0 && (!this.quiescence || moves[0].caps.length === 0 || depth <= -QUIESCENCE_LIMIT)) return evaluate(s);

    let best = -INF;
    for (const m of this.order(moves, ply)) {
      const v = -this.search(applyMove(s, m), depth - 1, ply + 1, -beta, -alpha);
      if (v > best) {
        best = v;
        if (v > alpha) {
          alpha = v;
          this.pv[ply] = [m, ...(this.pv[ply + 1] ?? [])];
        }
      }
      if (alpha >= beta) {
        if (m.caps.length === 0) this.killers[ply] = m;
        break;
      }
    }
    return best;
  }

  choose(state: State, { onProgress }: ThinkOptions = {}): Decision {
    const t0 = now();
    this.deadline = t0 + this.timeMs;
    this.nodes = 0;
    this.killers = [];
    let rootMoves = legalMoves(state);
    let done: { depth: number; scores: { move: Move; score: number; bound: boolean }[]; pv: Move[] } | null = null;

    for (let depth = 1; depth <= this.maxDepth; depth++) {
      this.canStop = depth > 1; // always finish the 1-ply search
      try {
        const scores: { move: Move; score: number; bound: boolean }[] = [];
        let alpha = -INF;
        let pv: Move[] = [];
        for (const m of rootMoves) {
          this.pv = [];
          const v = -this.search(applyMove(state, m), depth - 1, 1, -INF, -alpha);
          const bound = scores.length > 0 && v <= alpha;
          scores.push({ move: m, score: v, bound });
          if (v > alpha) {
            alpha = v;
            pv = [m, ...(this.pv[1] ?? [])];
          }
        }
        done = { depth, scores, pv };
        // search the best moves first next time; that makes the cutoffs bite
        const order = [...scores].sort((a, b) => b.score - a.score).map(s => s.move);
        rootMoves = order;
        if (onProgress) onProgress(this.info(done, t0, false));
        if (rootMoves.length === 1 || Math.abs(alpha) >= WIN - 1000) break; // forced, or the result is known
        if (now() > this.deadline) break;
      } catch (e) {
        if (e instanceof Timeout) break;
        throw e;
      }
    }

    const final = done!;
    const best = final.scores.reduce((a, b) => (b.score > a.score ? b : a));
    this.lastScore = best.score;
    this.lastDepth = final.depth;
    return { move: best.move, elapsed: now() - t0, info: this.info(final, t0, true) };
  }

  private info(done: { depth: number; scores: { move: Move; score: number; bound: boolean }[]; pv: Move[] },
    t0: number, final: boolean): SearchInfo {
    const elapsed = now() - t0;
    const best = done.scores.reduce((a, b) => (b.score > a.score ? b : a));
    return {
      estimate: scoreToProbability(best.score),
      candidates: candidatesFrom(done.scores),
      pv: done.pv,
      stats: [
        ['depth reached', `${done.depth} plies`],
        ['positions', fmtInt(this.nodes)],
        ['speed', `${fmtInt(this.nodes / Math.max(elapsed, 1) * 1000)}/s`],
      ],
      summary: final
        ? `searched ${done.depth} plies deep in ${fmtInt(elapsed)} ms (${fmtInt(this.nodes)} positions). ${moveToString(best.move)} is worth ${fmtScore(best.score)}; expected line: ${pvText(done.pv)}.`
        : `finished depth ${done.depth}; best so far ${moveToString(best.move)} (${fmtScore(best.score)}). going deeper…`,
    };
  }
}
