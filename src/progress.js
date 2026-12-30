// Progress page: one card per tracked exercise (and per run pace type), drawn as inline SVG.
// Gold dot = heaviest set of the session. Grey line = e1RM from the top-set row (same basis as the target range).
// Crimson dotted line joins the heaviest sets. Nothing is smoothed, projected or invented.
import * as L from "./live.js";
import { e1rmOf } from "./targets.js";
import * as C from "./calculations.js";

const CRIMSON = "#B5303F", DECLINE = "#D35A69";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const RUN_TITLES = { E: "Easy runs", M: "Marathon pace", T: "Threshold (T) pace", I: "Interval (I) pace", R: "Repetition (R) pace", "2M": "2-mile pace", trial: "2-mile time trial" };
const MI = { mi: 1, m: 1 / 1609.34, km: 1 / 1.60934, yd: 1 / 1760 };
const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

// Inverse of the app's own pace engine: the VDOT whose prescribed pace for this type equals the pace run.
const FRACTION = { M: 0.82, T: 0.89, I: 0.98, R: 1.05 };
export function vdotFromPace(secPerMile, type) {
  if (type === "2M") { let lo = 10, hi = 90; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (C.pace(m, "2M") > secPerMile) lo = m; else hi = m; } return (lo + hi) / 2; }
  const f = FRACTION[type];
  if (!f) return null;
  const v = 1609.34 / (secPerMile / 60);
  return (-4.6 + 0.182258 * v + 0.000104 * v * v) / f;
}
const repDesc = (x) => (x.r.distanceUnit === "m" ? (x.r.distance === 1609 ? "1 mi" : `${x.r.distance} m`) : x.r.seconds > 0 ? `${Math.round(x.mi * 100) / 100} mi` : `${Math.round(x.sec / 60)} min`);
// Least-squares trend over the last 6 values; tolerance is a fraction of the mean.
export function trend(values, tol, lowerIsBetter = false) {
  const v = values.slice(-6);
  if (v.length < 3) return "none";
  const n = v.length, mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  v.forEach((y, x) => { num += (x - mx) * (y - my); den += (x - mx) ** 2; });
  const change = ((num / den) * (n - 1)) / my;
  const up = lowerIsBetter ? -change : change;
  return up > tol ? "up" : up < -tol ? "down" : "flat";
}
// Progress means beating your previous best recently, not a line fit through old lows.
// better(a, b): b beats a meaningfully. below(best, x): x is clearly under the best.
// Progressing: one of the last 2 points beats every point before it. Declining: the last 2 are both clearly
// below the best so far and the slope is down. Otherwise maintaining. Fewer than 3 points: none.
export function judge(points, better, below, slope) {
  if (points.length < 3) return "none";
  for (let i = Math.max(1, points.length - 2); i < points.length; i++) if (points.slice(0, i).every((p) => better(p, points[i]))) return "up";
  const last2 = points.slice(-2), best = points.reduce((a, b) => (better(a, b) ? b : a));
  if (last2.every((p) => p !== best && below(best, p)) && slope === "down") return "down";
  return "flat";
}
const byValue = (tolUp, tolDown, lowerIsBetter = false) => [
  (a, b) => (lowerIsBetter ? b < a * (1 - tolUp) : b > a * (1 + tolUp)),
  (best, x) => (lowerIsBetter ? x > best * (1 + tolDown) : x < best * (1 - tolDown)),
];
const weightReps = [
  (a, b) => b.w > a.w || (b.w === a.w && (b.r ?? 0) > (a.r ?? 0)),
  (best, x) => x.w < best.w * 0.97 || (x.w === best.w && (x.r ?? 0) <= (best.r ?? 0) - 2),
];
// Top of the prescribed reps for this session: "8-10 reps" -> 10 (range), "8 reps" / "10 / side" -> 8 / 10 (fixed).
export function repTarget(prescription = "") {
  const m = /^(\d+)\s*-\s*(\d+)\s*(?:reps|\/)/.exec(prescription) || /^(\d+)\s*(?:reps\b|\/\s*(?:side|leg)|\/leg)/.exec(prescription);
  if (!m) return null;
  return m[2] ? { top: Number(m[2]), range: true } : { top: Number(m[1]), range: false };
}
const TREND = { up: ["Progressing", "var(--gold)"], flat: ["Maintaining", "var(--muted)"], down: ["Declining", DECLINE], none: ["–", "var(--muted)"] };

