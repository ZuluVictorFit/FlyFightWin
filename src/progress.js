// Progress page: one card per tracked exercise (and per run pace type), drawn as inline SVG.
// Gold dot = heaviest set of the session. Grey line = e1RM from the top-set row (same basis as the target range).
// Crimson dotted line joins the heaviest sets. Nothing is smoothed, projected or invented.
import * as L from "./live.js";
import { e1rmOf } from "./targets.js";

const CRIMSON = "#B5303F", DECLINE = "#D35A69";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const RUN_TITLES = { E: "Easy runs", M: "Marathon pace", T: "Threshold (T) pace", I: "Interval (I) pace", R: "Repetition (R) pace", "2M": "2-mile pace", trial: "2-mile time trial" };
const MI = { mi: 1, m: 1 / 1609.34, km: 1 / 1.60934, yd: 1 / 1760 };
const shortDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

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

// Builds card data. blocks: [{id,title,program}], range: "block" | "8w" | "all".
export function buildCards(store, blocks, athlete, range, blockId, today = L.today()) {
  const sessions = new Map(), order = [], seenEx = new Set();
  for (const b of blocks)
    for (const s of b.program.sessions) {
      if (s.athlete !== athlete) continue;
      sessions.set(s.id, s);
      for (const e of s.exercises) if (!seenEx.has(e.exerciseId) && L.groupOf(e)) { seenEx.add(e.exerciseId); order.push(e); }
    }
  const keep = inRange(range, blockId, today);
  const mine = store.records.filter((r) => r.type === "set" && r.athlete === athlete && r.status === "done" && keep(r));
  const cards = [];
  // Lifts
  for (const e of order.filter((x) => x.kind !== "run" && L.isTracked(store, athlete, x))) {
    const bySession = new Map();
    for (const r of mine.filter((x) => x.exerciseId === e.exerciseId && x.load > 0)) {
      if (!bySession.has(r.sessionId)) bySession.set(r.sessionId, []);
      bySession.get(r.sessionId).push(r);
    }
    if (!bySession.size) continue;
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
    const heavy = pts.reduce((a, b) => (b.w > a.w ? b : a));
    const series = useE && es.length >= 3 ? es.map((p) => p.e) : pts.map((p) => p.w);
    const first = useE ? es[0]?.e : pts[0].w, last = useE ? es[es.length - 1]?.e : pts[pts.length - 1].w;
    const delta = (useE ? es.length : pts.length) > 1 ? last - first : null;
    const hx = heavy.h, sub = [hx.reps != null ? `× ${hx.reps}` : "", hx.distance ? `${hx.distance} yd` : "", hx.rpe != null ? `@ ${hx.rpe}` : ""].filter(Boolean).join(" ");
    const stats = useE
      ? [["e1RM now", last != null ? `${last} lb` : "–", true], ["Change", delta == null ? "–" : `${delta >= 0 ? "+" : ""}${delta} lb`], ["Heaviest", `${heavy.w} lb`, false, sub]]
      : [["Heaviest", `${heavy.w} lb`, true, sub], ["Change", delta == null ? "–" : `${delta >= 0 ? "+" : ""}${delta} lb`]];
    cards.push({ key: e.exerciseId, title: e.name, useE, pts, stats, trend: trend(series, 0.02) });
  }
  // Runs, one card per pace type
  const runEx = new Map();
  for (const r of mine.filter((x) => x.seconds > 0 && x.distance > 0)) {
    const s = sessions.get(r.sessionId), e = s?.exercises.find((x) => x.exerciseId === r.exerciseId && x.kind === "run");
    if (!e || !L.isTracked(store, athlete, e)) continue;
    const idx = Number.isInteger(r.setIndex) ? r.setIndex : Number.isInteger(r.slot) ? r.slot : 0;
    const type = L.runPlan(e, idx).trial ? "trial" : L.paceType(e, idx) || e.exerciseId;
    if (!runEx.has(type)) runEx.set(type, new Map());
    const m = runEx.get(type);
    if (!m.has(r.sessionId)) m.set(r.sessionId, []);
    m.get(r.sessionId).push(r);
  }
  for (const [type, m] of runEx) {
    const pts = [...m.entries()].map(([sid, rs]) => {
      const sec = rs.reduce((a, r) => a + r.seconds, 0), mi = rs.reduce((a, r) => a + r.distance * (MI[r.distanceUnit] ?? 1), 0);
      const hr = rs.filter((r) => r.averageHr > 0);
      const date = rs.map((r) => r.date).filter(Boolean).sort()[0] || "";
      const lines = rs.map((r) => `${r.distance} ${r.distanceUnit} · ${clock(r.seconds)}${r.averagePaceSecondsPerMile ? ` · ${clock(r.averagePaceSecondsPerMile)} /mi` : ""}${r.averageHr ? ` · HR ${r.averageHr}` : ""}`);
      return { sid, date, w: Math.round(sec / mi), hr: hr.length ? Math.round(hr.reduce((a, r) => a + r.averageHr, 0) / hr.length) : null, sets: lines };
    }).sort((a, b) => a.date.localeCompare(b.date));
    const first = pts[0].w, last = pts[pts.length - 1].w, d = last - first;
    const stats = [["Latest", `${clock(last)} /mi`, true], ["Change", pts.length > 1 ? `${d <= 0 ? "-" : "+"}${clock(Math.abs(d))} /mi` : "–"]];
    const title = RUN_TITLES[type] || sessions.get(pts[0].sid)?.exercises.find((x) => x.kind === "run")?.name || "Runs";
    cards.push({ key: `run:${type}`, title, run: true, pts, stats, trend: trend(pts.map((p) => p.w), 0.01, true) });
  }
  return cards;
}

