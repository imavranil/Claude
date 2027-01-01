import { LAYERS, validate } from "./checks.js";
import { makeExtract } from "./legacy.js";
import { BUGS, migrate } from "./migrate.js";
import { detection, waves } from "./simulate.js";

const args = process.argv.slice(2);
if (args[0] === "--evaluate") {
  const rows = detection();
  console.log("Trial migrations (of " + rows[0].trials + ") where each layer raised a finding\n");
  console.log("".padEnd(48) + Object.values(LAYERS).map((l) => l.padStart(16)).join(""));
  for (const r of rows) console.log(r.label.padEnd(48) + Object.keys(LAYERS).map((l) => String(r.caught[l]).padStart(16)).join(""));
  console.log("\nBugs that reach the new system unnoticed in each yearly wave");
  const plans = { "Row counts only": ["counts"], "Counts and keys": ["counts", "keys"], "All four layers": Object.keys(LAYERS) };
  for (const [name, layers] of Object.entries(plans)) console.log(name.padEnd(20) + waves(layers).map((w) => String(w.escaped.length).padStart(4)).join(""));
} else {
  const unknown = args.filter((a) => !BUGS[a]);
  if (unknown.length) {
    console.error(`Unknown bug: ${unknown.join(", ")}. Choose from: ${Object.keys(BUGS).join(", ")}`);
    process.exit(2);
  }
  const source = makeExtract();
  const { findings, decision } = validate(source, migrate(source, new Set(args)));
  console.log(`${source.persons.length} people, ${source.sentences.length} sentences, ${source.housing.length} housing moves. Decision: ${decision.toUpperCase()}`);
  for (const f of findings) console.log(`  [${LAYERS[f.layer]}] ${f.check} (${f.count}), for example ${f.examples.join(", ")}`);
}
