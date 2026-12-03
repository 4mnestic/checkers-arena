import { describe, expect, it } from 'vitest';
import { createAgent, type AgentSpec } from '../src/agents';
import { MctsAgent } from '../src/agents/mcts';
import { AlphaBetaAgent, MinimaxAgent } from '../src/agents/minimax';
import { seededRng } from '../src/agents/util';
import { initialState, legalMoves, moveToString, type Board, type Player, type State } from '../src/engine/checkers';
import { eloDiff, playGame } from '../src/engine/match';

function position(pieces: Record<number, number>, turn: Player = 1): State {
  const board: Board = new Array(64).fill(0);
  for (const [num, piece] of Object.entries(pieces)) {
    const n = Number(num) - 1;
    const row = n >> 2;
    board[row * 8 + (n & 3) * 2 + (row % 2 === 0 ? 1 : 0)] = piece;
  }
  return { board, turn, plies: 0, quiet: 0 };
}

// Blue's last man is on 30, against a white king on 12 and a man on 18.
// 30-26 loses in 4: white's winning replies are quiet moves, not forced
// captures, so an agent only avoids it if it expects white to find them.
// The original Python MCTS credited every node from the root player's point
// of view (as if white would help blue) and picks 30-26 here.
const trap = () => position({ 30: 1, 12: 4, 18: 2 });
const SAFE = '30-25';

describe('search agents expect the opponent to play well', () => {
  it('minimax', () => {
    expect(moveToString(new MinimaxAgent(5).choose(trap(), { rng: seededRng(1) }).move)).toBe(SAFE);
  });
  it('alpha-beta', () => {
    expect(moveToString(new AlphaBetaAgent(200).choose(trap()).move)).toBe(SAFE);
  });
  it.each([0, 1, 2])('mcts, seed %i', seed => {
    const agent = new MctsAgent(1e9, Infinity, 3000);
    expect(moveToString(agent.choose(trap(), { rng: seededRng(seed) }).move)).toBe(SAFE);
  });
  it('mcts + eval', () => {
    const agent = new MctsAgent(1e9, 6, 3000);
    expect(moveToString(agent.choose(trap(), { rng: seededRng(1) }).move)).toBe(SAFE);
  });
});

describe('agents', () => {
  it('always return a legal move with a report', () => {
    const s = initialState();
    const specs: AgentSpec[] = [
      { kind: 'random', level: 0 }, { kind: 'greedy', level: 0 }, { kind: 'minimax', level: 2 },
      { kind: 'alphabeta', level: 30 }, { kind: 'mcts', level: 30 }, { kind: 'mcts-eval', level: 30 },
    ];
    for (const spec of specs) {
      const d = createAgent(spec).choose(s, { rng: seededRng(2) });
      expect(legalMoves(s).map(moveToString)).toContain(moveToString(d.move));
      expect(d.info.candidates.length).toBeGreaterThan(0);
      expect(d.info.summary.length).toBeGreaterThan(10);
    }
  });

  it('play a forced move without searching', () => {
    const s = position({ 22: 1, 18: 2, 1: 2 });
    const d = createAgent({ kind: 'mcts', level: 5000 }).choose(s);
    expect(moveToString(d.move)).toBe('22x15');
    expect(d.elapsed).toBeLessThan(50);
  });

  it('alpha-beta finds the same best score as minimax, with fewer positions', () => {
    const s = initialState();
    const mm = new MinimaxAgent(4).choose(s, { rng: seededRng(3) });
    const ab = new AlphaBetaAgent(60_000, 4).choose(s);
    const best = (labels: string[]) => labels[0];
    expect(best(ab.info.candidates.map(c => c.label))).toBe(best(mm.info.candidates.map(c => c.label)));
    const positions = (d: typeof mm) => Number(d.info.stats.find(([k]) => k === 'positions')![1].replace(/,/g, ''));
    expect(positions(ab)).toBeLessThan(positions(mm));
  });
});

describe('matches', () => {
  it('search agents beat random', () => {
    const rng = seededRng(4);
    let score = 0;
    for (let g = 0; g < 4; g++) {
      const r = playGame({ kind: 'alphabeta', level: 20 }, { kind: 'random', level: 0 }, rng);
      score += r.result === 1 ? 1 : r.result === 0 ? 0.5 : 0;
    }
    expect(score).toBeGreaterThanOrEqual(3.5);
  }, 30_000);

  it('elo difference is symmetric', () => {
    expect(eloDiff(0.5)).toBeCloseTo(0);
    expect(eloDiff(0.75)).toBeCloseTo(-eloDiff(0.25));
  });
});
