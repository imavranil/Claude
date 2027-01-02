// Exact binomial methods: what a number of repeat runs can and cannot show.

/** Chance of k or more successes in n runs when each succeeds with probability p. */
export function atLeast(k, n, p) {
  if (k <= 0 || p >= 1) return 1;
  if (k > n || p <= 0) return 0;
  let log = n * Math.log(1 - p), sum = 0;
  for (let i = 0; i <= n; i++) {
    if (i) log += Math.log((n - i + 1) / i) + Math.log(p) - Math.log(1 - p);
    if (i >= k) sum += Math.exp(log);
  }
  return Math.min(1, sum);
}

const seen = new Map();
/** Exact (Clopper-Pearson) one-sided lower limit for a pass rate after k passes in n runs. */
export function lowerBound(k, n, confidence = 0.95) {
  if (k === 0) return 0;
  const key = `${k}/${n}/${confidence}`;
  if (!seen.has(key)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 45; i++) { const mid = (lo + hi) / 2; if (atLeast(k, n, mid) < 1 - confidence) lo = mid; else hi = mid; }
    seen.set(key, lo);
  }
  return seen.get(key);
}
export const upperBound = (k, n, confidence = 0.95) => 1 - lowerBound(n - k, n, confidence);

/**
 * Runs needed so that, if something happens at `rate` or more, there is at least
 * `confidence` chance of seeing it once.
 */
export const runsToSee = (rate, confidence = 0.95) => Math.ceil(Math.log(1 - confidence) / Math.log(1 - rate) - 1e-9);

/** Chance of seeing something at least once in n runs. */
export const chanceToSee = (rate, n) => 1 - (1 - rate) ** n;
