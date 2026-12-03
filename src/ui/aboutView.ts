import { AGENTS, describeSpec, type AgentSpec } from '../agents';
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

export function aboutView() {
  const agents = h('dl', { class: 'agent-list' });
  for (const a of AGENTS) agents.append(h('dt', {}, a.name), h('dd', {}, a.about));

  const intro = h('div', {});
  intro.innerHTML = `
    <p>this is the follow-up to <a href="https://github.com/4mnestic/checkers-monte-carlo-tree-search" target="_blank" rel="noopener noreferrer">checkers mcts</a>, a project where i wrote checkers in python and compared a monte carlo tree search agent against minimax. that project was a script and a paper. this one lets you play the agents yourself, watch them reason move by move, and run your own experiments.</p>
    <p>every agent runs in your browser, in a background thread. nothing is sent anywhere.</p>`;

  const changes = h('div', {});
  changes.innerHTML = `
    <p><b>the mcts was scoring the game from the wrong side.</b> the original agent credited every simulated win to the player at the root of the tree, even at positions where the opponent was choosing. so when it planned the opponent's replies, it picked the ones that were best <i>for itself</i>: it assumed the other side would cooperate. that's a big part of why it won only 5% of its games against depth-3 minimax. here each node is scored for the player who moved into it, and there's a test that catches the old behavior.</p>
    <p><b>rules.</b> a man that gets crowned during a jump now stops there (in the original it kept jumping as a king), and a game is drawn after 40 moves each without a capture or a man moving, so king-vs-king endings don't run forever.</p>
    <p><b>fair budgets.</b> the timed agents get the same think time per move instead of a fixed number of simulations or a fixed depth, so comparing them is apples to apples.</p>`;

  const rules = h('div', {});
  rules.innerHTML = `
    <p>standard american checkers. blue moves first, from the bottom. men move diagonally forward; kings (marked with a dot) move both ways. <b>captures are mandatory</b>, and a multi-jump has to be finished. a man that reaches the far row is crowned and its turn ends. you lose if you have no pieces or no legal moves. the small numbers are standard square numbers, which the move list uses (<code>11-15</code> is a move, <code>15x22</code> a capture).</p>`;

  return h('div', { class: 'about-layout' },
    box('ABOUT', intro),
    box('THE AGENTS', agents),
    box('WHAT CHANGED FROM THE ORIGINAL', changes),
    box('TOURNAMENT', (() => {
      const d = h('div', {});
      d.innerHTML = bench ? benchTable(bench) : '<p class="muted">no tournament results yet. run <code>npm run bench</code>.</p>';
      return d;
    })()),
    box('RULES', rules),
  );
}
