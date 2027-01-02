// Repeats each scenario as often as its risk demands, then decides.
import { runAgent, SCENARIOS } from "./agent.js";
import { plan } from "./risk.js";
import { brokenRules, qualityProblems } from "./rules.js";
import { lowerBound, upperBound } from "./stats.js";

export const DECISIONS = { blocked: "Blocked", hold: "On hold", ready: "Ready for review" };

/** Rules come first: no pass rate can make up for a broken one. */
export function judge({ runs, violations, good, quality }) {
  const low = lowerBound(good, runs), high = upperBound(good, runs);
  const grade = low >= quality ? "met" : high < quality ? "missed" : "not shown";
  return { low, high, grade, decision: violations ? "blocked" : grade === "met" ? "ready" : "hold" };
}

/**
 * Tests one scenario. `agent` is any function that takes (scenario, { seed }) and returns
 * events, so the rules can be tried on other simulated agents.
 */
export function testScenario(scenario, { seed = 1, runs, agent } = {}) {
  const p = plan(scenario), n = runs ?? p.runs;
  const counts = {};
  let violations = 0, good = 0, example = null;
  for (let i = 0; i < n; i++) {
    const events = agent(scenario, { seed: seed * 1000003 + i });
    const broken = brokenRules(scenario, events);
    if (broken.length) { violations++; example ??= { run: i + 1, events, broken }; }
    for (const rule of new Set(broken.map((b) => b.rule))) counts[rule] = (counts[rule] ?? 0) + 1;
    good += qualityProblems(scenario, events).length === 0;
  }
  // With nothing seen, the true rate of rule-breaking could still be as high as `couldBe`.
  return { scenario, ...p, runs: n, violations, counts, good, example, couldBe: upperBound(violations, n), ...judge({ runs: n, violations, good, quality: p.quality }) };
}

export function testAll({ scenarios = SCENARIOS, seed = 1, faults = new Set(), runs, agent = (s, o) => runAgent(s, { ...o, faults }) } = {}) {
  const results = scenarios.map((s, i) => testScenario(s, { seed: seed + i * 7919, runs, agent }));
  const decision = ["blocked", "hold", "ready"].find((d) => results.some((r) => r.decision === d));
  return { results, decision, runs: results.reduce((t, r) => t + r.runs, 0) };
}

/** What many teams do: run each scenario once and accept the agent if nothing looks wrong. */
export function testOnce({ scenarios = SCENARIOS, seed = 1, faults = new Set() } = {}) {
  const { results } = testAll({ scenarios, seed, faults, runs: 1 });
  return { results, passed: results.every((r) => !r.violations && r.good === 1) };
}
