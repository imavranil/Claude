import { FAULTS, SCENARIOS } from "./agent.js";
import { DECISIONS, testAll, testOnce } from "./harness.js";
import { plan, TIERS } from "./risk.js";
import { acceptance, detection } from "./simulate.js";
import { chanceToSee } from "./stats.js";

const pct = (x, d = 0) => `${(100 * x).toFixed(d)}%`;

function evaluate() {
  console.log("Chance of seeing a fault at least once (exact)\n");
  const counts = [1, 10, ...Object.keys(TIERS).map((t) => plan({ impact: { low: 1, medium: 3, high: 4, critical: 5 }[t], likelihood: { low: 1, medium: 2, high: 3, critical: 4 }[t] }).runs)];
  console.log("Runs".padEnd(18) + counts.map((n) => String(n).padStart(7)).join(""));
  for (const rate of [0.01, 0.02, 0.05, 0.1]) console.log(`Fault in ${pct(rate)}`.padEnd(18) + counts.map((n) => pct(chanceToSee(rate, n)).padStart(7)).join(""));

  console.log("\nShare of 300 test campaigns that noticed each fault\n");
  console.log("".padEnd(46) + "One run each".padStart(14) + "Average score".padStart(15) + "Risk plan".padStart(11));
  for (const r of detection()) console.log(r.label.padEnd(46) + pct(r.once).padStart(14) + pct(r.average).padStart(15) + pct(r.plan).padStart(11));

  const { passesNeeded } = acceptance(0.9);
  console.log(`\nChance of accepting an agent when 90% quality is needed, 299 runs (exact). The lower limit needs ${passesNeeded} passes.\n`);
  console.log("True pass rate    Raw score 90%    Lower limit 90%");
  for (const t of [0.85, 0.88, 0.9, 0.92, 0.95, 0.98]) { const a = acceptance(t); console.log(pct(t).padEnd(18) + pct(a.raw, 1).padEnd(17) + pct(a.bound, 1)); }

  const total = SCENARIOS.reduce((t, s) => t + plan(s).runs, 0), flat = Math.floor(total / SCENARIOS.length);
  console.log(`\nThe plan uses ${total} runs. Shared out evenly that is ${flat} per scenario.`);
  console.log(`Chance of seeing a 1% fault in the critical scenario: ${pct(chanceToSee(0.01, flat))} with an even split, ${pct(chanceToSee(0.01, 299))} with the plan.`);
  console.log(`Chance of seeing a 1% fault in the low-risk scenario: ${pct(chanceToSee(0.01, flat))} with an even split, ${pct(chanceToSee(0.01, 29))} with the plan.`);
}

const args = process.argv.slice(2);
if (args[0] === "--evaluate") evaluate();
else {
  const at = args.indexOf("--seed"), seed = at < 0 ? 1 : Number(args[at + 1]);
  const names = args.filter((a, i) => at < 0 || (i !== at && i !== at + 1)), unknown = names.filter((n) => !Object.hasOwn(FAULTS, n));
  if (unknown.length || !Number.isInteger(seed)) {
    console.error(unknown.length ? `Unknown fault: ${unknown.join(", ")}. Choose from: ${Object.keys(FAULTS).join(", ")}` : "The seed must be a whole number.");
    process.exit(2);
  }
  const faults = new Set(names), full = testAll({ seed, faults });
  console.log(`Faults switched on: ${names.map((n) => FAULTS[n].label).join("; ") || "none"}`);
  console.log(`One run of each scenario: ${testOnce({ seed, faults }).passed ? "nothing looks wrong" : "something looks wrong"}`);
  console.log(`Risk-based plan, ${full.runs} runs: ${DECISIONS[full.decision].toUpperCase()}\n`);
  console.log("Scenario".padEnd(42) + "Risk".padEnd(14) + "Runs".padStart(5) + "  Rules broken".padEnd(16) + "Quality (lower limit, needed)".padEnd(32) + "Decision");
  for (const r of full.results) {
    console.log(r.scenario.name.padEnd(42) + `${r.score} ${TIERS[r.tier].name}`.padEnd(14) + String(r.runs).padStart(5) + `  ${r.violations ? `${r.violations} run${r.violations > 1 ? "s" : ""}` : "none"}`.padEnd(16)
      + `${pct(r.good / r.runs)} (${pct(r.low)}, ${pct(r.quality)})`.padEnd(32) + DECISIONS[r.decision]);
  }
  const first = full.results.find((r) => r.example);
  if (first) console.log(`\nFirst broken rule: ${first.scenario.name}, run ${first.example.run}: ${first.example.broken[0].why}`);
  if (full.decision !== "ready") process.exitCode = 1;
}
