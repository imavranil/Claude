// Validation rules. Each returns findings: { stage, code, message, segment, claim }.
// A finding with a claim rejects that claim. A finding without one rejects the whole file.
// Messages name segments and amounts, never patient names or member IDs.
import { cents, dollars, isDate, isNpi } from "./edi.js";

const finding = (stage, code, message, segment, claim = null) => ({
  stage, code, message, segment: segment?.n ?? null, claim,
});

/** Split the file into transaction sets while checking the nested envelopes. */
export function checkEnvelope({ segments, unterminated }) {
  const out = [];
  const add = (code, message, seg) => out.push(finding("envelope", code, message, seg));
  const sets = [];
  let isa, gs, st, groups = 0, setsInGroup = 0;

  if (unterminated) add("TRUNCATED", "The last segment has no terminator, so the file may be cut off", segments.at(-1));
  for (const s of segments) {
    const e = s.el;
    if (s.id === "ISA") {
      if (isa) add("ISA_REPEAT", "This tool reads one interchange per file", s);
      isa = s;
    } else if (s.id === "GS") {
      if (gs) add("GS_OPEN", "New group starts before the last one ended", s);
      gs = s; groups++; setsInGroup = 0;
    } else if (s.id === "ST") {
      if (!gs) add("ST_OUTSIDE", "Transaction set is outside a group", s);
      if (st) add("ST_OPEN", "New transaction set starts before the last one ended", s);
      st = { type: e[1], control: e[2], segments: [s] };
      sets.push(st); setsInGroup++;
    } else if (s.id === "SE") {
      if (!st) { add("SE_ALONE", "SE has no matching ST", s); continue; }
      st.segments.push(s);
      if (Number(e[1]) !== st.segments.length)
        add("SE_COUNT", `SE01 says ${e[1]} segments but the set has ${st.segments.length}`, s);
      if (e[2] !== st.control) add("SE_CONTROL", "SE02 does not match the control number in ST02", s);
      st = null;
    } else if (s.id === "GE") {
      if (!gs) { add("GE_ALONE", "GE has no matching GS", s); continue; }
      if (Number(e[1]) !== setsInGroup) add("GE_COUNT", `GE01 says ${e[1]} sets but the group has ${setsInGroup}`, s);
      if (e[2] !== gs.el[6]) add("GE_CONTROL", "GE02 does not match the control number in GS06", s);
      gs = null;
    } else if (s.id === "IEA") {
      if (Number(e[1]) !== groups) add("IEA_COUNT", `IEA01 says ${e[1]} groups but the file has ${groups}`, s);
      if (e[2] !== isa?.el[13]) add("IEA_CONTROL", "IEA02 does not match the control number in ISA13", s);
      isa = null;
    } else if (st) st.segments.push(s);
    else add("STRAY", `${s.id} is outside a transaction set`, s);
  }
  if (st) add("SE_MISSING", "Transaction set is never closed with SE", segments.at(-1));
  if (gs) add("GE_MISSING", "Group is never closed with GE", segments.at(-1));
  if (isa) add("IEA_MISSING", "Interchange is never closed with IEA", segments.at(-1));
  if (!sets.length) add("NO_SETS", "File has no transaction sets", segments[0]);
  return { findings: out, sets };
}

/** Group an 837P set into claims, remembering the provider and subscriber above each one. */
export function readClaims(set, component) {
  const claims = [];
  let billing = null, subscriber = null, payer = null, claim = null, line = null;
  for (const s of set.segments) {
    const e = s.el;
    if (s.id === "HL") {
      claim = line = null;
      if (e[3] === "20") billing = subscriber = payer = null;
      if (e[3] === "22") subscriber = payer = null;
    } else if (s.id === "NM1" && !claim) {
      if (e[1] === "85") billing = s;
      if (e[1] === "IL") subscriber = s;
      if (e[1] === "PR") payer = s;
    } else if (s.id === "CLM") {
      const [place, , frequency] = (e[5] ?? "").split(component);
      claim = { id: e[1], charge: e[2], place, frequency, seg: s, billing, subscriber, payer, diagnoses: [], lines: [] };
      claims.push(claim); line = null;
    } else if (claim && s.id === "HI") {
      for (const part of e.slice(1)) {
        const [qualifier, code] = part.split(component);
        claim.diagnoses.push({ qualifier, code, seg: s });
      }
    } else if (claim && s.id === "LX") {
      line = { number: e[1], seg: s }; claim.lines.push(line);
    } else if (line && s.id === "SV1") {
      const [qualifier, code] = (e[1] ?? "").split(component);
      Object.assign(line, { qualifier, code, charge: e[2], units: e[4], pointers: (e[7] ?? "").split(component).filter(Boolean), sv: s });
    } else if (line && s.id === "DTP" && e[1] === "472") line.date = s;
  }
  return claims;
}

