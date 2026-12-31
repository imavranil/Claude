# Virality predictor in JavaScript

Enter a post's first views and shares and see the chance that it goes viral. It plays out the post's future 2,000 times and counts how often it reaches your target. It is plain JavaScript with no dependencies, and the browser page and the command line run the same `virality.js`.

![Demo of the virality predictor playing out posts with different numbers of shares](demo.gif)

[Watch the demo as a video](demo.mp4)

## Run it

For the browser version, start a local server in this folder and open http://localhost:8000. Nothing is downloaded or sent anywhere.

```
python -m http.server
```

For the command line you need Node.js 20 or newer:

```
node cli.js --views 500 --shares 12
```

```
Chance of reaching 100,000 people: 11%
Likely total reach: 2,026 (90% of runs: 724 to 355,321)
Each viewer brings in 0.85 more (90% range: 0.53 to 1.27)
It keeps growing only if more than 1 in 40 viewers share it
An even chance takes about 17 shares from 500 views. This post is 5 short.
```

`--per-share`, `--target` and `--audience` change the other assumptions. `node cli.js --help` explains them.

To run the tests and the accuracy check:

```
npm test
npm run evaluate
```

## How it works

A post spreads like an outbreak. Some viewers share it, each share brings new viewers, and some of those share it again. If each viewer brings in more than one other, the post can keep growing. If not, it dies out.

1. **Share rate.** 12 shares from 500 views could come from a post that 2.4% of people share, or from a weaker post that got lucky. Each run picks a different share rate that fits the numbers (a Beta distribution), so little data gives a wide range.
2. **Uneven shares.** Most shares reach few people and a handful reach many, so the number of viewers per share is drawn from a very uneven distribution (negative binomial).
3. **Limited audience.** As the post spreads, more shares land on people who have already seen it, and growth slows.

To find how many shares give an even chance, it repeats the prediction with different share counts and the same number of views, halving the gap until it finds where the chance crosses 50%.

The tests compare the simulation with exact results from branching process theory: how big a fading post gets, and how often a growing one dies out by chance.

## Limits

- It has not been tested on real posts. `npm run evaluate` checks it on 2,000 invented posts that follow the same rules as the model. There, posts given a 20 to 40% chance (29% on average) went viral 28% of the time. That shows the arithmetic is sound, not that real posts behave this way.
- It does not read the post. The text, topic, timing and the platform's algorithm are not considered, except through the numbers you enter.
- "New viewers per share" is your estimate, and the answer depends heavily on it. The default of 40, the starting guess that 1 in 100 viewers share, and how uneven shares are were all chosen by hand for this demo.
- It assumes the shares so far have not brought in their viewers yet, so it works best on a post's first audience.
- The shares needed for an even chance come from 2,000 random runs per try, so they can be off by a share or so, and by more for large numbers. With millions of views the search can take a few seconds.
- It counts waves of sharing, not hours, so it cannot say when a post will peak.
