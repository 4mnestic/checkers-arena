import { describeSpec, type AgentSpec } from '../agents';
import { fmtInt } from '../agents/util';
import { eloDiff, type GameRecord } from '../engine/match';
import { initialBoard, type Board, type Move } from '../engine/checkers';
import type { ArenaJob, ArenaMessage } from '../workers/arena.worker';
import { AgentPicker, box, esc, h } from './dom';
import { miniBoardSvg } from './miniBoard';

interface Game { index: number; aBlue: boolean; record: GameRecord | null }

/** One live board per worker thread. */
interface Slot {
  el: HTMLElement;
  boardEl: HTMLElement;
  capEl: HTMLElement;
  index: number | null; // game it's showing
  board: Board;
  move: Move | null;
  plies: number;
  dirty: boolean;
  stopped: boolean; // the match was stopped before this game finished
}

const PRESETS: { name: string; note: string; a: AgentSpec; b: AgentSpec }[] = [
  {
    name: 'the paper\'s rematch',
    note: 'the original project\'s MCTS won 5% of its games against depth-3 minimax. with the scoring bug fixed, how does it do?',
    a: { kind: 'mcts', level: 500 }, b: { kind: 'minimax', level: 3 },
  },
  {
    name: 'sampling vs search',
    note: 'random playouts against deep, pruned lookahead, same think time.',
    a: { kind: 'mcts', level: 500 }, b: { kind: 'alphabeta', level: 500 },
  },
  {
    name: 'does pruning pay?',
    note: 'plain minimax at a fixed depth against alpha-beta with a time limit.',
    a: { kind: 'alphabeta', level: 250 }, b: { kind: 'minimax', level: 4 },
  },
  {
    name: 'smarter playouts',
    note: 'mcts that cuts playouts short and asks the evaluation function, against pure random playouts.',
    a: { kind: 'mcts-eval', level: 500 }, b: { kind: 'mcts', level: 500 },
  },
  {
    name: 'one move ahead',
    note: 'the greedy agent against the random baseline.',
    a: { kind: 'greedy', level: 0 }, b: { kind: 'random', level: 0 },
  },
];

export class ArenaView {
  readonly el: HTMLElement;
  private a = new AgentPicker('agent a', PRESETS[1].a);
  private b = new AgentPicker('agent b', PRESETS[1].b);
  private gamesSel: HTMLSelectElement;
  private startBtn: HTMLButtonElement;
  private noteEl = h('p', { class: 'muted small' }, PRESETS[1].note);
  private resultsEl = h('div', { class: 'arena-results' });
  private progressEl = h('p', { class: 'progress', 'aria-live': 'polite' });
  private liveEl = h('div', { class: 'live-games' });
  private summaryEl = h('div', {});
  private slots = new Map<Worker, Slot>();
  private drawQueued = false;
  private timer = 0;
  private finishedAt: number | null = null;
  private workers: Worker[] = [];
  private games: Game[] = [];
  private specs: { a: AgentSpec; b: AgentSpec } | null = null;
  private queue: number[] = [];
  private startedAt = 0;

  constructor() {
    this.gamesSel = h('select', { id: 'games' }, ...[2, 10, 20, 50, 100].map(n => h('option', { value: n, selected: n === 10 }, `${n} games`)));
    this.startBtn = h('button', { type: 'button', class: 'primary', onclick: () => (this.running ? this.stop() : this.start()) }, 'start');
    const presets = h('div', { class: 'presets' }, ...PRESETS.map(p => h('button', {
      type: 'button',
      onclick: () => { if (this.running) return; this.a.set(p.a); this.b.set(p.b); this.noteEl.textContent = p.note; },
    }, p.name)));
    this.el = h('div', { class: 'arena-layout' },
      box('MATCH',
        h('p', {}, 'pit two agents against each other. they swap colors every game, and games run in background threads, so this tab can sit while you do something else.'),
        h('p', { class: 'label' }, 'presets'), presets, this.noteEl,
        h('div', { class: 'match-form' }, this.a.el, h('span', { class: 'vs' }, 'vs'), this.b.el,
          h('div', { class: 'picker' }, h('label', { for: 'games' }, 'length'), this.gamesSel), this.startBtn)),
      box('RESULTS', this.resultsEl),
    );
    this.resultsEl.append(this.progressEl, this.liveEl, this.summaryEl);
    this.render();
  }

  get running() { return this.workers.length > 0; }

