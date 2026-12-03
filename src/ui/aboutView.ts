import { describeSpec, type AgentSpec } from '../agents';
import { box, esc, h } from './dom';

interface Bench {
  ms: number;
  games: number;
  date: string;
  agents: AgentSpec[];
  results: { a: number; b: number; aWins: number; draws: number; bWins: number; plies: number }[];
}

// Written by `npm run bench`; optional so the app builds without it.
const benchFiles = import.meta.glob<Bench>('../data/bench.json', { eager: true, import: 'default' });
const bench = Object.values(benchFiles)[0] as Bench | undefined;

function benchTable(b: Bench) {
  const names = b.agents.map(describeSpec);
  const cell = (i: number, j: number) => {
    const r = b.results.find(x => (x.a === i && x.b === j) || (x.a === j && x.b === i));
    if (!r) return { w: 0, d: 0, l: 0 };
    return r.a === i ? { w: r.aWins, d: r.draws, l: r.bWins } : { w: r.bWins, d: r.draws, l: r.aWins };
  };
  const rows = b.agents.map((_, i) => {
    let total = 0;
    const cells = b.agents.map((__, j) => {
      if (i === j) return '<td class="muted">·</td>';
      const c = cell(i, j);
      total += c.w + c.d / 2;
      const cls = c.w > c.l ? 'win' : c.w < c.l ? 'loss' : '';
      return `<td class="${cls}">${c.w}-${c.d}-${c.l}</td>`;
    });
    return { html: `<tr><th scope="row">${esc(names[i])}</th>${cells.join('')}<td><b>${total}</b></td></tr>`, total };
  }).sort((x, y) => y.total - x.total);
  return `<div class="table-scroll"><table class="crosstable"><thead><tr><th></th>${names.map(n => `<th scope="col">${esc(n)}</th>`).join('')}<th>score</th></tr></thead>`
    + `<tbody>${rows.map(r => r.html).join('')}</tbody></table></div>`
    + `<p class="small muted">${b.games} games per pairing (colors alternate), ${b.ms} ms per move for the timed agents, run ${b.date} with <code>npm run bench</code>. cells are wins-draws-losses for the agent on the left; score counts a draw as half. the arena tab runs the same matches in your browser.</p>`;
}

interface AgentDoc {
  name: string;
  idea: string;
  how: string[];
  good: string;
  bad: string;
  setting: string;
  panel: string;
}

// Long-form explanations. Each one describes what the code in src/agents does.
const AGENT_DOCS: AgentDoc[] = [
  {
    name: 'random',
    idea: 'picks one of the legal moves at random.',
    how: ['list every legal move (captures only, if there are any, since captures are mandatory).', 'pick one, each equally likely.'],
    good: 'nothing. it\'s the baseline: anything with a plan should beat it every time.',
    bad: 'everything.',
    setting: 'none.',
    panel: 'every legal move, all equally likely.',
  },
  {
    name: 'greedy',
    idea: 'looks exactly one move ahead and plays whatever leaves the best-looking board.',
    how: [
      'for each legal move, make the move on a copy of the board.',
      'score the resulting board with the evaluation function (see below).',
      'play the highest-scoring move, breaking ties at random.',
    ],
    good: 'it takes the bigger of two captures, and it pushes men toward being crowned.',
    bad: 'it never looks at your reply. in checkers that\'s fatal: because captures are mandatory, a man moved next to an enemy piece often just gets jumped. in the tournament it does no better than random.',
    setting: 'none.',
    panel: 'the score of the board after each move, in men.',
  },
  {
    name: 'minimax',
    idea: 'assumes both players play perfectly, and looks at every possible line a fixed number of moves deep.',
    how: [
      'build the game tree: every move it could make, every reply to each, every reply to those, down to the depth limit. one ply is one move by one player.',
      'score the positions at the bottom of the tree with the evaluation function. a won or lost game scores far beyond any board, and a quicker win scores higher, so it goes for the fastest win and the slowest loss.',
      'work back up the tree: on its own turns a position is worth its best move, on your turns it\'s worth your best reply (the one worst for it).',
      'play the move whose value comes out highest.',
    ],
    good: 'it never misses anything within its horizon. if there\'s a two-for-one trap three plies deep, depth 3 sees it.',
    bad: 'it\'s blind past the horizon, and the work grows fast: each extra ply costs about 5 times as much (positions offer up to a dozen moves, fewer when a capture is forced). depth 6 is already around 14,000 positions in a typical middlegame. it can also stop in the middle of a capture exchange and misjudge it.',
    setting: 'depth, in plies (1 to 6).',
    panel: 'the value of each move, in men (+1.0 means a man ahead), and the line it expects both sides to play.',
  },
  {
    name: 'alpha-beta',
    idea: 'gets exactly the same answer as minimax at the same depth, but skips the lines that can\'t change it, so it can search much deeper in the same time.',
    how: [
      'pruning: while searching, it tracks the best result it\'s already sure of (alpha) and the best result the opponent is already sure of (beta). as soon as one of your replies shows a move is worse than an alternative it already has, it stops looking at that move\'s other replies. no reply could make it better.',
      'move ordering: pruning works best when good moves are tried first. at the top of the tree it tries moves in the order the previous round ranked them. deeper down it tries "killer" moves first (quiet moves that caused a cutoff in another line at the same distance from the top), then captures that take more pieces.',
      'iterative deepening: it searches 1 ply deep, then 2, then 3, and so on until its time is up, and plays the best move from the deepest search it finished. each round costs several times the one before, so the early rounds are nearly free, and they supply the move ordering for the next one.',
      'capture extension: at the depth limit, if a capture is pending (and captures are forced), it keeps searching captures, up to 8 extra plies, so it never judges a position in the middle of an exchange.',
    ],
    good: 'depth. in half a second it typically finishes 11 plies, sometimes 13 or more; plain minimax would get to about 8 in the same time. it\'s the strongest agent here.',
    bad: 'it\'s only as good as its evaluation function past the horizon, and that function only knows material and a few simple positional rules.',
    setting: 'think time per move.',
    panel: 'the depth it reached, the value of each move, and the expected line. a "≤" means the search proved that move is no better than the best one without working out its exact value, which is the pruning at work.',
  },
  {
    name: 'mcts',
    idea: 'monte carlo tree search: instead of evaluating positions, it plays thousands of quick random games and steers them toward the moves that keep winning.',
    how: [
      'each simulation starts at the current position and walks down a tree of positions it has already tried. at each step it picks the move with the highest UCB1 score: its win rate so far, plus a bonus for moves that have been tried less (win rate + √2 · √(ln N / n), where N counts visits to the position and n visits to the move). this balances exploiting good moves against exploring uncertain ones.',
      'when it reaches a position the tree hasn\'t expanded yet, it adds all of its moves. if one of them wins on the spot, it keeps only that one ("decisive moves").',
      'from there it plays random moves to the end of the game (a playout; one that runs past 200 plies counts as a draw). a win counts 1, a draw ½, a loss 0.',
      'it credits the result to every position it passed through, each one scored for the player who made the move into it. so on your turns it explores the replies that are best for you, not for itself.',
      'when time is up, it plays the move it explored the most.',
    ],
    good: 'it needs no knowledge of checkers beyond the rules, and it spends its effort on the lines that matter. the same method, guided by neural networks, is how alphago beat the best human go players.',
    bad: 'random playouts are noisy. from most positions a random game is close to a coin flip, so its win estimates hover near 50% and it can miss sharp tactics that a few plies of exact search would see.',
    setting: 'think time per move.',
    panel: 'how many simulations went through each move and how often they won. thicker arrows on the board are moves it explored more.',
  },
  {
    name: 'mcts + eval',
    idea: 'the same tree search, but each playout stops after 6 random moves and the evaluation function judges who is ahead.',
    how: [
      'selection, expansion and backpropagation work exactly as in mcts.',
      'a playout plays at most 6 random moves. if the game hasn\'t ended, the position is scored with the evaluation function and converted to a win probability: 1 / (1 + 10^(−score / 400)), where the score is in hundredths of a man. one man ahead is about a 64% chance.',
    ],
    good: 'short playouts are less noisy than random games to the end, and much faster, so it runs more simulations. it beats plain mcts and holds alpha-beta to mostly draws.',
    bad: 'it inherits the evaluation function\'s blind spots, and 6 random moves can still stop mid-exchange.',
    setting: 'think time per move.',
    panel: 'the same as mcts.',
  },
];