function setText(r) {
  const parts = [r.load != null ? `${r.load}${r.reps == null ? " lb" : ""}` : "", r.reps != null ? ` × ${r.reps}` : "", r.distance ? ` · ${r.distance} yd` : "", r.rpe != null ? ` @ RPE ${r.rpe}` : ""];
  return parts.join("").trim();
}
function collapse(lines) {
  const out = [];
  for (const l of lines) {
    const last = out[out.length - 1];
    if (last && last.t === l) last.n++;
    else out.push({ t: l, n: 1 });
  }
  return out.map((x) => (x.n > 1 ? `${x.t} (×${x.n})` : x.t));
}
const inRange = (range, blockId, today) => (r) =>
  range === "all" ? true : range === "block" ? String(r.sessionId).startsWith(`${blockId}:`) : (r.date || "") >= addDays(today, -56);
function addDays(d, n) {
  const x = new Date(`${d}T12:00:00`);
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
}
const blockOf = (sid) => String(sid).split(":")[0];

// Double-progression cue: at the current weight, every set hit the top of the rep range (or beat a fixed
// target) in 2 of the last 3 sessions. pts: [{sid, w}] in date order; bySession: sid -> set records.
function readyFromPoints(pts, bySession, sessions, e) {
  if (["powerlift", "power"].includes(L.groupOf(e)) || L.e1rmIds.has(e.exerciseId) || !pts.length) return false;
  const cur = pts[pts.length - 1].w, recent = pts.slice(-3);
  const tops = recent.filter((p) => {
    if (p.w !== cur) return false;
    const ex = sessions.get(p.sid)?.exercises.find((x) => x.exerciseId === e.exerciseId), tg = repTarget(ex?.prescription);
    const rs = bySession.get(p.sid).filter((r) => r.load === cur);
    return tg && rs.length && rs.every((r) => r.reps != null && (tg.range ? r.reps >= tg.top : r.reps > tg.top));
  });
  return recent.length >= 2 && tops.length >= 2;
}
// For the workout card: the last set logged in the most recent earlier session, and whether the lift is ready to add weight.
// Uses program days (not entry dates) and ignores the session being viewed.
export function liftCue(store, blocks, athlete, e, currentSid) {
  const planned = L.plannedDates(store, blocks), sessions = new Map(), here = planned(currentSid, "");
  for (const b of blocks) for (const s of b.program?.sessions || []) if (s.athlete === athlete) sessions.set(s.id, s);
  const bySession = new Map();
  for (const r of store.records) {
    // swapped/added lifts may be tracked without weight (reps, distance or time only)
    const counts = r.load > 0 || (e.custom && (r.reps > 0 || r.distance > 0 || r.seconds > 0));
    if (r.type !== "set" || r.athlete !== athlete || r.status !== "done" || r.exerciseId !== e.exerciseId || !counts || r.sessionId === currentSid) continue;
    if (here && planned(r.sessionId, r.date || "") > here) continue;
    if (!bySession.has(r.sessionId)) bySession.set(r.sessionId, []);
    bySession.get(r.sessionId).push(r);
  }
  const pts = [...bySession.entries()].map(([sid, rs]) => {
    const h = [...rs].sort((a, b) => (b.load ?? 0) - (a.load ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0];
    return { sid, date: planned(sid, h.date || ""), w: h.load, h };
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (!pts.length) return null;
  // "Last" is the final set you logged in that session (by set order), not the heaviest.
  const lastSet = [...bySession.get(pts[pts.length - 1].sid)].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0) || (a.updatedAt || "").localeCompare(b.updatedAt || "")).at(-1);
  return { last: lastSet, ready: readyFromPoints(pts, bySession, sessions, e) };
}
// Builds card data. blocks: [{id,title,program}], range: "block" | "8w" | "all".
export function buildCards(store, blocks, athlete, range, blockId, today = L.today(), opts = {}) {
  const sessions = new Map(), order = [], seenEx = new Set();
  for (const b of blocks)
    for (const s of b.program.sessions) {
      if (s.athlete !== athlete) continue;
      sessions.set(s.id, s);
      for (const e of s.exercises) if (!seenEx.has(e.exerciseId) && L.groupOf(e)) { seenEx.add(e.exerciseId); order.push(e); }
    }
  const planned = L.plannedDates(store, blocks);
  const keep = inRange(range, blockId, today);
  const mine = store.records.filter((r) => r.type === "set" && r.athlete === athlete && r.status === "done").map((r) => ({ ...r, date: planned(r.sessionId, r.date) })).filter(keep);
  const cards = [];
  // Swapped-in and added lifts have no program entry: build them from their own records.
  const progIds = new Set(order.map((e) => e.exerciseId)), customs = new Map();
  for (const r of mine) if (r.custom && !progIds.has(r.exerciseId) && !customs.has(r.exerciseId)) customs.set(r.exerciseId, { exerciseId: r.exerciseId, name: r.prescriptionSnapshot?.name || r.exerciseId, kind: "strength", custom: true });
  // Sessions where a program lift was swapped out, so its gaps are explained.
  const swappedOut = new Map();
  for (const [k, m] of Object.entries(store.settings || {})) {
    if (!k.startsWith("mods:")) continue;
    const sid = k.slice(5), s = sessions.get(sid);
    if (!s) continue;
    for (const exId of Object.keys(m.swaps || {})) {
      const e = s.exercises.find((x) => x.id === exId), d = planned(sid, "");
      if (e && keep({ sessionId: sid, date: d })) { if (!swappedOut.has(e.exerciseId)) swappedOut.set(e.exerciseId, []); swappedOut.get(e.exerciseId).push(d); }
    }
  }
  // Lifts
  const lifts = [...order.filter((x) => x.kind !== "run" && L.isTracked(store, athlete, x)), ...[...customs.values()].filter((x) => L.isTracked(store, athlete, x))];
  for (const e of lifts) {
    const bySession = new Map();
    for (const r of mine.filter((x) => x.exerciseId === e.exerciseId && x.load > 0)) {
      if (!bySession.has(r.sessionId)) bySession.set(r.sessionId, []);
      bySession.get(r.sessionId).push(r);
    }
    if (!bySession.size) {
      // Unweighted swapped/added work (leg raises, holds, carries by distance): chart the best reps, distance or time.
      if (!e.custom) continue;
      const rs = mine.filter((x) => x.exerciseId === e.exerciseId);
      const metric = ["reps", "distance", "seconds"].find((k) => rs.some((r) => r[k] > 0));
      if (!metric) continue;
      const unit = { reps: "reps", distance: "yd", seconds: "time" }[metric], show = (v) => (unit === "time" ? clock(v) : `${v} ${unit}`);
      const by = new Map();
      for (const r of rs.filter((x) => x[metric] > 0)) { if (!by.has(r.sessionId)) by.set(r.sessionId, []); by.get(r.sessionId).push(r); }
      const pts = [...by.entries()].map(([sid, xs]) => ({ sid, date: xs.map((r) => r.date).filter(Boolean).sort()[0] || "", w: Math.max(...xs.map((r) => r[metric])), sets: collapse([...xs].sort((a, b) => b[metric] - a[metric]).map((r) => [r.reps ? `${r.reps} reps` : "", r.distance ? `${r.distance} yd` : "", r.seconds ? clock(r.seconds) : "", r.rpe != null ? `@ RPE ${r.rpe}` : "", r.rir != null ? `${r.rir} RIR` : ""].filter(Boolean).join(" · "))) })).sort((a, b) => a.date.localeCompare(b.date));
      const d = pts.length > 1 ? pts[pts.length - 1].w - pts[0].w : null;
      cards.push({ key: e.exerciseId, title: e.name, unit, pts, added: true, swapped: [],
        stats: [["Best", show(Math.max(...pts.map((p) => p.w))), true], ["Change", d == null ? "–" : `${d >= 0 ? "+" : "-"}${unit === "time" ? clock(Math.abs(d)) : `${Math.abs(d)} ${unit}`}`]],
        trend: unit === "time" ? "none" : judge(pts.map((p) => p.w), ...byValue(0.0001, 0.1), trend(pts.map((p) => p.w), 0.02)) });
      continue;
    }
    const useE = L.e1rmIds.has(e.exerciseId);
    const pts = [...bySession.entries()].map(([sid, rs]) => {
      const sorted = [...rs].sort((a, b) => b.load - a.load || (b.reps ?? 0) - (a.reps ?? 0));
      const top = rs.find((r) => r.slot === 0);
      const est = useE && top ? e1rmOf(top) : null;
      const date = rs.map((r) => r.date).filter(Boolean).sort()[0] || "";
      return { sid, date, w: sorted[0].load, h: sorted[0], e: est != null ? Math.round(est) : null, sets: collapse(sorted.map(setText)) };
    }).sort((a, b) => a.date.localeCompare(b.date));
    const es = pts.filter((p) => p.e != null);
    if (es.length) { const best = Math.max(...es.map((p) => p.e)); es.filter((p) => p.e === best).slice(-1)[0].pr = true; }
    const better = (a, b) => b.w > a.w || (b.w === a.w && (b.h.reps ?? 0) >= (a.h.reps ?? 0));
    const heavy = pts.reduce((a, b) => (better(a, b) ? b : a));
    const first = useE ? es[0]?.e : pts[0].w, last = useE ? es[es.length - 1]?.e : pts[pts.length - 1].w;
    const delta = (useE ? es.length : pts.length) > 1 ? last - first : null;
    let change = delta == null ? "–" : `${delta >= 0 ? "+" : ""}${delta} lb`;
    let tr;
    if (useE && es.length >= 3) tr = judge(es.map((p) => p.e), ...byValue(0.01, 0.03), trend(es.map((p) => p.e), 0.02));
    else {
      const wr = pts.map((p) => ({ w: p.w, r: p.h.reps }));
      const win = pts.slice(-6), flatW = win.every((p) => p.w === win[0].w);
      tr = judge(wr, ...weightReps, flatW ? trend(win.map((p) => p.h.reps ?? 0), 0.02) : trend(pts.map((p) => p.w), 0.02));
      const a = pts[0], b = pts[pts.length - 1];
      if (!useE && pts.length > 1 && a.w === b.w && a.h.reps != null && b.h.reps != null) { const d = b.h.reps - a.h.reps; change = `${d >= 0 ? "+" : ""}${d} reps`; }
    }
    // Double-progression cue: at the current weight, all sets hit the top of the rep range (or beat a fixed target)
    // in 2 of the last 3 sessions.
    const ready = !useE && readyFromPoints(pts, bySession, sessions, e);
    const hx = heavy.h, sub = [hx.reps != null ? `× ${hx.reps}` : "", hx.distance ? `${hx.distance} yd` : "", hx.rpe != null ? `@ ${hx.rpe}` : ""].filter(Boolean).join(" ");
    const stats = useE
      ? [["e1RM now", last != null ? `${last} lb` : "–", true], ["Change", change], ["Heaviest", `${heavy.w} lb`, false, sub]]
      : [["Heaviest", `${heavy.w} lb`, true, sub], ["Change", change]];
    cards.push({ key: e.exerciseId, title: e.name, useE, pts, stats, trend: tr, ready, added: Boolean(e.custom), swapped: (swappedOut.get(e.exerciseId) || []).sort() });
  }
  // Runs: one "Running fitness" card (VDOT equivalent of each quality session) and one "Easy runs" pace card.
  const fit = new Map(), easy = new Map(), withMods = new Map();
  const modded = (s) => { if (!withMods.has(s.id)) withMods.set(s.id, L.applyMods(store, s)); return withMods.get(s.id); };
  for (const r of mine.filter((x) => x.distance > 0)) {
    const s = sessions.get(r.sessionId);
    const e = (s && modded(s).exercises.find((x) => x.added && x.kind === "run" && r.id.startsWith(`set:${s.id}:${x.id}:`))) || s?.exercises.find((x) => x.exerciseId === r.exerciseId && x.kind === "run");
    if (!e || !L.isTracked(store, athlete, e)) continue;
    const idx = Number.isInteger(r.slot) ? r.slot : 0, plan = L.runPlan(e, idx);
    const sec = r.seconds > 0 ? r.seconds : plan.timed; // time-based reps: the prescribed duration is the time
    if (!(sec > 0)) continue;
    const mi = r.distance * (MI[r.distanceUnit] ?? 1), type = plan.trial ? "trial" : L.paceType(e, idx);
    const rep = { r, sec, mi, type, pace: sec / mi, name: e.name };
    // R reps (short, full recovery) run well faster than their mile-race basis and would overstate VDOT.
    if (!type || type === "R") continue;
    const target = type === "E" ? easy : fit;
    if (!target.has(r.sessionId)) target.set(r.sessionId, []);
    target.get(r.sessionId).push(rep);
  }
  const dateOf = (reps) => reps.map((x) => x.r.date).filter(Boolean).sort()[0] || "";
  const hrOf = (reps) => { const h = reps.filter((x) => x.r.averageHr > 0); return h.length ? Math.round(h.reduce((a, x) => a + x.r.averageHr, 0) / h.length) : null; };
  if (fit.size) {
    const pts = [...fit.entries()].map(([sid, reps]) => {
      const byType = new Map();
      for (const x of reps) { if (!byType.has(x.type)) byType.set(x.type, []); byType.get(x.type).push(x); }
      let wsum = 0, msum = 0, trial = false;
      const lines = [];
      for (const [type, xs] of byType) {
        const sec = xs.reduce((a, x) => a + x.sec, 0), mi = xs.reduce((a, x) => a + x.mi, 0), pace = sec / mi;
        const v = type === "trial" ? C.vdot(mi * 1609.34, sec) : vdotFromPace(pace, type);
        if (!(v > 0)) continue;
        trial ||= type === "trial";
        wsum += v * mi; msum += mi;
        const hr = hrOf(xs);
        lines.push(`${type === "trial" ? "Time trial" : `${type} pace`} · ${xs.length} × ${repDesc(xs[0])} · avg ${clock(pace)} /mi · VDOT ${v.toFixed(1)}${hr ? ` · HR ${hr}` : ""}`);
      }
      return msum ? { sid, date: dateOf(reps), w: Math.round((wsum / msum) * 10) / 10, pr: trial, sets: lines } : null;
    }).filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
    if (pts.length) {
      const first = pts[0].w, last = pts[pts.length - 1].w, d = Math.round((last - first) * 10) / 10;
      cards.push({ key: "run:fitness", title: "Running fitness", vdot: true, ref: opts.vdotRef || null, pts,
        stats: [["VDOT now", last.toFixed(1), true], ["Change", pts.length > 1 ? `${d >= 0 ? "+" : ""}${d.toFixed(1)}` : "–"]],
        trend: judge(pts.map((p) => p.w), ...byValue(0.01, 0.03), trend(pts.map((p) => p.w), 0.01)) });
    }
  }
  if (easy.size) {
    const pts = [...easy.entries()].map(([sid, reps]) => {
      const sec = reps.reduce((a, x) => a + x.sec, 0), mi = reps.reduce((a, x) => a + x.mi, 0), hr = hrOf(reps);
      return { sid, date: dateOf(reps), w: Math.round(sec / mi), hr, sets: [`${reps[0].name} · ${Math.round(mi * 100) / 100} mi · ${clock(sec)}${hr ? ` · HR ${hr}` : ""}`] };
    }).sort((a, b) => a.date.localeCompare(b.date));
    const first = pts[0].w, last = pts[pts.length - 1].w, d = last - first;
    cards.push({ key: "run:easy", title: "Easy runs", run: true, pts,
      stats: [["Latest", `${clock(last)} /mi`, true], ["Change", pts.length > 1 ? `${d <= 0 ? "-" : "+"}${clock(Math.abs(d))} /mi` : "–"]],
      trend: judge(pts.map((p) => p.w), ...byValue(0.01, 0.03, true), trend(pts.map((p) => p.w), 0.01, true) === "up" ? "up" : trend(pts.map((p) => p.w), 0.01, true) === "down" ? "down" : "flat") });
  }
  return [...cards.filter((c) => !c.added), ...cards.filter((c) => c.added)];
}

function niceStep(span, run) {
  const steps = run === "vdot" ? [0.5, 1, 2, 5] : run ? [5, 10, 15, 30, 60, 120] : [5, 10, 20, 25, 50, 100];
  return steps.find((s) => span / s <= 4) || steps[steps.length - 1];
}
export function chartSvg(c, blocks) {
  const W = 340, H = 180, ml = 40, mr = 16, mt = 28, mb = 26, pw = W - ml - mr, ph = H - mt - mb, n = c.pts.length;
  const vals = c.pts.flatMap((p) => [p.w, p.e]).filter((v) => v != null).concat(c.ref ? [c.ref] : []);
  const span = Math.max(...vals) - Math.min(...vals);
  const step = niceStep(Math.max(span, c.vdot ? 0.5 : 1), c.vdot ? "vdot" : c.run || c.unit === "time");
  const lo = Math.floor((Math.min(...vals) - step * 0.6) / step) * step, hi = Math.ceil((Math.max(...vals) + step * 0.6) / step) * step;
  const X = (i) => ml + (n === 1 ? pw / 2 : pw * (0.08 + (0.84 * i) / (n - 1)));
  const Y = (v) => mt + ph * (1 - (v - lo) / (hi - lo));
  const fmt = (v) => (c.unit === "time" ? clock(v) : c.run ? clock(v) : c.vdot ? (step < 1 ? v.toFixed(1) : String(Math.round(v))) : String(v));
  const lab = (p) => (c.unit ? (c.unit === "time" ? clock(p.w) : String(p.w)) : c.run ? clock(p.w) : c.vdot ? p.w.toFixed(1) : p.h?.reps != null ? `${p.w}×${p.h.reps}` : String(p.w));
  let s = `<svg class="pc" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(c.title)} progress chart">`;
  for (let v = lo; v <= hi; v += step) s += `<line x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-opacity=".5"/><text x="${ml - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${fmt(v)}</text>`;
  if (c.run) s += `<text x="${W - mr}" y="${mt - 14}" text-anchor="end" class="ax">Faster ↓</text>`;
  if (c.ref) s += `<line x1="${ml}" x2="${W - mr}" y1="${Y(c.ref)}" y2="${Y(c.ref)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W - mr}" y="${Y(c.ref) - 5}" text-anchor="end" class="ax">Pace VDOT ${c.ref.toFixed(1)}</text>`;
  for (let i = 1; i < n; i++)
    if (blockOf(c.pts[i].sid) !== blockOf(c.pts[i - 1].sid)) {
      const x = (X(i - 1) + X(i)) / 2, t = blocks.find((b) => b.id === blockOf(c.pts[i].sid))?.title || "";
      s += `<line x1="${x}" x2="${x}" y1="${mt - 10}" y2="${mt + ph}" stroke="var(--muted)" stroke-opacity=".5" stroke-dasharray="2 3"/><text x="${x + 4}" y="${mt - 14}" class="ax">${esc(t)}</text>`;
    }
  if (n > 1) s += `<path d="${c.pts.map((p, i) => `${i ? "L" : "M"}${X(i)} ${Y(p.w)}`).join(" ")}" fill="none" stroke="${CRIMSON}" stroke-width="2" stroke-dasharray="1.5 4" stroke-linecap="round"/>`;
  if (c.useE) {
    let d = "", pen = false, cnt = 0;
    c.pts.forEach((p, i) => { if (p.e == null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i)} ${Y(p.e)} `; pen = true; cnt++; });
    if (cnt > 1) s += `<path d="${d}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    c.pts.forEach((p, i) => {
      if (p.e != null) s += `<circle cx="${X(i)}" cy="${Y(p.e)}" r="3" fill="var(--slate)" stroke="var(--muted)" stroke-width="1.5"/>`;
      if (p.pr) s += `<circle cx="${X(i)}" cy="${Y(p.e)}" r="8" fill="none" stroke="var(--gold)" stroke-width="1.5"/>`;
    });
  }
  const label = (i) => n <= 6 || i === 0 || i === n - 1 || c.pts[i].pr;
  if (c.vdot) c.pts.forEach((p, i) => { if (p.pr) s += `<circle cx="${X(i)}" cy="${Y(p.w)}" r="9" fill="none" stroke="var(--gold)" stroke-width="1.5"/>`; });
  const every = Math.ceil(n / 6);
  c.pts.forEach((p, i) => {
    const x = X(i), y = Y(p.w), hollow = c.useE && p.e == null;
    s += `<g class="pt" data-card="${esc(c.key)}" data-i="${i}"><circle cx="${x}" cy="${y}" r="16" fill="transparent"/><circle cx="${x}" cy="${y}" r="5.5" fill="${hollow ? "var(--slate)" : "var(--gold)"}" stroke="var(--gold)" stroke-width="2"/></g>`;
    if (label(i)) s += `<text x="${x}" y="${y - 10}" text-anchor="middle" class="vl">${lab(p)}</text>`;
    if (i % every === 0 || i === n - 1) s += `<text x="${x}" y="${H - 9}" text-anchor="middle" class="ax">${esc(shortDate(p.date))}</text>`;
  });
  return `${s}</svg>`;
}
export function readout(c, i) {
  const p = c.pts[i];
  const head = `<p><b>${esc(shortDate(p.date))}</b>${p.e != null ? ` <span>· e1RM</span> ${p.e} lb` : ""}${c.run ? ` <span>· avg</span> ${clock(p.w)} /mi${p.hr ? ` <span>· HR</span> ${p.hr}` : ""}` : ""}${c.vdot ? ` <span>· VDOT</span> ${p.w.toFixed(1)}` : ""}</p>`;
  return head + p.sets.map((x) => `<p><span>${esc(x)}</span></p>`).join("");
}
const dot = `<svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="var(--gold)"/></svg>`;
const dash = `<svg width="18" height="12" aria-hidden="true"><line x1="1" x2="17" y1="6" y2="6" stroke="${CRIMSON}" stroke-width="2" stroke-dasharray="1.5 4" stroke-linecap="round"/></svg>`;
const solid = `<svg width="18" height="12" aria-hidden="true"><line x1="0" x2="18" y1="6" y2="6" stroke="var(--muted)" stroke-width="2"/></svg>`;
const ring = `<svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" stroke="var(--gold)" stroke-width="1.5"/></svg>`;
export function cardHtml(c, blocks) {
  const [tl, tc] = TREND[c.trend];
  const stats = c.stats.map(([k, v, gold, sub]) => `<div>${esc(k)}<b class="${gold ? "g" : ""}">${esc(v)}${sub ? `<small>${esc(sub)}</small>` : ""}</b></div>`).join("");
  const ref = `<svg width="18" height="12" aria-hidden="true"><line x1="0" x2="18" y1="6" y2="6" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="6 4"/></svg>`;
  const legend = `<span>${dot}${c.vdot ? "Session VDOT" : c.run ? "Avg pace" : c.unit ? `Best ${c.unit === "time" ? "time" : c.unit}` : "Heaviest set"}</span>${c.pts.length > 1 ? `<span>${dash}Trend</span>` : ""}${c.useE ? `<span>${solid}Estimated 1RM</span><span>${ring}Best e1RM</span>` : ""}${c.vdot ? `${c.ref ? `<span>${ref}Pace VDOT</span>` : ""}<span>${ring}Time trial</span>` : ""}`;
  return `<div class="pcard" data-key="${esc(c.key)}"><h3>${esc(c.title)}</h3><div class="pst">${stats}<div>Trend<br><span class="ptr" style="color:${tc};border-color:${tc}">${tl}</span></div></div>${c.ready ? `<p class="pready">Ready to add weight</p>` : ""}${chartSvg(c, blocks)}<div class="plg">${legend}</div><div class="pro">${readout(c, c.pts.length - 1)}</div>${c.swapped?.length ? `<p class="hint">Swapped out: ${c.swapped.map((d) => esc(shortDate(d))).join(", ")}</p>` : ""}</div>`;
}

