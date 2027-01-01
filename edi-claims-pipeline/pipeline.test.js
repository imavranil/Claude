import assert from "node:assert/strict";
import { test } from "node:test";
import { cents, isDate, isNpi, parse } from "./edi.js";
import { matchPayments, runPipeline } from "./pipeline.js";
import { CLAIM_FAULTS, claimText, paymentText } from "./sample.js";

const today = "20260201";
const run = (text) => runPipeline(text, { today });
const codes = (r) => r.findings.map((f) => f.code);

test("money is exact", () => {
  assert.equal(cents("0.1") + cents("0.2"), cents("0.3"));
  assert.equal(cents("-.5"), -50);
  assert.ok(Number.isNaN(cents("12.345")) && Number.isNaN(cents("")) && Number.isNaN(cents("abc")));
});

test("dates must exist on the calendar", () => {
  assert.ok(isDate("20240229"));
  assert.ok(!isDate("20260229") && !isDate("20261301") && !isDate("2026011"));
});

test("NPI check digit", () => {
  assert.ok(isNpi("1234567893")); // the published worked example
  assert.ok(!isNpi("1234567890") && !isNpi("123456789"));
});

test("separators come from the ISA header", () => {
  const other = claimText(2, 3).replaceAll("*", "|").replaceAll(":", ">").replaceAll("~\n", "!");
  assert.equal(parse(other).delimiters.element, "|");
  assert.equal(run(other).status, "accepted");
});

test("correct claim and payment files are accepted", () => {
  for (let seed = 1; seed <= 50; seed++) {
    assert.deepEqual(run(claimText(4, seed)).findings, []);
    assert.deepEqual(run(paymentText(4, seed)).findings, []);
  }
});

for (const [name, fault] of Object.entries(CLAIM_FAULTS)) {
  test(`fault: ${name}`, () => {
    const found = codes(run(claimText(4, 5, name)));
    if (fault.expect) assert.ok(found.includes(fault.expect), found.join());
    else assert.deepEqual(found, []);
  });
}

test("one bad claim does not reject the others", () => {
  const r = run(claimText(4, 5, "Total does not match lines"));
  assert.equal(r.status, "partial");
  assert.deepEqual([r.accepted.length, r.rejected.length], [3, 1]);
});

test("a broken envelope rejects every claim", () => {
  const r = run(claimText(4, 5, "Control number mismatch"));
  assert.deepEqual([r.status, r.accepted.length, r.rejected.length], ["rejected", 0, 4]);
});

test("findings never contain patient names or member IDs", () => {
  for (const name of Object.keys(CLAIM_FAULTS)) {
    assert.doesNotMatch(JSON.stringify(run(claimText(4, 5, name)).findings), /PATIENT|SAMPLE|TEST1/);
  }
});

test("payment files must balance", () => {
  const set = (id, i, v) => (rows) => { rows.find((r) => r[0] === id)[i] = v; };
  assert.ok(codes(run(paymentText(3, 5, set("BPR", 2, "1.00")))).includes("PAYMENT_TOTAL"));
  assert.ok(codes(run(paymentText(3, 5, set("CAS", 3, "1.00")))).includes("SERVICE_BALANCE"));
  assert.ok(codes(run(paymentText(3, 5, set("CLP", 4, "1.00")))).includes("PAYMENT_BALANCE"));
});

test("payments are matched to claims", () => {
  const claims = run(claimText(3, 5));
  assert.deepEqual(matchPayments(claims, run(paymentText(3, 5))), { findings: [], unpaid: [] });
  assert.equal(matchPayments(claims, run(paymentText(2, 5))).unpaid.length, 1);
  assert.ok(matchPayments(claims, run(paymentText(3, 6))).findings.every((f) => f.code === "PAYMENT_UNMATCHED"));
});

test("files that aren't EDI are refused without crashing", () => {
  for (const text of ["", "hello", "ISA*00", "ISA" + "*".repeat(200), "{}"]) assert.equal(run(text).status, "rejected");
  const good = claimText(2, 1);
  for (let i = 0; i < good.length; i += 37) assert.equal(run(good.slice(0, i)).status, "rejected");
});
