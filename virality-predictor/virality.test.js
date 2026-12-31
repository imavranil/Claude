import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { beta, binomial, createRandom, describeNeeded, describeSpread, evaluate, EVENNESS, formatChance, gamma, poisson, predict, sharesNeeded, simulateSpread } from "./virality.js";

const post = { views: 500, shares: 12, perShare: 40, target: 100000, audience: 1000000 };
const cli = fileURLToPath(new URL("cli.js", import.meta.url));

function moments(draw, n = 40000) {
  const values = Array.from({ length: n }, draw);
  const mean = values.reduce((a, b) => a + b) / n;
  return { mean, variance: values.reduce((a, b) => a + (b - mean) ** 2, 0) / n };
}
function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance * expected, `${actual} is not within ${tolerance * 100}% of ${expected}`);
}

test("random draws have the right mean and variance", () => {
  const random = createRandom(3);
  const cases = [
    [() => gamma(0.3, random), 0.3, 0.3],
    [() => gamma(7, random), 7, 7],
    [() => poisson(4, random), 4, 4],
    [() => poisson(300, random), 300, 300],
    [() => binomial(200, 0.03, random), 6, 5.82],
    [() => binomial(20, 0.9, random), 18, 1.8],
    [() => binomial(10000, 0.2, random), 2000, 1600],
    [() => beta(2, 8, random), 0.2, 0.16 / 11],
  ];
  for (const [draw, mean, variance] of cases) {
    const actual = moments(draw);
    near(actual.mean, mean, 0.03);
    near(actual.variance, variance, 0.07);
  }
});

test("a fading post reaches the size that theory predicts", () => {
  // If each viewer brings in R < 1 more, the shares bring shares * perShare / (1 - R).
  const random = createRandom(5);
  const fading = { views: 1000, shares: 20, perShare: 10, shareRate: 0.05, audience: 1e12 };
  near(moments(() => simulateSpread(fading, random).at(-1), 20000).mean, 1000 + 200 / (1 - 0.5), 0.03);
});

test("a growing post dies out as often as theory predicts", () => {
  // The chance q that one viewer's branch dies solves q = 1 - p + p * h(q),
  // where h describes how many viewers one share brings.
  const perShare = 40;
  const shareRate = 0.05;
  const h = q => (1 + (perShare / EVENNESS) * (1 - q)) ** -EVENNESS;
  let q = 0;
  for (let i = 0; i < 10000; i++) q = 1 - shareRate + shareRate * h(q);
  const random = createRandom(9);
  const growing = { views: 100, shares: 3, perShare, shareRate, audience: 1e6 };
  const died = moments(() => Number(simulateSpread(growing, random).at(-1) < 50000), 10000).mean;
  near(died, h(q) ** 3, 0.05);
});

test("reach only grows and never passes the audience", () => {
  const random = createRandom(2);
  for (let i = 0; i < 200; i++) {
    const path = simulateSpread({ views: 100, shares: 50, perShare: 100, shareRate: 0.2, audience: 5000 }, random);
    assert.ok(path.every((n, j) => Number.isInteger(n) && n <= 5000 && (j === 0 || n > path[j - 1])));
  }
});

test("equal input gives an equal prediction", () => {
  assert.deepEqual(predict(post), predict(post));
});

test("more shares raise the chance", () => {
  const chances = [2, 8, 15, 30].map(shares => predict({ ...post, shares }).chance);
  assert.deepEqual(chances, [...chances].sort((a, b) => a - b));
  assert.ok(chances[0] < 0.05 && chances[3] > 0.9, chances.join());
});

test("more data at the same share rate narrows the spread range", () => {
  const width = ({ spread }) => spread.high - spread.low;
  assert.ok(width(predict({ ...post, views: 5000, shares: 120 })) < width(predict(post)) / 2);
});

test("a post with no shares stays where it is", () => {
  const { chance, reach } = predict({ ...post, shares: 0 });
  assert.equal(chance, 0);
  assert.deepEqual(reach, { low: 500, middle: 500, high: 500 });
});

