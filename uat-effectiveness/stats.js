// Interval and comparison methods that still behave when the counts are small.

export const Z95 = 1.959963984540054;

/** Wilson score interval for k out of n. Never leaves 0 to 1, and is not a point when k is 0. */
export function wilson(k, n, z = Z95) {
  if (!n) return { p: NaN, lo: 0, hi: 1 };
  const p = k / n, d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z / d) * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return { p, lo: k === 0 ? 0 : mid - half, hi: k === n ? 1 : mid + half };
}

/** The textbook interval, kept only to show how it goes wrong with small counts. */
export function wald(k, n, z = Z95) {
  const p = k / n, half = z * Math.sqrt((p * (1 - p)) / n);
  return { p, lo: p - half, hi: p + half };
}

/**
 * Interval for a sum of independent proportions, each times a fixed number c.
 * It joins the separate Wilson intervals (the MOVER method of Zou and Donner).
 * With c = 1 and -1 it is Newcombe's interval for the difference of two proportions.
 */
export function combine(parts) {
  let p = 0, below = 0, above = 0;
  for (const { k, n, c } of parts) {
    const w = wilson(k, n);
    const [lo, hi] = c >= 0 ? [w.lo, w.hi] : [w.hi, w.lo];
    p += c * w.p;
    below += (c * (w.p - lo)) ** 2;
    above += (c * (hi - w.p)) ** 2;
  }
  return { p, lo: p - Math.sqrt(below), hi: p + Math.sqrt(above) };
}

/** Share of the total severity weight, treating the number of defects at each severity as fixed. */
export function weightedShare(strata) {
  const used = strata.filter((s) => s.n > 0 && s.w > 0);
  const total = used.reduce((t, s) => t + s.w * s.n, 0);
  if (!total) return { p: NaN, lo: 0, hi: 1 };
  const r = combine(used.map((s) => ({ k: s.k, n: s.n, c: (s.w * s.n) / total })));
  return { p: r.p, lo: Math.max(0, r.lo), hi: Math.min(1, r.hi) };
}

/** Chance of each count from 0 to n when every trial succeeds with probability p. */
export function binomial(n, p) {
  const out = [];
  let logC = 0;
  for (let k = 0; k <= n; k++) {
    if (k) logC += Math.log((n - k + 1) / k);
    out.push(p === 0 ? +(k === 0) : p === 1 ? +(k === n) : Math.exp(logC + k * Math.log(p) + (n - k) * Math.log(1 - p)));
  }
  return out;
}

/** How often an interval method contains the true p. Worked out exactly, not simulated. */
export function coverage(method, n, p) {
  return binomial(n, p).reduce((sum, chance, k) => {
    const { lo, hi } = method(k, n);
    return sum + (lo <= p && p <= hi ? chance : 0);
  }, 0);
}

/**
 * Shuffle test: if the group labels meant nothing, how often would the group means be at
 * least this far apart? Tries every arrangement when there are at most `limit` of them,
 * otherwise `limit` random ones. `groups` is a list of lists of numbers, one per project.
 */
export function shuffleTest(groups, { limit = 20000, rnd = Math.random } = {}) {
  groups = groups.filter((g) => g.length);
  const all = groups.flat(), sizes = groups.map((g) => g.length);
  if (groups.length < 2) return { p: NaN, tried: 0, exact: true };
  // With the values fixed, a larger sum of (group total squared / size) means a wider spread of means.
  const centre = all.reduce((a, b) => a + b, 0) / all.length;
  const values = all.map((v) => v - centre);
  const spread = (totals) => totals.reduce((s, t, i) => s + (t * t) / sizes[i], 0);
  let at = 0;
  const seen = spread(sizes.map((n) => values.slice(at, (at += n)).reduce((a, b) => a + b, 0))) - 1e-12;

  let arrangements = 1, left = all.length;
  for (const n of sizes) for (let i = 1; i <= n; i++) arrangements *= left-- / i;
  let extreme = 0;
  if (arrangements <= limit + 0.5) {
    const totals = sizes.map(() => 0), room = [...sizes];
    let tried = 0;
    (function place(i) {
      if (i === values.length) { tried++; extreme += spread(totals) >= seen; return; }
      for (let g = 0; g < room.length; g++) if (room[g]) {
        const before = totals[g];
        room[g]--; totals[g] += values[i];
        place(i + 1);
        room[g]++; totals[g] = before;
      }
    })(0);
    return { p: extreme / tried, tried, exact: true };
  }
  for (let t = 0; t < limit; t++) {
    for (let i = values.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [values[i], values[j]] = [values[j], values[i]]; }
    at = 0;
    extreme += spread(sizes.map((n) => values.slice(at, (at += n)).reduce((a, b) => a + b, 0))) >= seen;
  }
  return { p: (extreme + 1) / (limit + 1), tried: limit, exact: false };
}
