import assert from "node:assert/strict";
import { test } from "node:test";
import { LAYERS, validate } from "./checks.js";
import { addMonths, makeExtract } from "./legacy.js";
import { BUGS, migrate, readDate } from "./migrate.js";
import { waves } from "./simulate.js";

const clean = (seed) => makeExtract({ seed, mistakes: 0 });

test("two-digit years", () => {
  assert.equal(readDate("030542", "birth"), "1942-03-05");
  assert.equal(readDate("030542"), "2042-03-05");
  assert.equal(readDate(""), null);
});

test("adding months stays inside the month", () => {
  assert.equal(addMonths("2023-01-31", 1), "2023-02-28");
  assert.equal(addMonths("2024-01-31", 1), "2024-02-29");
  assert.equal(addMonths("2023-11-15", 3), "2024-02-15");
});

test("a correct migration raises nothing in any layer", () => {
  for (let seed = 1; seed <= 30; seed++) {
    const s = clean(seed);
    assert.deepEqual(validate(s, migrate(s)).findings, [], `seed ${seed}`);
  }
});

for (const bug of Object.keys(BUGS)) {
  test(`all four layers together stop the migration: ${bug}`, () => {
    const s = clean(4);
    assert.equal(validate(s, migrate(s, new Set([bug]))).decision, "stop");
  });
}

test("row counts miss every bug that keeps the number of rows", () => {
  const s = clean(4);
  for (const bug of Object.keys(BUGS)) {
    assert.equal(validate(s, migrate(s, new Set([bug])), ["counts"]).decision, bug === "dropped" ? "stop" : "go", bug);
  }
});

test("only business rules notice mistakes the old system already had", () => {
  const s = makeExtract({ seed: 4, mistakes: 0.05 });
  const layers = new Set(validate(s, migrate(s)).findings.map((f) => f.layer));
  assert.deepEqual([...layers], ["rules"]);
});

test("findings never contain names or birth dates", () => {
  const s = clean(4);
  const text = JSON.stringify(validate(s, migrate(s, new Set(Object.keys(BUGS)))).findings);
  for (const p of s.persons) {
    assert.ok(!text.includes(p.SURNAME));
    assert.ok(!text.includes(readDate(p.DOB, "birth")));
  }
});

test("waves: thorough checks clear the bugs after the first wave, counts do not", () => {
  const escaped = (layers) => waves(layers).map((w) => w.escaped.length);
  assert.deepEqual(escaped(Object.keys(LAYERS)), [0, 0, 0, 0, 0]);
  assert.ok(escaped(["counts"]).every((n) => n === Object.keys(BUGS).length - 1));
});