test("the shares needed are where the chance crosses one half", () => {
  // Starting below, above or on the answer must all find a crossing near the same place.
  for (const shares of [0, 12, 17, 60, 500]) {
    const needed = sharesNeeded({ ...post, shares });
    assert.ok(predict({ ...post, shares: needed }).chance >= 0.5);
    assert.ok(predict({ ...post, shares: needed - 1 }).chance < 0.5);
    assert.ok(Math.abs(needed - sharesNeeded(post)) <= 1, `${needed} from ${shares}`);
  }
});

test("the shares needed handle the ends of the scale", () => {
  assert.equal(sharesNeeded({ ...post, target: 400 }), 0);
  assert.equal(sharesNeeded({ ...post, perShare: 0.5 }), null);
  assert.equal(sharesNeeded({ ...post, views: 1, shares: 0 }), null);
  assert.throws(() => sharesNeeded({ ...post, views: 0 }), /Views so far/);
});

test("the shares needed are put in words", () => {
  assert.match(describeNeeded(17, post), /about 17 shares from 500 views. This post is 5 short/);
  assert.match(describeNeeded(17, { ...post, shares: 25 }), /8 ahead/);
  assert.match(describeNeeded(12, post), /exactly there/);
  assert.match(describeNeeded(null, post), /all 500 viewers/);
  assert.match(describeNeeded(0, { ...post, target: 400 }), /already reached/);
});

test("a post with no shares is not called a close call", () => {
  // Few views leave a wide range that spans 1, but nothing can spread without a share.
  const input = { ...post, views: 5, shares: 0 };
  const { spread } = predict(input);
  assert.ok(spread.high > 1);
  assert.match(describeSpread(spread, input), /Nobody has shared it/);
  assert.match(describeSpread(predict(post).spread, post), /Too close to call/);
  assert.match(describeSpread({ low: 1.1, high: 2 }, post), /Growing/);
  assert.match(describeSpread({ low: 0.1, high: 0.9 }, post), /Fading/);
});

test("a target that is already met is certain", () => {
  assert.equal(predict({ ...post, target: 400 }).chance, 1);
});

test("only a sure thing is shown as 0% or 100%", () => {
  assert.equal(formatChance(0, post), "under 1%");
  assert.equal(formatChance(1, post), "over 99%");
  assert.equal(formatChance(0.114, post), "11%");
  assert.equal(formatChance(0, { ...post, shares: 0 }), "0%");
  assert.equal(formatChance(1, { ...post, target: 400 }), "100%");
});

for (const [change, message] of [
  [{ views: 0 }, /Views so far/],
  [{ shares: -1 }, /Shares so far/],
  [{ shares: 1.5 }, /Shares so far/],
  [{ shares: 501 }, /more than views/],
  [{ perShare: 0 }, /per share/],
  [{ target: NaN }, /target/],
  [{ target: 2000000 }, /bigger than the possible audience/],
  [{ audience: 100, target: 50 }, /smaller than the views/],
]) {
  test(`rejects ${JSON.stringify(change)}`, () => assert.throws(() => predict({ ...post, ...change }), message));
}

test("predictions are calibrated on invented posts", () => {
  const { brier, baseline, buckets } = evaluate({ posts: 1500 });
  assert.ok(brier < baseline * 0.7, `${brier} against ${baseline}`);
  for (const b of buckets) {
    if (b.posts >= 40) assert.ok(Math.abs(b.predicted - b.viral) < 0.15, JSON.stringify(b));
  }
});

test("the command line prints a prediction", () => {
  const out = execFileSync(process.execPath, [cli, "--views", "500", "--shares", "12"], { encoding: "utf8" });
  assert.match(out, /^Chance of reaching 100,000 people: \d+%/);
});

test("the command line explains bad input", () => {
  for (const [args, message] of [[[], /--views and --shares/], [["--views", "abc", "--shares", "1"], /needs a number/], [["--bogus"], /bogus/]]) {
    const { status, stderr } = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(status, 1);
    assert.match(stderr, message);
  }
});