  private start() {
    const a = this.a.spec, b = this.b.spec;
    const n = Number(this.gamesSel.value);
    this.specs = { a, b };
    this.games = Array.from({ length: n }, (_, index) => ({ index, aBlue: index % 2 === 0, record: null }));
    this.queue = this.games.map(g => g.index);
    this.startedAt = performance.now();
    this.finishedAt = null;
    this.slots.clear();
    this.liveEl.replaceChildren();
    const threads = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1, n));
    for (let i = 0; i < threads; i++) {
      const w = new Worker(new URL('../workers/arena.worker.ts', import.meta.url), { type: 'module' });
      const slot: Slot = {
        el: h('figure', { class: 'live-game' }),
        boardEl: h('div', {}),
        capEl: h('figcaption', {}),
        index: null, board: initialBoard(), move: null, plies: 0, dirty: true, stopped: false,
      };
      slot.el.append(slot.boardEl, slot.capEl);
      this.liveEl.append(slot.el);
      this.slots.set(w, slot);
      w.onmessage = (e: MessageEvent<ArenaMessage>) => {
        const msg = e.data;
        if (msg.type === 'move') {
          Object.assign(slot, { board: msg.board, move: msg.move, plies: msg.plies, dirty: true });
        } else {
          this.games[msg.index].record = msg.record;
          Object.assign(slot, { board: msg.board, move: msg.move, plies: msg.record.plies, dirty: true });
          this.feed(w);
          this.render();
        }
        this.queueDraw();
      };
      this.workers.push(w);
      this.feed(w);
    }
    this.a.disabled = this.b.disabled = this.gamesSel.disabled = true;
    this.timer = window.setInterval(() => this.renderProgress(), 1000);
    this.render();
  }

  /** Redraw changed live boards on the next frame (updates arrive faster than frames). */
  private queueDraw() {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame(() => {
      this.drawQueued = false;
      for (const slot of this.slots.values()) if (slot.dirty) this.drawSlot(slot);
    });
  }

  private drawSlot(slot: Slot) {
    slot.dirty = false;
    slot.boardEl.innerHTML = miniBoardSvg(slot.board, slot.move);
    if (slot.index === null) {
      slot.capEl.innerHTML = '<span class="muted">idle</span>';
      return;
    }
    const g = this.games[slot.index];
    const blue = g.aBlue ? 'a' : 'b', white = g.aBlue ? 'b' : 'a';
    const r = g.record?.result;
    const state = g.record
      ? `<b>${r === 0 ? 'draw' : `${r === 1 ? blue : white} wins`}</b>`
      : slot.stopped ? 'stopped' : `move ${Math.floor(slot.plies / 2) + 1}`;
    slot.el.classList.toggle('finished', !!g.record || slot.stopped);
    slot.capEl.innerHTML = `game ${g.index + 1} · <span class="swatch blue"></span>${blue} vs <span class="swatch white"></span>${white} · ${state}`;
  }

  private feed(w: Worker) {
    const index = this.queue.shift();
    if (index === undefined) {
      w.terminate();
      this.workers = this.workers.filter(x => x !== w);
      if (!this.running) this.finish();
      return;
    }
    const g = this.games[index];
    const slot = this.slots.get(w);
    if (slot) {
      Object.assign(slot, { index, board: initialBoard(), move: null, plies: 0, dirty: true });
      this.queueDraw();
    }
    const { a, b } = this.specs!;
    w.postMessage({ index, blue: g.aBlue ? a : b, white: g.aBlue ? b : a } satisfies ArenaJob);
  }

  private stop() {
    for (const w of this.workers) w.terminate();
    this.workers = [];
    this.queue = [];
    this.finish();
  }

  private finish() {
    this.a.disabled = this.b.disabled = this.gamesSel.disabled = false;
    window.clearInterval(this.timer);
    this.finishedAt ??= performance.now();
    // a stopped game never finished; say so instead of leaving it mid-move
    for (const slot of this.slots.values()) {
      if (slot.index !== null && !this.games[slot.index].record) slot.stopped = true;
    }
    this.render();
  }

  private renderProgress() {
    if (!this.specs) return;
    const n = this.games.filter(g => g.record).length;
    const secs = ((this.finishedAt ?? performance.now()) - this.startedAt) / 1000;
    const clock = secs < 60 ? `${Math.floor(secs)} s` : `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, '0')}`;
    const state = this.running ? 'running…' : n < this.games.length ? 'stopped' : 'done';
    this.progressEl.innerHTML = `${n} / ${this.games.length} games · ${state} <span class="muted">(${clock})</span>`;
  }

  private render() {
    this.startBtn.textContent = this.running ? 'stop' : 'start';
    if (!this.specs) {
      this.summaryEl.innerHTML = '<p class="muted">pick two agents and press start.</p>';
      return;
    }
    const { a, b } = this.specs;
    const done = this.games.filter(g => g.record);
    const t = { aw: 0, d: 0, bw: 0, aBlueW: 0, aWhiteW: 0, bBlueW: 0, bWhiteW: 0, plies: 0, aTime: 0, bTime: 0, aMoves: 0, bMoves: 0 };
    const scores: number[] = [];
    for (const g of done) {
      const r = g.record!;
      const aSide = g.aBlue ? 1 : 2;
      const aMoves = g.aBlue ? Math.ceil(r.plies / 2) : Math.floor(r.plies / 2);
      t.plies += r.plies;
      t.aTime += r.time[aSide - 1];
      t.bTime += r.time[2 - aSide];
      t.aMoves += aMoves;
      t.bMoves += r.plies - aMoves;
      if (r.result === 0) { t.d++; scores.push(0.5); }
      else if (r.result === aSide) { t.aw++; g.aBlue ? t.aBlueW++ : t.aWhiteW++; scores.push(1); }
      else { t.bw++; g.aBlue ? t.bWhiteW++ : t.bBlueW++; scores.push(0); }
    }
    const n = done.length;
    const aScore = t.aw + t.d / 2, bScore = t.bw + t.d / 2;
    this.renderProgress();
    for (const slot of this.slots.values()) slot.dirty = true;
    this.queueDraw();
    let html = `<div class="scoreline"><span class="name">${esc(describeSpec(a))}</span><span class="score">${fmt(aScore)} – ${fmt(bScore)}</span><span class="name">${esc(describeSpec(b))}</span></div>`;
    if (n) {
      const w = (x: number) => `${(x / n) * 100}%`;
      html += `<div class="wdl" role="img" aria-label="${t.aw} wins for a, ${t.d} draws, ${t.bw} wins for b">`
        + `<span class="a" style="width:${w(t.aw)}"></span><span class="d" style="width:${w(t.d)}"></span><span class="b" style="width:${w(t.bw)}"></span></div>`;
      html += `<p class="small muted wdl-key"><span class="key a"></span>a wins ${t.aw} <span class="key d"></span>draws ${t.d} <span class="key b"></span>b wins ${t.bw}</p>`;
      html += `<table class="tally"><thead><tr><th></th><th>wins as blue</th><th>wins as white</th><th>draws</th><th>time / move</th></tr></thead><tbody>`
        + `<tr><td>a · ${esc(describeSpec(a))}</td><td>${t.aBlueW}</td><td>${t.aWhiteW}</td><td>${t.d}</td><td>${t.aMoves ? fmtInt(t.aTime / t.aMoves) : '–'} ms</td></tr>`
        + `<tr><td>b · ${esc(describeSpec(b))}</td><td>${t.bBlueW}</td><td>${t.bWhiteW}</td><td>${t.d}</td><td>${t.bMoves ? fmtInt(t.bTime / t.bMoves) : '–'} ms</td></tr>`
        + `</tbody></table>`;
      html += `<p>${this.verdict(scores)}</p>`;
      html += `<p class="small muted">average game: ${fmtInt(t.plies / n)} plies.</p>`;
    }
    html += `<ol class="game-list">${this.games.map(g => {
      const blue = g.aBlue ? 'a' : 'b', white = g.aBlue ? 'b' : 'a';
      if (!g.record) {
        const playing = this.running && [...this.slots.values()].some(s => s.index === g.index);
        return `<li class="${playing ? '' : 'muted'}">game ${g.index + 1}: ${blue} (blue) vs ${white} (white) · ${playing ? '<span class="playing">playing now</span>' : this.running ? 'waiting' : '–'}</li>`;
      }
      const r = g.record.result;
      const res = r === 0 ? 'draw' : `${r === 1 ? blue : white} wins`;
      return `<li>game ${g.index + 1}: ${blue} (blue) vs ${white} (white) · <b>${res}</b> <span class="muted">in ${g.record.plies} plies</span></li>`;
    }).join('')}</ol>`;
    this.summaryEl.innerHTML = html;
  }

  private verdict(scores: number[]) {
    const n = scores.length;
    const mean = scores.reduce((x, y) => x + y, 0) / n;
    if (n < 2) return '<span class="muted">play more games for a verdict.</span>';
    const sd = Math.sqrt(scores.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1));
    const se = sd / Math.sqrt(n);
    const lo = eloDiff(mean - 1.96 * se), hi = eloDiff(mean + 1.96 * se), mid = eloDiff(mean);
    const sign = (x: number) => Math.abs(x) > 800 ? `${x > 0 ? '> +' : '< −'}800` : `${x >= 0 ? '+' : '−'}${fmtInt(Math.abs(x))}`;
    let call: string;
    if (lo > 0) call = 'a is clearly stronger';
    else if (hi < 0) call = 'b is clearly stronger';
    else call = 'too close to call so far';
    const elo = Math.abs(mid) > 700 ? (mid > 0 ? 'a won almost everything' : 'b won almost everything')
      : `a rates ${sign(mid)} Elo vs b (95% range ${sign(lo)} to ${sign(hi)})`;
    return `<b>${call}</b>: ${elo}.`;
  }
}

const fmt = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
