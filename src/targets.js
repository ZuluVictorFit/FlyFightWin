// Target loads for percent-of-e1RM prescriptions (Block 2).
// e1RM = logged load / RTS chart percent for the logged reps and RPE. Highest wins.
// Nothing is invented: no logged set with an RPE means no target, and the lifter loads by RPE.
import { rtsPercent } from "./rts.js";

export const round5 = (x) => Math.round(x / 5) * 5;
export function e1rmOf(r) {
  if (r.type !== "set" || r.status !== "done" || !(r.load > 0) || !Number.isInteger(r.reps) || r.rpe == null) return null;
  const p = rtsPercent(r.reps, r.rpe);
  return p ? r.load / (p / 100) : null;
}
const weekOf = (id) => Number(/:w(\d+)-/.exec(id || "")?.[1]);
function best(store, athlete, exerciseId, block, weeks) {
  let top = null;
  for (const r of store.records) {
    if (r.athlete !== athlete || r.exerciseId !== exerciseId || !String(r.sessionId).startsWith(`${block.id}:`)) continue;
    if (weeks && !(weekOf(r.sessionId) >= weeks[0] && weekOf(r.sessionId) <= weeks[1])) continue;
    const v = e1rmOf(r);
    if (v != null && (top == null || v > top)) top = v;
  }
  return top;
}
// Where each lift's base e1RM comes from. "self": this block's week 1 top set(s). "prev": last block's best.
const BASE = {
  "ssb-squat": { src: "self", weeks: [1, 1] },
  "barbell-strict-press": { src: "self", weeks: [1, 1] },
  "front-squat": { src: "prev" },
  "conventional-barbell-deadlift": { src: "prev" },
  "conventional-deadlift-emom": { src: "prev", as: "conventional-barbell-deadlift" },
};
export function e1rmFor(store, blocks, block, s, e) {
  const rule = BASE[e.exerciseId];
  if (!rule) return null;
  const rebase = s.week === block.weeks && /deload/i.test(e.intensity || "");
  if (rebase) return best(store, s.athlete, e.exerciseId, block); // week 8: rebase on the block's best top set
  if (rule.src === "self") return best(store, s.athlete, e.exerciseId, block, rule.weeks);
  const prev = blocks[blocks.findIndex((b) => b.id === block.id) - 1];
  return prev ? best(store, s.athlete, rule.as || e.exerciseId, prev) : null;
}
// Returns a one-line target string, or "" when the row has no percent prescription.
export function targetLine(store, blocks, block, s, e) {
  const t = e.top?.loadBasis === "e1rm-percent" ? e.top : null;
  const txt = e.intensity || "";
  const pairs = [...txt.matchAll(/(\d+)s @ (\d+(?:\.\d+)?)%/g)];
  const single = !t && !pairs.length ? /^(\d+(?:\.\d+)?)% \(RPE/.exec(txt) : null;
  if (!t && !pairs.length && !single) return "";
  const m = e1rmFor(store, blocks, block, s, e);
  if (m == null) return s.week === 1 && e.exerciseId === "ssb-squat" ? "Load by RPE. Log the top set and later weeks calculate from it." : "No e1RM logged yet. Load by RPE.";
  const L = (p) => round5((m * p) / 100);
  const head = `Target (e1RM ${Math.round(m)})`;
  if (t) return `${head}: top ${L(t.topPercent)} · back-offs ${L(t.backPercentE1rm)} lb`;
  if (pairs.length) return `${head}: ${pairs.map((x) => `${x[1]}s ${L(Number(x[2]))}`).join(" · ")} lb`;
  return `${head}: ${L(Number(single[1]))} lb`;
}
