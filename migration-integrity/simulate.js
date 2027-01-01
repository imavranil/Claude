// Experiments: which layer notices which bug, and what five yearly waves look like.
import { validate, LAYERS } from "./checks.js";
import { FACILITIES, makeExtract } from "./legacy.js";
import { BUGS, migrate } from "./migrate.js";

/** For each bug on its own, the share of trial migrations where each layer raised something. */
export function detection({ trials = 20, people = 200 } = {}) {
  const rows = [["clean", "No bug"], ...Object.entries(BUGS), ["inherited", "Wrong release dates already in the old system"]];
  return rows.map(([bug, label]) => {
    const caught = Object.fromEntries(Object.keys(LAYERS).map((l) => [l, 0]));
    for (let seed = 1; seed <= trials; seed++) {
      const source = makeExtract({ seed, people, mistakes: bug === "inherited" ? 0.03 : 0 });
      const target = migrate(source, new Set([bug]));
      for (const l of Object.keys(LAYERS)) caught[l] += validate(source, target, [l]).findings.length > 0;
    }
    return { bug, label, caught, trials };
  });
}

/**
 * Five yearly waves, one facility each. Every bug is present at the start. After each wave,
 * the team fixes the bugs its checks could notice, so later waves are cleaner.
 * Returns the bugs that reached the new system in each wave.
 */
export function waves(layers, { seed = 1, people = 200 } = {}) {
  let bugs = new Set(Object.keys(BUGS));
  return FACILITIES.map((facility, i) => {
    const source = makeExtract({ facility: i, seed, people, mistakes: 0 });
    const noticed = [...bugs].filter((b) => validate(source, migrate(source, new Set([b])), layers).decision === "stop");
    const wave = { year: i + 1, facility, present: [...bugs], noticed, escaped: [...bugs].filter((b) => !noticed.includes(b)) };
    bugs = new Set(wave.escaped);
    return wave;
  });
}
