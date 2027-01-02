import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { analyse, comparePractices, day, measure, parseCsv, readDefects, within } from "./defects.js";
import { random, sampleProjects, toCsv } from "./sample.js";
import { binomial, combine, coverage, shuffleTest, wald, weightedShare, wilson } from "./stats.js";

const near = (got, want, tolerance = 0.00006) => assert.ok(Math.abs(got - want) <= tolerance, `${got} is not ${want}`);
const d = (phase, severity = "low", at = phase === "production" ? 10 : -10) => ({ phase, severity, day: at });
const head = "project,severity,phase,found,go_live,watched_until,practice\n";

test("Wilson interval matches the worked values in Newcombe (1998)", () => {
  for (const [k, n, lo, hi] of [[81, 263, 0.2553, 0.3662], [15, 148, 0.0624, 0.1605], [0, 20, 0, 0.1611], [1, 29, 0.0061, 0.1718]]) {
    near(wilson(k, n).lo, lo); near(wilson(k, n).hi, hi);
  }
});

test("difference of two proportions matches Newcombe (1998): 56/70 against 48/80", () => {
  const r = combine([{ k: 56, n: 70, c: 1 }, { k: 48, n: 80, c: -1 }]);
  near(r.p, 0.2); near(r.lo, 0.0524); near(r.hi, 0.3339);
});

test("weighted interval equals the plain one when there is one severity", () => {
  const plain = wilson(3, 17), weighted = weightedShare([{ k: 3, n: 17, w: 5 }, { k: 0, n: 0, w: 10 }]);
  for (const key of ["p", "lo", "hi"]) near(weighted[key], plain[key], 1e-12);
});

test("weighted share by hand", () => {
  // One critical (10) leaked out of two, one low (1) out of five: 11 of 25.
  near(weightedShare([{ k: 1, n: 2, w: 10 }, { k: 1, n: 5, w: 1 }]).p, 0.44, 1e-12);
});

test("binomial chances and coverage by hand", () => {
  assert.deepEqual(binomial(2, 0.5).map((x) => +x.toFixed(12)), [0.25, 0.5, 0.25]);
  near(binomial(50, 0.1).reduce((a, b) => a + b), 1, 1e-12);
  // With 10 defects at 5%, none leak 59.87% of the time, and the simple interval is then just 0 to 0.
  assert.ok(coverage(wald, 10, 0.05) <= 0.4013 && coverage(wilson, 10, 0.05) > 0.9);
});

