import { readFileSync } from "node:fs";
import { matchPayments, runPipeline, STAGES } from "./pipeline.js";
import { CLAIM_FAULTS, claimText, paymentText } from "./sample.js";

function print(name, run) {
  console.log(`${name}: ${run.status.toUpperCase()} (${run.accepted.length} accepted, ${run.rejected.length} rejected)`);
  console.log("  " + STAGES.map((s) => `${s} ${run.stages[s]}`).join(" | "));
  for (const f of run.findings) console.log(`  [${f.code}]${f.claim ? " " + f.claim : ""}${f.segment ? ` segment ${f.segment}` : ""}: ${f.message}`);
}

function evaluate(files = 200) {
  const today = "20260201";
  let clean = 0;
  for (let seed = 1; seed <= files; seed++) clean += runPipeline(claimText(5, seed), { today }).status === "accepted";
  console.log(`Correct files accepted: ${clean}/${files}\n`);
  console.log("Deliberate mistake".padEnd(32) + "Caught");
  for (const [name, fault] of Object.entries(CLAIM_FAULTS)) {
    let caught = 0;
    for (let seed = 1; seed <= files; seed++) {
      const found = runPipeline(claimText(5, seed, name), { today }).findings;
      caught += fault.expect ? found.some((f) => f.code === fault.expect) : found.length > 0;
    }
    console.log(name.padEnd(32) + `${caught}/${files}${fault.expect ? "" : "  (expected miss)"}`);
  }
}

const args = process.argv.slice(2);
if (args[0] === "--evaluate") evaluate();
else if (args[0] === "--demo" || !args.length) {
  print("Correct file", runPipeline(claimText(3, 7)));
  print("\nFile with a wrong total", runPipeline(claimText(3, 7, "Total does not match lines")));
  const match = matchPayments(runPipeline(claimText(3, 7)), runPipeline(paymentText(2, 7)));
  console.log(`\nPayments matched: ${match.findings.length} problems, ${match.unpaid.length} claim not paid yet`);
} else {
  const runs = args.map((path) => runPipeline(readFileSync(path, "utf8")));
  runs.forEach((run, i) => print(args[i], run));
  const claims = runs.find((r) => r.type === "837"), payments = runs.find((r) => r.type === "835");
  if (claims && payments) {
    const match = matchPayments(claims, payments);
    for (const f of match.findings) console.log(`  [${f.code}] ${f.claim}: ${f.message}`);
    console.log(`Claims with no payment: ${match.unpaid.join(", ") || "none"}`);
    if (match.findings.length) process.exitCode = 1;
  }
  if (runs.some((r) => r.status !== "accepted")) process.exitCode = 1;
}
