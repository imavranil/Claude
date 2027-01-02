# UAT effectiveness

How many defects get past user acceptance testing (UAT) and into production? This tool reads a list of defects and measures it, with intervals that suit small counts and a fair way to compare projects. Plain JavaScript with no dependencies.

![Demo of two testing practices that look different until both are watched for the same number of days](demo.gif)

[Watch the demo as a video](demo.mp4)

**All sample data is invented.** The ten projects, their defects and their testing practices are made up by a program. This is a tool, not a study, and its numbers say nothing about real public sector projects.

## Run it

You need Node 22 or newer.

```
npm test
npm run demo
npm run evaluate
node cli.js defects.csv --days 90
```

For the web page, run `python -m http.server` in this folder and open http://localhost:8000. You can load your own CSV there. It stays in your browser.

## Your own data

One row per defect, with the column names on the first line:

| Column | Needed | Example |
|---|---|---|
| `project` | yes | Library Cards |
| `severity` | yes | critical, high, medium or low |
| `phase` | yes | unit, integration, system, uat or production |
| `found` | yes | 2026-03-31 |
| `go_live` | to compare over the same number of days | 2026-04-10 |
| `watched_until` | no, the last date in the file is used | 2026-12-31 |
| `practice` | to compare UAT practices | Scripted by users |
| `id` | no, used to spot repeats | D0001 |

Rows that don't make sense, such as a production defect dated before go-live, are left out and listed with their line number. [sample.csv](sample.csv) shows the format.

## How it works

- **Leakage** is the share of all defects that were first found in production.
- **UAT escapes** are the share of defects reaching UAT that it missed: production / (UAT + production).
- **Removal efficiency** of a phase is what it found, divided by what it and every later phase found.
- **Weighted by severity**, a critical defect counts 10, high 5, medium 2 and low 1. These weights are a choice, not a standard.
- **Intervals** are 95% Wilson intervals. The weighted version joins one Wilson interval per severity (the MOVER method).
- **Practices** are compared with one value per project and a shuffle test: how often would random labels give a gap this big?

The tests check the intervals against the worked values in Newcombe's 1998 papers, and the shuffle test against a case counted by hand.

## Results

These come from `npm run evaluate`, which uses simulated projects where the true answer is known.

**Leakage depends on how long you watch.** In this simulation UAT truly misses 55% of what reaches it, and a hidden defect takes 180 days on average to come to light:

| Days since go-live | 30 | 90 | 180 | 365 | 730 |
|---|---|---|---|---|---|
| UAT escapes measured | 16% | 33% | 44% | 52% | 55% |

**Comparing projects of different ages misleads.** Two practices were made equally good, but one group went live much earlier. Counting everything found so far, the test called them different in 47% of 1,000 trials. Counting only the first 90 days, it did so in 5%, as it should. When one practice really was much better (65% caught against 35%), the 90-day comparison noticed in 83%.

The sample file is one such trap. It shows 57% against 38% at first, and 32% against 35% once every project gets 90 days.

**The simple interval fails with small counts.** With 20 defects and a true rate of 5%, the textbook 95% interval contains the truth only 64% of the time, and the Wilson interval 93%. The weighted interval managed 90% to 94%, so treat it as slightly too narrow.

## Limits

- It can't show that a practice causes less leakage. Teams that script their UAT may differ in many other ways.
- It only counts defects that someone found and recorded. Low leakage can mean good testing, or few users, or poor reporting.
- Counting the same number of days is fairer, but a busy system still reveals defects faster than a quiet one.
- A project with no defects at all is not in the file, so it is not counted.
- It assumes each defect was already there in the earlier phases, which makes their removal efficiency look lower for defects added late.
- The pooled figures for each phase treat defects as independent, so their intervals are too narrow if projects differ a lot.
