import * as M from "./model.js";
import * as C from "./calculations.js";
import * as L from "./live.js";
import { effectiveSession } from "./program.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const NAMES = { z: "Zack", h: "Hannah" };
const TABS = ["Today", "Progress", "Settings"];
const RESUME = "flyfightwin.resume";
let program, store, expected;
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
  try { localStorage.setItem(RESUME, JSON.stringify(st)); } catch {}
}
function commit(next) {
  expected = M.persist(localStorage, next, expected);
  store = next;
}
function plannedSession() {
  return program.sessions.find((s) => s.week === st.week && s.day === st.day && s.athlete === st.athlete);
}
const session = () => effectiveSession(store, plannedSession());
const vdot = () => C.activeReference(store, st.athlete, program.paceDefaults).value;
const step = (e) => (e.loadUnit === "lb per hand" ? 2.5 : 5);

function lastTop(e, s) {
  const rows = store.records
    .filter((r) => r.type === "set" && r.athlete === st.athlete && r.exerciseId === e.exerciseId && r.status === "done" && r.load != null && r.sessionId !== s.id)
    .sort((a, b) => (a.date || "").localeCompare(b.date || "") || a.updatedAt?.localeCompare(b.updatedAt || ""));
  const r = rows.at(-1);
  return r ? `Last: ${r.load} × ${r.reps ?? ""}${r.rpe ? ` @ ${r.rpe}` : ""}` : "";
}
function runKind(e) {
  const plan = L.runPlan(e);
  if (plan.trial) return "trial";
  if (e.sets > 1 && plan.meters && plan.unit === "m") return "reps-dist";
  if (e.sets > 1 && plan.timed) return "reps-time";
  return "run";
}
function rampHtml(e) {
  return `<section class="ex"><h3>${esc(e.name)}</h3><p class="rx">${esc(e.prescription)}${e.intensity ? ` · ${esc(e.intensity)}` : ""}</p></section>`;
}
function exerciseHtml(s, e) {
  const tracked = L.isTracked(store, st.athlete, e);
  const pace = e.kind === "run" ? L.paceLine(vdot(), e) : "";
  let body = "";
  if (tracked && e.kind === "run") {
    const k = runKind(e), plan = L.runPlan(e);
    const fld = (f, label, val, ph, mode = "decimal") => `<label class="f">${label}<input inputmode="${mode}" data-f="${f}" value="${esc(val ?? "")}" placeholder="${esc(ph)}"></label>`;
    const po = `<div><span class="f">Pace /mi</span><output class="po" data-pace>–</output></div>`;
    const pin = (v, kk) => {
      const sec = kk === "reps-dist" ? L.parseClock(v.time || "") : plan.timed, d = kk === "reps-dist" ? plan.meters : Number(v.distance);
      const pc = sec && d > 0 ? L.pacePerMile(sec, d, kk === "reps-dist" || plan.timed <= 120 ? "m" : "mi") : null;
      return `<label class="f">Pace /mi<input inputmode="numeric" data-f="pace" value="${pc ? C.clock(pc) : ""}" placeholder="m:ss"></label>`;
    };
    const rows = [];
    if (k === "reps-dist" || k === "reps-time") {
      const small = k === "reps-time" && plan.timed <= 120;
      for (let i = 0; i < e.sets; i++) {
        const v = L.valuesOf(store, s, e, i);
        const first = k === "reps-dist" ? fld("time", "Time", v.time, "m:ss", "numeric") : fld("distance", small ? "Distance (m)" : "Distance (mi)", v.distance, "");
        rows.push(`<div class="sets rep" data-ex="${esc(e.id)}" data-set="${i}" data-kind="${k}"><span class="n">${i + 1}</span>${first}${pin(v, k)}${fld("hr", "HR", v.hr, "", "numeric")}</div>`);
      }
    } else {
      const v = L.valuesOf(store, s, e, 0);
      const cells = k === "trial"
        ? [fld("time", "2-mile time", v.time, "m:ss", "numeric"), po, fld("hr", "HR", v.hr, "", "numeric")]
        : [fld("distance", `Distance (${plan.unit})`, v.distance, plan.meters && plan.unit === "mi" ? (plan.meters / 1609.34).toFixed(1) : ""), fld("time", "Time", v.time, "m:ss", "numeric"), po, fld("hr", "HR", v.hr, "", "numeric")];
      rows.push(`<div class="sets ${k === "trial" ? "" : "run4"}" style="${k === "trial" ? "grid-template-columns:1fr 1fr 1fr" : ""}" data-ex="${esc(e.id)}" data-set="0" data-kind="${k}">${cells.join("")}</div>`);
    }
    body = rows.join("");
  } else if (tracked) {
    const unit = e.loadUnit === "lb per hand" ? "lb/hand" : e.loadUnit === "lb added / assistance" ? "lb +/−" : "lb";
    const rows = [];
    for (let i = 0; i < e.sets; i++) {
      const v = L.valuesOf(store, s, e, i);
      const reps = e.top ? (i === 0 ? e.top.reps : e.top.backReps) : L.prescribedReps(e);
      const rpe = e.rpeCap && i === 0 ? `<label class="f">RPE<input inputmode="decimal" data-f="rpe" value="${esc(v.rpe ?? "")}" placeholder="${e.rpeCap}"></label>` : "<span></span>";
      rows.push(`<div class="sets" style="grid-template-columns:2.2em 1fr 1fr 1fr" data-ex="${esc(e.id)}" data-set="${i}"><span class="n">${e.unilateral ? "" : ""}${i + 1}</span><label class="f">${unit}<input inputmode="decimal" data-f="load" value="${esc(v.load ?? "")}"></label><label class="f">Reps<input inputmode="numeric" data-f="reps" value="${esc(v.reps ?? "")}" placeholder="${reps}"></label>${rpe}</div>`);
    }
    const back = e.top ? `<p class="derived" data-back="${esc(e.id)}"></p>` : "";
    body = `${back}${rows.join("")}<p class="last">${esc(lastTop(e, s))}</p>`;
  }
  const label = e.group && !/^(A|B|C|D|E|F|RUN|WORK)$/.test(e.group) ? `<span class="tag">${esc(e.group)}</span>` : e.group ? `<span class="tag">${esc(e.group)}</span>` : "";
  return `<section class="ex" data-section="${esc(e.id)}"><h3>${esc(e.name)}${label}</h3><p class="rx">${esc(e.prescription)}${e.intensity ? ` · ${esc(e.intensity)}` : ""}</p>${pace ? `<p class="pace">${esc(pace)}</p>` : ""}${e.rest && e.rest !== "-" ? `<p class="hint">Rest ${esc(e.rest)}</p>` : ""}${body}</section>`;
}
function renderToday() {
  const s = session();
  const date = L.dateFor(store, s);
  const dayBtns = L.DAYS.map((d) => `<button data-day="${d}" ${d === st.day ? 'aria-current="true"' : ""}>${d.slice(0, 3)}</button>`).join("");
  const firstWork = s.exercises.findIndex((e) => !e.warmup), lastWork = s.exercises.findLastIndex((e) => !e.warmup);
  const warm = s.exercises.filter((e, i) => e.warmup && (firstWork < 0 || i < firstWork));
  const cool = s.exercises.filter((e, i) => e.warmup && firstWork >= 0 && i > lastWork);
  const work = firstWork < 0 ? [] : s.exercises.slice(firstWork, lastWork + 1); // keeps in-session ramp-ups in their programmed spot
  const list = (title, xs) => xs.length ? `<details open><summary>${title} · ${xs.length}</summary><ul>${xs.map((e) => `<li>${esc(e.name)} · ${esc(e.prescription)}${e.intensity ? ` · ${esc(e.intensity)}` : ""}</li>`).join("")}</ul></details>` : "";
  const empty = !store.records.length
    ? `<div class="card"><h2>Bring your old data</h2><p class="muted">Restore your backup file once and everything carries over.</p><p><label class="btn solid" style="display:inline-block;padding:12px 16px;border-radius:10px">Choose backup file<input id="restore1" type="file" accept="application/json,.json" hidden></label></p></div>`
    : "";
  return `<div class="top"><div class="wk"><button data-wk="-1" aria-label="Previous week" ${s.week <= 1 ? "disabled" : ""}>‹</button><span>Week ${s.week}</span><button data-wk="1" aria-label="Next week" ${s.week >= 8 ? "disabled" : ""}>›</button></div><button class="who" data-act="who">${NAMES[st.athlete]}</button></div>
  <div class="days">${dayBtns}</div><p class="date">${new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}</p><h1>${esc(s.title)}</h1>${empty}
  ${s.restDay ? `<p class="muted">Rest day.</p>` : ""}
  ${list("Warm-up", warm)}
  ${work.map((e) => (e.warmup ? rampHtml(e) : exerciseHtml(s, e))).join("")}
  ${list("Cool-down", cool)}`;
}
function renderProgress() {
  const mine = store.records.filter((r) => r.type === "set" && r.athlete === st.athlete && r.status === "done");
  const lifts = [...new Set(mine.filter((r) => r.load != null).map((r) => r.exerciseId))];
  let h = `<p class="eyebrow">History</p><h1>Progress</h1>`;
  const top = (id) => {
    const by = new Map();
    for (const r of mine.filter((x) => x.exerciseId === id && x.load != null)) {
      const k = r.sessionId;
      if (!by.has(k) || r.load > by.get(k).load) by.set(k, r);
    }
    return [...by.values()].sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 8);
  };
  const main = lifts.filter((id) => ["barbell-z-press", "conventional-barbell-deadlift", "front-squat", "reverse-ssb-squat", "hang-power-clean", "push-press", "db-push-press"].includes(id));
  for (const id of main)
    h += `<h2 style="margin-top:18px">${esc(id.replace(/-/g, " "))}</h2><table>${top(id).map((r) => `<tr><td>${esc(r.date)}</td><td>${r.load} × ${r.reps ?? ""}</td><td>${r.rpe ? `RPE ${r.rpe}` : ""}</td></tr>`).join("")}</table>`;
  const runs = mine.filter((r) => r.seconds > 0 && r.distance > 0).sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 12);
  if (runs.length)
    h += `<h2 style="margin-top:18px">Runs</h2><table>${runs.map((r) => `<tr><td>${esc(r.date)}</td><td>${r.distance} ${r.distanceUnit}</td><td>${L.toClock(r.seconds)}</td><td>${r.averagePaceSecondsPerMile ? C.clock(r.averagePaceSecondsPerMile) + " /mi" : ""}</td></tr>`).join("")}</table>`;
  if (!main.length && !runs.length) h += `<p class="muted">Nothing logged yet. Tracked lifts and runs appear here.</p>`;
  return h;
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
  const low = ref.value && ref.value < 30 ? `<p class="hint">Below the published table range, so paces are extrapolated.</p>` : "";
  return `<p class="eyebrow">Settings</p><h1>${NAMES[a]}</h1>
  <div class="card"><label class="f">This phone is for<select id="who"><option value="z" ${a === "z" ? "selected" : ""}>Zack</option><option value="h" ${a === "h" ? "selected" : ""}>Hannah</option></select></label></div>
  <h2 style="margin-top:20px">Tracking</h2><p class="hint">Programmed means done. Turn on only what you want to log.</p>${groups}
  <details><summary>Choose individual exercises</summary>${per}</details>
  <h2 style="margin-top:20px">Pacing</h2><p class="muted">VDOT ${ref.value ? ref.value.toFixed(1) : "none"}</p><p class="hint">${esc(ref.source)}</p>${low}
  <h2 style="margin-top:20px">Program start</h2><label class="f">Week 1 Monday<input id="start" type="date" value="${esc(L.startDate(store))}"></label>
  <h2 style="margin-top:20px">Backup</h2><p class="hint">Your data lives on this phone. Export now and then.</p>
  <p><button class="btn solid" data-act="export">Export backup</button></p>
  <p><label class="btn" style="display:inline-block;border-radius:10px;padding:12px 16px">Restore from file<input id="restore2" type="file" accept="application/json,.json" hidden></label></p>
  <p style="margin-top:20px"><a href="legacy.html">Old version</a> · <a href="kitchen.html">Nutrition</a></p>`;
}
function render() {
  const v = { Today: renderToday, Progress: renderProgress, Settings: renderSettings }[st.tab]();
  $("#app").innerHTML = v;
  $("#tabs").innerHTML = TABS.map((t) => `<button data-tab="${t}" ${t === st.tab ? 'aria-current="true"' : ""}>${t}</button>`).join("");
  refreshDerived();
  remember();
}
function readRow(row) {
  const v = {};
  row.closest("section,div.sets") && row.querySelectorAll("[data-f]").forEach((i) => (v[i.dataset.f] = i.value.trim()));
  return v;
}
function applyPace(row) {
  const s = session(), e = s.exercises.find((x) => x.id === row.dataset.ex), plan = L.runPlan(e), k = row.dataset.kind;
  const pace = L.parseClock(row.querySelector("[data-f=pace]").value);
  if (!pace) return;
  const miles = k === "reps-dist" ? plan.meters / 1609.34 : null;
  if (k === "reps-dist") row.querySelector("[data-f=time]").value = L.toClock(pace * miles);
  else {
    const m = plan.timed / pace;
    row.querySelector("[data-f=distance]").value = plan.timed <= 120 ? String(Math.round(m * 1609.34)) : m.toFixed(2);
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
    const v = readRow(row), plan = L.runPlan(e), k = row.dataset.kind;
    let sec, dist, unit;
    if (k === "reps-time") { sec = plan.timed; dist = Number(v.distance); unit = plan.timed <= 120 ? "m" : "mi"; }
    else if (k === "reps-dist") { sec = L.parseClock(v.time || ""); dist = plan.meters; unit = "m"; }
    else if (k === "trial") { sec = L.parseClock(v.time || ""); dist = 2; unit = "mi"; }
    else { sec = L.parseClock(v.time || ""); dist = Number(v.distance); unit = plan.unit; }
    const pace = sec && dist > 0 ? L.pacePerMile(sec, dist, unit) : null;
    if (out) out.textContent = pace ? C.clock(pace) : "–";
    const pin = row.querySelector("[data-f=pace]");
    if (pin && document.activeElement !== pin) pin.value = pace ? C.clock(pace) : "";
  });
}
function saveRow(row) {
  const s = session(), e = s.exercises.find((x) => x.id === row.dataset.ex);
  const v = readRow(row);
  if (e.kind === "run") {
    const k = row.dataset.kind;
    const plan = L.runPlan(e);
    if (k === "reps-dist") { v.distance = plan.meters; v.unit = "m"; if (!v.time && !v.hr) v.distance = ""; }
    else if (k === "reps-time") { v.unit = plan.timed <= 120 ? "m" : "mi"; v.time = v.distance ? L.toClock(plan.timed) : ""; }
    else if (k === "run") v.unit = plan.unit;
  }
  try {
    commit(L.saveSet(store, program, s, e, Number(row.dataset.set), v, vdot()));
  } catch (err) {
    notify(`Not saved: ${err.message}`, 8000);
  }
}
function schedule(row) {
  clearTimeout(timers.get(row));
  timers.set(row, setTimeout(() => { timers.delete(row); saveRow(row); }, 350));
}
// A weight typed on one set follows into later sets that are empty or still hold the old weight.
function carryLoad(row, input) {
  const old = input.dataset.prev ?? input.defaultValue;
  input.dataset.prev = input.value;
  const e = session().exercises.find((x) => x.id === row.dataset.ex);
  if (!e || e.top || e.kind === "run") return;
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
    commit(L.promoteDrafts(res.data, program));
    render();
    notify(`Restored: ${res.added} records added, ${res.duplicates} already here${res.conflicts ? `, ${res.conflicts} conflicts kept for review` : ""}.`, 7000);
  } catch (err) {
    notify(`Restore failed: ${err.message}`, 8000);
  }
}
function wire() {
  const app = $("#app");
  app.addEventListener("input", (ev) => {
    const row = ev.target.closest("[data-set]");
    if (!row || !ev.target.dataset.f) return;
    if (ev.target.dataset.f === "pace") applyPace(row);
    if (ev.target.dataset.f === "load") carryLoad(row, ev.target);
    refreshDerived();
    schedule(row);
  });
  app.addEventListener("change", (ev) => {
    const t = ev.target;
    if (t.id === "restore1" || t.id === "restore2") return restore(t.files[0]);
    if (t.id === "who") { flush(); st.athlete = t.value; render(); return; }
    if (t.id === "start") {
      const next = M.clone(store);
      next.settings.startDate = t.value;
      try { commit(next); } catch (err) { notify(err.message); }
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
    const b = ev.target.closest("button");
    if (!b) return;
    flush();
    if (b.dataset.day) { st.day = b.dataset.day; render(); window.scrollTo(0, 0); }
    else if (b.dataset.wk) { st.week = Math.min(8, Math.max(1, st.week + Number(b.dataset.wk))); render(); window.scrollTo(0, 0); }
    else if (b.dataset.act === "export") download(store, `flyfightwin-${st.athlete}-${L.today()}.json`);
    else if (b.dataset.act === "who") { st.tab = "Settings"; render(); }
  });
  $("#tabs").addEventListener("click", (ev) => {
    const b = ev.target.closest("button");
    if (!b) return;
    flush(); st.tab = b.dataset.tab; render(); window.scrollTo(0, 0);
  });
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
}
async function boot() {
  program = await (await fetch("data/program.json", { cache: "no-store" })).json();
  store = M.readStore(localStorage);
  expected = localStorage.getItem(M.KEY);
  if (store.drafts && Object.keys(store.drafts).length) commit(L.promoteDrafts(store, program));
  try { st = { ...st, ...JSON.parse(localStorage.getItem(RESUME) || "{}") }; } catch {}
  if (!localStorage.getItem(RESUME)) Object.assign(st, L.todaySlot(store, 8));
  else if (st.tab !== "Today") {} 
  if (!TABS.includes(st.tab)) st.tab = "Today";
  if (!plannedSession()) Object.assign(st, { week: 1, day: "Monday" });
  wire();
  render();
  try { await navigator.storage?.persist?.(); } catch {}
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
boot().catch((err) => {
  $("#app").innerHTML = `<h1>Could not start</h1><p class="muted">${esc(err.message)}</p>`;
});
