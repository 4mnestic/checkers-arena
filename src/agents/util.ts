import { WIN } from '../engine/checkers';

export const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Small seeded PRNG (mulberry32), so tests and benchmarks are repeatable. */
export function seededRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(xs: T[], rng: () => number) => xs[Math.floor(rng() * xs.length)];

export const pct = (p: number) => `${Math.round(p * 100)}%`;

export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Format a search score as a material edge, e.g. "+1.2 men" or "wins in 5". */
export function fmtScore(score: number) {
  if (score >= WIN - 1000) return `wins in ${WIN - score}`;
  if (score <= -WIN + 1000) return `loses in ${WIN + score}`;
  const men = score / 100;
  return `${men >= 0 ? '+' : ''}${men.toFixed(1)} men`;
}

/** Calls fn at most every `interval` ms. */
export function throttle(interval: number) {
  let last = now();
  return (fn: () => void) => {
    const t = now();
    if (t - last >= interval) {
      last = t;
      fn();
    }
  };
}
