import { readFileSync } from "node:fs";
import { analyse, comparePractices, MEASURES, PHASES, readDefects } from "./defects.js";
import { random } from "./sample.js";
import { comparisons, watching, weightedCoverage } from "./simulate.js";
import { coverage, wald, wilson } from "./stats.js";

const pct = (x) => (Number.isNaN(x) ? "-" : `${(100 * x).toFixed(1)}%`);
const range = (s) => `${pct(s.p).padStart(6)} (${pct(s.lo)} to ${pct(s.hi)})`;

function report(text, window) {
  const { projects, problems, notes, rows } = readDefects(text);
  const { used, setAside, total } = analyse(projects, { window });
  console.log(`${rows} rows read, ${problems.length} left out. ${window === null ? "Counting everything found in production so far." : `Counting production defects from the first ${window} days only.`}`);
  for (const p of problems.slice(0, 10)) console.log(`  line ${p.line}: ${p.why}`);
  for (const n of notes) console.log(`  ${n}`);
  if (setAside.length) console.log(`  Set aside, not watched for ${window} days: ${setAside.map((p) => p.name).join(", ")}`);
  if (!used.length) { console.error("No project has been watched that long."); process.exit(1); }

  console.log("\n" + "Project".padEnd(20) + "Practice".padEnd(20) + "Watched".padEnd(10) + "Leakage, 95% interval".padEnd(28) + "UAT escapes, 95% interval");
  for (const p of used) console.log(p.name.padEnd(20) + p.practice.padEnd(20) + (p.watched === null ? "?" : `${p.watched} d`).padEnd(10) + range(p.leakage).padEnd(28) + range(p.escape));
  console.log("\n" + "Phase".padEnd(14) + "Found".padEnd(12) + "Removal efficiency".padEnd(28) + "Weighted by severity");
  for (const r of total.removal) console.log(PHASES[r.phase].padEnd(14) + `${r.k} of ${r.n}`.padEnd(12) + range(r).padEnd(28) + range(r.weighted));
  console.log("All leakage".padEnd(14) + `${total.leakage.k} of ${total.leakage.n}`.padEnd(12) + range(total.leakage).padEnd(28) + range(total.leakage.weighted));

  const { rows: groups, test } = comparePractices(used, "escape", { rnd: random(1) });
  console.log(`\n${MEASURES.escape}, by practice`);
  for (const g of groups) console.log(`  ${g.practice.padEnd(20)}${g.projects} projects, mean ${pct(g.mean)}, from ${pct(g.min)} to ${pct(g.max)}`);
  if (test.tried) console.log(`  Shuffling the labels gives a gap this big ${pct(test.p)} of the time. Even a small number would not show that the practice was the cause.`);
}

function evaluate() {
  console.log("How often a 95% interval contains the true rate (exact)\n");
  console.log("Defects   True rate   Simple   Wilson");
  for (const n of [10, 20, 50]) for (const p of [0.05, 0.1, 0.3]) console.log(String(n).padEnd(10) + pct(p).padEnd(12) + pct(coverage(wald, n, p)).padEnd(9) + pct(coverage(wilson, n, p)));
  console.log("\nSame for the severity-weighted interval (4,000 simulated projects each)");
  for (const n of [20, 50, 100]) console.log(`${n} defects: ` + [0.05, 0.1, 0.3].map((p) => `${pct(weightedCoverage({ n, truth: p }))} at ${pct(p)}`).join(", "));
  console.log("\nUAT escapes measured after watching production for a while (2,000 simulated projects)");
  for (const w of watching()) console.log(`${String(w.window).padStart(4)} days: ${pct(w.escape)}   (truth ${pct(w.truth)})`);
  console.log("\nHow often two practices are called different, when one went live much earlier (1,000 simulated portfolios)");
  for (const [name, catches] of [["Equally good", [0.45, 0.45]], ["Early group better", [0.65, 0.35]], ["Late group better", [0.35, 0.65]]]) {
    const r = comparisons({ catches });
    console.log(`${name.padEnd(20)} everything so far ${pct(r.everything).padStart(6)}   first 90 days only ${pct(r.sameDays).padStart(6)}`);
  }
}

const args = process.argv.slice(2);
if (args[0] === "--evaluate") evaluate();
else {
  const at = args.indexOf("--days");
  const window = at < 0 ? null : Number(args[at + 1]);
  const files = args.filter((a, i) => at < 0 || (i !== at && i !== at + 1));
  if ((window !== null && !(Number.isInteger(window) && window > 0)) || files.length > 1 || files[0]?.startsWith("--")) {
    console.error("Usage: node cli.js [defects.csv] [--days 90]   or   node cli.js --evaluate");
    process.exit(2);
  }
  try {
    report(readFileSync(files[0] ?? new URL("sample.csv", import.meta.url), "utf8"), window);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
