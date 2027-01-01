// The migration under test: legacy text records -> typed records for the new system.
// Each bug below is a mistake that can be switched on to see which checks notice it.
import { CUSTODY } from "./legacy.js";

/** Two-digit years need a rule. Births are always in the past; other dates are 1970-2069. */
export function readDate(text, kind = "event") {
  if (!text) return null;
  const yy = Number(text.slice(4));
  const century = kind === "birth" ? (yy > 26 ? 1900 : 2000) : yy >= 70 ? 1900 : 2000;
  return `${century + yy}-${text.slice(0, 2)}-${text.slice(2, 4)}`;
}

export function migrate(extract, bugs = new Set()) {
  const on = (name) => bugs.has(name);
  const target = {
    persons: extract.persons.map((p) => ({
      id: p.PERS_NO, surname: p.SURNAME, given: p.GIVEN, born: readDate(p.DOB, "birth"), custody: CUSTODY[p.CUST_CD],
    })),
    sentences: extract.sentences.map((s) => ({
      id: s.SENT_NO, personId: s.PERS_NO, start: readDate(s.START_DT), term: Number(s.TERM),
      unit: s.TERM_UN === "M" ? "MONTHS" : "DAYS", credit: Number(s.CREDIT),
      consecutive: s.CS_CC === "CS", release: readDate(s.REL_DT),
    })),
    housing: extract.housing.map((h) => ({
      id: h.MOVE_NO, personId: h.PERS_NO, unit: h.UNIT, from: readDate(h.IN_DT), to: readDate(h.OUT_DT),
    })),
  };
  const every = (list, n, change) => list.forEach((r, i) => { if (i % n === n - 1) change(r, i); });

  if (on("dropped")) target.housing = target.housing.filter((_, i) => i % 40 !== 39);
  if (on("swapped")) every(target.housing, 50, (r, i) => { target.housing[i] = { ...target.housing[i - 1] }; });
  if (on("truncated")) target.persons.forEach((p) => { p.surname = p.surname.slice(0, 12); });
  if (on("century")) target.persons.forEach((p) => { if (Number(p.born.slice(2, 4)) < 50) p.born = "20" + p.born.slice(2); });
  if (on("zeros")) target.persons.forEach((p) => { p.id = String(Number(p.id)); });
  if (on("custody")) target.persons.forEach((p) => { if (p.custody === "CLOSE") p.custody = "MEDIUM"; });
  if (on("units")) every(target.sentences, 10, (s) => { s.unit = "DAYS"; });
  if (on("consecutive")) target.sentences.forEach((s) => { s.consecutive = false; });
  return target;
}

export const BUGS = {
  dropped: "Housing rows lost in the load",
  swapped: "Rows overwritten by a copy of the row before",
  truncated: "Long surnames cut to 12 letters",
  century: "Birth years read as 20xx",
  zeros: "Leading zeros dropped from person numbers",
  custody: "Close custody mapped to medium",
  units: "Some sentence terms loaded as days, not months",
  consecutive: "Consecutive flag not carried over",
};
