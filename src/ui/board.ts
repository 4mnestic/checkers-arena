import { colOf, isDark, isKing, owner, rowOf, squareNumber, type Board, type Move } from '../engine/checkers';

const SQ = 60;
const SIZE = SQ * 8;
const NS = 'http://www.w3.org/2000/svg';

export interface Arrow { move: Move; weight: number }

export interface BoardMarks {
  last?: Move | null;
  selected?: number | null;
  targets?: number[];
  movable?: number[];
  arrows?: Arrow[];
}

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** An SVG checkerboard. Squares are board indexes 0-63 (row 0 at the top). */
export class BoardView {
  readonly el: SVGSVGElement;
  flipped = false;
  private marks: SVGGElement;
  private arrows: SVGGElement;
  private pieces: SVGGElement;
  private moving: SVGGElement;
  private numbers: SVGGElement;

  constructor(onClick: (sq: number) => void) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
    svg.setAttribute('class', 'board');
    svg.setAttribute('role', 'img');
    svg.innerHTML = `
      <defs>
        <marker id="arrowhead" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3.2" markerHeight="3.2" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="var(--color-think)" />
        </marker>
      </defs>
      <g class="squares"></g><g class="numbers"></g><g class="marks"></g><g class="pieces"></g><g class="arrows"></g><g class="moving"></g>
      <rect x="0.5" y="0.5" width="${SIZE - 1}" height="${SIZE - 1}" fill="none" stroke="var(--color-border)" />`;
    const squares = svg.querySelector<SVGGElement>('.squares')!;
    for (let sq = 0; sq < 64; sq++) {
      const r = document.createElementNS(NS, 'rect');
      r.setAttribute('x', String(colOf(sq) * SQ));
      r.setAttribute('y', String(rowOf(sq) * SQ));
      r.setAttribute('width', String(SQ));
      r.setAttribute('height', String(SQ));
      r.setAttribute('class', isDark(sq) ? 'sq dark' : 'sq light');
      r.dataset.view = String(sq);
      squares.appendChild(r);
    }
    svg.addEventListener('click', e => {
      const target = (e.target as Element).closest<SVGRectElement>('rect.sq');
      if (target) onClick(this.toBoard(Number(target.dataset.view)));
    });
    this.el = svg;
    this.marks = svg.querySelector('.marks')!;
    this.arrows = svg.querySelector('.arrows')!;
    this.pieces = svg.querySelector('.pieces')!;
    this.moving = svg.querySelector('.moving')!;
    this.numbers = svg.querySelector('.numbers')!;
    this.drawNumbers();
  }

  /** board square <-> displayed square (the board is rotated when flipped) */
  private toView(sq: number) { return this.flipped ? 63 - sq : sq; }
  private toBoard(view: number) { return this.flipped ? 63 - view : view; }
  private center(sq: number): [number, number] {
    const v = this.toView(sq);
    return [colOf(v) * SQ + SQ / 2, rowOf(v) * SQ + SQ / 2];
  }

  setFlipped(flipped: boolean) {
    this.flipped = flipped;
    this.drawNumbers();
  }

  private drawNumbers() {
    let html = '';
    for (let sq = 0; sq < 64; sq++) {
      if (!isDark(sq)) continue;
      const v = this.toView(sq);
      html += `<text x="${colOf(v) * SQ + 4}" y="${rowOf(v) * SQ + 12}">${squareNumber(sq)}</text>`;
    }
    this.numbers.innerHTML = html;
  }

  private pieceSvg(piece: number, x: number, y: number) {
    const r = SQ * 0.36;
    const blue = owner(piece) === 1;
    let s = blue
      ? `<circle cx="${x}" cy="${y}" r="${r}" class="piece blue" />`
      : `<circle cx="${x}" cy="${y}" r="${r - 1.25}" class="piece white" />`;
    if (isKing(piece)) s += `<circle cx="${x}" cy="${y}" r="${r * 0.4}" class="crown ${blue ? 'blue' : 'white'}" />`;
    return s;
  }

  private squareOutline(sq: number, cls: string, inset = 2) {
    const v = this.toView(sq);
    return `<rect x="${colOf(v) * SQ + inset}" y="${rowOf(v) * SQ + inset}" width="${SQ - 2 * inset}" height="${SQ - 2 * inset}" class="${cls}" />`;
  }

  render(board: Board, marks: BoardMarks = {}, hidden: number[] = []) {
    let m = '';
    if (marks.last) for (const sq of marks.last.path) m += this.squareOutline(sq, 'mark-last');
    for (const sq of marks.movable ?? []) m += this.squareOutline(sq, 'mark-movable', 4);
    if (marks.selected != null) m += this.squareOutline(marks.selected, 'mark-selected', 2);
    for (const sq of marks.targets ?? []) {
      const [x, y] = this.center(sq);
      m += `<circle cx="${x}" cy="${y}" r="8" class="mark-target" />`;
    }
    this.marks.innerHTML = m;

    let p = '';
    for (let sq = 0; sq < 64; sq++) {
      if (board[sq] && !hidden.includes(sq)) p += this.pieceSvg(board[sq], ...this.center(sq));
    }
    this.pieces.innerHTML = p;
    this.setArrows(marks.arrows ?? []);
  }

  setArrows(arrows: Arrow[]) {
    let a = '';
    const shown = [...arrows].filter(x => x.weight > 0.04).sort((x, y) => x.weight - y.weight).slice(-6);
    for (const { move, weight } of shown) {
      const pts = move.path.map(sq => this.center(sq));
      // stop short of the last center so the arrowhead sits inside the square
      const [x1, y1] = pts[pts.length - 2], [x2, y2] = pts[pts.length - 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      pts[pts.length - 1] = [x2 - ((x2 - x1) / len) * 10, y2 - ((y2 - y1) / len) * 10];
      const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
      a += `<path d="${d}" class="arrow" stroke-width="${(3 + 7 * weight).toFixed(1)}" stroke-opacity="${(0.3 + 0.65 * weight).toFixed(2)}" marker-end="url(#arrowhead)" />`;
    }
    this.arrows.innerHTML = a;
  }

  /** Slide a piece along a move's path; captured pieces disappear as they are jumped. */
  async animate(board: Board, move: Move) {
    if (reduceMotion()) return;
    const piece = board[move.path[0]];
    const hops = move.path.length - 1;
    const duration = (move.caps.length ? 200 : 160) * hops;
    const t0 = performance.now();
    this.setArrows([]);
    await new Promise<void>(resolve => {
      const frame = (t: number) => {
        const progress = Math.min(1, (t - t0) / duration);
        const along = progress * hops;
        const i = Math.min(Math.floor(along), hops - 1);
        const f = along - i;
        const [x0, y0] = this.center(move.path[i]);
        const [x1, y1] = this.center(move.path[i + 1]);
        const gone = move.caps.filter((_, k) => along > k + 0.5);
        this.render(board, {}, [move.path[0], ...gone]);
        this.moving.innerHTML = this.pieceSvg(piece, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    this.moving.innerHTML = '';
  }
}
