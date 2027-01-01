// Invented claim and payment files, plus ways to break them on purpose.
// Names, IDs, NPIs and amounts are all made up. NPIs only pass the check-digit rule.
import { dollars, isNpi, serialize } from "./edi.js";

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PROCEDURES = [["99213", 12500], ["99214", 18500], ["87880", 3200], ["93000", 6500], ["36415", 1800], ["J3420", 2450]];
const DIAGNOSES = ["J069", "I10", "E119", "M545", "R0789", "Z0000"];
const pad = (v, n) => String(v).padEnd(n);

function npi(rnd) {
  const base = "1" + String(Math.floor(rnd() * 1e8)).padStart(8, "0");
  for (let d = 0; d < 10; d++) if (isNpi(base + d)) return base + d;
}

const head = (code, version, control) => [
  ["ISA", "00", pad("", 10), "00", pad("", 10), "ZZ", pad("DEMOSENDER", 15), "ZZ", pad("DEMOPAYER", 15), "260115", "0930", "^", "00501", control, "0", "T", ":"],
  ["GS", code, "DEMOSENDER", "DEMOPAYER", "20260115", "0930", "1", "X", version],
];

/** Add the closing segments with the right counts. */
function close(rows, control) {
  const start = rows.findIndex((r) => r[0] === "ST");
  rows.push(["SE", String(rows.length - start + 1), "0001"], ["GE", "1", "1"], ["IEA", "1", control]);
  return rows;
}

export function makeClaims(count = 3, seed = 1) {
  const rnd = random(seed), pick = (a) => a[Math.floor(rnd() * a.length)];
  const rows = [
    ...head("HC", "005010X222A1", "000000101"),
    ["ST", "837", "0001", "005010X222A1"],
    ["BHT", "0019", "00", "DEMO101", "20260115", "0930", "CH"],
    ["NM1", "41", "2", "DEMO BILLING SERVICE", "", "", "", "", "46", "DEMO01"],
    ["PER", "IC", "DEMO CONTACT", "TE", "5555550100"],
    ["NM1", "40", "2", "DEMO HEALTH PLAN", "", "", "", "", "46", "DEMO99"],
    ["HL", "1", "", "20", "1"],
    ["NM1", "85", "2", "DEMO CLINIC", "", "", "", "", "XX", npi(rnd)],
    ["N3", "1 EXAMPLE STREET"], ["N4", "ANYTOWN", "FL", "000000001"], ["REF", "EI", "000000000"],
  ];
  const claims = [];
  for (let i = 1; i <= count; i++) {
    const id = `DEMO${String(seed).padStart(3, "0")}${String(i).padStart(4, "0")}`;
    const dx = [...new Set([pick(DIAGNOSES), pick(DIAGNOSES)])];
    const lines = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
      const [code, price] = pick(PROCEDURES);
      return { code, charge: price, pointer: 1 + Math.floor(rnd() * dx.length) };
    });
    const total = lines.reduce((n, l) => n + l.charge, 0);
    const date = `202601${String(2 + Math.floor(rnd() * 12)).padStart(2, "0")}`;
    claims.push({ id, total, lines, date });
    rows.push(["HL", String(i + 1), "1", "22", "0"], ["SBR", "P", "18", "", "", "", "", "", "", "CI"],
      ["NM1", "IL", "1", "SAMPLE", `PATIENT${i}`, "", "", "", "MI", `TEST${100000 + i}`],
      ["NM1", "PR", "2", "DEMO HEALTH PLAN", "", "", "", "", "PI", "DEMO99"],
      ["CLM", id, dollars(total), "", "", "11:B:1", "Y", "A", "Y", "Y"],
      ["HI", ...dx.map((d, n) => `${n ? "ABF" : "ABK"}:${d}`)]);
    lines.forEach((l, n) => rows.push(["LX", String(n + 1)],
      ["SV1", `HC:${l.code}`, dollars(l.charge), "UN", "1", "", "", String(l.pointer)], ["DTP", "472", "D8", date]));
  }
  return { rows: close(rows, "000000101"), claims };
}

