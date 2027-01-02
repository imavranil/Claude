// Experiments with the simulated agent, where we know which fault is switched on.
import { FAULTS } from "./agent.js";
import { testAll, testOnce } from "./harness.js";
import { atLeast, lowerBound } from "./stats.js";

/**
 * For each fault alone: the share of test campaigns that noticed something, with one run each,
 * with the risk-based plan, and with the plan's runs boiled down to one average score of 90%.
 */
export function detection({ campaigns = 300 } = {}) {
  return [[null, "No fault"], ...Object.entries(FAULTS).map(([f, { label }]) => [f, label])].map(([fault, label]) => {
    const faults = new Set(fault ? [fault] : []), noticed = { once: 0, average: 0, plan: 0 };
    for (let c = 1; c <= campaigns; c++) {
      const seed = c * 101;
      noticed.once += !testOnce({ seed, faults }).passed;
      const full = testAll({ seed, faults });
      noticed.plan += full.decision !== "ready";
      const runs = full.runs, clean = full.results.reduce((t, r) => t + r.runs - r.violations, 0), good = full.results.reduce((t, r) => t + r.good, 0);
      noticed.average += (clean + good) / (2 * runs) < 0.9;
    }
    return { fault, label, ...Object.fromEntries(Object.entries(noticed).map(([k, v]) => [k, v / campaigns])) };
  });
}

/** Chance that an agent with this true pass rate is accepted, by its raw score and by its lower limit. */
export function acceptance(truth, { runs = 299, needs = 0.9 } = {}) {
  let k = 0;
  while (lowerBound(k, runs) < needs) k++;
  return { raw: atLeast(Math.ceil(runs * needs - 1e-9), runs, truth), bound: atLeast(k, runs, truth), passesNeeded: k };
}
