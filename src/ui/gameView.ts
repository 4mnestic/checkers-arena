import { agentEntry, describeSpec, type AgentSpec, type SearchInfo } from '../agents';
import { fmtInt, pct } from '../agents/util';
import {
  applyMove, countPieces, initialState, legalMoves, moveToString, other, result,
  type Move, type Player, type Result, type State,
} from '../engine/checkers';
import { MAX_GAME_PLIES } from '../engine/match';
import { BoardView } from './board';
import { renderChart, type EvalPoint } from './chart';
import { AgentPicker, box, esc, h } from './dom';
import { Cancelled, Thinker } from './thinker';

type Seat = { type: 'human' } | { type: 'bot'; spec: AgentSpec };

interface Ply {
  before: State;
  move: Move;
  spec: AgentSpec | null; // null for a human move
  info: SearchInfo | null;
  elapsed: number;
}

interface Live {
  spec: AgentSpec;
  player: Player;
  info: SearchInfo | null;
  done: boolean;
  hint?: boolean;
  elapsed?: number;
}

const COLOR = { 1: 'blue', 2: 'white' } as const;
const HINT_SPEC: AgentSpec = { kind: 'alphabeta', level: 1000 };
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const startsWith = (path: number[], prefix: number[]) => prefix.every((sq, i) => path[i] === sq);

export class GameView {
  readonly el: HTMLElement;
  private board: BoardView;
  private thinker = new Thinker();
  private state = initialState();
  private history: Ply[] = [];
  private seats: [Seat, Seat];
  private gen = 0; // bumped to abandon whatever the game loop was doing
  private animating = false;
  private running = false; // watch mode: auto-play on
  private stepOnce = false;
  private prefix: number[] = [];
  private live: Live | null = null;
  private over: { result: Exclude<Result, null>; reason: string } | null = null;

  // elements
  private statusEl = h('p', { class: 'status', 'aria-live': 'polite' });
  private topSeat = h('div', { class: 'seat' });
  private bottomSeat = h('div', { class: 'seat' });
  private controls = h('div', { class: 'controls' });
  private thinkingEl = h('div', { class: 'thinking' });
  private chartEl = h('div', { class: 'chart-wrap' });
  private movesEl = h('ol', { class: 'moves' });

  // setup (play mode)
  private humanSide: Player = 1;
  private opponent?: AgentPicker;
  // setup (watch mode)
  private bluePicker?: AgentPicker;
  private whitePicker?: AgentPicker;
  private delay = 600;
  private playBtn?: HTMLButtonElement;

  constructor(private mode: 'play' | 'watch') {
    this.board = new BoardView(sq => this.onSquare(sq));
    let setup: HTMLElement;
    if (mode === 'play') {
      this.opponent = new AgentPicker('opponent', { kind: 'mcts', level: 500 }, () => this.syncSeats());
      const side = h('div', { class: 'picker' },
        h('label', { for: 'side' }, 'you play'),
        h('select', {
          id: 'side',
          onchange: (e: Event) => { this.humanSide = Number((e.target as HTMLSelectElement).value) as Player; this.newGame(); },
        }, h('option', { value: 1 }, 'blue (moves first)'), h('option', { value: 2 }, 'white')),
      );
      setup = box('SETUP', side, this.opponent.el,
        h('p', { class: 'muted small' }, 'changing the opponent takes effect on its next move.'));
      this.seats = [{ type: 'human' }, { type: 'bot', spec: this.opponent.spec }];
    } else {
      this.bluePicker = new AgentPicker('blue', { kind: 'mcts', level: 500 }, () => this.syncSeats());
      this.whitePicker = new AgentPicker('white', { kind: 'alphabeta', level: 500 }, () => this.syncSeats());
      const speed = h('div', { class: 'picker' },
        h('label', { for: 'speed' }, 'pause'),
        h('select', { id: 'speed', onchange: (e: Event) => { this.delay = Number((e.target as HTMLSelectElement).value); } },
          h('option', { value: 0 }, 'none'),
          h('option', { value: 600, selected: true }, '0.6 s between moves'),
          h('option', { value: 1500 }, '1.5 s between moves')),
      );
      setup = box('SETUP', this.bluePicker.el, this.whitePicker.el, speed,
        h('p', { class: 'muted small' }, 'changes take effect on the next move.'));
      this.seats = [{ type: 'bot', spec: this.bluePicker.spec }, { type: 'bot', spec: this.whitePicker.spec }];
    }

    this.buildControls();
    this.el = h('div', { class: 'game-layout' },
      h('div', { class: 'board-col' }, this.topSeat, this.board.el, this.bottomSeat, this.statusEl, this.controls),
      h('div', { class: 'side-col' },
        setup,
        box('THINKING', this.thinkingEl),
        box('WHO\'S AHEAD', this.chartEl,
          h('p', { class: 'muted small' }, 'each dot is one agent\'s estimate, after its move, of blue\'s chances. hover a dot for details.')),
        box('MOVES', this.movesEl)),
    );
    this.newGame();
  }