function agentDocHtml(d: AgentDoc) {
  return `<article class="agent-doc">
    <h3>${esc(d.name)}</h3>
    <p class="agent-idea">${esc(d.idea)}</p>
    <ol class="agent-steps">${d.how.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
    <dl class="agent-facts">
      <div><dt>good at</dt><dd>${esc(d.good)}</dd></div>
      <div><dt>bad at</dt><dd>${esc(d.bad)}</dd></div>
      <div><dt>setting</dt><dd>${esc(d.setting)}</dd></div>
      <div><dt>thinking panel</dt><dd>${esc(d.panel)}</dd></div>
    </dl>
  </article>`;
}

export function aboutView() {
  const intro = h('div', {});
  intro.innerHTML = `
    <p>checkers arena pits six game-playing algorithms against each other, and against you. they range from picking moves at random to searching more than ten plies (single moves) ahead. in <b>watch</b> mode you can see each one reason: which moves it's weighing, how much it likes each, and why it picked one.</p>
    <p>every agent runs in your browser, in a background thread. nothing is sent anywhere.</p>`;

  const ideas = h('div', {});
  ideas.innerHTML = `
    <p>a few ideas come up in several of the agents:</p>
    <dl class="agent-facts">
      <div><dt>game tree</dt><dd>the current position, every move from it, every reply to each move, and so on. searching means exploring part of this tree.</dd></div>
      <div><dt>ply</dt><dd>one move by one player. "4 plies deep" means two moves each.</dd></div>
      <div><dt>evaluation function</dt><dd>a quick guess at who's ahead, used where the search stops. greedy, minimax, alpha-beta and mcts + eval share one: a man is worth 100 points and a king 160. a man gets 3 more points for each row it has advanced, and 6 for staying on its home row, where it blocks the other side from crowning. any piece in the central 4×4 squares gets 4. the score is the difference between the two sides.</dd></div>
    </dl>`;

  const agents = h('div', { class: 'agent-docs' });
  agents.innerHTML = AGENT_DOCS.map(agentDocHtml).join('');

  return h('div', { class: 'about-layout' },
    box('ABOUT', intro),
    box('KEY IDEAS', ideas),
    box('THE AGENTS', agents),
    box('TOURNAMENT', (() => {
      const d = h('div', {});
      d.innerHTML = bench ? benchTable(bench) : '<p class="muted">no tournament results yet. run <code>npm run bench</code>.</p>';
      return d;
    })()),
  );
}
