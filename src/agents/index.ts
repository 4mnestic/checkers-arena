import { legalMoves, moveToString, type State } from '../engine/checkers';
import { MctsAgent } from './mcts';
import { AlphaBetaAgent, MinimaxAgent } from './minimax';
import { GreedyAgent, RandomAgent } from './simple';
import type { Agent, AgentKind, AgentSpec, Decision, ThinkOptions } from './types';
import { now } from './util';

export * from './types';

export interface AgentEntry {
  kind: AgentKind;
  name: string;
  short: string;
  /** A paragraph on how it decides. */
  about: string;
  setting: { label: string; options: { value: number; label: string }[]; default: number } | null;
}

const thinkTimes = [100, 250, 500, 1000, 2000, 4000].map(ms => ({
  value: ms,
  label: ms < 1000 ? `${ms} ms` : `${ms / 1000} s`,
}));

export const AGENTS: AgentEntry[] = [
  {
    kind: 'random',
    name: 'random',
    short: 'rnd',
    about: 'Picks any legal move at random. No strategy at all: it is the baseline every other agent should beat.',
    setting: null,
  },
  {
    kind: 'greedy',
    name: 'greedy',
    short: 'greedy',
    about: 'Looks exactly one move ahead and plays whatever leaves the best-looking board (mostly: who has more pieces). It never considers your reply, so it walks into traps.',
    setting: null,
  },
  {
    kind: 'minimax',
    name: 'minimax',
    short: 'minimax',
    about: 'Textbook minimax: it looks at every possible sequence of moves a fixed number of plies deep, assumes both sides play their best, and scores the positions at the end. Every extra ply multiplies the work by about 5, because nothing is pruned.',
    setting: {
      label: 'depth',
      options: [1, 2, 3, 4, 5, 6].map(d => ({ value: d, label: `${d} ${d === 1 ? 'ply' : 'plies'}` })),
      default: 4,
    },
  },
  {
    kind: 'alphabeta',
    name: 'alpha-beta',
    short: 'α-β',
    about: 'Minimax that skips lines that can\'t change the answer (alpha-beta pruning), so it reaches far deeper in the same time. It searches 1 ply, then 2, then 3… until the clock runs out, tries the most promising moves first, and plays out forced captures at the horizon instead of stopping mid-exchange.',
    setting: { label: 'think time', options: thinkTimes, default: 500 },
  },
  {
    kind: 'mcts',
    name: 'mcts',
    short: 'mcts',
    about: 'Monte Carlo tree search: it plays thousands of quick random games from the current position, spends more of them on moves that keep winning (the UCB1 rule), and picks the move it explored most. It knows nothing about checkers except the rules.',
    setting: { label: 'think time', options: thinkTimes, default: 500 },
  },
  {
    kind: 'mcts-eval',
    name: 'mcts + eval',
    short: 'mcts+',
    about: 'The same tree search, but each simulated game stops after 6 random moves and the evaluation function guesses who is ahead. Fewer wild random endings, more simulations per second.',
    setting: { label: 'think time', options: thinkTimes, default: 500 },
  },
];

export const agentEntry = (kind: AgentKind) => AGENTS.find(a => a.kind === kind)!;

export function describeSpec(spec: AgentSpec) {
  const entry = agentEntry(spec.kind);
  const option = entry.setting?.options.find(o => o.value === spec.level);
  return option ? `${entry.name} (${option.label})` : entry.name;
}

function build(spec: AgentSpec): Agent {
  switch (spec.kind) {
    case 'random': return new RandomAgent();
    case 'greedy': return new GreedyAgent();
    case 'minimax': return new MinimaxAgent(spec.level);
    case 'alphabeta': return new AlphaBetaAgent(spec.level);
    case 'mcts': return new MctsAgent(spec.level);
    case 'mcts-eval': return new MctsAgent(spec.level, 6);
  }
}

/** Build an agent. When there is only one legal move, it plays it without searching. */
export function createAgent(spec: AgentSpec): Agent {
  const inner = build(spec);
  return {
    choose(state: State, options?: ThinkOptions): Decision {
      const moves = legalMoves(state);
      if (moves.length !== 1 || spec.kind === 'random') return inner.choose(state, options);
      const t0 = now();
      return {
        move: moves[0],
        elapsed: now() - t0,
        info: {
          estimate: null,
          candidates: [{ move: moves[0], weight: 1, label: 'forced', value: null }],
          stats: [['legal moves', '1']],
          summary: `${moveToString(moves[0])} is the only legal move, so there was nothing to think about.`,
        },
      };
    },
  };
}

export const defaultSpec = (kind: AgentKind): AgentSpec => ({ kind, level: agentEntry(kind).setting?.default ?? 0 });