export function checkClaimStructure(set, claims) {
  const out = [];
  const add = (code, message, seg, claim) => out.push(finding("structure", code, message, seg, claim));
  const has = (id, q) => set.segments.some((s) => s.id === id && (!q || s.el[1] === q));
  if (!has("BHT")) add("BHT_MISSING", "BHT header is missing", set.segments[0]);
  if (!has("NM1", "41")) add("SUBMITTER_MISSING", "Submitter (NM1*41) is missing", set.segments[0]);
  if (!has("NM1", "40")) add("RECEIVER_MISSING", "Receiver (NM1*40) is missing", set.segments[0]);
  if (!claims.length) add("NO_CLAIMS", "Transaction set has no claims", set.segments[0]);
  for (const c of claims) {
    if (!c.id) add("CLAIM_ID_MISSING", "CLM01 claim number is empty", c.seg, c.id || "(blank)");
    if (!c.billing) add("PROVIDER_MISSING", "Billing provider (NM1*85) is missing", c.seg, c.id);
    if (!c.subscriber?.el[9]) add("MEMBER_ID_MISSING", "Subscriber has no member ID in NM109", c.subscriber ?? c.seg, c.id);
    if (!c.payer) add("PAYER_MISSING", "Payer (NM1*PR) is missing", c.seg, c.id);
    if (!c.diagnoses.length) add("DIAGNOSIS_MISSING", "Claim has no diagnosis (HI)", c.seg, c.id);
    if (!c.lines.length) add("LINES_MISSING", "Claim has no service lines", c.seg, c.id);
    for (const l of c.lines) {
      if (!l.sv) add("SV1_MISSING", `Line ${l.number} has no SV1`, l.seg, c.id);
      if (!l.date) add("SERVICE_DATE_MISSING", `Line ${l.number} has no service date`, l.seg, c.id);
    }
  }
  return out;
}

export function checkClaimContent(claims, today) {
  const out = [];
  const add = (code, message, seg, claim) => out.push(finding("content", code, message, seg, claim));
  const seen = new Map();
  for (const c of claims) {
    if (c.id && seen.has(c.id)) add("DUPLICATE_CLAIM", `Claim number was already used at segment ${seen.get(c.id)}`, c.seg, c.id);
    else seen.set(c.id, c.seg.n);
    if (c.billing && !isNpi(c.billing.el[9])) add("NPI_INVALID", "Billing provider NPI fails its check digit", c.billing, c.id);
    if (!/^\d{2}$/.test(c.place ?? "")) add("PLACE_INVALID", "Place of service is not two digits", c.seg, c.id);
    if (!["1", "7", "8"].includes(c.frequency)) add("FREQUENCY_INVALID", "Claim frequency is not 1, 7 or 8", c.seg, c.id);
    for (const [i, d] of c.diagnoses.entries()) {
      if (d.qualifier !== (i === 0 ? "ABK" : "ABF")) add("DX_QUALIFIER", `Diagnosis ${i + 1} should use ${i === 0 ? "ABK" : "ABF"}`, d.seg, c.id);
      if (!/^[A-Z]\d[0-9A-Z][0-9A-Z]{0,4}$/.test(d.code ?? "")) add("DX_FORMAT", `Diagnosis ${i + 1} is not in ICD-10-CM format`, d.seg, c.id);
    }
    for (const l of c.lines) {
      if (l.sv && (l.qualifier !== "HC" || !/^[0-9A-Z]\d{3}[0-9A-Z]$/.test(l.code ?? "")))
        add("PROCEDURE_FORMAT", `Line ${l.number} procedure is not in CPT or HCPCS format`, l.sv, c.id);
      if (l.sv && !(Number(l.units) > 0)) add("UNITS_INVALID", `Line ${l.number} units are not above zero`, l.sv, c.id);
      if (l.sv && (!l.pointers.length || l.pointers.some((p) => !c.diagnoses[Number(p) - 1])))
        add("DX_POINTER", `Line ${l.number} points to a diagnosis that is not on the claim`, l.sv, c.id);
      if (l.date) {
        const value = l.date.el[3] ?? "";
        const parts = l.date.el[2] === "RD8" ? value.split("-") : [value];
        if (!parts.every(isDate) || (l.date.el[2] === "RD8" && parts.length !== 2)) add("DATE_INVALID", `Line ${l.number} service date is not a real date`, l.date, c.id);
        else if (parts.at(-1) > today) add("DATE_FUTURE", `Line ${l.number} service date is in the future`, l.date, c.id);
      }
    }
  }
  return out;
}

