// Round-robin tournament between the agents, run from the command line:
//
//   npm run bench -- --ms 250 --games 10
//
// Each pairing plays `games` games (colors alternate) in its own process, up
// to --jobs at a time. Results go to src/data/bench.json (shown on the
// app's about page) and a table is printed for the README.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeSpec, type AgentSpec } from '../src/agents';
import { seededRng } from '../src/agents/util';
import { playGame } from '../src/engine/match';

const args = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((acc, x, i, all) => {
  if (x.startsWith('--')) acc.push([x.slice(2), all[i + 1]]);
  return acc;
}, []));
const ms = Number(args.ms ?? 250);
const games = Number(args.games ?? 10);
const jobs = Number(args.jobs ?? Math.max(1, cpus().length));

const agents: AgentSpec[] = [
  { kind: 'random', level: 0 },
  { kind: 'greedy', level: 0 },
  { kind: 'minimax', level: 3 },
  { kind: 'alphabeta', level: ms },
  { kind: 'mcts', level: ms },
  { kind: 'mcts-eval', level: ms },
];
const pairs: [number, number][] = [];
for (let i = 0; i < agents.length; i++) for (let j = i + 1; j < agents.length; j++) pairs.push([i, j]);

interface PairResult { a: number; b: number; aWins: number; draws: number; bWins: number; plies: number }

function runPair(p: number): PairResult {
  const [i, j] = pairs[p];
  const rng = seededRng(1000 + p);
  const r: PairResult = { a: i, b: j, aWins: 0, draws: 0, bWins: 0, plies: 0 };
  for (let g = 0; g < games; g++) {
    const aBlue = g % 2 === 0;
    const rec = playGame(aBlue ? agents[i] : agents[j], aBlue ? agents[j] : agents[i], rng);
    r.plies += rec.plies;
    if (rec.result === 0) r.draws++;
    else if ((rec.result === 1) === aBlue) r.aWins++;
    else r.bWins++;
  }
  return r;
}

const self = fileURLToPath(import.meta.url);

if (args.pair !== undefined) {
  process.stdout.write(JSON.stringify(runPair(Number(args.pair))));
} else {
  const results: PairResult[] = [];
  let next = 0;
  const t0 = Date.now();
  await new Promise<void>(done => {
    let active = 0;
    const launch = () => {
      if (next >= pairs.length) { if (active === 0) done(); return; }
      const p = next++;
      active++;
      let out = '';
      const child = spawn(process.execPath, ['--import', 'tsx', self, '--pair', String(p), '--ms', String(ms), '--games', String(games)]);
      child.stdout.on('data', d => (out += d));
      child.stderr.pipe(process.stderr);
      child.on('close', () => {
        const r: PairResult = JSON.parse(out);
        results.push(r);
        console.error(`${describeSpec(agents[r.a])} vs ${describeSpec(agents[r.b])}: ${r.aWins}-${r.draws}-${r.bWins}`);
        active--;
        launch();
      });
    };
    for (let k = 0; k < jobs; k++) launch();
  });

  const names = agents.map(describeSpec);
  const score = (i: number, j: number) => {
    const r = results.find(x => (x.a === i && x.b === j) || (x.a === j && x.b === i))!;
    const [w, l] = r.a === i ? [r.aWins, r.bWins] : [r.bWins, r.aWins];
    return { w, d: r.draws, l };
  };
  const rows = agents.map((_, i) => {
    const cells = agents.map((__, j) => {
      if (i === j) return '·';
      const s = score(i, j);
      return `${s.w}-${s.d}-${s.l}`;
    });
    const total = agents.reduce((sum, __, j) => (i === j ? sum : sum + score(i, j).w + score(i, j).d / 2), 0);
    return { name: names[i], cells, total };
  });
  const table = [
    `| | ${names.join(' | ')} | score |`,
    `|---|${names.map(() => '---').join('|')}|---|`,
    ...rows.map(r => `| **${r.name}** | ${r.cells.join(' | ')} | ${r.total} / ${games * (agents.length - 1)} |`),
  ].join('\n');
  console.log(`\n${games} games per pairing, ${ms} ms per move for the timed agents. Cells are wins-draws-losses for the row agent.\n`);
  console.log(table);
  console.error(`\ntook ${Math.round((Date.now() - t0) / 1000)} s`);

  const outFile = resolve(dirname(self), '../src/data/bench.json');
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify({ ms, games, date: new Date().toISOString().slice(0, 10), agents, results }, null, 2) + '\n');
}
