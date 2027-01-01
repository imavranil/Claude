# Migration integrity checks

When a state correctional system moves to new software, how do you know every record survived? This project simulates a five-year migration, adds realistic bugs, and measures which kinds of check notice them. Plain JavaScript with no dependencies.

![Demo of four layers of checks reacting to migration bugs](demo.gif)

[Watch the demo as a video](demo.mp4)

**This is a simulation.** Every person, record and date is invented, and nothing here describes a real agency or a real migration.

## Run it

You need Node 22 or newer.

```
npm test
npm run demo
npm run evaluate
node cli.js units century
```

The last command switches on two bugs by name. For the web page, run `python -m http.server` in this folder and open http://localhost:8000.

## How it works

`legacy.js` makes an old-style extract with two-digit years, short codes and zero-padded numbers. `migrate.js` converts it to the new format, with eight bugs that can be switched on. `checks.js` then looks for damage in four layers:

1. **Row counts:** does each table have the same number of rows?
2. **Keys and links:** is every record there once, and does every sentence belong to a person?
3. **Field by field:** does each new value match what the old record says it should be?
4. **Business rules:** does the new data make sense? For example, a release date must follow from the start date, term and credit.

Any finding gives the decision "stop", because a wrong release date affects someone's liberty. A person decides what happens next.

## Results

Each bug was tested alone in 20 simulated migrations of 200 people. "Yes" means that layer noticed it in all 20, and "no" means in none.

| Bug | Row counts | Keys and links | Field by field | Business rules |
|---|---|---|---|---|
| Housing rows lost | yes | yes | no | yes |
| Rows overwritten by a copy of the row before | no | yes | no | yes |
| Long surnames cut to 12 letters | no | no | yes | no |
| Birth years read as 20xx | no | no | yes | yes |
| Leading zeros dropped from person numbers | no | yes | no | yes |
| Close custody mapped to medium | no | no | yes | no |
| Sentence terms loaded as days, not months | no | no | yes | yes |
| Consecutive flag not carried over | no | no | yes | yes |
| Release dates already wrong in the old system | no | no | no | yes |

The simulation then runs five yearly waves, one facility each. The team fixes whatever its checks notice, and everything else carries on into the next wave. With row counts alone, 7 of the 8 bugs are still reaching the new system in year five. With all four layers, all 8 are noticed in the first wave.

## What the simulation suggests

- **Matching row counts prove very little.** They noticed one bug in eight.
- **No single layer is enough.** Business rules miss a shortened surname, and field checks miss a lost row.
- **A perfect copy can still be wrong.** Only business rules found the mistakes that were already in the old system.

## Limits

The bugs were chosen by hand, and the checks were written with them in mind, so these results show how the layers differ. They don't measure real projects. The model has three tables, simple sentence arithmetic, and no holds, life sentences or amended orders. The field check also shares its date reader with the migration, so a mistake in that one function could slip past it.
