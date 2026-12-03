// Checks each agent against an independent reference, not against itself.
import { describe, expect, it } from 'vitest';
import { GreedyAgent } from '../src/agents/simple';
import { MctsAgent } from '../src/agents/mcts';
import { AlphaBetaAgent, MinimaxAgent } from '../src/agents/minimax';
import { seededRng } from '../src/agents/util';
import {
  applyMove, DRAW_QUIET_PLIES, evaluate, initialState, isDark, legalMoves, moveToString, other, WIN,
  type Board, type Player, type State,
} from '../src/engine/checkers';

// --- helpers ---

function perft(s: State, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of legalMoves(s)) n += perft(applyMove(s, m), depth - 1);
  return n;
}

/** Random legal-looking position: 1-6 pieces a side, no men on their crowning row. */
function randomPosition(rng: () => number, maxPieces = 6): State {
  const dark = [...Array(64).keys()].filter(isDark);
  for (;;) {
    const board: Board = new Array(64).fill(0);
    const pool = [...dark].sort(() => rng() - 0.5);
    const nb = 1 + Math.floor(rng() * maxPieces), nw = 1 + Math.floor(rng() * maxPieces);
    for (let i = 0; i < nb + nw; i++) {
      const blue = i < nb;
      const king = rng() < 0.25;
      board[pool[i]] = blue ? (king ? 3 : 1) : (king ? 4 : 2);
    }
    if (board.some((p, sq) => (p === 1 && sq < 8) || (p === 2 && sq >= 56))) continue;
    const s: State = { board, turn: rng() < 0.5 ? 1 : 2, plies: 0, quiet: 0 };
    if (legalMoves(s).length >= 2) return s;
  }
}

/** Same position with the board turned around and the colors swapped. */
function mirror(s: State): State {
  const swap = [0, 2, 1, 4, 3];
  const board = s.board.map((_, sq) => swap[s.board[63 - sq]]);
  return { board, turn: other(s.turn), plies: s.plies, quiet: s.quiet };
}

/**
 * Reference minimax in the plain max/min form (not negamax), scored for `root`.
 * With `extend`, forced captures are searched past the depth limit, up to 8 plies.
 */
function reference(s: State, depth: number, ply: number, root: Player, extend: boolean): number {
  const moves = legalMoves(s);
  const mine = s.turn === root;
  if (moves.length === 0) return mine ? -(WIN - ply) : WIN - ply;
  if (s.quiet >= DRAW_QUIET_PLIES) return 0;
  const stop = depth <= 0 && (!extend || moves[0].caps.length === 0 || depth <= -8);
  if (stop) return mine ? evaluate(s) : -evaluate(s);
  const values = moves.map(m => reference(applyMove(s, m), depth - 1, ply + 1, root, extend));
  return mine ? Math.max(...values) : Math.min(...values);
}

const rootValue = (s: State, depth: number, extend = false) =>
  Math.max(...legalMoves(s).map(m => reference(applyMove(s, m), depth - 1, 1, s.turn, extend)));

// --- rules ---

describe('move generation', () => {
  // Published perft counts for English draughts from the opening position.
  it.each([[1, 7], [2, 49], [3, 302], [4, 1469], [5, 7361], [6, 36768], [7, 179740]])(
    'perft(%i) = %i', (depth, count) => {
      expect(perft(initialState(), depth)).toBe(count);
    });

  it('is symmetric: swapping colors mirrors every move and the evaluation', () => {
    const rng = seededRng(11);
    for (let i = 0; i < 300; i++) {
      const s = randomPosition(rng);
      const m = mirror(s);
      const flip = (path: number[]) => path.map(sq => 63 - sq).join(',');
      expect(legalMoves(m).map(x => flip(x.path)).sort()).toEqual(legalMoves(s).map(x => x.path.join(',')).sort());
      expect(evaluate(m) + 0).toBe(evaluate(s) + 0); // + 0 turns -0 into 0
    }
  });
});

// --- agents ---

describe('greedy', () => {
  it('plays a move with the best one-ply score', () => {
    const rng = seededRng(12);
    for (let i = 0; i < 100; i++) {
      const s = randomPosition(rng);
      const d = new GreedyAgent().choose(s, { rng });
      expect(reference(applyMove(s, d.move), 0, 1, s.turn, false)).toBe(rootValue(s, 1));
    }
  });
});

