// An invented legacy system: text fields, two-digit years and short codes.
// Every person, number and date here is made up.

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DAY = 86400000;
export const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso, n) => toIso(Date.parse(iso) + n * DAY);
/** Calendar months, staying inside the target month (31 Jan + 1 month = 28 or 29 Feb). */
export function addMonths(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return toIso(Date.UTC(y, m - 1 + n, Math.min(d, last)));
}
const legacyDate = (iso) => iso.slice(5, 7) + iso.slice(8) + iso.slice(2, 4); // MMDDYY

const SURNAMES = ["ALDERWOOD", "BRACKENRIDGE", "CASTELLANOS", "O'DELL", "FENWICK-HARGREAVES", "GRIMSHAW", "HOLLOWAY", "ITO", "KOWALCZYK", "MONTGOMERY-WHITFIELD", "PEMBERTON", "VANDERWAL"];
const GIVEN = ["ALEX", "BLAIR", "CASEY", "DREW", "EMERY", "FRANKIE", "JORDAN", "MORGAN", "QUINN", "RILEY"];
export const CUSTODY = { N: "MINIMUM", M: "MEDIUM", C: "CLOSE", X: "MAXIMUM" };
export const FACILITIES = ["NORTH", "SOUTH", "EAST", "WEST", "CENTRAL"];

/**
 * One facility's legacy extract. `mistakes` is the share of sentences whose release date
 * was already wrong in the old system, which a faithful copy will carry across.
 */
export function makeExtract({ facility = 0, people = 200, seed = 1, mistakes = 0.01 } = {}) {
  const rnd = random(seed * 1000 + facility), int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
  const pick = (a) => a[int(0, a.length - 1)];
  const extract = { facility: FACILITIES[facility], persons: [], sentences: [], housing: [] };
  for (let i = 1; i <= people; i++) {
    const id = String(facility * 10000 + i).padStart(7, "0");
    const start = addDays("2014-01-01", int(0, 2900));
    extract.persons.push({
      PERS_NO: id, SURNAME: pick(SURNAMES), GIVEN: pick(GIVEN),
      DOB: legacyDate(addDays("1942-01-01", int(0, 19300))), CUST_CD: pick(Object.keys(CUSTODY)),
    });
    let from = start;
    for (let n = 1, count = int(1, 2); n <= count; n++) {
      const unit = rnd() < 0.7 ? "M" : "D";
      const term = unit === "M" ? int(6, 96) : int(30, 900);
      const credit = int(0, 25);
      const consecutive = n > 1 && rnd() < 0.5;
      const begin = consecutive ? from : start;
      const end = unit === "M" ? addMonths(begin, term) : addDays(begin, term);
      let release = addDays(end, -credit);
      from = release;
      if (rnd() < mistakes) release = addDays(release, int(20, 200));
      extract.sentences.push({
        SENT_NO: `${id}-${n}`, PERS_NO: id, START_DT: legacyDate(begin), TERM: String(term).padStart(4, "0"),
        TERM_UN: unit, CREDIT: String(credit).padStart(4, "0"), CS_CC: consecutive ? "CS" : "CC", REL_DT: legacyDate(release),
      });
    }
    let moved = start;
    for (let n = 1, count = int(1, 3); n <= count; n++) {
      const until = addDays(moved, int(20, 300));
      extract.housing.push({ MOVE_NO: `${id}-H${n}`, PERS_NO: id, UNIT: `${pick("ABCD")}-${int(1, 40)}`, IN_DT: legacyDate(moved), OUT_DT: n === count ? "" : legacyDate(until) });
      moved = until;
    }
  }
  return extract;
}
