// Invented projects and defects. Nothing here comes from a real project or study.
import { PHASES } from "./defects.js";

export function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MIX = [["critical", 0.08], ["high", 0.22], ["medium", 0.4], ["low", 0.3]];
const CATCH = { unit: 0.3, integration: 0.3, system: 0.4 };
const BEFORE = { unit: 150, integration: 100, system: 60, uat: 25 };
/** Hidden defects come to light in production after this many days on average. */
export const MEAN_DAYS = 180;

/**
 * One made-up project. Each phase catches its share of what is left. Whatever UAT misses goes
 * live and comes to light at a random time, so defects not found by day `watched` stay unseen.
 */
export function makeProject(rnd, { name = "P", practice = "", catches = 0.45, watched = 180, defects = 60 + Math.floor(rnd() * 60) } = {}) {
  const list = [];
  let hidden = 0;
  for (let i = 0; i < defects; i++) {
    let r = rnd();
    const severity = (MIX.find(([, share]) => (r -= share) < 0) ?? MIX[3])[0];
    const phase = Object.keys(PHASES).find((p) => rnd() < (p === "uat" ? catches : CATCH[p] ?? 1));
    const day = phase === "production" ? Math.floor(-Math.log(1 - rnd()) * MEAN_DAYS) : -1 - Math.floor(BEFORE[phase] + rnd() * 20);
    if (day <= watched) list.push({ severity, phase, day });
    else hidden++;
  }
  return { name, practice, watched, defects: list, hidden };
}

export const PRACTICES = ["Ad hoc sessions", "Scripted by users"];
const NAMES = ["Bike Racks", "Bus Passes", "Dog Licences", "Duck Census", "Library Cards", "Museum Tickets", "Park Benches", "Picnic Permits", "Pothole Reports", "Tree Surveys"];

/**
 * The sample sets a trap. Both practices were given the same true UAT strength, but the ad hoc
 * projects went live earlier, so their production defects have had longer to come to light.
 */
export function sampleProjects(seed = 7) {
  const rnd = random(seed);
  return NAMES.map((name, i) => {
    const adHoc = i % 2 === 0;
    return makeProject(rnd, { name, practice: PRACTICES[adHoc ? 0 : 1], catches: 0.4 + rnd() * 0.1, watched: adHoc ? 400 + Math.floor(rnd() * 200) : 95 + Math.floor(rnd() * 60) });
  });
}

export function toCsv(projects, until = "2026-12-31") {
  const end = Date.parse(until + "T00:00:00Z") / 86400000, iso = (d) => new Date(d * 86400000).toISOString().slice(0, 10);
  let id = 0;
  const lines = projects.flatMap((p) => [...p.defects].sort((a, b) => a.day - b.day).map((d) =>
    [`D${String(++id).padStart(4, "0")}`, p.name, p.practice, d.severity, d.phase, iso(end - p.watched + d.day), iso(end - p.watched), until].join(",")));
  return ["id,project,practice,severity,phase,found,go_live,watched_until", ...lines].join("\n") + "\n";
}