describe('minimax', () => {
  it.each([1, 2, 3, 4])('matches the reference at depth %i', depth => {
    const rng = seededRng(100 + depth);
    for (let i = 0; i < 60; i++) {
      const s = randomPosition(rng);
      const agent = new MinimaxAgent(depth);
      const d = agent.choose(s, { rng });
      expect(agent.lastScore).toBe(rootValue(s, depth));
      expect(reference(applyMove(s, d.move), depth - 1, 1, s.turn, false)).toBe(agent.lastScore);
    }
  });
});

describe('alpha-beta', () => {
  it.each([1, 2, 3, 4, 5])('gives exactly the minimax score at depth %i (pruning loses nothing)', depth => {
    const rng = seededRng(200 + depth);
    for (let i = 0; i < 60; i++) {
      const s = randomPosition(rng);
      const agent = new AlphaBetaAgent(1e9, depth, false);
      const d = agent.choose(s);
      expect(agent.lastScore).toBe(rootValue(s, depth));
      // and the move it plays really is worth that much
      expect(reference(applyMove(s, d.move), depth - 1, 1, s.turn, false)).toBe(agent.lastScore);
    }
  });

  it.each([2, 3, 4])('with capture extension, matches the extended reference at depth %i', depth => {
    const rng = seededRng(300 + depth);
    for (let i = 0; i < 40; i++) {
      const s = randomPosition(rng);
      const agent = new AlphaBetaAgent(1e9, depth, true);
      agent.choose(s);
      expect(agent.lastScore).toBe(rootValue(s, depth, true));
    }
  });

  it('prefers the fastest win', () => {
    // a lone white man can be blocked in one move or chased for longer
    const rng = seededRng(13);
    let checked = 0;
    for (let i = 0; i < 400 && checked < 15; i++) {
      const s = randomPosition(rng, 4);
      const agent = new AlphaBetaAgent(1e9, 7, false);
      agent.choose(s);
      if (agent.lastScore < WIN - 1000) continue;
      checked++;
      const plies = WIN - agent.lastScore;
      // no move wins faster than the one it found
      expect(rootValue(s, plies)).toBe(agent.lastScore);
      if (plies > 1) expect(rootValue(s, plies - 1)).toBeLessThan(WIN - plies + 1);
    }
    expect(checked).toBeGreaterThan(5);
  });
});

describe('mcts', () => {
  // Small endgames where the exact search proves that some moves lose and others don't.
  function decisivePositions(seed: number, count: number) {
    const rng = seededRng(seed);
    const out: { s: State; safe: string[] }[] = [];
    while (out.length < count) {
      const s = randomPosition(rng, 3);
      const values = legalMoves(s).map(m => ({ m, v: reference(applyMove(s, m), 5, 1, s.turn, false) }));
      const losing = values.filter(x => x.v <= -(WIN - 1000));
      if (losing.length === 0 || losing.length === values.length) continue;
      out.push({ s, safe: values.filter(x => x.v > -(WIN - 1000)).map(x => moveToString(x.m)) });
    }
    return out;
  }

  it.each([
    ['random playouts', Infinity],
    ['evaluated playouts', 6],
  ])('avoids moves that lose by force (%s)', (_, rolloutPlies) => {
    const cases = decisivePositions(14, 30);
    let avoided = 0;
    cases.forEach(({ s, safe }, i) => {
      const d = new MctsAgent(1e9, rolloutPlies as number, 4000).choose(s, { rng: seededRng(i) });
      if (safe.includes(moveToString(d.move))) avoided++;
    });
    // sampling is noisy, but it should get nearly all of these
    expect(avoided).toBeGreaterThanOrEqual(27);
  }, 60_000);

  it('takes a win in one', () => {
    const rng = seededRng(15);
    let checked = 0;
    for (let i = 0; i < 40000 && checked < 20; i++) {
      const s = randomPosition(rng, 3);
      const wins = legalMoves(s).filter(m => legalMoves(applyMove(s, m)).length === 0);
      if (wins.length === 0 || wins.length === legalMoves(s).length) continue;
      checked++;
      const d = new MctsAgent(1e9, Infinity, 1500).choose(s, { rng: seededRng(i) });
      expect(legalMoves(applyMove(s, d.move))).toHaveLength(0);
    }
    expect(checked).toBe(20);
  });
});