  // --- setup ---

  private syncSeats() {
    if (this.mode === 'play') {
      const bot: Seat = { type: 'bot', spec: this.opponent!.spec };
      this.seats = this.humanSide === 1 ? [{ type: 'human' }, bot] : [bot, { type: 'human' }];
    } else {
      this.seats = [{ type: 'bot', spec: this.bluePicker!.spec }, { type: 'bot', spec: this.whitePicker!.spec }];
    }
    this.renderSeats();
    this.renderThinking();
  }

  private buildControls() {
    const btn = (label: string, onclick: () => void, title?: string) =>
      h('button', { type: 'button', onclick, title }, label);
    this.controls.innerHTML = '';
    if (this.mode === 'play') {
      this.controls.append(
        btn('new game', () => this.newGame()),
        btn('undo', () => this.undo(), 'take back your last move'),
        btn('hint', () => this.hint(), 'ask alpha-beta (1 s) what it would play'),
        btn('flip board', () => { this.board.setFlipped(!this.board.flipped); this.renderAll(); }),
      );
    } else {
      this.playBtn = btn('pause', () => this.toggleRunning());
      this.controls.append(
        this.playBtn,
        btn('step', () => this.step(), 'play one move'),
        btn('new game', () => this.newGame()),
        btn('flip board', () => { this.board.setFlipped(!this.board.flipped); this.renderAll(); }),
      );
    }
  }

  /** Called when the tab is shown or hidden. */
  setActive(active: boolean) {
    if (!active) {
      this.gen++;
      this.thinker.cancel();
      if (this.live && !this.live.done) this.live = null;
      if (this.mode === 'watch') this.running = false;
    } else if (this.mode === 'watch' && !this.over && !this.running && this.history.length === 0) {
      this.running = true; // start watching right away the first time
    }
    this.updatePlayButton();
    if (active) {
      this.renderAll();
      this.loop();
    }
  }

  // --- game flow ---

  newGame() {
    this.gen++;
    this.thinker.cancel();
    this.state = initialState();
    this.history = [];
    this.prefix = [];
    this.live = null;
    this.over = null;
    this.animating = false;
    if (this.mode === 'play') {
      this.syncSeats();
      this.board.setFlipped(this.humanSide === 2);
    } else {
      this.running = true;
    }
    this.updatePlayButton();
    this.renderAll();
    this.loop();
  }

  private toggleRunning() {
    if (this.over) return this.newGame();
    this.running = !this.running;
    this.updatePlayButton();
    if (this.running) this.loop();
    else this.renderStatus();
  }

  private step() {
    if (this.over) return;
    if (this.live && !this.live.done) return; // already thinking
    this.running = true;
    this.stepOnce = true;
    this.updatePlayButton();
    this.loop();
  }

  private updatePlayButton() {
    if (this.playBtn) this.playBtn.textContent = this.over ? 'new game' : this.running ? 'pause' : 'play';
  }

