// Reads a defect list from CSV and measures what each test phase caught.
import { shuffleTest, weightedShare, wilson } from "./stats.js";

export const PHASES = { unit: "Unit", integration: "Integration", system: "System", uat: "UAT", production: "Production" };
export const SEVERITIES = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };
export const WEIGHTS = { critical: 10, high: 5, medium: 2, low: 1 };
export const MEASURES = {
  leakage: "Defects that reached production",
  escape: "Defects that got past UAT",
};
const ORDER = Object.keys(PHASES);
const ALIASES = { "user acceptance testing": "uat", "user acceptance": "uat", acceptance: "uat", prod: "production", live: "production", sit: "integration", "system testing": "system" };
const REQUIRED = ["project", "severity", "phase", "found"];
const DAY = 86400000;

/** Splits CSV text into rows, allowing quoted fields with commas, quotes and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false, line = 1, start = 1;
  const endRow = () => {
    row.push(field);
    if (row.some((f) => f.trim())) rows.push({ line: start, cells: row.map((f) => f.trim()) });
    row = []; field = ""; start = line;
  };
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !field.trim()) { quoted = true; field = ""; }
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") endRow();
    else field += c;
  }
  if (quoted) throw new Error(`The quote opened in the row starting on line ${start} is never closed.`);
  endRow();
  return rows;
}

/** Days since 1970 for a real YYYY-MM-DD date, otherwise NaN. */
export function day(iso) {
  if (!/^\d{4}-\d\d-\d\d$/.test(iso)) return NaN;
  const ms = Date.parse(iso + "T00:00:00Z");
  return Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== iso ? NaN : ms / DAY;
}

/**
 * Returns { projects, problems, notes, rows }. A row with a problem is left out and listed,
 * never guessed at. Each project holds { name, practice, watched, defects: [{severity, phase, day}] }
 * where `day` is days since go-live and `watched` is how many days production has been watched.
 */
export function readDefects(text) {
  const [head, ...rows] = parseCsv(text);
  if (!head) throw new Error("The file is empty.");
  const columns = head.cells.map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  const missing = REQUIRED.filter((c) => !columns.includes(c));
  if (missing.length) throw new Error(`Missing column: ${missing.join(", ")}. The first line must name the columns.`);

  const problems = [], notes = [], projects = new Map(), ids = new Set();
  let latest = -Infinity;
  for (const { line, cells } of rows) {
    const r = Object.fromEntries(columns.map((c, i) => [c, cells[i] ?? ""]));
    const bad = (why) => problems.push({ line, why });
    const severity = r.severity.toLowerCase(), word = r.phase.toLowerCase(), phase = ALIASES[word] ?? word;
    const found = day(r.found), live = r.go_live ? day(r.go_live) : null, until = r.watched_until ? day(r.watched_until) : null;
    if (cells.length > columns.length) { bad("more values than columns"); continue; }
    if (!r.project) { bad("no project"); continue; }
    if (!Object.hasOwn(SEVERITIES, severity)) { bad(`unknown severity "${r.severity}"`); continue; }
    if (!Object.hasOwn(PHASES, phase)) { bad(`unknown phase "${r.phase}"`); continue; }
    if (Number.isNaN(found)) { bad(`found "${r.found}" is not a date like 2026-03-31`); continue; }
    if (Number.isNaN(live)) { bad(`go_live "${r.go_live}" is not a date like 2026-03-31`); continue; }
    if (Number.isNaN(until)) { bad(`watched_until "${r.watched_until}" is not a date like 2026-03-31`); continue; }
    if (live !== null && phase === "production" && found < live) { bad("found in production before go-live"); continue; }
    if (live !== null && phase !== "production" && found > live) { bad(`found in ${PHASES[phase]} after go-live`); continue; }
    if (until !== null && found > until) { bad("found after watched_until"); continue; }
    if (r.id && ids.has(r.id)) { bad(`id ${r.id} appears twice`); continue; }
    const p = projects.get(r.project) ?? { name: r.project, practice: r.practice || "Not stated", live, until, defects: [] };
    if (p.live !== live || p.until !== until || p.practice !== (r.practice || "Not stated")) { bad("practice, go_live or watched_until differs from the project's first row"); continue; }
    if (r.id) ids.add(r.id);
    projects.set(r.project, p);
    p.defects.push({ severity, phase, day: live === null ? null : found - live });
    latest = Math.max(latest, found);
  }
  if (!projects.size) throw new Error(problems.length ? `No usable rows. Line ${problems[0].line}: ${problems[0].why}.` : "The file has no rows below the column names.");

  const list = [...projects.values()].map(({ live, until, ...p }) => ({ ...p, watched: live === null ? null : Math.max(0, (until ?? latest) - live) }));
  const noEnd = [...projects.values()].filter((p) => p.live !== null && p.until === null).length;
  if (noEnd) notes.push(`${noEnd} project(s) have no watched_until. They are assumed watched until the last date in the file.`);
  const noLive = list.filter((p) => p.watched === null).length;
  if (noLive) notes.push(`${noLive} project(s) have no go_live, so they cannot be compared over the same number of days.`);
  return { projects: list, problems, notes, rows: rows.length };
}

/** k of n defects, as a plain count and weighted by severity, each with a 95% interval. */
function share(hits, all, weights) {
  const strata = Object.keys(SEVERITIES).map((s) => ({
    w: weights[s], k: hits.filter((d) => d.severity === s).length, n: all.filter((d) => d.severity === s).length,
  }));
  return { k: hits.length, n: all.length, ...wilson(hits.length, all.length), weighted: weightedShare(strata) };
}

/** Every defect found before go-live, and production defects found within `window` days of it. */
export const within = (defects, window = null) => (window === null ? defects : defects.filter((d) => d.phase !== "production" || d.day <= window));

export function measure(defects, weights = WEIGHTS) {
  const from = (i) => defects.filter((d) => ORDER.indexOf(d.phase) >= i);
  const live = from(4), uat = from(3);
  return {
    leakage: share(live, defects, weights),
    escape: share(live, uat, weights),
    // Removal efficiency: of the defects found in this phase or later, the share found here.
    removal: ORDER.slice(0, 4).map((phase, i) => ({ phase, ...share(defects.filter((d) => d.phase === phase), from(i), weights) })),
  };
}

/**
 * Measures every project. With a window, all projects count production defects over the same
 * number of days, and a project watched for less than that is set aside rather than flattered.
 */
export function analyse(projects, { window = null, weights = WEIGHTS } = {}) {
  const ready = (p) => window === null || (p.watched !== null && p.watched >= window);
  const used = projects.filter(ready).map((p) => ({ ...p, ...measure(within(p.defects, window), weights) }));
  const total = measure(used.flatMap((p) => within(p.defects, window)), weights);
  return { used, setAside: projects.filter((p) => !ready(p)), total };
}

/** One value per project, so a project with many defects does not count as many projects. */
export function comparePractices(used, measureName, { weighted = false, rnd } = {}) {
  const groups = new Map();
  for (const p of used) {
    const m = p[measureName], v = weighted ? m.weighted.p : m.p;
    if (!Number.isNaN(v)) groups.set(p.practice, [...(groups.get(p.practice) ?? []), v]);
  }
  const rows = [...groups].map(([practice, v]) => ({ practice, projects: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) }));
  return { rows, test: shuffleTest([...groups.values()], { rnd }) };
}
