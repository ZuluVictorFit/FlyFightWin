import * as M from "./model.js";
import * as C from "./calculations.js";
import * as L from "./live.js";
import { effectiveSession } from "./program.js";
import { targetLine } from "./targets.js";
import * as P from "./progress.js";
import { createSync } from "./sync.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const NAMES = { z: "Zack", h: "Hannah" };
const TABS = ["Today", "Progress", "Settings"];
const RESUME = "flyfightwin.resume";
let program, block, blocks = [], store, expected;
let st = { athlete: "z", tab: "Today", week: 1, day: "Monday" };
const timers = new Map();

function notify(text, ms = 4000) {
  const n = $("#notice");
  n.textContent = text;
  n.classList.add("on");
  clearTimeout(notify.t);
  notify.t = setTimeout(() => n.classList.remove("on"), ms);
}
function remember() {
  try { localStorage.setItem(RESUME, JSON.stringify({ ...st, at: L.today() })); } catch {}
}
function setBlock(id) {
  block = blocks.find((b) => b.id === id) || blocks[0];
  program = block.program;
  st.block = block.id;
}
function jumpToToday(b) {
  setBlock(b.id);
  const active = L.activeBlock(store, blocks).id === b.id;
  Object.assign(st, active ? L.todaySlot(store, b, program.weeks) : { week: 1, day: "Monday" });
}
function commit(next, from = "edit") {
  const before = store;
  expected = M.persist(localStorage, next, expected);
  store = next;
  if (from !== "sync") sync.note(before, next, from === "restore");
}
// Someone is mid-entry: a box has focus, a save is due, or the swap/add form is open.
const typing = () => timers.size > 0 || Boolean($("#fname")) || Boolean(document.activeElement?.matches("input:not([type=checkbox]):not([type=file]),select,textarea"));
const sync = createSync({
  storage: localStorage, fetch: (...a) => fetch(...a), locks: navigator.locks,
  store: () => store, current: () => localStorage.getItem(M.KEY) === expected, busy: typing,
  apply: (next) => { commit(next, "sync"); render(); }, changed: showSync, hidden: () => document.visibilityState === "hidden",
});
function syncHtml() {
  const s = sync.view(), who = s?.person || st.athlete;
  return `<h2 style="margin-top:20px">Sync</h2><label class="f">Whose phone is this<select id="syncwho"><option value="z" ${who === "z" ? "selected" : ""}>Zack</option><option value="h" ${who === "h" ? "selected" : ""}>Hannah</option></select></label>
  ${s ? `<p class="muted" id="syncstat"></p>` : ""}${s && s.error !== "code" && !st.newcode ? `<button class="linkbtn" data-act="sync-code">Change code</button>` : `<label class="f" style="margin-top:8px">Pairing code<input id="synccode" type="password" autocomplete="off" autocapitalize="off" spellcheck="false"></label><p class="err" id="syncerr"></p><p><button class="btn" data-act="sync-pair">Turn on sync</button></p>`}`;
}
function showSync() {
  const el = document.getElementById("syncstat"), s = sync.view();
  if (!el || !s) return;
  const t = new Date(s.last), day = t.toDateString() === new Date().toDateString() ? "" : `${t.toLocaleDateString(undefined, { month: "short", day: "numeric" })}, `;
  el.textContent = s.error === "code" ? "This code no longer works. Paste the new one." : s.error || !navigator.onLine ? "Waiting for connection" : s.last ? `Synced ${day}${t.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : "Syncing…";
}
async function pairPhone(b) {
  const input = $("#synccode"), who = $("#syncwho").value;
  b.disabled = true;
  try {
    input.blur();
    await sync.pair(input.value, who);
    st.athlete = who; st.newcode = false;
    render();
  } catch (err) { b.disabled = false; $("#syncerr").textContent = err.message; }
}
function plannedSession() {
  return program.sessions.find((s) => s.week === st.week && s.day === st.day && s.athlete === st.athlete);
}
const baseSession = () => effectiveSession(store, plannedSession());
const session = () => L.applyMods(store, baseSession());
const vdot = () => C.activeReference(store, st.athlete, program.paceDefaults).value;
const step = (e) => (e.loadUnit === "lb per hand" ? 2.5 : 5);

function lastTop(e, s) {
  const c = P.liftCue(store, blocks, st.athlete, e, s.id);
  if (!c) return "";
  const r = c.last;
  if (e.custom) {
    const parts = [r.load > 0 ? `${r.load}${r.reps ? ` × ${r.reps}` : " lb"}` : r.reps ? `${r.reps} reps` : "", r.distance ? `${r.distance} yd` : "", r.seconds ? L.toClock(r.seconds) : "", r.rpe != null ? `@ ${r.rpe}` : "", r.rir != null ? `${r.rir} RIR` : ""].filter(Boolean);
    return `Last: ${parts.join(" ")}`;
  }
  return `Last: ${r.load} × ${r.reps ?? ""}${r.rpe ? ` @ ${r.rpe}` : ""}${c.ready ? ' · <b class="cue">Ready to add weight</b>' : ""}`;
}
function runKind(e, i = 0) {
  const plan = L.runPlan(e, i);
  if (plan.trial) return "trial";
  const multi = Boolean(e.segments) || e.sets > 1;
  if (multi && plan.meters) return "reps-dist"; // mile repeats too; saved in meters
  if (multi && plan.timed) return "reps-time";
  return "run";
}
// Distance entry unit for run cards: the watch may report meters (track mode) or miles. Records keep the
// card's native unit; the box shows and accepts the chosen unit, remembered per athlete and run type.
const nativeUnit = (kk, pl) => (kk === "reps-time" ? (pl.timed <= 120 ? "m" : "mi") : pl.unit);
const switchable = (kk) => kk === "reps-time" || kk === "run";
const entryUnit = (e, kk, pl) => (switchable(kk) ? store.settings[`dunit:${st.athlete}:${e.exerciseId}`] || nativeUnit(kk, pl) : nativeUnit(kk, pl));
function convDist(val, from, to, places = 2) {
  const n = Number(val);
  if (val === "" || val == null || !(n > 0)) return val == null ? "" : String(val);
  if (from === to) return to === "mi" ? String(Number(n.toFixed(2))) : String(val);
  return to === "m" ? String(Math.round(n * 1609.34)) : String(Number((n / 1609.34).toFixed(places)));
}
function rampHtml(e) {
  return `<section class="ex"><h3>${esc(e.name)}</h3><p class="rx">${esc(e.prescription)}${e.intensity ? ` · ${esc(e.intensity)}` : ""}</p></section>`;
}
function exerciseHtml(s, e) {
  const tracked = L.isTracked(store, st.athlete, e);
  const paces = e.kind === "run" ? L.paceLines(vdot(), e) : [];
  let body = "";
  if (tracked && e.kind === "run") {
    const k = runKind(e), plan = L.runPlan(e);
    const fld = (f, label, val, ph, mode = "decimal", conv = false) => `<label class="f">${label}<input inputmode="${mode}" data-f="${f}" value="${esc(val ?? "")}" placeholder="${esc(ph)}">${conv ? '<small class="conv" data-conv></small>' : ""}</label>`;
    const po = `<div><span class="f">Pace /mi</span><output class="po" data-pace>–</output></div>`;
    const pin = (v, kk, pl) => {
      const sec = kk === "reps-dist" ? L.parseClock(v.time || "") : pl.timed, d = kk === "reps-dist" ? pl.meters : Number(v.distance);
      const pc = sec && d > 0 ? L.pacePerMile(sec, d, kk === "reps-dist" ? "m" : v.unit || nativeUnit(kk, pl)) : null;
      return `<label class="f">Pace /mi<input inputmode="numeric" data-f="pace" value="${pc ? C.clock(pc) : ""}" placeholder="m:ss"></label>`;
    };
    const rows = [];
    if (e.segments || k === "reps-dist" || k === "reps-time") {
      for (let i = 0; i < e.sets; i++) {
        const kk = runKind(e, i), pl = L.runPlan(e, i), small = kk === "reps-time" && pl.timed <= 120;
        const v = L.valuesOf(store, s, e, i);
        const eu = entryUnit(e, kk, pl);
        const first = kk === "reps-dist" ? fld("time", "Time", v.time, "m:ss", "numeric") : fld("distance", `Distance (${eu})`, convDist(v.distance, v.unit || nativeUnit(kk, pl), eu), "", "decimal", true);
        rows.push(`<div class="sets rep" data-ex="${esc(e.id)}" data-set="${i}" data-kind="${kk}"><span class="n">${i + 1}</span>${first}${pin(v, kk, pl)}${fld("hr", "HR", v.hr, "", "numeric")}</div>`);
      }
    } else {
      const v = L.valuesOf(store, s, e, 0);
      const cells = k === "trial"
        ? [fld("time", "2-mile time", v.time, "m:ss", "numeric"), po, fld("hr", "HR", v.hr, "", "numeric")]
        : [fld("distance", `Distance (${entryUnit(e, k, plan)})`, convDist(v.distance, v.unit || plan.unit, entryUnit(e, k, plan)), plan.meters && plan.unit === "mi" && entryUnit(e, k, plan) === "mi" ? (plan.meters / 1609.34).toFixed(1) : "", "decimal", true), fld("time", "Time", v.time, "m:ss", "numeric"), po, fld("hr", "HR", v.hr, "", "numeric")];
      rows.push(`<div class="sets ${k === "trial" ? "" : "run4"}" style="${k === "trial" ? "grid-template-columns:1fr 1fr 1fr" : ""}" data-ex="${esc(e.id)}" data-set="0" data-kind="${k}">${cells.join("")}</div>`);
    }
    const kinds = Array.from({ length: e.segments ? e.sets : 1 }, (_, i) => runKind(e, i));
    const sk = kinds.find(switchable);
    const unitSw = sk ? (() => { const u = entryUnit(e, sk, L.runPlan(e, kinds.indexOf(sk))); return `<div class="dunit"><span>Distance in</span>${["mi", "m"].map((x) => `<button data-dunit="${x}" data-exid="${esc(e.exerciseId)}" aria-pressed="${u === x}">${x}</button>`).join("")}</div>`; })() : "";
    body = unitSw + rows.join("") + (e.added && e.reps ? `<button class="linkbtn" data-act="add-set" data-id="${esc(e.id)}">+ Add rep</button>` : "");
  } else if (tracked && e.custom) {
    const rows = [];
    const F = { load: ["lb", "decimal"], reps: ["Reps", "numeric"], rpe: ["RPE", "decimal"], rir: ["RIR", "numeric"], distance: ["yd", "decimal"], time: ["Time", "numeric"] };
    const cols = Math.min(e.fields.length, 3);
    for (let i = 0; i < e.sets; i++) {
      const v = L.valuesOf(store, s, e, i);
      const cells = e.fields.map((f) => `<label class="f">${F[f][0]}<input inputmode="${F[f][1]}" data-f="${f}" value="${esc(v[f] ?? "")}"${f === "time" ? ' placeholder="m:ss"' : ""}></label>`).join("");
      rows.push(`<div class="sets" style="grid-template-columns:2.2em repeat(${cols},1fr)" data-ex="${esc(e.id)}" data-set="${i}"><span class="n">${i + 1}</span>${cells}</div>`);
    }
    const last = lastTop(e, s);
    body = `${rows.join("")}<button class="linkbtn" data-act="add-set" data-id="${esc(e.id)}">+ Add set</button>${last ? `<p class="last">${last}</p>` : ""}`;
  } else if (tracked) {
    const unit = e.loadUnit === "lb per hand" ? "lb/hand" : e.loadUnit === "lb added / assistance" ? "lb +/−" : "lb";
    const rows = [];
    for (let i = 0; i < e.sets; i++) {
      const v = L.valuesOf(store, s, e, i);
      const reps = L.prescribedReps(e, i);
      const rpe = e.rpeCap && (i === 0 || e.rpePerSet) ? `<label class="f">RPE<input inputmode="decimal" data-f="rpe" value="${esc(v.rpe ?? "")}" placeholder="${e.rpePerSet ? "" : e.rpeCap}"></label>` : "<span></span>";
      rows.push(`<div class="sets" style="grid-template-columns:2.2em 1fr 1fr 1fr" data-ex="${esc(e.id)}" data-set="${i}"><span class="n">${e.unilateral ? "" : ""}${i + 1}</span><label class="f">${unit}<input inputmode="decimal" data-f="load" value="${esc(v.load ?? "")}"></label><label class="f">Reps<input inputmode="numeric" data-f="reps" value="${esc(v.reps ?? "")}" placeholder="${reps}"></label>${rpe}</div>`);
    }
    const back = e.top?.backPercent ? `<p class="derived" data-back="${esc(e.id)}"></p>` : "";
    body = `${back}${rows.join("")}<p class="last">${lastTop(e, s)}</p>`;
  }
  if (L.isOptional(e)) {
    if (!tracked) {
      const rows = [];
      for (let i = 0; i < e.sets; i++) {
        const v = L.valuesOf(store, s, e, i);
        rows.push(`<div class="sets" style="grid-template-columns:2.2em 1fr 1fr 1fr" data-ex="${esc(e.id)}" data-set="${i}"><span class="n">${i + 1}</span><label class="f">Reps<input inputmode="numeric" data-f="reps" value="${esc(v.reps ?? "")}" placeholder="optional"></label><span></span><span></span></div>`);
      }
      body = rows.join("");
    }
    const nums = L.hasNumbers(store, s, e);
    body = `<label class="did"><input type="checkbox" data-did="${esc(e.id)}" ${L.didIt(store, s, e) ? "checked" : ""} ${nums ? "disabled" : ""}> Did it${nums ? "" : ""}</label>${body}`;
  }
  const label = e.group && !/^(A|B|C|D|E|F|RUN|WORK)$/.test(e.group) ? `<span class="tag">${esc(e.group)}</span>` : e.group ? `<span class="tag">${esc(e.group)}</span>` : "";
  if (e.custom) {
    const head = e.swappedFor
      ? `<h3>${esc(e.name)}<button class="linkbtn r" data-act="swap-undo" data-id="${esc(e.id.slice(3))}">Undo</button></h3><p class="hint">Swapped for ${esc(e.swappedFor)}${e.swapRx ? ` · ${esc(e.swapRx)}` : ""}</p>`
      : `<h3>${esc(e.name)}<span class="tag">Added</span><button class="linkbtn r" data-act="add-remove" data-id="${esc(e.id)}">Remove</button></h3>`;
    const rx = [e.prescription === e.name ? "" : e.prescription, e.intensity].filter(Boolean).join(" · ");
    const runInfo = e.kind === "run" ? `${rx ? `<p class="rx">${esc(rx)}</p>` : ""}${paces.map((x) => `<p class="pace">${esc(x)}</p>`).join("")}${e.rest ? `<p class="hint">Rest ${esc(e.rest)}</p>` : ""}` : "";
    return `<section class="ex" data-section="${esc(e.id)}">${head}${runInfo}${body}</section>`;
  }
  const swapLink = `<button class="linkbtn r" data-act="swap-open" data-id="${esc(e.id)}">Swap</button>`;
  const form = st.form?.type === "swap" && st.form.id === e.id ? formHtml("swap", e) : "";
  return `<section class="ex" data-section="${esc(e.id)}"><h3>${esc(e.name)}${label}${swapLink}</h3>${form}<p class="rx">${esc(e.prescription)}${e.intensity ? ` · ${esc(e.intensity)}` : ""}</p>${paces.map((x) => `<p class="pace">${esc(x)}</p>`).join("")}${(() => { const tl = targetLine(store, blocks, { ...block, weeks: program.weeks }, s, e); return tl ? `<p class="derived">${esc(tl)}</p>` : ""; })()}${e.rest && e.rest !== "-" ? `<p class="hint">Rest ${esc(e.rest)}</p>` : ""}${body}</section>`;
}
function formHtml(type, e) {
  const names = L.exerciseNames(store, blocks).map((n) => `<option value="${esc(n)}">`).join("");
  const sets = type === "add" ? `<label class="f">Sets<input id="fsets" inputmode="numeric" value="3"></label>` : "";
  return `<div class="sheet"><h4>${type === "swap" ? `Swap ${esc(e.name.toLowerCase())} for` : "Add to today"}</h4>${type === "add" ? addSwitch("Exercise") : ""}
  <label class="f">Exercise<input id="fname" list="exnames" autocomplete="off" placeholder="Exercise name"></label><datalist id="exnames">${names}</datalist>
  ${sets ? `<div class="frow">${sets}</div>` : ""}<span class="f" style="margin-top:8px">Track</span><div class="fchk">${L.FIELDS.map(([k, l]) => `<label><input type="checkbox" name="ffield" value="${k}" ${["load", "reps", "rpe"].includes(k) ? "checked" : ""}> ${l}</label>`).join("")}</div>
  <p class="err" id="ferr"></p>
  <div class="frow"><button class="btn" data-act="form-cancel">Cancel</button><button class="btn solid" data-act="${type}-save" data-id="${esc(e?.id || "")}">${type === "swap" ? "Swap for today" : "Add to today"}</button></div>
  ${type === "swap" ? `<p class="hint">Only this session changes. The program stays the same.</p>` : ""}</div>`;
}
const addSwitch = (on) => `<div class="pseg">${[["add-open", "Exercise"], ["run-open", "Run"]].map(([a, l]) => `<button data-act="${a}" aria-pressed="${l === on}">${l}</button>`).join("")}</div>`;
function runFormHtml() {
  const type = st.form.run, d = L.runDose(program, st.athlete, st.week, type);
  return `<div class="sheet"><h4>Add to today</h4>${addSwitch("Run")}
  <label class="f">Type of run<select id="rtype">${Object.entries(L.RUN_TYPES).map(([k, t]) => `<option value="${k}"${k === type ? " selected" : ""}>${esc(t.label)}</option>`).join("")}</select></label>
  ${d ? `<div class="frow"><label class="f">Reps<input id="rsets" inputmode="numeric" value="${d[0]}"></label><label class="f">Each<input id="reach" inputmode="decimal" value="${d[1]}"></label><label class="f">Unit<select id="runit">${[["min", "min"], ["sec", "sec"], ["m", "meters"], ["mi", "miles"]].map(([k, l]) => `<option value="${k}"${k === d[2] ? " selected" : ""}>${l}</option>`).join("")}</select></label></div><label class="f" style="margin-top:8px">Recovery<input id="rrest" autocomplete="off" value="${esc(d[3])}"></label>` : `<p class="hint">Logs ${type === "trial" ? "your 2-mile time" : "distance, time"} and HR.</p>`}
  <p class="err" id="ferr"></p>
  <div class="frow"><button class="btn" data-act="form-cancel">Cancel</button><button class="btn solid" data-act="run-save">Add to today</button></div></div>`;
}
// Different workout: pick planned items to keep (they become normal cards), the rest stay folded away.
// Anything already logged counts as kept, so no entry is ever hidden.
function differentHtml(s, work) {
  const items = work.filter((e) => !e.warmup);
  const logged = (e) => store.records.some((r) => r.type === "set" && r.status === "done" && r.id.startsWith(`set:${s.id}:${e.id}:`));
  const kept = (e) => s.include.includes(e.id.replace(/^sw-/, "")) || logged(e);
  const pick = items.map((e) => `<div class="row"><span>${esc(e.name)}<small class="hint" style="display:block">${esc(e.custom ? `Swapped for ${e.swappedFor}` : [e.prescription, e.intensity].filter(Boolean).join(" · "))}</small></span>${sw(`data-include="${esc(e.id.replace(/^sw-/, ""))}"${logged(e) ? ' disabled title="Has logged sets"' : ""}`, kept(e))}</div>`).join("");
  const nk = items.filter(kept).length;
  return `<details class="planned"${st.plannedOpen === s.id ? " open" : ""}><summary>Planned workout · keep ${nk} of ${items.length}</summary><p class="hint">Turn on what you are still doing. It moves into today's list.</p>${pick}</details>${items.filter(kept).map((e) => exerciseHtml(s, e)).join("")}`;
}
function renderToday() {
  const s = session();
  const date = L.dateFor(store, block, s);
  const dayBtns = L.DAYS.map((d) => `<button data-day="${d}" ${d === st.day ? 'aria-current="true"' : ""}>${d.slice(0, 3)}</button>`).join("");
  const plan = s.exercises.filter((e) => !e.added), added = s.exercises.filter((e) => e.added);
  const firstWork = plan.findIndex((e) => !e.warmup), lastWork = plan.findLastIndex((e) => !e.warmup);
  const warm = plan.filter((e, i) => e.warmup && (firstWork < 0 || i < firstWork));
  const cool = plan.filter((e, i) => e.warmup && firstWork >= 0 && i > lastWork);
  const work = firstWork < 0 ? [] : plan.slice(firstWork, lastWork + 1); // keeps in-session ramp-ups in their programmed spot
  const workHtml = work.map((e) => (e.warmup ? rampHtml(e) : exerciseHtml(s, e))).join("");
  const n = work.filter((e) => !e.warmup).length;
  const why = L.isWorkDay(s) ? L.excused(store, blocks, block, date) : "";
  const status = s.status === "done" || why ? "" : s.status || "";
  const auto = !why && L.missedByLog(store, baseSession(), date);
  const shown = status || (auto ? "skipped" : "");
  const statusRow = why ? `<p class="hint">${esc(why)}. Not counted unless you log something.</p>` : L.isWorkDay(s) ? `<div class="dstat${shown ? ` on ${shown}` : ""}"><label for="daystatus">Day</label><select id="daystatus">${L.DAY_STATUS.map(([k, l]) => `<option value="${k || "done"}"${k === shown ? " selected" : ""}>${l}</option>`).join("")}</select></div>${auto ? `<p class="hint">No log 2+ days after this day, so it counts as not done. Log it, or pick Done.</p>` : ""}` : "";
  const toggle = status === "skipped" ? "" : `<div class="row tog"><span>Did a different workout</span>${sw('id="different"', s.different)}</div>`;
  const addBlock = `${added.map((e) => exerciseHtml(s, e)).join("")}${st.form?.type === "add" ? formHtml("add") : st.form?.type === "run" ? runFormHtml() : `<div class="frow" style="margin:14px 0"><button class="btn" data-act="add-open">+ Add exercise</button><button class="btn" data-act="run-open">+ Add run</button></div>`}`;
  const list = (title, xs, open = true) => xs.length ? `<details${open ? " open" : ""}><summary>${title} · ${xs.length}</summary><ul>${xs.map((e) => `<li>${esc(e.name)} · ${esc(e.prescription)}${e.intensity ? ` · ${esc(e.intensity)}` : ""}</li>`).join("")}</ul></details>` : "";
  const empty = !store.records.length
    ? `<div class="card"><h2>Bring your old data</h2><p class="muted">Restore your backup file once and everything carries over.</p><p><label class="btn solid" style="display:inline-block;padding:12px 16px;border-radius:10px">Choose backup file<input id="restore1" type="file" accept="application/json,.json" hidden></label></p></div>`
    : "";
  return `<div class="top"><div class="wk"><button data-wk="-1" aria-label="Previous week" ${s.week <= 1 ? "disabled" : ""}>‹</button><span>Week ${s.week}</span><button data-wk="1" aria-label="Next week" ${s.week >= program.weeks ? "disabled" : ""}>›</button></div><div class="right"><button class="icon" data-act="update" aria-label="Update app" title="Update app"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg></button><button class="who" data-act="who">${NAMES[st.athlete]}</button></div></div>
  <div class="days">${dayBtns}</div><p class="date">${new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}${blocks.length > 1 ? ` · ${esc(block.title)}` : ""}</p><h1>${esc(s.title)}</h1>${empty}
  ${s.restDay ? `<p class="muted">Rest day.</p>` : ""}
  ${statusRow}
  ${status === "skipped"
    ? `<p class="skipnote">Not done. Nothing on this day counts.</p><details class="planned"><summary>Planned workout</summary>${list("Warm-up", warm)}${workHtml}${added.map((e) => exerciseHtml(s, e)).join("")}${list("Cool-down", cool)}</details>`
    : `${toggle}
  ${list("Warm-up", warm, !s.different)}
  ${s.different ? differentHtml(s, work) : workHtml}
  ${addBlock}
  ${list("Cool-down", cool)}`}`;
}
let pcards = [];
function renderProgress() {
  const range = st.prange || "8w";
  pcards = P.buildCards(store, blocks, st.athlete, range, block.id, undefined, { vdotRef: C.activeReference(store, st.athlete, program.paceDefaults).value });
  const seg = [["block", "Block"], ["8w", "Last 8 weeks"], ["all", "All"]].map(([k, l]) => `<button data-prange="${k}" aria-pressed="${k === range}">${l}</button>`).join("");
  const fa = pcards.findIndex((c) => c.added);
  const body = pcards.length ? pcards.map((c, i) => (i === fa ? `<h2 style="margin:20px 0 10px">Your added exercises</h2>` : "") + P.cardHtml(c, blocks)).join("") : `<p class="muted">Nothing logged in this range. Tracked lifts and runs appear here.</p>`;
  const opt = P.optionalSummary(store, blocks, st.athlete, range, block.id);
  const optHtml = opt.length ? `<div class="pcard"><h3>Optional work</h3>${opt.map((o) => `<div class="row"><span>${esc(o.name)}</span><span class="muted">${o.done} of ${o.planned} sessions</span></div>`).join("")}</div>` : "";
  const days = P.trainingDays(store, blocks, st.athlete, range, block.id);
  const daysHtml = days.total ? `<div class="pcard"><h3>Training days</h3><div class="pst"><div>As planned<b class="g">${days.done}</b></div><div>Different workout<b>${days.different}</b></div><div>Not done<b>${days.skipped}</b></div></div>${days.skippedList.length ? `<p class="hint">Not done: ${days.skippedList.map(esc).join(", ")}</p>` : ""}</div>` : "";
  return `<p class="eyebrow">History</p><h1>Progress</h1><div class="pseg">${seg}</div>${daysHtml}${body}${optHtml}`;
}
function sw(attrs, on) {
  return `<input class="sw" type="checkbox" role="switch" ${attrs} ${on ? "checked" : ""}>`;
}
function renderSettings() {
  const a = st.athlete, ref = C.activeReference(store, a, program.paceDefaults);
  const groups = L.GROUPS.map(([g, label, def]) => {
    const v = store.settings[`track:${a}:${g}`];
    return `<div class="row"><span>${label}</span>${sw(`data-group="${g}"`, v ? v === "on" : def)}</div>`;
  }).join("");
  const seen = new Map();
  for (const s of program.sessions) for (const e of s.exercises) if (!seen.has(e.exerciseId) && L.groupOf(e)) seen.set(e.exerciseId, e);
  const per = [...seen.values()].map((e) => `<div class="row"><span>${esc(e.name)}</span>${sw(`data-ex="${esc(e.exerciseId)}"`, L.isTracked(store, a, e))}</div>`).join("");
  const mine = new Map();
  for (const r of store.records) if (r.custom && r.athlete === a && r.status === "done" && !seen.has(r.exerciseId)) mine.set(r.exerciseId, { exerciseId: r.exerciseId, name: r.prescriptionSnapshot?.name || r.exerciseId, custom: true });
  const yours = [...mine.values()].map((e) => `<div class="row"><span>${esc(e.name)}</span>${sw(`data-ex="${esc(e.exerciseId)}"`, L.isTracked(store, a, e))}</div>`).join("");
  const low = ref.value && ref.value < 30 ? `<p class="hint">Below the published table range, so paces are extrapolated.</p>` : "";
  return `<p class="eyebrow">Settings</p><h1>${NAMES[a]}</h1>
  <div class="card"><label class="f">This phone is for<select id="who"><option value="z" ${a === "z" ? "selected" : ""}>Zack</option><option value="h" ${a === "h" ? "selected" : ""}>Hannah</option></select></label></div>
  <h2 style="margin-top:20px">Tracking</h2><p class="hint">Programmed means done. Turn on only what you want to log.</p>${groups}
  <details><summary>Choose individual exercises</summary>${per}</details>${yours ? `<details><summary>Your added exercises</summary>${yours}</details>` : ""}
  <h2 style="margin-top:20px">Pacing</h2><p class="muted">VDOT ${ref.value ? ref.value.toFixed(1) : "none"}</p><p class="hint">${esc(ref.source)}</p>${low}
  <h2 style="margin-top:20px">Blocks</h2>${blocks.map((b) => `<div class="row"><button class="go" data-block="${esc(b.id)}">${esc(b.title)}${b.id === block.id ? " (open)" : ""}<small>${esc(b.program.sessions.find((x) => x.athlete === a && x.week === 1)?.title ? "8 weeks" : "")} · starts ${esc(L.startDate(store, b))}</small></button><input type="date" data-start="${esc(b.id)}" value="${esc(L.startDate(store, b))}" style="width:auto" aria-label="${esc(b.title)} start date"></div>`).join("")}<p class="hint">Week 1 Monday of each block. Past blocks stay here with everything you logged.</p>
  <h2 style="margin-top:20px">App</h2><p><button class="btn" data-act="update">Update app</button></p><p class="hint" id="appver"></p><p class="hint">Fetches the latest version. Your logs and settings are not touched.</p>
  ${syncHtml()}
  <h2 style="margin-top:20px">Backup</h2><p class="hint">Your data lives on this phone. Export now and then.</p>
  <p><button class="btn solid" data-act="export">Export backup</button></p>
  <p><label class="btn" style="display:inline-block;border-radius:10px;padding:12px 16px">Restore from file<input id="restore2" type="file" accept="application/json,.json" hidden></label></p>`;
}
// Re-download every cached file past the browser cache, then drop the service worker and Cache Storage and reload.
// Never touches localStorage (logs, settings, drafts).
async function updateApp(btn) {
  btn.disabled = true;
  if (btn.classList.contains("icon")) btn.classList.add("spin"); else btn.textContent = "Updating...";
  try {
    for (const k of await caches.keys()) {
      const c = await caches.open(k);
      await Promise.all((await c.keys()).map((r) => fetch(r.url, { cache: "reload" }).catch(() => {})));
    }
    await Promise.all((await navigator.serviceWorker.getRegistrations()).map((r) => r.unregister()));
    for (const k of await caches.keys()) await caches.delete(k);
  } catch {}
  location.reload();
}
async function showVersion() {
  const el = document.getElementById("appver");
  if (el) el.textContent = `Version ${(await caches.keys()).map((k) => k.replace("flyfightwin-", "")).join(", ") || "none"}`;
}
function render() {
  const v = { Today: renderToday, Progress: renderProgress, Settings: renderSettings }[st.tab]();
  $("#app").innerHTML = v;
  $("#tabs").innerHTML = TABS.map((t) => `<button data-tab="${t}" ${t === st.tab ? 'aria-current="true"' : ""}>${t}</button>`).join("");
  refreshDerived();
  remember();
  if (st.tab === "Settings") { showVersion(); showSync(); }
}
function readRow(row) {
  const v = {};
  row.closest("section,div.sets") && row.querySelectorAll("[data-f]").forEach((i) => (v[i.dataset.f] = i.value.trim()));
  return v;
}
function applyPace(row) {
  const s = session(), e = s.exercises.find((x) => x.id === row.dataset.ex), plan = L.runPlan(e, Number(row.dataset.set)), k = row.dataset.kind;
  const pace = L.parseClock(row.querySelector("[data-f=pace]").value);
  if (!pace) return;
  const miles = k === "reps-dist" ? plan.meters / 1609.34 : null;
  if (k === "reps-dist") row.querySelector("[data-f=time]").value = L.toClock(pace * miles);
  else {
    const m = plan.timed / pace, eu = entryUnit(e, k, plan);
    row.querySelector("[data-f=distance]").value = eu === "m" ? String(Math.round(m * 1609.34)) : m.toFixed(2);
  }
}
function refreshDerived() {
  const s = plannedSession() && session();
  if (!s || st.tab !== "Today") return;
  document.querySelectorAll("[data-back]").forEach((p) => {
    const e = s.exercises.find((x) => x.id === p.dataset.back);
    const top = Number($(`[data-ex="${CSS.escape(e.id)}"][data-set="0"] [data-f=load]`)?.value);
    const r = top > 0 ? C.backoff(top, e, step(e)) : null;
    p.textContent = r ? `Back-offs ${[...new Set(r)].join("–")} lb` : `Back-offs ${e.top.backPercent.join("–")}% of top set`;
  });
  document.querySelectorAll(".sets[data-kind]").forEach((row) => {
    const e = s.exercises.find((x) => x.id === row.dataset.ex), out = row.querySelector("[data-pace]");
    const v = readRow(row), plan = L.runPlan(e, Number(row.dataset.set)), k = row.dataset.kind;
    let sec, dist, unit;
    if (k === "reps-time") { sec = plan.timed; dist = Number(v.distance); unit = entryUnit(e, k, plan); }
    else if (k === "reps-dist") { sec = L.parseClock(v.time || ""); dist = plan.meters; unit = "m"; }
    else if (k === "trial") { sec = L.parseClock(v.time || ""); dist = 2; unit = "mi"; }
    else { sec = L.parseClock(v.time || ""); dist = Number(v.distance); unit = entryUnit(e, k, plan); }
    const cv = row.querySelector("[data-conv]");
    if (cv) cv.textContent = unit === "m" && dist > 0 ? `= ${(dist / 1609.34).toFixed(2)} mi` : "";
    const pace = sec && dist > 0 ? L.pacePerMile(sec, dist, unit) : null;
    if (out) out.textContent = pace ? C.clock(pace) : "–";
    const pin = row.querySelector("[data-f=pace]");
    if (pin && document.activeElement !== pin) pin.value = pace ? C.clock(pace) : "";
  });
}
// typing: a save triggered mid-entry. A heart rate below 20 is a number still being typed ("1" of "146"),
// so wait for more digits instead of rejecting it; leaving the box saves and flags a real mistake.
function saveRow(row, typing = false) {
  const s = session(), e = s.exercises.find((x) => x.id === row.dataset.ex);
  const v = readRow(row);
  if (typing && v.hr !== undefined && v.hr !== "" && Number(v.hr) < 20) return;
  if (e.kind === "run") {
    const k = row.dataset.kind;
    const plan = L.runPlan(e, Number(row.dataset.set));
    if (switchable(k) && v.distance) v.distance = convDist(v.distance, entryUnit(e, k, plan), nativeUnit(k, plan), 4); // 4 places so meters round-trip
    if (k === "reps-dist") { v.distance = Math.round(plan.meters); v.unit = "m"; if (!v.time && !v.hr) v.distance = ""; }
    else if (k === "reps-time") { v.unit = plan.timed <= 120 ? "m" : "mi"; v.time = v.distance ? L.toClock(plan.timed) : ""; }
    else if (k === "run") v.unit = plan.unit;
  }
  try {
    commit(L.saveSet(store, program, s, e, Number(row.dataset.set), v, vdot(), L.dateFor(store, block, s), baseSession()));
    const did = row.closest("section")?.querySelector("[data-did]");
    if (did) { const nums = L.hasNumbers(store, s, e); did.checked = L.didIt(store, s, e); did.disabled = nums; }
  } catch (err) {
    notify(`Not saved: ${err.message}`, 8000);
  }
}
function schedule(row) {
  clearTimeout(timers.get(row));
  timers.set(row, setTimeout(() => { timers.delete(row); saveRow(row, true); }, 350));
}
// A weight typed on one set follows into later sets that are empty or still hold the old weight.
function carryLoad(row, input) {
  const old = input.dataset.prev ?? input.defaultValue;
  input.dataset.prev = input.value;
  const e = session().exercises.find((x) => x.id === row.dataset.ex);
  if (!e || e.kind === "run") return;
  if (e.top && Number(row.dataset.set) === 0) return; // top set is its own weight; back-offs carry among themselves
  const sec = row.closest("section");
  for (const r of sec.querySelectorAll("[data-set]")) {
    if (Number(r.dataset.set) <= Number(row.dataset.set)) continue;
    const li = r.querySelector("[data-f=load]");
    if (li && li.value === old) {
      li.value = input.value;
      li.dataset.prev = input.value;
      schedule(r);
    }
  }
}
function flush() {
  for (const [row, t] of timers) { clearTimeout(t); saveRow(row); }
  timers.clear();
}
// Swap, add, undo, remove, add set. Returns true when handled.
function modAction(b) {
  const a = b.dataset.act, id = b.dataset.id, sid = plannedSession()?.id;
  if (!sid || !["swap-open", "add-open", "form-cancel", "swap-save", "add-save", "swap-undo", "add-remove", "add-set", "run-open", "run-save"].includes(a)) return false;
  flush();
  const upd = (fn) => { try { commit(L.setMods(store, sid, fn)); } catch (err) { notify(err.message); } };
  if (a === "swap-open") st.form = { type: "swap", id };
  else if (a === "add-open") st.form = { type: "add" };
  else if (a === "run-open") st.form = { type: "run", run: "easy" };
  else if (a === "form-cancel") st.form = null;
  else if (a === "run-save") {
    const run = st.form.run, spec = { id: `add-${Date.now().toString(36)}`, run, name: L.RUN_TYPES[run].name || L.RUN_TYPES[run].label, exerciseId: L.RUN_TYPES[run].exerciseId, sets: 1 };
    if (L.RUN_TYPES[run].dose) {
      const sets = Number($("#rsets").value), each = Number($("#reach").value);
      if (!(Number.isInteger(sets) && sets >= 1 && sets <= 30)) { $("#ferr").textContent = "Reps must be 1 to 30"; return true; }
      if (!(each > 0)) { $("#ferr").textContent = "Enter how long each rep is"; return true; }
      Object.assign(spec, { sets, each, eachUnit: $("#runit").value, rest: $("#rrest").value.trim() });
    }
    upd((m) => { m.added.push(spec); });
    st.form = null;
  }
  else if (a === "swap-save" || a === "add-save") {
    const name = $("#fname").value.trim().replace(/\s+/g, " "), sets = Math.round(Number($("#fsets")?.value || 0));
    const fields = [...document.querySelectorAll("input[name=ffield]:checked")].map((x) => x.value);
    if (!name) { $("#ferr").textContent = "Enter an exercise name"; return true; }
    if (a === "add-save" && !(sets >= 1 && sets <= 12)) { $("#ferr").textContent = "Sets must be 1 to 12"; return true; }
    if (!fields.some((f) => ["reps", "distance", "time"].includes(f))) { $("#ferr").textContent = "Track reps, distance or time"; return true; }
    const spec = { name, exerciseId: L.slug(name), fields };
    if (a === "swap-save") upd((m) => { m.swaps[id] = { ...spec, id: `sw-${id}` }; });
    else upd((m) => { m.added.push({ ...spec, id: `add-${Date.now().toString(36)}`, sets }); });
    st.form = null;
  } else if (a === "swap-undo") upd((m) => { delete m.swaps[id]; });
  else if (a === "add-remove") {
    const logged = store.records.some((r) => r.type === "set" && r.status === "done" && r.id.startsWith(`set:${sid}:${id}:`));
    if (logged && !confirm("Remove this exercise and its logged sets from today?")) return true;
    try { commit(L.setMods(L.dropSets(store, sid, id), sid, (m) => { m.added = m.added.filter((x) => x.id !== id); delete m.extra[id]; })); } catch (err) { notify(err.message); }
  } else if (a === "add-set") upd((m) => { m.extra[id] = (m.extra[id] || 0) + 1; });
  render();
  if (a.endsWith("-open")) $("#fname")?.focus();
  if (a === "run-open" || a === "add-open") $(".sheet .pseg")?.closest(".sheet").scrollIntoView({ block: "center" });
  return true;
}
function download(data, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function restore(file) {
  try {
    if (!file) return;
    if (file.size > 12e6) throw Error("File is over 12 MB.");
    const res = M.importData(store, M.safeParse(await file.text()));
    M.checkpoints(localStorage, store);
    commit(L.promoteDrafts(res.data, program), "restore");
    render();
    notify(`Restored: ${res.added} records added, ${res.duplicates} already here${res.conflicts ? `, ${res.conflicts} conflicts kept for review` : ""}.`, 7000);
  } catch (err) {
    notify(`Restore failed: ${err.message}`, 8000);
  }
}
let hiddenAt = Infinity;
function wire() {
  const app = $("#app");
  app.addEventListener("input", (ev) => {
    const row = ev.target.closest("[data-set]");
    if (!row || !ev.target.dataset.f) return;
    if (["time", "pace"].includes(ev.target.dataset.f)) ev.target.value = L.clockMask(ev.target.value);
    if (ev.target.dataset.f === "pace") applyPace(row);
    if (ev.target.dataset.f === "load") carryLoad(row, ev.target);
    refreshDerived();
    schedule(row);
  });
  app.addEventListener("focusout", (ev) => {
    const row = ev.target.closest?.("[data-set]");
    if (row && ev.target.dataset.f === "hr") { clearTimeout(timers.get(row)); timers.delete(row); saveRow(row); }
  });
  app.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.id === "restore1" || t.id === "restore2") return restore(t.files[0]);
    if (t.id === "rtype") { st.form = { type: "run", run: t.value }; render(); $("#rtype").closest(".sheet").scrollIntoView({ block: "center" }); return; }
    if (t.id === "syncwho") { sync.setPerson(t.value); t.blur(); return; }
    if (t.id === "who") { flush(); st.form = null; st.athlete = t.value; render(); return; }
    if (t.dataset.did) {
      const s = session(), e = s.exercises.find((x) => x.id === t.dataset.did);
      try { commit(L.markDone(store, program, s, e, t.checked, L.dateFor(store, block, s), baseSession())); } catch (err) { notify(err.message); }
      return;
    }
    if (t.dataset.include) {
      const id = t.dataset.include, on = t.checked, sid = baseSession().id;
      st.plannedOpen = sid; // keep the list open while picking
      try { commit(L.setMods(store, sid, (m) => { m.include = on ? [...new Set([...m.include, id])] : m.include.filter((x) => x !== id); })); render(); } catch (err) { notify(err.message); }
      return;
    }
    if (t.id === "daystatus") {
      flush();
      const sid = baseSession().id;
      try { commit(L.setMods(store, sid, (m) => { m.status = t.value; })); render(); } catch (err) { notify(err.message); }
      return;
    }
    if (t.id === "different") {
      st.plannedOpen = null;
      const sid = baseSession().id;
      try { commit(L.setMods(store, sid, (m) => { m.different = t.checked; })); render(); } catch (err) { notify(err.message); }
      return;
    }
    if (t.dataset.start) {
      if (!t.value) return;
      const next = M.clone(store);
      next.settings[`start:${t.dataset.start}`] = t.value;
      try { commit(next); render(); } catch (err) { notify(err.message); }
      return;
    }
    if (t.dataset.group || t.dataset.ex) {
      const next = M.clone(store);
      if (t.dataset.group) next.settings[`track:${st.athlete}:${t.dataset.group}`] = t.checked ? "on" : "off";
      else next.settings[`trackx:${st.athlete}:${t.dataset.ex}`] = t.checked ? "on" : "off";
      try { commit(next); } catch (err) { notify(err.message); }
    }
  });
  app.addEventListener("click", (ev) => {
    const pt = ev.target.closest(".pt");
    if (pt) {
      const c = pcards.find((x) => x.key === pt.dataset.card);
      const box = pt.closest(".pcard")?.querySelector(".pro");
      if (c && box) box.innerHTML = P.readout(c, Number(pt.dataset.i));
      return;
    }
    const b = ev.target.closest("button");
    if (!b) return;
    if (b.dataset.prange) { st.prange = b.dataset.prange; render(); return; }
    if (b.dataset.dunit) {
      flush();
      const next = M.clone(store);
      next.settings[`dunit:${st.athlete}:${b.dataset.exid}`] = b.dataset.dunit;
      try { commit(next); render(); } catch (err) { notify(err.message); }
      return;
    }
    if (b.dataset.act && modAction(b)) return;
    flush();
    if (b.dataset.day) { st.form = null; st.day = b.dataset.day; render(); window.scrollTo(0, 0); }
    else if (b.dataset.block) { st.form = null; jumpToToday(blocks.find((x) => x.id === b.dataset.block)); st.tab = "Today"; render(); window.scrollTo(0, 0); }
    else if (b.dataset.wk) { st.form = null; st.week = Math.min(8, Math.max(1, st.week + Number(b.dataset.wk))); render(); window.scrollTo(0, 0); }
    else if (b.dataset.act === "export") download(store, `flyfightwin-${st.athlete}-${L.today()}.json`);
    else if (b.dataset.act === "sync-pair") pairPhone(b);
    else if (b.dataset.act === "sync-code") { st.newcode = true; render(); }
    else if (b.dataset.act === "update") updateApp(b);
    else if (b.dataset.act === "who") { st.tab = "Settings"; render(); }
  });
  $("#tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    flush(); st.form = null; st.tab = b.dataset.tab; render(); window.scrollTo(0, 0);
  });
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hiddenAt = Date.now();
    else if (st.form && Date.now() - hiddenAt > 3e5) { st.form = null; render(); } // away 5+ minutes: back to the buttons
    if (document.visibilityState === "hidden") {
      flush();
      if (sync.view()?.waiting) sync.run();
    } else if (sync.view()) {
      document.activeElement?.blur?.(); // back from the lock screen: nobody is typing yet
      sync.run();
    }
  });
  addEventListener("online", () => sync.run());
  addEventListener("offline", showSync);
  app.addEventListener("focusout", () => { if (sync.pending()) sync.soon(500); }); // changes that waited for typing to end
}
async function boot() {
  const meta = (await (await fetch("data/blocks.json", { cache: "no-store" })).json()).blocks;
  blocks = await Promise.all(meta.map(async (m) => ({ ...m, program: await (await fetch(`data/${m.file}`, { cache: "no-store" })).json() })));
  store = M.readStore(localStorage);
  expected = localStorage.getItem(M.KEY);
  if (store.drafts && Object.keys(store.drafts).length) commit(L.promoteDrafts(store, blocks[0].program));
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(RESUME) || "{}"); } catch {}
  st = { ...st, ...saved };
  if (!TABS.includes(st.tab)) st.tab = "Today";
  const active = L.activeBlock(store, blocks);
  const keep = blocks.find((b) => b.id === st.block);
  // Resume where you left off, unless a newer block has started since.
  if (!keep || (active.id !== keep.id && L.startDate(store, active) > (saved.at || "0000"))) jumpToToday(active);
  else setBlock(keep.id);
  if (!saved.athlete && !localStorage.getItem(RESUME)) jumpToToday(active);
  if (!plannedSession()) Object.assign(st, { week: 1, day: "Monday" });
  delete st.newcode; delete st.plannedOpen; delete st.form; // an open add/swap form never survives a restart
  wire();
  render();
  sync.run();
  try { await navigator.storage?.persist?.(); } catch {}
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
boot().catch((err) => {
  $("#app").innerHTML = `<h1>Could not start</h1><p class="muted">${esc(err.message)}</p>`;
});