test("shuffle test by hand: 2 of the 20 arrangements are as extreme", () => {
  const r = shuffleTest([[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual([r.tried, r.exact], [20, true]);
  near(r.p, 0.1, 1e-12);
  near(shuffleTest([[1, 1], [1, 1]]).p, 1, 1e-12);
  near(shuffleTest([[1], [2], [3]]).p, 1, 1e-12);
  assert.ok(Number.isNaN(shuffleTest([[1, 2]]).p));
});

test("random shuffles agree with trying every arrangement", () => {
  const groups = [[0.3, 0.5, 0.4, 0.6], [0.35, 0.3, 0.2, 0.45]];
  const all = shuffleTest(groups), some = shuffleTest(groups, { limit: 69, rnd: random(3) });
  assert.deepEqual([all.tried, all.exact, some.exact], [70, true, false]);
  near(some.p, all.p, 0.15);
});

test("removal efficiency and leakage by hand", () => {
  const m = measure([d("unit"), d("unit"), d("system"), d("uat"), d("uat"), d("uat"), d("production", "critical"), d("production")]);
  assert.deepEqual(m.removal.map((r) => [r.k, r.n]), [[2, 8], [0, 6], [1, 6], [3, 5]]);
  assert.deepEqual([m.leakage.k, m.leakage.n, m.escape.k, m.escape.n], [2, 8, 2, 5]);
  near(m.escape.p, 1 - m.removal[3].p, 1e-12);
  near(m.leakage.weighted.p, 11 / 17, 1e-12);
});

test("a window cuts production defects only, and counts its last day", () => {
  const list = [d("uat"), d("production", "low", 30), d("production", "low", 31)];
  assert.deepEqual([within(list).length, within(list, 30).length], [3, 2]);
});

test("a project not watched long enough is set aside, not shown as good", () => {
  const p = (name, watched) => ({ name, practice: "A", watched, defects: [d("uat")] });
  const r = analyse([p("short", 89), p("enough", 90), p("unknown", null)], { window: 90 });
  assert.deepEqual([r.used.map((x) => x.name), r.setAside.map((x) => x.name)], [["enough"], ["short", "unknown"]]);
});

test("leakage never falls as production is watched for longer", () => {
  for (const p of sampleProjects()) {
    let last = 0;
    for (let w = 1; w <= p.watched; w += 7) { const v = measure(within(p.defects, w)).leakage.p; assert.ok(v >= last); last = v; }
  }
});

test("practices are compared with one value per project", () => {
  const used = [["A", 0.1], ["A", 0.3], ["B", 0.8], ["B", NaN]].map(([practice, p]) => ({ practice, escape: { p, weighted: { p } } }));
  const { rows } = comparePractices(used, "escape");
  assert.deepEqual(rows.map((r) => [r.practice, r.projects]), [["A", 2], ["B", 1]]);
  near(rows[0].mean, 0.2, 1e-12);
});

test("CSV quoting, line endings and blank lines", () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""\nz",2\r\n\r\n3,4').map((r) => [r.line, r.cells]), [[1, ["a", "b"]], [2, ['x, "y"\nz', "2"]], [5, ["3", "4"]]]);
  assert.throws(() => parseCsv('a\n"open'), /never closed/);
});

test("dates must exist on the calendar", () => {
  assert.equal(day("1970-01-02"), 1);
  for (const bad of ["2026-02-30", "03/04/2026", "2026-1-1", ""]) assert.ok(Number.isNaN(day(bad)), bad);
});

test("bad rows are listed with their line and left out", () => {
  const live = ",2026-01-10,2026-06-01,A\n";
  const rows = ["P,low,UAT,2026-01-02", "P,huge,UAT,2026-01-02", "P,low,beta,2026-01-02", "P,low,UAT,2026-02-30", "P,low,prod,2026-01-09", "P,low,UAT,2026-01-11", "P,low,production,2026-07-01", ",low,UAT,2026-01-02"];
  const r = readDefects(head + rows.join(live) + live);
  assert.equal(r.projects[0].defects.length, 1);
  assert.deepEqual(r.problems.map((p) => p.line), [3, 4, 5, 6, 7, 8, 9]);
});

test("a project cannot change its go-live date halfway, or repeat an id", () => {
  const r = readDefects(head + "P,low,UAT,2026-01-02,2026-01-10,2026-06-01,A\nP,low,UAT,2026-01-02,2026-01-11,2026-06-01,A\n");
  assert.match(r.problems[0].why, /differs/);
  assert.match(readDefects("id,project,severity,phase,found\n1,P,low,UAT,2026-01-02\n1,P,low,UAT,2026-01-02").problems[0].why, /twice/);
});

test("files that cannot be read say why", () => {
  assert.throws(() => readDefects(""), /empty/);
  assert.throws(() => readDefects("a,b\n1,2"), /Missing column: project, severity, phase, found/);
  assert.throws(() => readDefects("project,severity,phase,found\nP,x,UAT,2026-01-01"), /No usable rows/);
  assert.equal(readDefects("project,severity,phase,found\n__proto__,low,UAT,2026-01-01\nP,constructor,UAT,2026-01-01").problems.length, 1);
});

test("sample.csv is what the generator makes, and reads back unchanged", () => {
  const text = readFileSync(new URL("sample.csv", import.meta.url), "utf8");
  assert.equal(text, toCsv(sampleProjects()));
  const r = readDefects(text);
  assert.deepEqual([r.problems, r.notes], [[], []]);
  sampleProjects().forEach((p, i) => {
    assert.equal(r.projects[i].watched, p.watched);
    assert.deepEqual(r.projects[i].defects, [...p.defects].sort((a, b) => a.day - b.day).map(({ severity, phase, day }) => ({ severity, phase, day })));
  });
});
