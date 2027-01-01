// Four layers of checks, from cheapest to most thorough. Each finding names a table and
// field, a count and a few record numbers. Names and birth dates are never printed.
import { addDays, addMonths, CUSTODY } from "./legacy.js";
import { readDate } from "./migrate.js";

export const LAYERS = {
  counts: "Row counts",
  keys: "Keys and links",
  fields: "Field by field",
  rules: "Business rules",
};

const TABLES = { persons: "PERS_NO", sentences: "SENT_NO", housing: "MOVE_NO" };

function collect(layer) {
  const groups = new Map();
  return {
    add(check, id, severity = "high") {
      const g = groups.get(check) ?? { layer, check, severity, count: 0, examples: [] };
      g.count++;
      if (g.examples.length < 3) g.examples.push(id);
      groups.set(check, g);
    },
    list: () => [...groups.values()],
  };
}

function counts(source, target) {
  const out = collect("counts");
  for (const t of Object.keys(TABLES)) if (source[t].length !== target[t].length) out.add(`${t}: ${source[t].length} rows became ${target[t].length}`, t);
  return out.list();
}

function keys(source, target) {
  const out = collect("keys");
  for (const [t, key] of Object.entries(TABLES)) {
    const old = new Set(source[t].map((r) => r[key])), seen = new Set();
    for (const r of target[t]) {
      if (seen.has(r.id)) out.add(`${t}: duplicate key`, r.id);
      if (!old.has(r.id)) out.add(`${t}: key not in the old system`, r.id);
      seen.add(r.id);
    }
    for (const id of old) if (!seen.has(id)) out.add(`${t}: row missing`, id);
  }
  const people = new Set(target.persons.map((p) => p.id));
  for (const t of ["sentences", "housing"]) for (const r of target[t]) if (!people.has(r.personId)) out.add(`${t}: person does not exist`, r.id);
  return out.list();
}

/**
 * What each new field should hold, worked out again from the old record.
 * This is a second reading of the mapping spec. It shares readDate with the migration, so
 * a mistake inside readDate itself would be invisible here (the rules layer may catch it).
 */
const EXPECTED = {
  persons: (r) => ({ surname: r.SURNAME, given: r.GIVEN, born: readDate(r.DOB, "birth"), custody: CUSTODY[r.CUST_CD] }),
  sentences: (r) => ({
    personId: r.PERS_NO, start: readDate(r.START_DT), term: parseInt(r.TERM, 10), unit: { M: "MONTHS", D: "DAYS" }[r.TERM_UN],
    credit: parseInt(r.CREDIT, 10), consecutive: r.CS_CC === "CS", release: readDate(r.REL_DT),
  }),
  housing: (r) => ({ personId: r.PERS_NO, unit: r.UNIT, from: readDate(r.IN_DT), to: readDate(r.OUT_DT) }),
};

function fields(source, target) {
  const out = collect("fields");
  for (const [t, key] of Object.entries(TABLES)) {
    const now = new Map(target[t].map((r) => [r.id, r]));
    for (const r of source[t]) {
      const got = now.get(r[key]);
      if (!got) continue; // missing rows belong to the keys layer
      for (const [f, want] of Object.entries(EXPECTED[t](r))) if (got[f] !== want) out.add(`${t}.${f} differs`, r[key]);
    }
  }
  return out.list();
}

/** Looks only at the new system, so it also finds mistakes that were already in the old one. */
function rules(_, target) {
  const out = collect("rules");
  const byPerson = (list) => list.reduce((m, r) => m.set(r.personId, [...(m.get(r.personId) ?? []), r]), new Map());
  const sentences = byPerson(target.sentences), housing = byPerson(target.housing);
  for (const p of target.persons) {
    const own = sentences.get(p.id) ?? [];
    if (!own.length) out.add("person has no sentence", p.id);
    if (own.some((s) => addMonths(p.born, 18 * 12) > s.start)) out.add("person was under 18 when a sentence began", p.id);
  }
  for (const s of target.sentences) {
    const end = s.unit === "MONTHS" ? addMonths(s.start, s.term) : addDays(s.start, s.term);
    if (addDays(end, -s.credit) !== s.release) out.add("release date does not follow from start, term and credit", s.id);
  }
  for (const list of sentences.values()) {
    const first = list.reduce((a, b) => (a.start <= b.start ? a : b));
    for (const s of list) if (s !== first && s.start > first.start && !s.consecutive) out.add("later sentence is not marked consecutive", s.id);
  }
  for (const list of housing.values()) {
    const sorted = [...list].sort((a, b) => a.from.localeCompare(b.from));
    if (sorted.filter((h) => !h.to).length !== 1) out.add("person does not have exactly one current unit", sorted[0].id);
    for (let i = 1; i < sorted.length; i++) if (sorted[i - 1].to !== sorted[i].from) out.add("gap or overlap between housing moves", sorted[i].id);
  }
  return out.list();
}

const RUN = { counts, keys, fields, rules };

/** `decision` is "stop" if anything was found: a person must review before go-live. */
export function validate(source, target, layers = Object.keys(LAYERS)) {
  const findings = layers.flatMap((l) => RUN[l](source, target));
  return { findings, decision: findings.length ? "stop" : "go" };
}
