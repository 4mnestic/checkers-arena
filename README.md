# checkers arena

Play checkers against search algorithms, watch them think, and make them play each other. Everything runs in the browser.

This is the follow-up to [checkers-monte-carlo-tree-search](https://github.com/4mnestic/checkers-monte-carlo-tree-search), where I wrote checkers in Python and compared a Monte Carlo tree search agent against minimax. That project was a script and a paper; this one turns it into something you can play with.

## What's in it

- **play**: take on any agent at any strength. Ask for a hint or take back a move.
- **watch**: two agents play each other. While each one thinks, the board shows the moves it's weighing as arrows, and a panel shows its numbers, its favorite candidates, the line it expects, and one sentence on why it chose its move. A chart tracks how each side rates the game as it goes.
- **arena**: run a match of up to 100 games between any two agents. Colors alternate, games run in background threads, and the result comes with a win/draw/loss tally and an Elo estimate with a 95% range.

## The agents

| agent | how it decides | strength setting |
|---|---|---|
| random | any legal move | none |
| greedy | the move that leaves the best-looking board, ignoring the reply | none |
| minimax | every line to a fixed depth, no pruning | depth (1–6 plies) |
| alpha-beta | minimax with alpha-beta pruning, iterative deepening, move ordering (captures, killer moves, best-first at the root) and a capture-only search at the horizon | think time per move |
| mcts | Monte Carlo tree search with UCB1 and random playouts to the end of the game | think time per move |
| mcts + eval | the same search, but each playout stops after 6 random moves and the evaluation function scores the position | think time per move |

Minimax, alpha-beta and greedy share one evaluation function: material (a man is 100, a king 160), plus small bonuses for advanced men, a guarded back row and central squares.

## What changed from the original

**The MCTS was scoring from the wrong side.** The original agent added every simulated win to the counts of every node from the root player's point of view, including the nodes where the opponent was choosing. So when UCB1 picked the opponent's replies, it picked the ones that were best for the agent itself: the search assumed the opponent would cooperate. That's a large part of why it won only 5% of its games against depth-3 minimax. Here, each node is scored for the player who moved into it. `tests/agents.test.ts` has a position where the old scoring walks into a loss in 4 and the fixed version doesn't.

**Rules.** A man crowned during a multi-jump now stops there (the original kept jumping as a king). A game is drawn after 40 moves each without a capture or a man moving, so king-vs-king endings finish. MCTS playouts are capped too.

**Fair budgets.** The timed agents all get the same think time per move, rather than a fixed number of simulations or a fixed depth.

## Results

10 games per pairing, 250 ms per move for the timed agents. Cells are wins-draws-losses for the row agent.

| | random | greedy | minimax (3 plies) | alpha-beta (250 ms) | mcts (250 ms) | mcts + eval (250 ms) | score |
|---|---|---|---|---|---|---|---|
| **random** | · | 5-0-5 | 0-0-10 | 0-0-10 | 0-0-10 | 0-0-10 | 5 / 50 |
| **greedy** | 5-0-5 | · | 0-0-10 | 0-0-10 | 0-0-10 | 0-0-10 | 5 / 50 |
| **minimax (3 plies)** | 10-0-0 | 10-0-0 | · | 0-0-10 | 0-0-10 | 0-0-10 | 20 / 50 |
| **alpha-beta (250 ms)** | 10-0-0 | 10-0-0 | 10-0-0 | · | 7-3-0 | 3-7-0 | 45 / 50 |
| **mcts (250 ms)** | 10-0-0 | 10-0-0 | 10-0-0 | 0-3-7 | · | 2-4-4 | 35.5 / 50 |
| **mcts + eval (250 ms)** | 10-0-0 | 10-0-0 | 10-0-0 | 0-7-3 | 4-4-2 | · | 39.5 / 50 |

What stands out:

- **The MCTS fix matters.** Fixed MCTS beats depth-3 minimax 10-0-0, where the original won 5% of its games.
- **Alpha-beta is the strongest** at this time limit. Pruning lets it see 8 to 12 plies ahead, and in checkers, where material is easy to count, deep search beats random sampling.
- **Smarter playouts close most of the gap.** Cutting MCTS playouts short and scoring the position with the evaluation function turns 0-3-7 against alpha-beta into 0-7-3, and beats plain MCTS 4-4-2.
- **Greedy is no better than random** (5-0-5). Looking one move ahead without considering the reply just walks men into captures.

Ten games per pairing is a small sample, so read these as rough. The arena tab runs the same matches with any settings.

## Running it

```bash
npm install
npm run dev      # local dev server
npm test         # rules and agent tests
npm run build    # type-check and build to dist/
npm run bench -- --ms 250 --games 10   # round-robin tournament; writes src/data/bench.json
```

TypeScript and Vite, with no framework and no runtime dependencies. Searches run in Web Workers so the page stays responsive.

```
src/engine/checkers.ts   rules, notation, evaluation
src/engine/match.ts      play a full game between two agents
src/agents/              random, greedy, minimax, alpha-beta, mcts
src/workers/             one worker for a single search, one for arena games
src/ui/                  board, chart, play/watch screen, arena, about
scripts/bench.ts         the round-robin tournament
tests/                   vitest
```
