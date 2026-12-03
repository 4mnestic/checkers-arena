import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/700.css';
import './style.css';
import { aboutView } from './ui/aboutView';
import { ArenaView } from './ui/arenaView';
import { GameView } from './ui/gameView';

type Tab = 'play' | 'watch' | 'arena' | 'about';
const TABS: Tab[] = ['play', 'watch', 'arena', 'about'];

const app = document.getElementById('app')!;
const buttons = [...document.querySelectorAll<HTMLButtonElement>('.tabs button')];

// Views are built the first time their tab opens, then kept. Leaving a game
// tab pauses its bots; an arena match keeps running in the background.
const views: Partial<Record<Tab, { el: HTMLElement; game?: GameView }>> = {};
let current: Tab | null = null;

function build(tab: Tab) {
  switch (tab) {
    case 'play': { const game = new GameView('play'); return { el: game.el, game }; }
    case 'watch': { const game = new GameView('watch'); return { el: game.el, game }; }
    case 'arena': return { el: new ArenaView().el };
    case 'about': return { el: aboutView() };
  }
}

function show(tab: Tab) {
  if (tab === current) return;
  if (current) views[current]!.game?.setActive(false);
  const view = (views[tab] ??= build(tab));
  current = tab;
  app.replaceChildren(view.el);
  view.game?.setActive(true);
  for (const b of buttons) {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  app.setAttribute('aria-labelledby', `tab-${tab}`);
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
}

for (const b of buttons) b.addEventListener('click', () => show(b.dataset.tab as Tab));
// arrow keys move between tabs, as in any tab bar
document.querySelector('.tabs')!.addEventListener('keydown', e => {
  const key = (e as KeyboardEvent).key;
  const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
  if (!step || !current) return;
  e.preventDefault();
  const next = TABS[(TABS.indexOf(current) + step + TABS.length) % TABS.length];
  show(next);
  buttons.find(b => b.dataset.tab === next)!.focus();
});
window.addEventListener('hashchange', () => {
  const tab = location.hash.slice(1) as Tab;
  if (TABS.includes(tab)) show(tab);
});

const initial = location.hash.slice(1) as Tab;
show(TABS.includes(initial) ? initial : 'play');