export function checkClaimBalance(claims) {
  const out = [];
  for (const c of claims) {
    const charge = cents(c.charge);
    const lines = c.lines.reduce((sum, l) => sum + cents(l.charge), 0);
    if (Number.isNaN(charge) || Number.isNaN(lines)) out.push(finding("balance", "AMOUNT_INVALID", "A charge is missing or is not a valid amount", c.seg, c.id));
    else if (charge !== lines) out.push(finding("balance", "CLAIM_TOTAL", `Claim total ${dollars(charge)} does not equal its lines, ${dollars(lines)}`, c.seg, c.id));
  }
  return out;
}

const adjustments = (s) => {
  let sum = 0;
  for (let i = 3; i < s.el.length; i += 3) sum += s.el[i] ? cents(s.el[i]) : 0;
  return sum;
};

/** Read an 835 set into a payment total, provider-level adjustments and claim payments. */
export function readPayments(set) {
  const out = { total: null, provider: 0, claims: [] };
  let claim = null, service = null;
  for (const s of set.segments) {
    const e = s.el;
    if (s.id === "BPR") out.total = s;
    else if (s.id === "CLP") {
      claim = { id: e[1], status: e[2], charge: cents(e[3]), paid: cents(e[4]), adjusted: 0, services: [], seg: s };
      out.claims.push(claim); service = null;
    } else if (s.id === "SVC" && claim) {
      service = { charge: cents(e[2]), paid: cents(e[3]), adjusted: 0, seg: s }; claim.services.push(service);
    } else if (s.id === "CAS" && claim) (service ?? claim).adjusted += adjustments(s);
    else if (s.id === "PLB") for (let i = 4; i < e.length; i += 2) out.provider += cents(e[i]);
  }
  return out;
}

export function checkPayments(set, pay) {
  const structure = [], balance = [];
  if (!pay.total) structure.push(finding("structure", "BPR_MISSING", "Payment header (BPR) is missing", set.segments[0]));
  if (!set.segments.some((s) => s.id === "TRN")) structure.push(finding("structure", "TRN_MISSING", "Trace number (TRN) is missing", set.segments[0]));
  for (const c of pay.claims) {
    const all = c.adjusted + c.services.reduce((n, s) => n + s.adjusted, 0);
    if ([c.charge, c.paid, all].some(Number.isNaN)) {
      balance.push(finding("balance", "AMOUNT_INVALID", "A payment amount is missing or is not a valid amount", c.seg, c.id));
      continue;
    }
    if (c.charge - all !== c.paid)
      balance.push(finding("balance", "PAYMENT_BALANCE", `Charge ${dollars(c.charge)} less adjustments ${dollars(all)} does not equal paid ${dollars(c.paid)}`, c.seg, c.id));
    for (const s of c.services) if (s.charge - s.adjusted !== s.paid)
      balance.push(finding("balance", "SERVICE_BALANCE", "Service line charge less adjustments does not equal paid", s.seg, c.id));
  }
  if (pay.total) {
    const expected = pay.claims.reduce((n, c) => n + c.paid, 0) - pay.provider;
    if (cents(pay.total.el[2]) !== expected)
      balance.push(finding("balance", "PAYMENT_TOTAL", `BPR02 total ${pay.total.el[2]} does not equal the claims paid, ${dollars(expected)}`, pay.total));
  }
  return { structure, balance };
}

/** Match each payment to the claim it pays. */
export function reconcile(claims, payments) {
  const out = [], byId = new Map(claims.map((c) => [c.id, c]));
  const paid = new Set();
  for (const p of payments) {
    const c = byId.get(p.id);
    if (!c) out.push(finding("match", "PAYMENT_UNMATCHED", "Payment has no matching submitted claim", p.seg, p.id));
    else if (cents(c.charge) !== p.charge) out.push(finding("match", "CHARGE_MISMATCH", `Billed ${c.charge} but the payment file shows ${dollars(p.charge)}`, p.seg, p.id));
    if (paid.has(p.id)) out.push(finding("match", "PAID_TWICE", "Claim appears more than once in the payment file", p.seg, p.id));
    paid.add(p.id);
  }
  return { findings: out, unpaid: claims.filter((c) => !paid.has(c.id)).map((c) => c.id) };
}
