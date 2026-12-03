import { describe, expect, it } from 'vitest';
import {
  applyMove, DRAW_QUIET_PLIES, initialState, legalMoves, moveToString, result, squareNumber,
  type Board, type Player, type State,
} from '../src/engine/checkers';

// Build a position from (square number 1-32 -> piece) pairs.
function position(pieces: Record<number, number>, turn: Player = 1, quiet = 0): State {
  const board: Board = new Array(64).fill(0);
  for (const [num, piece] of Object.entries(pieces)) {
    const n = Number(num) - 1;
    const row = n >> 2;
    const col = (n & 3) * 2 + (row % 2 === 0 ? 1 : 0);
    board[row * 8 + col] = piece;
  }
  return { board, turn, plies: 0, quiet };
}

const names = (s: State) => legalMoves(s).map(moveToString).sort();

describe('notation', () => {
  it('numbers the dark squares 1-32 from the top left', () => {
    expect(squareNumber(1)).toBe(1); // row 0, col 1
    expect(squareNumber(8)).toBe(5); // row 1, col 0
    expect(squareNumber(62)).toBe(32); // row 7, col 6
  });
  it('round-trips through the test helper', () => {
    const s = position({ 1: 2, 5: 2, 32: 1 });
    expect(s.board[1]).toBe(2);
    expect(s.board[8]).toBe(2);
    expect(s.board[62]).toBe(1);
  });
});

describe('opening position', () => {
  it('has 12 pieces a side and 7 moves for blue', () => {
    const s = initialState();
    expect(s.board.filter(p => p === 1)).toHaveLength(12);
    expect(s.board.filter(p => p === 2)).toHaveLength(12);
    expect(legalMoves(s)).toHaveLength(7);
    expect(names(s)).toEqual(['21-17', '22-17', '22-18', '23-18', '23-19', '24-19', '24-20']);
  });
});

describe('captures', () => {
  it('are mandatory', () => {
    // blue man on 22, white man on 18: blue must jump 22x15
    const s = position({ 22: 1, 18: 2, 29: 1 });
    expect(names(s)).toEqual(['22x15']);
  });

  it('chain into multi-jumps that must be finished', () => {
    const s = position({ 26: 1, 22: 2, 14: 2, 1: 2 });
    expect(names(s)).toEqual(['26x17x10']);
    const next = applyMove(s, legalMoves(s)[0]);
    expect(next.board.filter(p => p === 2)).toHaveLength(1);
  });

  it('offer every branch of a multi-jump', () => {
    const s = position({ 26: 1, 22: 2, 23: 2, 14: 2, 15: 2, 1: 2 });
    expect(names(s)).toEqual(['26x17x10', '26x19x10']);
  });

  it('cannot jump the same piece twice', () => {
    // a king that could loop around one piece must stop
    const s = position({ 22: 3, 18: 2 });
    expect(names(s)).toEqual(['22x15']);
  });

  it('end the turn when a man is crowned', () => {
    // blue man jumps onto the back row; it could keep going as a king, but may not
    // 11x2 crowns on square 2; a king there could go on to jump 6, but the turn is over
    const s = position({ 11: 1, 7: 2, 6: 2, 20: 2 });
    expect(names(s)).toEqual(['11x2']);
    const next = applyMove(s, legalMoves(s)[0]);
    expect(next.board[3]).toBe(3); // crowned
    expect(next.board.filter(p => p === 2)).toHaveLength(2);
  });
});

describe('kings', () => {
  it('move backward as well as forward', () => {
    const s = position({ 18: 3 }, 1);
    expect(names(s)).toEqual(['18-14', '18-15', '18-22', '18-23']);
  });

  it('are made when a man reaches the far row', () => {
    const s = position({ 5: 1, 32: 2 });
    const next = applyMove(s, legalMoves(s)[0]);
    expect(next.board.some(p => p === 3)).toBe(true);
  });
});

describe('game end', () => {
  it('is a loss for a side with no pieces', () => {
    expect(result(position({ 18: 1 }, 2))).toBe(1);
  });

  it('is a loss for a side that is blocked', () => {
    // a white man on the bottom row can never move again
    const s = position({ 29: 2, 32: 1 }, 2);
    expect(legalMoves(s)).toHaveLength(0);
    expect(result(s)).toBe(1);
  });

  it('is a draw after 40 moves each without a capture or man move', () => {
    expect(result(position({ 18: 3, 1: 4 }, 1, DRAW_QUIET_PLIES))).toBe(0);
    expect(result(position({ 18: 3, 1: 4 }, 1, DRAW_QUIET_PLIES - 1))).toBe(null);
  });

  it('resets the draw counter on a man move but not a king move', () => {
    const s = position({ 18: 3, 25: 1, 1: 4 }, 1, 10);
    const kingMove = legalMoves(s).find(m => s.board[m.path[0]] === 3)!;
    const manMove = legalMoves(s).find(m => s.board[m.path[0]] === 1)!;
    expect(applyMove(s, kingMove).quiet).toBe(11);
    expect(applyMove(s, manMove).quiet).toBe(0);
  });
});
