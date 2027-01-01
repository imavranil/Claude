import { parse } from "./edi.js";
import * as rules from "./rules.js";

export const STAGES = ["parse", "envelope", "structure", "content", "balance"];

const todayText = () => new Date().toISOString().slice(0, 10).replaceAll("-", "");

/**
 * Run one file through every stage. A file that can't be read stops at once.
 * After a broken envelope the later stages still run, so one pass lists every problem.
 */
export function runPipeline(text, { today = todayText() } = {}) {
  const result = { type: null, findings: [], claims: [], payments: [], accepted: [], rejected: [], stages: {} };
  let file;
  try {
    file = parse(text);
  } catch (error) {
    result.findings.push({ stage: "parse", code: "UNREADABLE", message: error.message, segment: null, claim: null });
    result.stages = Object.fromEntries(STAGES.map((s, i) => [s, i ? "skipped" : "failed"]));
    result.status = "rejected";
    return result;
  }

  const envelope = rules.checkEnvelope(file);
  result.findings.push(...envelope.findings);
  for (const set of envelope.sets) {
    result.type ??= set.type;
    if (set.type === "837") {
      const claims = rules.readClaims(set, file.delimiters.component);
      result.claims.push(...claims);
      result.findings.push(...rules.checkClaimStructure(set, claims));
    } else if (set.type === "835") {
      const pay = rules.readPayments(set);
      const checks = rules.checkPayments(set, pay);
      result.payments.push(...pay.claims);
      result.findings.push(...checks.structure, ...checks.balance);
    } else {
      result.findings.push({ stage: "structure", code: "TYPE_UNSUPPORTED", message: `Transaction type ${set.type} is not supported`, segment: set.segments[0].n, claim: null });
    }
  }
  result.findings.push(...rules.checkClaimContent(result.claims, today), ...rules.checkClaimBalance(result.claims));

  const fileBroken = result.findings.some((f) => f.claim === null);
  const bad = new Set(result.findings.map((f) => f.claim));
  for (const c of [...result.claims, ...result.payments]) {
    const list = fileBroken || bad.has(c.id || "(blank)") ? result.rejected : result.accepted;
    if (!list.includes(c.id)) list.push(c.id);
  }
  for (const s of STAGES) result.stages[s] = result.findings.some((f) => f.stage === s) ? "failed" : "passed";
  result.status = fileBroken ? "rejected" : result.rejected.length ? "partial" : "accepted";
  return result;
}

export const matchPayments = (claimRun, paymentRun) => rules.reconcile(claimRun.claims, paymentRun.payments);
