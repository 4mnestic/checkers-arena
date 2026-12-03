import {
  applyMove, evaluate, legalMoves, moveToString, other, result, scoreToProbability,
  type Move, type Result, type State,
} from '../engine/checkers';
import type { Agent, Candidate, Decision, SearchInfo, ThinkOptions } from './types';
import { fmtInt, now, pct, pick, throttle } from './util';

interface Node {
  state: State;
  move: Move | null;
  parent: Node | null;
  children: Node[] | null; // null until expanded
  terminal: Result; // cached game result for this position
  /** Total reward for the player who made `move` (1 win, 0.5 draw, 0 loss). */
  wins: number;
  visits: number;
}

const newNode = (state: State, move: Move | null, parent: Node | null): Node =>
  ({ state, move, parent, children: null, terminal: result(state), wins: 0, visits: 0 });

const ROLLOUT_LIMIT = 200; // plies; a rollout that runs this long counts as a draw
const EXPLORATION = Math.SQRT2;

/**
 * Monte Carlo tree search with UCB1.
 *
 * Each simulation walks down the tree (UCB1 balances "this move has won a
 * lot" against "this move hasn't been tried much"), adds the children of the
 * position it reaches, plays the game out, and credits the result back up.
 * Every node is scored from the point of view of the player who moved into
 * it, so the search assumes each side plays its own best move. A move that
 * wins immediately is always taken (and always expected of the opponent).
 *
 * `rolloutPlies` = Infinity plays random moves to the end of the game (pure
 * MCTS). A small number instead plays a few random moves and then asks the
 * evaluation function who is ahead.
 */
export class MctsAgent implements Agent {
  constructor(private timeMs: number, private rolloutPlies = Infinity, private maxSimulations = Infinity) {}

  private rollout(state: State, rng: () => number): number {
    let s = state;
    const limit = Math.min(this.rolloutPlies, ROLLOUT_LIMIT);
    for (let i = 0; i < limit; i++) {
      const moves = legalMoves(s);
      const r = result(s, moves);
      if (r !== null) return r === 1 ? 1 : r === 2 ? 0 : 0.5;
      s = applyMove(s, pick(moves, rng));
    }
    if (this.rolloutPlies === Infinity) return 0.5;
    const p = scoreToProbability(evaluate(s)); // side to move's chances
    return s.turn === 1 ? p : 1 - p;
  }

  /** One simulation. Returns the depth of the node it reached. */
  private simulate(root: Node, rng: () => number): number {
    let node = root;
    let depth = 0;
    while (node.children && node.children.length) {
      const logN = Math.log(node.visits);
      let best = -Infinity;
      let chosen = node.children[0];
      for (const child of node.children) {
        const score = child.visits === 0
          ? Infinity
          : child.wins / child.visits + EXPLORATION * Math.sqrt(logN / child.visits) + rng() * 1e-9;
        if (score > best) { best = score; chosen = child; }
      }
      node = chosen;
      depth++;
    }
    if (!node.children && node.terminal === null) {
      const parent = node;
      node.children = legalMoves(parent.state).map(m => newNode(applyMove(parent.state, m), m, parent));
      // "decisive moves": if a move wins on the spot, it's the only one worth
      // considering. Without this the search is happy with any move that wins
      // eventually, and can drift into a 40-move draw.
      const win = node.children.find(c => c.terminal === parent.state.turn);
      if (win) node.children = [win];
      node = pick(node.children, rng);
      depth++;
    }
    const blueValue = node.terminal === null
      ? this.rollout(node.state, rng)
      : node.terminal === 1 ? 1 : node.terminal === 2 ? 0 : 0.5;
    for (let n: Node | null = node; n; n = n.parent) {
      n.visits++;
      n.wins += other(n.state.turn) === 1 ? blueValue : 1 - blueValue;
    }
    return depth;
  }

  choose(state: State, { rng = Math.random, onProgress }: ThinkOptions = {}): Decision {
    const t0 = now();
    const deadline = t0 + this.timeMs;
    const root = newNode(state, null, null);
    const tick = throttle(120);
    let sims = 0;
    let deepest = 0;
    const minSims = 2 * legalMoves(state).length; // try every move at least once
    while (sims < this.maxSimulations) {
      deepest = Math.max(deepest, this.simulate(root, rng));
      sims++;
      if ((sims & 15) === 0) {
        if (sims >= minSims && now() > deadline) break;
        if (onProgress) tick(() => onProgress(this.info(root, sims, deepest, t0, false)));
      }
    }
    const best = root.children!.reduce((a, b) => (b.visits > a.visits ? b : a));
    return { move: best.move!, elapsed: now() - t0, info: this.info(root, sims, deepest, t0, true) };
  }

  private info(root: Node, sims: number, deepest: number, t0: number, final: boolean): SearchInfo {
    const children = [...(root.children ?? [])].sort((a, b) => b.visits - a.visits);
    const top = children[0];
    const elapsed = now() - t0;
    const candidates: Candidate[] = children.map(c => ({
      move: c.move!,
      weight: top.visits ? c.visits / top.visits : 0,
      label: `${fmtInt(c.visits)} sims · ${c.visits ? pct(c.wins / c.visits) : '–'}`,
      value: c.visits ? c.wins / c.visits : null,
    }));
    // the line the tree currently believes in: most-visited child at each level
    const pv: Move[] = [];
    for (let n: Node | undefined = top; n && n.visits > 1; ) {
      pv.push(n.move!);
      n = n.children?.reduce<Node | undefined>((a, b) => (!a || b.visits > a.visits ? b : a), undefined);
    }
    const scored = this.rolloutPlies === Infinity ? 'won' : 'scored';
    return {
      estimate: top && top.visits ? top.wins / top.visits : null,
      candidates,
      pv,
      stats: [
        ['simulations', fmtInt(sims)],
        ['speed', `${fmtInt(sims / Math.max(elapsed, 1) * 1000)}/s`],
        ['deepest node', `${deepest} plies`],
      ],
      summary: final
        ? `ran ${fmtInt(sims)} simulated games. ${moveToString(top.move!)} got the most attention (${fmtInt(top.visits)} sims) and ${scored} ${pct(top.wins / top.visits)} of them.`
        : `${fmtInt(sims)} simulations so far; leaning toward ${moveToString(top.move!)}.`,
    };
  }
}