// Optional work done vs. planned so far (sessions whose planned day has passed or that have any log).
export function optionalSummary(store, blocks, athlete, range, blockId, today = L.today()) {
  const planned = L.plannedDates(store, blocks), keep = inRange(range, blockId, today), out = new Map();
  for (const b of blocks) for (const s of b.program?.sessions || []) {
    if (s.athlete !== athlete) continue;
    const d = planned(s.id, "");
    for (const e of s.exercises.filter(L.isOptional)) {
      const done = L.didIt(store, s, e);
      if (!keep({ sessionId: s.id, date: d }) || (d > today && !done) || (L.dayStatus(store, s.id) === "skipped" && !done) || (!done && L.excused(store, blocks, b, d))) continue;
      const o = out.get(e.exerciseId) || { name: e.name.replace(/\s*\(optional\)/i, ""), done: 0, planned: 0 };
      o.planned++; if (done) o.done++;
      out.set(e.exerciseId, o);
    }
  }
  return [...out.values()];
}

// Training days so far in range: programmed means done unless marked otherwise.
export function trainingDays(store, blocks, athlete, range, blockId, today = L.today()) {
  const planned = L.plannedDates(store, blocks), keep = inRange(range, blockId, today);
  const out = { total: 0, done: 0, different: 0, skipped: 0, skippedList: [] };
  for (const b of blocks) for (const s of b.program?.sessions || []) {
    if (s.athlete !== athlete || !L.isWorkDay(s)) continue;
    const d = planned(s.id, ""), m = L.modsOf(store, s.id);
    // future days count only once marked (a skip planned ahead, a different workout already set up)
    if (!d || (d > today && !m.status) || !keep({ sessionId: s.id, date: d })) continue;
    const why = L.excused(store, blocks, b, d);
    if (why && !L.hasLog(store, s.id) && (m.status === "skipped" || !m.different)) continue;
    out.total++;
    const auto = !why && L.missedByLog(store, s, d, today);
    if ((m.status === "skipped" && !why) || auto) { out.skipped++; out.skippedList.push(`${shortDate(d)} (W${s.week} ${s.day.slice(0, 3)}${auto ? ", no log" : ""})`); }
    else if (m.different) out.different++;
    else out.done++;
  }
  return out;
}