  private checkOver(): boolean {
    const moves = legalMoves(this.state);
    let r = result(this.state, moves);
    let reason = '';
    if (r === null && this.state.plies >= MAX_GAME_PLIES) r = 0;
    if (r === null) return false;
    if (r === 0) {
      reason = this.state.plies >= MAX_GAME_PLIES
        ? `draw: the ${MAX_GAME_PLIES}-ply limit was reached.`
        : 'draw: 40 moves each without a capture or a man moving.';
    } else {
      const loser = other(r);
      const n = countPieces(this.state.board);
      const left = loser === 1 ? n.men1 + n.kings1 : n.men2 + n.kings2;
      reason = `${COLOR[r]} wins: ${COLOR[loser]} has ${left ? 'no legal moves left' : 'no pieces left'}.`;
    }
    this.over = { result: r, reason };
    this.running = false;
    this.updatePlayButton();
    return true;
  }

  private async loop() {
    const gen = this.gen;
    while (gen === this.gen && !this.animating) {
      if (this.over || this.checkOver()) return this.renderAll();
      const seat = this.seats[this.state.turn - 1];
      if (seat.type === 'human') return this.renderAll();
      if (this.mode === 'watch' && !this.running) return this.renderAll();
      if (this.thinker.busy) return;

      const player = this.state.turn;
      this.live = { spec: seat.spec, player, info: null, done: false };
      this.renderAll();
      let res;
      try {
        res = await this.thinker.think(seat.spec, this.state, info => {
          if (gen !== this.gen || !this.live) return;
          this.live.info = info;
          this.renderThinking();
          this.board.setArrows(info.candidates.map(c => ({ move: c.move, weight: c.weight })));
        });
      } catch (e) {
        if (e instanceof Cancelled) return;
        throw e;
      }
      if (gen !== this.gen) return;
      this.live = { spec: seat.spec, player, info: res.info, done: true, elapsed: res.elapsed };
      this.renderThinking();
      this.board.setArrows(res.info.candidates.map(c => ({ move: c.move, weight: c.weight })));
      if (this.mode === 'watch') await sleep(Math.min(this.delay, 400));
      if (gen !== this.gen) return;
      await this.playMove(res.move, seat.spec, res.info, res.elapsed);
      if (gen !== this.gen) return;
      if (this.mode === 'watch') {
        if (this.stepOnce) {
          this.stepOnce = false;
          this.running = false;
          this.updatePlayButton();
        } else if (this.delay) {
          await sleep(this.delay);
        }
      }
    }
  }

  private async playMove(move: Move, spec: AgentSpec | null, info: SearchInfo | null, elapsed: number) {
    const gen = this.gen;
    this.animating = true;
    this.prefix = [];
    this.renderStatus();
    await this.board.animate(this.state.board, move);
    if (gen !== this.gen) return this.renderAll(); // undone or restarted mid-animation
    this.animating = false;
    this.history.push({ before: this.state, move, spec, info, elapsed });
    this.state = applyMove(this.state, move);
    this.checkOver();
    this.renderAll();
  }

  private onSquare(sq: number) {
    if (this.mode !== 'play' || this.over || this.animating) return;
    if (this.seats[this.state.turn - 1].type !== 'human') return;
    const moves = legalMoves(this.state);
    if (this.live?.hint) {
      this.thinker.cancel();
      this.live = null;
    }
    const prefix = this.prefix;
    const extend = prefix.length ? moves.filter(m => startsWith(m.path, prefix) && m.path[prefix.length] === sq) : [];
    if (extend.length) {
      const next = [...prefix, sq];
      const complete = extend.find(m => m.path.length === next.length);
      if (complete && extend.length === 1) {
        this.playMove(complete, null, null, 0).then(() => this.loop());
        return;
      }
      this.prefix = next;
    } else if (moves.some(m => m.path[0] === sq)) {
      this.prefix = sq === prefix[0] && prefix.length === 1 ? [] : [sq];
    } else {
      this.prefix = [];
    }
    this.renderAll();
  }