/** A payment file that pays 80% of each line and adjusts off the rest. */
export function makePayments(claims) {
  const paidFor = (l) => Math.round(l.charge * 0.8);
  const total = claims.flatMap((c) => c.lines).reduce((n, l) => n + paidFor(l), 0);
  const rows = [...head("HP", "005010X221A1", "000000202"), ["ST", "835", "0001"],
    ["BPR", "I", dollars(total), "C", "NON", "", "", "", "", "", "", "", "", "", "", "", "20260120"],
    ["TRN", "1", "DEMOTRACE1", "1000000000"], ["N1", "PR", "DEMO HEALTH PLAN"], ["N1", "PE", "DEMO CLINIC"], ["LX", "1"]];
  for (const c of claims) {
    rows.push(["CLP", c.id, "1", dollars(c.total), dollars(c.lines.reduce((n, l) => n + paidFor(l), 0)), "", "12", `PAY${c.id}`]);
    for (const l of c.lines) rows.push(["SVC", `HC:${l.code}`, dollars(l.charge), dollars(paidFor(l)), "", "1"],
      ["DTM", "472", c.date], ["CAS", "CO", "45", dollars(l.charge - paidFor(l))]);
  }
  return { rows: close(rows, "000000202") };
}

const edit = (id, change, match = () => true) => (rows) => change(rows.find((r) => r[0] === id && match(r)), rows);
const fixCount = (rows) => { rows.find((r) => r[0] === "SE")[1] = String(rows.findIndex((r) => r[0] === "SE") - rows.findIndex((r) => r[0] === "ST") + 1); };
const drop = (id, match) => edit(id, (r, rows) => { rows.splice(rows.indexOf(r), 1); fixCount(rows); }, match);

/** One deliberate mistake each. `expect` is the finding the pipeline should report. */
export const CLAIM_FAULTS = {
  "Wrong segment count": { expect: "SE_COUNT", apply: edit("SE", (r) => { r[1] = String(Number(r[1]) + 3); }) },
  "Lost segment in transit": { expect: "SE_COUNT", apply: edit("N3", (r, rows) => rows.splice(rows.indexOf(r), 1)) },
  "Control number mismatch": { expect: "IEA_CONTROL", apply: edit("IEA", (r) => { r[2] = "000000999"; }) },
  "File cut off": { expect: "IEA_MISSING", apply: (rows) => rows.splice(-3) },
  "Missing member ID": { expect: "MEMBER_ID_MISSING", apply: edit("NM1", (r) => { r[9] = ""; }, (r) => r[1] === "IL") },
  "Missing diagnosis": { expect: "DIAGNOSIS_MISSING", apply: drop("HI") },
  "Missing service date": { expect: "SERVICE_DATE_MISSING", apply: drop("DTP") },
  "Mistyped NPI": { expect: "NPI_INVALID", apply: edit("NM1", (r) => { r[9] = r[9].slice(0, 9) + ((Number(r[9][9]) + 1) % 10); }, (r) => r[1] === "85") },
  "Impossible date": { expect: "DATE_INVALID", apply: edit("DTP", (r) => { r[3] = "20260230"; }) },
  "Future service date": { expect: "DATE_FUTURE", apply: edit("DTP", (r) => { r[3] = "20991231"; }) },
  "Bad diagnosis code": { expect: "DX_FORMAT", apply: edit("HI", (r) => { r[1] = "ABK:12345"; }) },
  "Diagnosis pointer to nowhere": { expect: "DX_POINTER", apply: edit("SV1", (r) => { r[7] = "9"; }) },
  "Duplicate claim number": { expect: "DUPLICATE_CLAIM", apply: (rows) => { const c = rows.filter((r) => r[0] === "CLM"); c[1][1] = c[0][1]; } },
  "Total does not match lines": { expect: "CLAIM_TOTAL", apply: edit("CLM", (r) => { r[2] = dollars(Math.round(Number(r[2]) * 100) + 1000); }) },
  // Well formed but wrong, so a rules engine like this one is expected to miss it.
  "Wrong but valid diagnosis": { expect: null, apply: edit("HI", (r) => { r[1] = "ABK:S62501A"; }) },
};

export const claimText = (count, seed, fault) => {
  const made = makeClaims(count, seed);
  if (fault) CLAIM_FAULTS[fault].apply(made.rows);
  return serialize(made.rows);
};

export const paymentText = (count, seed, change) => {
  const made = makePayments(makeClaims(count, seed).claims);
  change?.(made.rows);
  return serialize(made.rows);
};