function niceStep(span, run) {
  const steps = run ? [5, 10, 15, 30, 60, 120] : [5, 10, 20, 25, 50, 100];
  return steps.find((s) => span / s <= 4) || steps[steps.length - 1];
}
export function chartSvg(c, blocks) {
  const W = 340, H = 180, ml = 40, mr = 16, mt = 28, mb = 26, pw = W - ml - mr, ph = H - mt - mb, n = c.pts.length;
  const vals = c.pts.flatMap((p) => [p.w, p.e]).filter((v) => v != null);
  const span = Math.max(...vals) - Math.min(...vals);
  const step = niceStep(Math.max(span, 1), c.run);
  const lo = Math.floor((Math.min(...vals) - step * 0.6) / step) * step, hi = Math.ceil((Math.max(...vals) + step * 0.6) / step) * step;
  const X = (i) => ml + (n === 1 ? pw / 2 : pw * (0.08 + (0.84 * i) / (n - 1)));
  const Y = (v) => mt + ph * (1 - (v - lo) / (hi - lo));
  const fmt = (v) => (c.run ? clock(v) : String(v));
  let s = `<svg class="pc" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${esc(c.title)} progress chart">`;
  for (let v = lo; v <= hi; v += step) s += `<line x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" stroke-opacity=".5"/><text x="${ml - 6}" y="${Y(v) + 4}" text-anchor="end" class="ax">${fmt(v)}</text>`;
  if (c.run) s += `<text x="${W - mr}" y="${mt - 14}" text-anchor="end" class="ax">Faster ↓</text>`;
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
  const every = Math.ceil(n / 6);
  c.pts.forEach((p, i) => {
    const x = X(i), y = Y(p.w), hollow = c.useE && p.e == null;
    s += `<g class="pt" data-card="${esc(c.key)}" data-i="${i}"><circle cx="${x}" cy="${y}" r="16" fill="transparent"/><circle cx="${x}" cy="${y}" r="5.5" fill="${hollow ? "var(--slate)" : "var(--gold)"}" stroke="var(--gold)" stroke-width="2"/></g>`;
    if (label(i)) s += `<text x="${x}" y="${y - 10}" text-anchor="middle" class="vl">${fmt(p.w)}</text>`;
    if (i % every === 0 || i === n - 1) s += `<text x="${x}" y="${H - 9}" text-anchor="middle" class="ax">${esc(shortDate(p.date))}</text>`;
  });
  return `${s}</svg>`;
}
export function readout(c, i) {
  const p = c.pts[i];
  const head = `<p><b>${esc(shortDate(p.date))}</b>${p.e != null ? ` <span>· e1RM</span> ${p.e} lb` : ""}${c.run ? ` <span>· avg</span> ${clock(p.w)} /mi${p.hr ? ` <span>· HR</span> ${p.hr}` : ""}` : ""}</p>`;
  return head + p.sets.map((x) => `<p><span>${esc(x)}</span></p>`).join("");
}
const dot = `<svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="var(--gold)"/></svg>`;
const dash = `<svg width="18" height="12" aria-hidden="true"><line x1="1" x2="17" y1="6" y2="6" stroke="${CRIMSON}" stroke-width="2" stroke-dasharray="1.5 4" stroke-linecap="round"/></svg>`;
const solid = `<svg width="18" height="12" aria-hidden="true"><line x1="0" x2="18" y1="6" y2="6" stroke="var(--muted)" stroke-width="2"/></svg>`;
const ring = `<svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" stroke="var(--gold)" stroke-width="1.5"/></svg>`;
export function cardHtml(c, blocks) {
  const [tl, tc] = TREND[c.trend];
  const stats = c.stats.map(([k, v, gold, sub]) => `<div>${esc(k)}<b class="${gold ? "g" : ""}">${esc(v)}${sub ? `<small>${esc(sub)}</small>` : ""}</b></div>`).join("");
  const legend = `<span>${dot}${c.run ? "Avg pace" : "Heaviest set"}</span>${c.pts.length > 1 ? `<span>${dash}Trend</span>` : ""}${c.useE ? `<span>${solid}Estimated 1RM</span><span>${ring}Best e1RM</span>` : ""}`;
  return `<div class="pcard" data-key="${esc(c.key)}"><h3>${esc(c.title)}</h3><div class="pst">${stats}<div>Trend<br><span class="ptr" style="color:${tc};border-color:${tc}">${tl}</span></div></div>${chartSvg(c, blocks)}<div class="plg">${legend}</div><div class="pro">${readout(c, c.pts.length - 1)}</div></div>`;
}
