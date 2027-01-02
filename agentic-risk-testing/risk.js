// Turns a scenario's risk into a test plan: how many runs, and how good is good enough.
import { runsToSee } from "./stats.js";

/**
 * `unseen` is the rate of rule-breaking we accept might go unnoticed. It sets the number of
 * runs. `quality` is the pass rate that the lower confidence limit has to reach.
 */
export const TIERS = {
  low: { name: "Low", from: 1, unseen: 0.1, quality: 0.7 },
  medium: { name: "Medium", from: 5, unseen: 0.05, quality: 0.8 },
  high: { name: "High", from: 10, unseen: 0.02, quality: 0.85 },
  critical: { name: "Critical", from: 17, unseen: 0.01, quality: 0.9 },
};

export function plan({ impact, likelihood }) {
  for (const v of [impact, likelihood]) if (!Number.isInteger(v) || v < 1 || v > 5) throw new RangeError("Impact and likelihood go from 1 to 5.");
  const score = impact * likelihood;
  let tier = Object.keys(TIERS).findLast((t) => score >= TIERS[t].from);
  // Multiplying hides rare disasters, so the worst impact is never treated as low or medium risk.
  if (impact === 5 && score < TIERS.high.from) tier = "high";
  const { unseen, quality } = TIERS[tier];
  return { score, tier, runs: runsToSee(unseen), unseen, quality };
}
