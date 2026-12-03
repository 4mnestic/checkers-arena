import type { Player } from '../engine/checkers';

export interface EvalPoint { ply: number; blue: number; mover: Player; label: string }

const W = 360, H = 120, PAD = 6;

/** Each agent's estimate of blue's chances after its move, over the game. */
export function renderChart(el: HTMLElement, points: EvalPoint[], plies: number) {
  const n = Math.max(40, plies + 1);
  const x = (ply: number) => PAD + (ply / n) * (W - 2 * PAD);
  const y = (p: number) => PAD + (1 - p) * (H - 2 * PAD);
  let s = `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="estimated chance that blue wins, after each move">`;
  s += `<rect x="${PAD}" y="${PAD}" width="${W - 2 * PAD}" height="${H - 2 * PAD}" class="chart-frame" />`;
  s += `<line x1="${PAD}" x2="${W - PAD}" y1="${y(0.5)}" y2="${y(0.5)}" class="chart-mid" />`;
  s += `<text x="${PAD + 4}" y="${PAD + 11}" class="chart-label">blue winning</text>`;
  s += `<text x="${PAD + 4}" y="${H - PAD - 4}" class="chart-label">white winning</text>`;
  if (points.length > 1) {
    s += `<polyline points="${points.map(p => `${x(p.ply).toFixed(1)},${y(p.blue).toFixed(1)}`).join(' ')}" class="chart-line" />`;
  }
  for (const p of points) {
    s += `<circle cx="${x(p.ply).toFixed(1)}" cy="${y(p.blue).toFixed(1)}" r="2.6" class="chart-dot ${p.mover === 1 ? 'blue' : 'white'}"><title>${p.label}</title></circle>`;
  }
  s += '</svg>';
  el.innerHTML = s;
}
