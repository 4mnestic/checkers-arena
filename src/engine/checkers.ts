// American checkers (English draughts) on an 8x8 board.
//
// The board is 64 squares, row 0 at the top. Pieces:
//   0 empty, 1 blue man, 2 white man, 3 blue king, 4 white king.
// Blue (player 1) starts on rows 5-7, moves up the board and moves first.
//
// Rules: captures are mandatory, a multi-jump must be finished, and a man
// that reaches the far row is crowned and its turn ends there. A side with
// no legal moves loses. The game is a draw after DRAW_QUIET_PLIES plies
// (40 moves each) without a capture or a man moving.

export type Player = 1 | 2;
export type Board = number[];
export type Result = 0 | 1 | 2 | null; // winner, 0 for a draw, null while playing

export interface Move {
  path: number[]; // squares visited, starting square first
  caps: number[]; // squares of captured pieces, in order
}

export interface State {
  board: Board;
  turn: Player;
  plies: number; // plies played so far
  quiet: number; // plies since the last capture or man move
}

export const DRAW_QUIET_PLIES = 80;

export const owner = (p: number): 0 | Player => (p === 0 ? 0 : p % 2 === 1 ? 1 : 2);
export const isKing = (p: number) => p > 2;
export const other = (player: Player): Player => (player === 1 ? 2 : 1);
export const rowOf = (sq: number) => sq >> 3;
export const colOf = (sq: number) => sq & 7;
export const isDark = (sq: number) => (rowOf(sq) + colOf(sq)) % 2 === 1;

export function initialBoard(): Board {
  const b = new Array(64).fill(0);
  for (let sq = 0; sq < 64; sq++) {
    if (!isDark(sq)) continue;
    if (rowOf(sq) < 3) b[sq] = 2;
    if (rowOf(sq) > 4) b[sq] = 1;
  }
  return b;
}

export const initialState = (): State => ({ board: initialBoard(), turn: 1, plies: 0, quiet: 0 });

const KING_DIRS: [number, number][] = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const BLUE_DIRS: [number, number][] = [[-1, -1], [-1, 1]];
const WHITE_DIRS: [number, number][] = [[1, -1], [1, 1]];

function directions(piece: number) {
  if (isKing(piece)) return KING_DIRS;
  return owner(piece) === 1 ? BLUE_DIRS : WHITE_DIRS;
}

export const promotes = (piece: number, sq: number) =>
  !isKing(piece) && ((owner(piece) === 1 && sq < 8) || (owner(piece) === 2 && sq >= 56));

// Captured pieces stay on the board until the move is over, so a piece can't
// be jumped twice and can't be landed on.
function jumpsFrom(b: Board, piece: number, sq: number, path: number[], caps: number[], out: Move[]) {
  const r = rowOf(sq), c = colOf(sq);
  const enemy = other(owner(piece) as Player);
  let extended = false;
  for (const [dr, dc] of directions(piece)) {
    const lr = r + 2 * dr, lc = c + 2 * dc;
    if (lr < 0 || lr > 7 || lc < 0 || lc > 7) continue;
    const mid = (r + dr) * 8 + c + dc, land = lr * 8 + lc;
    if (owner(b[mid]) !== enemy || caps.includes(mid) || b[land] !== 0) continue;
    extended = true;
    const nextPath = [...path, land], nextCaps = [...caps, mid];
    if (promotes(piece, land)) out.push({ path: nextPath, caps: nextCaps }); // crowning ends the turn
    else jumpsFrom(b, piece, land, nextPath, nextCaps, out);
  }
  if (!extended && caps.length) out.push({ path, caps });
}

export function legalMoves(s: State): Move[] {
  const b = s.board;
  const jumps: Move[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const piece = b[sq];
    if (owner(piece) !== s.turn) continue;
    b[sq] = 0; // lift the piece so it can pass back over its own square
    jumpsFrom(b, piece, sq, [sq], [], jumps);
    b[sq] = piece;
  }
  if (jumps.length) return jumps; // captures are mandatory

  const steps: Move[] = [];
  for (let sq = 0; sq < 64; sq++) {
    const piece = b[sq];
    if (owner(piece) !== s.turn) continue;
    const r = rowOf(sq), c = colOf(sq);
    for (const [dr, dc] of directions(piece)) {
      const nr = r + dr, nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && b[nr * 8 + nc] === 0) {
        steps.push({ path: [sq, nr * 8 + nc], caps: [] });
      }
    }
  }
  return steps;
}

export function applyMove(s: State, m: Move): State {
  const b = s.board.slice();
  const from = m.path[0], to = m.path[m.path.length - 1];
  let piece = b[from];
  const progress = m.caps.length > 0 || !isKing(piece);
  b[from] = 0;
  for (const sq of m.caps) b[sq] = 0;
  if (promotes(piece, to)) piece += 2;
  b[to] = piece;
  return { board: b, turn: other(s.turn), plies: s.plies + 1, quiet: progress ? 0 : s.quiet + 1 };
}

/** 1 or 2 for a winner, 0 for a draw, null while the game is still going. */
export function result(s: State, moves: Move[] = legalMoves(s)): Result {
  if (moves.length === 0) return other(s.turn);
  if (s.quiet >= DRAW_QUIET_PLIES) return 0;
  return null;
}

export function sameMove(a: Move, b: Move) {
  return a.path.length === b.path.length && a.path.every((sq, i) => sq === b.path[i]);
}

// --- notation: dark squares are numbered 1-32 from the top-left, row by row ---

export const squareNumber = (sq: number) => (sq >> 1) + 1;

export function moveToString(m: Move) {
  return m.path.map(squareNumber).join(m.caps.length ? 'x' : '-');
}

export function countPieces(b: Board) {
  const n = { men1: 0, kings1: 0, men2: 0, kings2: 0 };
  for (const p of b) {
    if (p === 1) n.men1++;
    else if (p === 2) n.men2++;
    else if (p === 3) n.kings1++;
    else if (p === 4) n.kings2++;
  }
  return n;
}

// --- evaluation ---

export const MAN = 100;
export const KING = 160;
export const WIN = 100000;

/**
 * Static evaluation from the point of view of the side to move, in
 * "hundredths of a man". Material dominates; small bonuses reward advancing
 * men, keeping the back row guarded and holding the center.
 */
export function evaluate(s: State): number {
  const b = s.board;
  let score = 0; // from blue's point of view
  for (let sq = 0; sq < 64; sq++) {
    const p = b[sq];
    if (p === 0) continue;
    const r = rowOf(sq), c = colOf(sq);
    const sign = owner(p) === 1 ? 1 : -1;
    let v: number;
    if (isKing(p)) {
      v = KING;
    } else {
      const advanced = owner(p) === 1 ? 7 - r : r; // 0 on the home row
      v = MAN + advanced * 3;
      if (advanced === 0) v += 6; // back-row guard
    }
    if (r >= 2 && r <= 5 && c >= 2 && c <= 5) v += 4; // center
    score += sign * v;
  }
  return s.turn === 1 ? score : -score;
}

/** Map an evaluation (side to move's view) to a rough win probability. */
export function scoreToProbability(score: number) {
  if (score >= WIN - 1000) return 1;
  if (score <= -WIN + 1000) return 0;
  return 1 / (1 + Math.pow(10, -score / 400));
}