  private undo() {
    if (!this.history.length) return;
    this.gen++;
    this.thinker.cancel();
    this.animating = false;
    let undone = false;
    while (this.history.length) {
      const ply = this.history.pop()!;
      this.state = ply.before;
      if (ply.spec === null) undone = true;
      if (undone && this.seats[this.state.turn - 1].type === 'human') break;
    }
    this.over = null;
    this.prefix = [];
    this.live = null;
    this.renderAll();
    this.loop();
  }

  private async hint() {
    if (this.over || this.animating || this.thinker.busy) return;
    if (this.seats[this.state.turn - 1].type !== 'human') return;
    const gen = this.gen;
    const player = this.state.turn;
    this.live = { spec: HINT_SPEC, player, info: null, done: false, hint: true };
    this.renderAll();
    try {
      const res = await this.thinker.think(HINT_SPEC, this.state, info => {
        if (gen !== this.gen || !this.live?.hint) return;
        this.live.info = info;
        this.renderThinking();
      });
      if (gen !== this.gen || !this.live?.hint) return;
      this.live = { spec: HINT_SPEC, player, info: res.info, done: true, hint: true, elapsed: res.elapsed };
      this.renderAll();
    } catch (e) {
      if (!(e instanceof Cancelled)) throw e;
    }
  }

  // --- rendering ---

  private renderAll() {
    const marks: Parameters<BoardView['render']>[1] = { last: this.history.at(-1)?.move ?? null };
    const humanTurn = this.mode === 'play' && !this.over && this.seats[this.state.turn - 1].type === 'human';
    if (humanTurn && !this.animating) {
      const moves = legalMoves(this.state);
      if (this.prefix.length) {
        marks.selected = this.prefix[this.prefix.length - 1];
        marks.movable = this.prefix.slice(0, -1);
        marks.targets = moves.filter(m => startsWith(m.path, this.prefix)).map(m => m.path[this.prefix.length]);
      } else {
        marks.movable = [...new Set(moves.map(m => m.path[0]))];
      }
    }
    if (this.live?.info && (!this.live.done || this.live.hint)) {
      marks.arrows = this.live.info.candidates.map(c => ({ move: c.move, weight: c.weight }));
    }
    if (!this.animating) this.board.render(this.state.board, marks);
    this.board.el.setAttribute('aria-label', `checkers board, ${COLOR[this.state.turn]} to move`);
    this.renderSeats();
    this.renderStatus();
    this.renderThinking();
    this.renderMoves();
    this.renderChart();
  }

  private seatName(p: Player) {
    const seat = this.seats[p - 1];
    return seat.type === 'human' ? 'you' : describeSpec(seat.spec);
  }

  private renderSeats() {
    const n = countPieces(this.state.board);
    const line = (p: Player) => {
      const count = p === 1 ? `${n.men1 + n.kings1} pieces${n.kings1 ? `, ${n.kings1} king${n.kings1 > 1 ? 's' : ''}` : ''}`
        : `${n.men2 + n.kings2} pieces${n.kings2 ? `, ${n.kings2} king${n.kings2 > 1 ? 's' : ''}` : ''}`;
      const toMove = !this.over && this.state.turn === p ? ' to-move' : '';
      return `<span class="swatch ${COLOR[p]}"></span><b class="${toMove}">${COLOR[p]}</b> · ${esc(this.seatName(p))} <span class="muted">· ${count}</span>`;
    };
    const top: Player = this.board.flipped ? 1 : 2;
    this.topSeat.innerHTML = line(top);
    this.bottomSeat.innerHTML = line(other(top));
  }

  private renderStatus() {
    let s: string;
    const turn = this.state.turn;
    if (this.over) s = `<b>${this.over.reason}</b>`;
    else if (this.animating) s = '…';
    else if (this.seats[turn - 1].type === 'human') {
      const moves = legalMoves(this.state);
      const forced = moves[0]?.caps.length ? ' you have to capture.' : '';
      s = this.prefix.length
        ? `pick where to move.${forced}${moves.some(m => m.caps.length > 1 && startsWith(m.path, this.prefix) && this.prefix.length > 1) ? ' keep jumping.' : ''}`
        : `your move (${COLOR[turn]}). click a piece.${forced}`;
    } else if (this.mode === 'watch' && !this.running) s = `paused. ${COLOR[turn]} to move.`;
    else s = `${esc(this.seatName(turn))} is thinking…`;
    this.statusEl.innerHTML = `<span class="muted">move ${Math.floor(this.state.plies / 2) + 1} ·</span> ${s}`;
  }

