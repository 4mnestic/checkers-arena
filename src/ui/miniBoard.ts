import { colOf, isDark, isKing, owner, rowOf, type Board, type Move } from '../engine/checkers';

const SQ = 20;
const SIZE = SQ * 8;

/** A small, non-interactive board as an SVG string (for the arena's live games). */
export function miniBoardSvg(board: Board, last: Move | null) {
  let s = `<svg viewBox="0 0 ${SIZE} ${SIZE}" class="mini-board" aria-hidden="true">`;
  for (let sq = 0; sq < 64; sq++) {
    if (isDark(sq)) s += `<rect x="${colOf(sq) * SQ}" y="${rowOf(sq) * SQ}" width="${SQ}" height="${SQ}" class="sq dark" />`;
  }
  if (last) {
    for (const sq of last.path) {
      s += `<rect x="${colOf(sq) * SQ + 1}" y="${rowOf(sq) * SQ + 1}" width="${SQ - 2}" height="${SQ - 2}" class="mark-last" />`;
    }
  }
  for (let sq = 0; sq < 64; sq++) {
    const p = board[sq];
    if (!p) continue;
    const x = colOf(sq) * SQ + SQ / 2, y = rowOf(sq) * SQ + SQ / 2;
    const blue = owner(p) === 1;
    s += blue
      ? `<circle cx="${x}" cy="${y}" r="7.2" class="piece blue" />`
      : `<circle cx="${x}" cy="${y}" r="6.6" class="piece white" />`;
    if (isKing(p)) s += `<circle cx="${x}" cy="${y}" r="2.8" class="crown ${blue ? 'blue' : 'white'}" />`;
  }
  s += `<rect x="0.5" y="0.5" width="${SIZE - 1}" height="${SIZE - 1}" class="frame" /></svg>`;
  return s;
}
