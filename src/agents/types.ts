import type { Move, State } from '../engine/checkers';

/** One root move the agent considered. */
export interface Candidate {
  move: Move;
  /** 0..1, how much the agent favored this move (drives the board overlay). */
  weight: number;
  /** Short text for the candidates table, e.g. "412 sims · 58%". */
  label: string;
  /** Estimated chance that the side to move wins after this move, if known. */
  value: number | null;
}

export interface SearchInfo {
  /** Estimated win probability for the side to move, if the agent has one. */
  estimate: number | null;
  candidates: Candidate[];
  stats: [string, string][];
  /** Expected continuation, if the agent computes one. */
  pv?: Move[];
  /** One plain-language sentence about why it chose its move. */
  summary: string;
}

export interface ThinkOptions {
  rng?: () => number;
  /** Called a few times a second while the agent searches. */
  onProgress?: (info: SearchInfo) => void;
}

export interface Decision {
  move: Move;
  info: SearchInfo;
  elapsed: number;
}

export interface Agent {
  choose(state: State, options?: ThinkOptions): Decision;
}

export type AgentKind = 'random' | 'greedy' | 'minimax' | 'alphabeta' | 'mcts' | 'mcts-eval';

/** A serializable description of an agent: what kind, and its strength setting. */
export interface AgentSpec {
  kind: AgentKind;
  /** Depth for minimax, think time in ms for alpha-beta and MCTS; unused otherwise. */
  level: number;
}
