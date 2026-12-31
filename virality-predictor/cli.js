#!/usr/bin/env node
import { parseArgs } from "node:util";
import { describeNeeded, evaluate, formatChance, predict, sharesNeeded } from "./virality.js";

const usage = `Usage: node cli.js --views 500 --shares 12 [options]
       node cli.js --evaluate

  --views N       people who have seen the post so far
  --shares N      how many of them shared it
  --per-share N   new viewers an average share brings (default 40)
  --target N      views that count as viral (default 100000)
  --audience N    people who could ever see it (default 1000000)
  --evaluate      check the predictor on invented posts`;

const count = n => Math.round(n).toLocaleString("en-US");
const percent = p => `${Math.round(p * 100)}%`;

function number(text, name) {
  const value = Number(text);
  if (text.trim() === "" || !Number.isFinite(value)) throw new RangeError(`--${name} needs a number, not "${text}".`);
  return value;
}

try {
  const { values } = parseArgs({
    options: {
      views: { type: "string" },
      shares: { type: "string" },
      "per-share": { type: "string", default: "40" },
      target: { type: "string", default: "100000" },
      audience: { type: "string", default: "1000000" },
      evaluate: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(usage);
  } else if (values.evaluate) {
    const result = evaluate();
    console.log(`${count(result.posts)} invented posts, ${count(result.viral)} went viral`);
    console.log("Predicted   Posts   Average prediction   Went viral");
    for (const b of result.buckets) {
      const label = `${Math.round(b.from * 100)}-${Math.round(b.to * 100)}%`;
      console.log(`${label.padEnd(9)} ${String(b.posts).padStart(7)} ${percent(b.predicted).padStart(20)} ${percent(b.viral).padStart(12)}`);
    }
    console.log(`Brier score ${result.brier.toFixed(3)} (always guessing the average: ${result.baseline.toFixed(3)}, lower is better)`);
  } else if (values.views === undefined || values.shares === undefined) {
    throw new RangeError(`--views and --shares are needed.\n\n${usage}`);
  } else {
    const input = {
      views: number(values.views, "views"),
      shares: number(values.shares, "shares"),
      perShare: number(values["per-share"], "per-share"),
      target: number(values.target, "target"),
      audience: number(values.audience, "audience"),
    };
    const { chance, reach, spread, breakEven } = predict(input);
    console.log(`Chance of reaching ${count(input.target)} people: ${formatChance(chance, input)}`);
    console.log(`Likely total reach: ${count(reach.middle)} (90% of runs: ${count(reach.low)} to ${count(reach.high)})`);
    console.log(`Each viewer brings in ${spread.middle.toFixed(2)} more (90% range: ${spread.low.toFixed(2)} to ${spread.high.toFixed(2)})`);
    console.log(breakEven > 1
      ? `It keeps growing only if more than 1 in ${+breakEven.toFixed(1)} viewers share it`
      : "It can't keep growing: a share brings in one new viewer or fewer");
    console.log(describeNeeded(sharesNeeded(input), input));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
