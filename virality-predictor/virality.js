// Predicts how far a post will spread from its first views and shares.
// No dependencies: the same file runs in Node and in the browser.

// Before any data, assume about 1 viewer in 100 shares. This counts as much as
// having already watched 100 viewers, so real numbers soon outweigh it.
export const PRIOR = { shares: 1, noShares: 99 };

// How uneven shares are. Most reach few people and a handful reach many.
// 1 would be mild; close to 0 means nearly all the reach comes from rare big shares.
export const EVENNESS = 0.3;

// A small seeded random generator (mulberry32), so equal inputs give equal answers.
export function createRandom(seed = 1) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(random) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

// Marsaglia and Tsang's method, with the usual boost for shapes under 1.
export function gamma(shape, random) {
  if (shape <= 0) return 0;
  if (shape < 1) return gamma(shape + 1, random) * (1 - random()) ** (1 / shape);
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (;;) {
    const x = normal(random);
    const v = (1 + c * x) ** 3;
    if (v > 0 && Math.log(1 - random()) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
  }
}

export function beta(a, b, random) {
  const x = gamma(a, random);
  return x / (x + gamma(b, random));
}

export function poisson(mean, random) {
  if (mean > 50) return Math.max(0, Math.round(mean + Math.sqrt(mean) * normal(random)));
  const limit = Math.exp(-mean);
  let count = 0;
  for (let product = random(); product > limit; product *= random()) count++;
  return count;
}

export function binomial(n, p, random) {
  if (n <= 0 || p <= 0) return 0;
  if (p >= 1) return n;
  if (p > 0.5) return n - binomial(n, 1 - p, random);
  if (n * p > 50) {
    const draw = Math.round(n * p + Math.sqrt(n * p * (1 - p)) * normal(random));
    return Math.min(n, Math.max(0, draw));
  }
  // Jump from one success to the next instead of testing all n.
  const logMiss = Math.log1p(-p);
  let successes = 0;
  for (let i = Math.floor(Math.log(1 - random()) / logMiss); i < n; i += 1 + Math.floor(Math.log(1 - random()) / logMiss)) successes++;
  return successes;
}

// Follows one post wave by wave until nobody new sees it.
// Returns the total number of people reached after each wave.
export function simulateSpread({ views, shares, perShare, audience, shareRate }, random) {
  const reached = [views];
  let total = views;
  let pendingShares = shares;
  while (pendingShares > 0 && total < audience) {
    const showings = gamma(pendingShares * EVENNESS, random) * (perShare / EVENNESS);
    // Some showings land on people who have already seen the post.
    const left = audience - total;
    const newViewers = Math.min(left, poisson(left * -Math.expm1(-showings / audience), random));
    if (newViewers === 0) break;
    total += newViewers;
    reached.push(total);
    pendingShares = binomial(newViewers, shareRate, random);
  }
  return reached;
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

export function checkInput(input) {
  const whole = { views: "Views so far", shares: "Shares so far", target: "The viral target", audience: "The possible audience" };
  for (const [key, name] of Object.entries(whole)) {
    const least = key === "shares" ? 0 : 1;
    if (!Number.isSafeInteger(input[key]) || input[key] < least) throw new RangeError(`${name} must be a whole number of at least ${least}.`);
  }
  if (!Number.isFinite(input.perShare) || input.perShare <= 0) throw new RangeError("New viewers per share must be more than 0.");
  if (input.shares > input.views) throw new RangeError("Shares so far can't be more than views so far.");
  if (input.audience < input.views) throw new RangeError("The possible audience can't be smaller than the views so far.");
  if (input.target > input.audience) throw new RangeError("The viral target can't be bigger than the possible audience.");
}

// input: { views, shares, perShare, target, audience }
export function predict(input, { runs = 2000, seed = 1 } = {}) {
  checkInput(input);
  if (!Number.isInteger(runs) || runs < 1) throw new RangeError("Runs must be a whole number of at least 1.");
  const random = createRandom(seed);
  const paths = [];
  const spreads = [];
  for (let i = 0; i < runs; i++) {
    // Each run uses a share rate that fits the data, so a small sample gives a wide range.
    const shareRate = beta(PRIOR.shares + input.shares, PRIOR.noShares + input.views - input.shares, random);
    spreads.push(shareRate * input.perShare);
    paths.push(simulateSpread({ ...input, shareRate }, random));
  }
  const finals = paths.map(path => path.at(-1)).sort((a, b) => a - b);
  spreads.sort((a, b) => a - b);
  const range = values => ({ low: quantile(values, 0.05), middle: quantile(values, 0.5), high: quantile(values, 0.95) });
  return {
    chance: finals.filter(n => n >= input.target).length / runs,
    reach: range(finals),
    // New viewers that each viewer brings in. Above 1 the post grows, below 1 it dies out.
    spread: range(spreads),
    // The post grows if more than one viewer in this many shares it.
    breakEven: input.perShare,
    paths,
  };
}

// A simulated 0 or 1 is not a certainty, so only say 0% or 100% when it is one.
export function formatChance(chance, input) {
  if (input.views >= input.target) return "100%";
  if (input.shares === 0) return "0%";
  if (chance < 0.01) return "under 1%";
  if (chance > 0.99) return "over 99%";
  return `${Math.round(chance * 100)}%`;
}

// Tests the predictor on invented posts: hide each post's share rate, show only
// its first views and shares, then compare the predicted chance with what happens.
// This shows the arithmetic is sound. It says nothing about real posts.
export function evaluate({ posts = 2000, runs = 200, seed = 7 } = {}) {
  const random = createRandom(seed);
  const buckets = Array.from({ length: 5 }, (_, i) => ({ from: i / 5, to: (i + 1) / 5, posts: 0, predicted: 0, viral: 0 }));
  let error = 0;
  let viral = 0;
  for (let i = 0; i < posts; i++) {
    const shareRate = beta(PRIOR.shares, PRIOR.noShares, random);
    const views = 50 + Math.floor(random() * 950);
    const post = { views, shares: binomial(views, shareRate, random), perShare: 20 + random() * 180, target: 20000, audience: 1000000 };
    const { chance } = predict(post, { runs, seed: seed + i + 1 });
    const wentViral = simulateSpread({ ...post, shareRate }, random).at(-1) >= post.target;
    const bucket = buckets[Math.min(4, Math.floor(chance * 5))];
    bucket.posts++;
    bucket.predicted += chance;
    bucket.viral += wentViral;
    viral += wentViral;
    error += (chance - wentViral) ** 2;
  }
  const base = viral / posts;
  return {
    posts,
    viral,
    // Brier score: mean squared error of the chance. Lower is better.
    brier: error / posts,
    baseline: base * (1 - base),
    buckets: buckets.map(b => ({ ...b, predicted: b.posts ? b.predicted / b.posts : 0, viral: b.posts ? b.viral / b.posts : 0 })),
  };
}
