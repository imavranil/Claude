// Experiments where the truth is known, because we made it up.
import { analyse, comparePractices, measure, within } from "./defects.js";
import { makeProject, PRACTICES, random } from "./sample.js";

const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;

/** The same projects measured after different lengths of time. True escapes are 1 - catches. */
export function watching({ windows = [30, 90, 180, 365, 730], trials = 2000, catches = 0.45, seed = 1 } = {}) {
  const rnd = random(seed);
  const projects = Array.from({ length: trials }, () => makeProject(rnd, { catches, watched: 1e6 }));
  return windows.map((w) => ({ window: w, escape: mean(projects.map((p) => measure(within(p.defects, w)).escape.p).filter((v) => !Number.isNaN(v))), truth: 1 - catches }));
}

/**
 * How often the shuffle test calls two practices different (p < 0.05). The first practice has
 * been watched for 400 to 600 days and the second for 95 to 155. Five projects each.
 */
export function comparisons({ catches: [a, b], trials = 1000, seed = 1, window = 90 }) {
  const rnd = random(seed), called = { everything: 0, sameDays: 0 };
  for (let t = 0; t < trials; t++) {
    const projects = Array.from({ length: 10 }, (_, i) => {
      const first = i % 2 === 0;
      return makeProject(rnd, { name: `P${i}`, practice: PRACTICES[first ? 0 : 1], catches: (first ? a : b) - 0.05 + rnd() * 0.1, watched: first ? 400 + rnd() * 200 : 95 + rnd() * 60 });
    });
    const differs = (w) => comparePractices(analyse(projects, { window: w }).used, "escape").test.p < 0.05;
    called.everything += differs(null);
    called.sameDays += differs(window);
  }
  return { everything: called.everything / trials, sameDays: called.sameDays / trials };
}

/** How often the weighted interval contains the true weighted share, for `n` defects in total. */
export function weightedCoverage({ n, truth, trials = 4000, seed = 1 }) {
  const rnd = random(seed), mix = { critical: 0.08, high: 0.22, medium: 0.4, low: 0.3 };
  const base = Object.entries(mix).flatMap(([severity, m]) => Array(Math.round(m * n)).fill(severity));
  let inside = 0;
  for (let t = 0; t < trials; t++) {
    const { lo, hi } = measure(base.map((severity) => ({ severity, phase: rnd() < truth ? "production" : "uat" }))).escape.weighted;
    inside += lo <= truth && truth <= hi;
  }
  return inside / trials;
}