  private renderThinking() {
    const live = this.live;
    if (!live) {
      const bot = this.seats.find(s => s.type === 'bot') as { type: 'bot'; spec: AgentSpec } | undefined;
      this.thinkingEl.innerHTML = `<p class="muted">the agent's reasoning shows up here while it thinks: the moves it's weighing (also drawn as arrows on the board), how much it likes each, and why it picked one.</p>`
        + (bot ? this.aboutHtml(bot.spec) : '');
      return;
    }
    const { spec, info, player } = live;
    const who = live.hint ? `hint · ${describeSpec(spec)}` : `${describeSpec(spec)} · ${COLOR[player]}`;
    const state = live.done ? (live.hint ? 'suggests' : 'played') : 'thinking…';
    let html = `<p class="think-head"><span class="swatch ${COLOR[player]}"></span><b>${esc(who)}</b> <span class="muted">${state}</span></p>`;
    if (!info) {
      this.thinkingEl.innerHTML = html + '<p class="muted">starting search…</p>' + this.aboutHtml(spec);
      return;
    }
    html += `<p class="summary">${esc(info.summary)}</p>`;
    const stats = [...info.stats];
    if (info.estimate !== null) stats.unshift([live.hint ? 'your chances' : 'its chances', pct(info.estimate)]);
    if (live.elapsed !== undefined) stats.push(['time', `${fmtInt(live.elapsed)} ms`]);
    html += `<dl class="stats">${stats.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
    const rows = info.candidates.slice(0, 7).map((c, i) =>
      `<tr${i === 0 ? ' class="top"' : ''}><td class="mv">${moveToString(c.move)}</td><td class="bar"><span style="width:${Math.round(c.weight * 100)}%"></span></td><td class="lbl">${esc(c.label)}</td></tr>`).join('');
    html += `<table class="candidates"><thead><tr><th>move</th><th>preference</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
    if (info.candidates.length > 7) html += `<p class="muted small">+ ${info.candidates.length - 7} more</p>`;
    if (info.pv && info.pv.length > 1) html += `<p class="small"><span class="muted">expected line:</span> ${info.pv.slice(0, 8).map(moveToString).join(' ')}</p>`;
    this.thinkingEl.innerHTML = html + this.aboutHtml(spec);
  }

  private aboutHtml(spec: AgentSpec) {
    const entry = agentEntry(spec.kind);
    return `<details class="about-agent"><summary>how ${esc(entry.name)} decides</summary><p>${esc(entry.about)}</p></details>`;
  }

  private renderMoves() {
    const rows: string[] = [];
    for (let i = 0; i < this.history.length; i += 2) {
      const cell = (ply?: Ply) => ply
        ? `<span class="mv" title="${esc(ply.info?.summary ?? 'your move')}">${moveToString(ply.move)}</span>`
        : '';
      rows.push(`<li><span class="n">${i / 2 + 1}.</span>${cell(this.history[i])}${cell(this.history[i + 1])}</li>`);
    }
    this.movesEl.innerHTML = rows.join('') || '<li class="muted">no moves yet.</li>';
    this.movesEl.scrollTop = this.movesEl.scrollHeight;
  }

  private renderChart() {
    const points: EvalPoint[] = [];
    this.history.forEach((ply, i) => {
      if (ply.info?.estimate == null || !ply.spec) return;
      const mover = ply.before.turn;
      const blue = mover === 1 ? ply.info.estimate : 1 - ply.info.estimate;
      points.push({ ply: i + 1, blue, mover, label: `${moveToString(ply.move)} by ${describeSpec(ply.spec)}: blue ${pct(blue)}` });
    });
    renderChart(this.chartEl, points, this.history.length);
  }
}
