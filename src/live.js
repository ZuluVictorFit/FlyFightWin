// Continuous-save logging layer. Every edit is written as a final record;
// the next edit overwrites it. Records keep the existing schema-3 shape.
import * as M from "./model.js";
import * as C from "./calculations.js";
import { sessionRecord } from "./program.js";

export const GROUPS = [
  ["runs", "Runs", true],
  ["main", "Z press and main lifts", true],
  ["powerlift", "Cleans and push press", true],
  ["upper", "Upper accessories", false],
  ["power", "Power work", false],
  ["carry", "Carries and sleds", false],
  ["lower", "Lower accessories", false],
];
const ids = (s) => new Set(s.split(" "));
const SETS = {
  main: ids("barbell-z-press conventional-barbell-deadlift front-squat reverse-ssb-squat barbell-strict-press ssb-squat paused-front-squat conventional-deadlift-emom"),
  powerlift: ids("hang-power-clean push-press db-push-press barbell-push-jerk single-arm-dumbbell-push-press"),
  upper: ids("incline-dumbbell-bench lat-pulldown pull-up barbell-bent-over-row single-arm-dumbbell-row weighted-chin-up flat-dumbbell-bench-press chest-supported-t-bar-row chest-supported-dumbbell-row barbell-pendlay-row cable-rope-face-pull voltra-rope-face-pull neutral-grip-lat-pulldown-cable kneeling-voltra-lat-pulldown"),
  power: ids("rotational-med-ball-throw med-ball-slam voltra-explosive-rotational-press voltra-explosive-high-to-low-pull med-ball-chest-pass voltra-damper-split-stance-punch-press"),
  carry: ids("sled-push backward-sled-drag voltra-sled-pull-mode voltra-resisted-backward-step-outs heavy-sandbag-front-carry heavy-sandbag-bear-hug-carry sled-push-out-hand-over-hand-rope-pull-back heavy-dumbbell-suitcase-carry"),
  lower: ids("dumbbell-box-step-up leg-press-optional rear-foot-elevated-split-squat dumbbell-single-leg-rdl"),
};
export const e1rmIds = SETS.main;
export const mainIds = new Set([...SETS.main, ...SETS.powerlift]);
export function groupOf(e) {
  if (e.warmup) return null;
  if (e.kind === "run") return ["RUN", "WORK"].includes(e.group) ? "runs" : null;
  for (const [g, set] of Object.entries(SETS)) if (set.has(e.exerciseId)) return g;
  return null; // bodyweight work, Pallof press, strides, curls: never tracked
}
export function isTracked(store, a, e) {
  if (e.added && e.kind === "run") return true; // you added it to log it
  if (e.custom) return store.settings?.[`trackx:${a}:${e.exerciseId}`] !== "off"; // you chose to log it
  const g = groupOf(e);
  if (!g) return false;
  const own = store.settings[`trackx:${a}:${e.exerciseId}`];
  if (own === "on" || own === "off") return own === "on";
  const group = store.settings[`track:${a}:${g}`];
  if (group === "on" || group === "off") return group === "on";
  return GROUPS.find((x) => x[0] === g)[2];
}
export const today = () => new Date().toLocaleDateString("en-CA");
export const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
export const startDate = (store, block) =>
  store.settings?.[`start:${block.id}`] || (block.legacyStartKey && store.settings?.startDate) || block.start;
export function dateFor(store, block, s) {
  const d = new Date(`${startDate(store, block)}T12:00:00`);
  d.setDate(d.getDate() + (s.week - 1) * 7 + DAYS.indexOf(s.day));
  return d.toLocaleDateString("en-CA");
}
// The day a session belongs to comes from the program and block start, never from when it was typed in.
export function plannedDates(store, blocks) {
  const m = new Map();
  for (const b of blocks) if (startDate(store, b)) for (const s of b.program?.sessions || []) m.set(s.id, dateFor(store, b, s));
  return (sid, fallback = "") => m.get(sid) || fallback;
}
export function activeBlock(store, blocks, now = today()) {
  const started = blocks.filter((b) => startDate(store, b) <= now);
  return started.length ? started.reduce((a, b) => (startDate(store, b) >= startDate(store, a) ? b : a)) : blocks[0];
}
export function todaySlot(store, block, weeks, now = today()) {
  const diff = Math.round((new Date(`${now}T12:00:00`) - new Date(`${startDate(store, block)}T12:00:00`)) / 864e5);
  if (diff < 0) return { week: 1, day: "Monday" };
  return { week: Math.min(weeks, Math.floor(diff / 7) + 1), day: DAYS[diff % 7] };
}
export const num = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
export function prescribedReps(e, i = 0) {
  if (e.custom) return null; // swapped or added work: no prescription, never a stand-in rep count
  if (e.top) return i === 0 ? e.top.reps : e.top.backReps;
  if (Array.isArray(e.setReps) && e.setReps[i] > 0) return e.setReps[i];
  if (Array.isArray(e.repRange) && e.repRange[0] > 0) return e.repRange[0];
  const m = e.prescription.match(/^(\d+)/);
  return m ? Number(m[1]) : 1;
}
// "M:SS" or plain minutes:seconds -> seconds
export function parseClock(v) {
  const m = /^(\d{1,3}):([0-5]\d)(?:\.\d+)?$/.exec(String(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
// Stopwatch-style entry for the numeric keypad (no colon key): 745 -> 7:45, 5 -> 0:05, 1230 -> 12:30.
export function clockMask(v) {
  const d = String(v).replace(/\D/g, "").slice(-5);
  if (!d) return "";
  const p = d.padStart(3, "0");
  return `${Number(p.slice(0, -2))}:${p.slice(-2)}`;
}
export const toClock = (sec) =>
  sec == null ? "" : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
function segmentAt(e, i) {
  let n = 0;
  for (const s of e.segments || []) {
    n += s.sets;
    if (i < n) return s;
  }
  return null;
}
export function runPlan(e, i = 0) {
  const seg = segmentAt(e, i);
  if (seg)
    return { meters: seg.meters || null, timed: seg.timed || null, unit: seg.meters ? "m" : "mi", trial: false, type: seg.type };
  const p = e.prescription,
    dist = /(\d+(?:\.\d+)?)\s*(m|miles?|mi)\b/i.exec(p);
  const time = /(\d+(?:\.\d+)?)\s*(min|sec)\b/i.exec(p);
  const timed = time ? Number(time[1]) * (time[2] === "min" ? 60 : 1) : null;
  const meters = dist ? (/^m$/i.test(dist[2]) ? Number(dist[1]) : Number(dist[1]) * 1609.34) : null;
  return { meters, timed, unit: dist && /^m$/i.test(dist[2]) ? "m" : "mi", trial: e.exerciseId === "2-mile-time-trial" };
}
export function paceType(e, i = 0) {
  const seg = segmentAt(e, i);
  if (seg) return seg.type;
  const t = /^(E|M|T|I|R)\b/.exec(e.intensity);
  if (t) return t[1];
  if (/2-mile pace/i.test(e.intensity)) return "2M";
  return e.exerciseId === "long-easy-run" || /easy/i.test(e.exerciseId) ? "E" : null;
}
const RPE = { E: "RPE 3-4", M: "RPE 5-6", T: "RPE 6-7", I: "RPE 8-9", R: "fast, relaxed", "2M": "RPE 8-9" };
export function paceLines(vdot, e) {
  if (!e.segments) return [paceLine(vdot, e)].filter(Boolean);
  let i = 0;
  return e.segments.map((seg) => {
    const line = paceLine(vdot, e, i);
    i += seg.sets;
    return line;
  });
}
export function paceLine(vdot, e, i = 0) {
  const t = paceType(e, i),
    plan = runPlan(e, i);
  if (!t || !(vdot > 0) || plan.trial) return "";
  const rpe = ((!e.segments || t === "T") && /RPE [\d.\-]+/.exec(e.intensity)) ? /RPE [\d.\-]+/.exec(e.intensity)[0] : RPE[t];
  if (t === "E") {
    const b = C.paceBand(vdot, "E");
    return `${C.clock(b[0])}-${C.clock(b[1])} /mi · ${rpe}`;
  }
  const mile = C.pace(vdot, t);
  let per = "";
  if (plan.unit === "m" && plan.meters && plan.meters < 1500)
    per = ` · ${toClock((mile * plan.meters) / 1609.34)} per ${plan.meters} m`;
  return `${t === "2M" ? "2-mile pace" : t} ${C.clock(mile)} /mi${per} · ${rpe}`;
}
export function pacePerMile(seconds, distance, unit) {
  const miles = unit === "m" ? distance / 1609.34 : distance;
  return seconds > 0 && miles > 0 ? Math.round(seconds / miles) : null;
}
export const isOptional = (e) => !e.warmup && /\(optional\)/i.test(e.name || "");
// "Did it" for optional work: a completion record with no numbers, so nothing is invented.
export function markDone(store, program, s, e, on, date = today(), recordSession = s) {
  const id = `set:${s.id}:${e.id}:done`, old = store.records.find((r) => r.id === id);
  if (on) {
    const rec = { ...base(store, program, s, e, { key: "done", index: null, side: "" }, date, null), completed: true };
    return ensureSession(put(store, rec), program, recordSession, date);
  }
  return old ? put(store, { ...old, status: "skipped", updatedAt: new Date().toISOString() }) : store;
}
export const didIt = (store, s, e) => store.records.some((r) => r.type === "set" && r.status === "done" && r.id.startsWith(`set:${s.id}:${e.id}:`));
export const hasNumbers = (store, s, e) => store.records.some((r) => r.type === "set" && r.status === "done" && !r.completed && r.id.startsWith(`set:${s.id}:${e.id}:`));
function base(store, program, s, e, slot, date, vdot) {
  const old = store.records.find((r) => r.id === `set:${s.id}:${e.id}:${slot.key}`);
  return {
    id: `set:${s.id}:${e.id}:${slot.key}`,
    type: "set",
    athlete: s.athlete,
    sessionId: s.id,
    exerciseId: e.exerciseId,
    slot: slot.index,
    side: slot.side,
    variant: e.exerciseId,
    date: old?.date || date,
    unit: e.kind === "run" ? "running" : e.loadUnit,
    distanceUnit: e.kind === "run" ? "mi" : "yd",
    deviceMode: null,
    notes: old?.notes || "",
    status: "done",
    updatedAt: new Date().toISOString(),
    prescriptionSnapshot: old?.prescriptionSnapshot || M.clone(e),
    paceReference: e.kind === "run" && vdot ? { value: vdot, source: "Pace reference in use when logged." } : null,
    programVersion: old?.programVersion || program.id,
    provenance: "performed; entered in app",
    load: null, reps: null, seconds: null, distance: null, rpe: null, rir: null,
  };
}
// values: {load, reps, rpe} strength; {distance, time, hr, unit} run.
export function setRecord(store, program, s, e, slot, v, date, vdot) {
  const r = base(store, program, s, e, slot, date, vdot);
  if (e.kind === "run") {
    const plan = runPlan(e, slot.index);
    r.runMetricsVersion = 1;
    r.distanceUnit = v.unit || plan.unit;
    r.distance = num(v.distance) ?? (plan.trial ? 2 : null);
    if (plan.trial) r.distanceUnit = "mi";
    r.seconds = v.time ? parseClock(v.time) : null;
    r.averageHr = num(v.hr);
    r.averagePaceSecondsPerMile = r.seconds && r.distance ? pacePerMile(r.seconds, r.distance, r.distanceUnit) : null;
    if (r.seconds) r.elapsedTimeSource = "recorded";
    if (plan.trial ? !(r.seconds > 0 || r.averageHr > 0) : !(r.seconds > 0 || r.distance > 0 || r.averageHr > 0)) return null;
    return r;
  }
  if (e.custom) {
    r.custom = e.swappedFor ? "swap" : "added";
    r.rir = num(v.rir);
    r.seconds = v.time ? parseClock(v.time) : null;
  }
  r.load = num(v.load);
  r.reps = num(v.reps) ?? (r.load != null || num(v.rpe) != null ? prescribedReps(e, slot.index) : null);
  r.rpe = num(v.rpe);
  if (v.distance != null && v.distance !== "") r.distance = num(v.distance);
  else if (e.kind === "strength" && groupOf(e) === "carry" && r.load != null) {
    r.distance = num(/(\d+)\s*yd/.exec(e.prescription)?.[1]);
  }
  if (e.custom) return r.reps > 0 || r.seconds > 0 || r.distance > 0 ? r : null; // needs reps, time or distance to count
  if (r.load == null && r.reps == null && r.rpe == null) return null;
  return r;
}
// Replace in place: continuous saving must not pile up revisions.
export function put(store, rec) {
  const next = M.clone(store),
    i = next.records.findIndex((r) => r.id === rec.id);
  if (i >= 0) next.records[i] = rec;
  else next.records.push(rec);
  return next;
}
export function ensureSession(store, program, s, date) {
  if (store.records.some((r) => r.id === `session:${s.id}`)) return store;
  return put(store, sessionRecord(store, program, s, "completed", date));
}
// Save one logical set (all sides) or clear it (cleared values mean "no result").
export function saveSet(store, program, s, e, index, v, vdot, date = today(), recordSession = s) {
  let next = store;
  for (const slot of M.setSlots(e).filter((x) => x.index === index)) {
    const rec = setRecord(next, program, s, e, slot, v, date, vdot);
    const old = next.records.find((r) => r.id === `set:${s.id}:${e.id}:${slot.key}`);
    if (rec) next = put(next, rec);
    else if (old) next = put(next, { ...old, status: "skipped", load: null, reps: null, seconds: null, distance: null, rpe: null, averagePaceSecondsPerMile: null, averageHr: null, updatedAt: new Date().toISOString() });
  }
  return next.records.some((r) => r.type === "set" && r.sessionId === s.id && r.status === "done")
    ? ensureSession(next, program, recordSession, date)
    : next;
}
export function valuesOf(store, s, e, index) {
  const r = store.records.find(
    (x) => x.id === `set:${s.id}:${e.id}:${index}${e.unilateral ? "L" : ""}` && x.status === "done",
  );
  if (!r) return {};
  return e.kind === "run"
    ? { distance: r.distance ?? "", time: toClock(r.seconds), hr: r.averageHr ?? "", unit: r.distanceUnit }
    : { load: r.load ?? "", reps: r.reps ?? "", rpe: r.rpe ?? "", distance: r.distance ?? "", rir: r.rir ?? "", time: r.seconds ? toClock(r.seconds) : "" };
}
// Older builds left unfinished work in `drafts`. Promote every checked entry to a final record.
export function promoteDrafts(store, program) {
  if (!store.drafts || !Object.keys(store.drafts).length) return store;
  let next = M.clone(store);
  for (const [sid, d] of Object.entries(store.drafts)) {
    const snap = d.prescriptionSnapshot;
    next = put(next, { ...sessionRecord(next, program, snap, "completed", d.date), prescriptionSnapshot: M.clone(snap), programVersion: d.programVersion });
    for (const [id, v] of Object.entries(d.sets)) {
      if (!v.checked) continue;
      const [exId, slotKey] = id.slice(`set:${sid}:`.length).split(":");
      const e = snap.exercises.find((x) => x.id === exId);
      if (!e || next.records.some((r) => r.id === id)) continue;
      const slot = M.setSlots(e).find((x) => x.key === slotKey);
      if (!slot) continue;
      const rec = setRecord(next, program, snap, e, slot, e.kind === "run"
        ? { distance: v.distance, time: v.elapsedTime || "", hr: v.averageHr, unit: v.distanceUnit }
        : { load: v.load, reps: v.reps, rpe: v.rpe }, v.date || d.date, null);
      if (rec) { rec.programVersion = d.programVersion; next = put(next, rec); }
    }
  }
  delete next.drafts;
  return M.validateStore(next);
}

// ---- Swapped and added work (log-side only; the program file is never changed) ----
// Stored per session in settings["mods:<sessionId>"] = { swaps: {exInstanceId: spec}, added: [spec], extra: {id: n}, different: bool }.
// spec = { id, name, exerciseId, fields: ["load","reps","rpe","rir","distance","time"], sets }  (older specs: logAs "reps" | "dist")
export const FIELDS = [["load", "Weight"], ["reps", "Reps"], ["rpe", "RPE"], ["rir", "RIR"], ["distance", "Distance"], ["time", "Time"]];
export const fieldsOf = (spec) => spec.fields?.length ? spec.fields : spec.logAs === "dist" ? ["load", "distance", "rpe"] : ["load", "reps", "rpe"];
export const slug = (name) => String(name).toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "custom";
export const modsOf = (store, sid) => store.settings?.[`mods:${sid}`] || { swaps: {}, added: [], extra: {}, different: false };
// Added runs: { id, run: <type>, sets, each, eachUnit, rest }. They use the program's own run cards, pace targets and
// record shape, so times, paces and charts work the same as a programmed run. Types with no reps log one block.
export const RUN_TYPES = {
  easy: { label: "Easy run", exerciseId: "easy-running", intensity: "E (current VDOT); conversational" },
  tempo: { label: "Tempo run (continuous)", name: "Tempo run", exerciseId: "tempo-run", intensity: "T (current VDOT) / RPE 6-7" },
  threshold: { label: "Threshold intervals", exerciseId: "cruise-interval", intensity: "T (current VDOT) / RPE 6-7", pace: "T", dose: [4, 5, "min", "1 min easy jog"] },
  interval: { label: "Hard intervals (I pace)", name: "Intervals", exerciseId: "interval-run", intensity: "I (current VDOT) / RPE 8-9", pace: "I", dose: [5, 3, "min", "2 min easy jog"] },
  reps: { label: "Short fast reps (R pace)", name: "Repetitions", exerciseId: "repetition-run", intensity: "R (current VDOT); fast, relaxed", pace: "R", dose: [8, 200, "m", "200 m easy jog"] },
  twomile: { label: "2-mile pace reps", exerciseId: "2-mile-pace-run", intensity: "Current 2-mile pace; even splits", pace: "2M", dose: [6, 400, "m", "400 m easy jog"] },
  trial: { label: "2-mile time trial", exerciseId: "2-mile-time-trial", intensity: "Strong, even pacing" },
  other: { label: "Other run (no pace target)", name: "Run", exerciseId: "other-run", intensity: "" },
};
export function runExercise(spec, sets) {
  const t = RUN_TYPES[spec.run], name = t.name || t.label;
  return {
    id: spec.id, exerciseId: t.exerciseId, name, kind: "run", group: "WORK", added: true, custom: true, reps: Boolean(t.dose),
    sets: t.dose ? sets : 1, prescription: t.dose ? `${sets} x ${spec.each} ${spec.eachUnit}` : spec.run === "trial" ? name : "",
    intensity: t.intensity, rest: t.dose ? spec.rest || "" : "", loadUnit: "lb", unilateral: false,
  };
}
// Starting dose for a rep-type run: this athlete's own programmed one, the latest up to this week, else the next one.
export function runDose(program, athlete, week, type) {
  const t = RUN_TYPES[type];
  if (!t?.dose) return null;
  const seen = [];
  for (const s of program.sessions) if (s.athlete === athlete) for (const e of s.exercises) {
    if (e.kind !== "run" || e.warmup || e.segments || paceType(e) !== t.pace) continue;
    const m = /^(\d+) x (\d+(?:\.\d+)?) (min|sec|m|mi)$/.exec(e.prescription);
    if (m) seen.push({ week: s.week, dose: [Number(m[1]), Number(m[2]), m[3], e.rest === "-" ? "" : e.rest] });
  }
  seen.sort((a, b) => a.week - b.week);
  return (seen.filter((x) => x.week <= week).at(-1) || seen[0])?.dose || t.dose;
}
export function customExercise(spec, sets, from = null) {
  if (spec.run && RUN_TYPES[spec.run]) return runExercise(spec, sets);
  return {
    id: spec.id, exerciseId: spec.exerciseId, name: spec.name, kind: "strength", custom: true, fields: fieldsOf(spec),
    sets, prescription: "", intensity: "", rest: "", loadUnit: "lb", unilateral: false, group: "",
    ...(from ? { swappedFor: from.name, swappedForId: from.exerciseId, swapRx: [from.prescription, from.intensity].filter(Boolean).join(" · ") } : { added: true }),
  };
}
export function applyMods(store, s) {
  const m = modsOf(store, s.id);
  if (!Object.keys(m.swaps || {}).length && !(m.added || []).length && !m.different && !m.status) return s;
  const out = { ...s, different: Boolean(m.different), include: m.include || [], status: m.status || "" };
  out.exercises = s.exercises.map((e) => {
    const sw = m.swaps?.[e.id];
    return sw ? customExercise(sw, (sw.sets || e.sets) + (m.extra?.[sw.id] || 0), e) : e;
  });
  for (const a of m.added || []) if (!out.exercises.some((x) => x.id === a.id)) out.exercises.push(customExercise(a, a.sets + (m.extra?.[a.id] || 0)));
  return out;
}
export function setMods(store, sid, fn) {
  const next = M.clone(store);
  const m = M.clone(modsOf(store, sid));
  m.swaps ||= {}; m.added ||= []; m.extra ||= {}; m.include ||= [];
  fn(m);
  next.settings[`mods:${sid}`] = m;
  return next;
}
// Mark a custom exercise's logged sets as not done (used when an added exercise is removed).
export function dropSets(store, sid, exId) {
  const next = M.clone(store);
  for (const r of next.records) if (r.type === "set" && r.id.startsWith(`set:${sid}:${exId}:`) && r.status === "done") Object.assign(r, { status: "skipped", load: null, reps: null, rpe: null, distance: null, seconds: null, averagePaceSecondsPerMile: null, averageHr: null, updatedAt: new Date().toISOString() });
  return next;
}
// Names for autocomplete: everything already in the programs plus anything swapped or added before.
export function exerciseNames(store, blocks) {
  const names = new Map();
  for (const r of store.records) if (r.custom && r.prescriptionSnapshot?.name) names.set(r.prescriptionSnapshot.name.toLowerCase(), r.prescriptionSnapshot.name);
  for (const b of blocks) for (const s of b.program?.sessions || []) for (const e of s.exercises) if (!e.warmup && e.kind !== "run") names.set(e.name.toLowerCase(), e.name);
  return [...names.values()].sort();
}

// Day status for review: "" = done (the default; programmed means done) or "skipped" (not done).
export const DAY_STATUS = [["", "Done"], ["skipped", "Not done"]];
export const dayStatus = (store, sid) => modsOf(store, sid).status || "";
export const isWorkDay = (s) => !s.restDay && s.exercises.some((e) => !e.warmup);
// A session with tracked work (runs, main lifts, anything you chose to track; optional work aside) and nothing
// logged 2+ days after its programmed day counts as not done. Untracked-only days keep "programmed means done".
// Logging late, or picking Done (status "done"), overrides it.
// Days that are not held against anyone: a planned pause (blocks.json "pauses"), or days past the start of the
// next block. Returns the reason, or "". Anything logged on such a day still counts as training.
export function excused(store, blocks, block, date) {
  if (!date) return "";
  const pause = (block.pauses || []).find((p) => date >= p.from && date <= p.to);
  if (pause) return pause.label;
  const start = startDate(store, block);
  return blocks.some((b) => b.id !== block.id && startDate(store, b) > start && startDate(store, b) <= date) ? `${block.title} has ended` : "";
}
export const hasLog = (store, sid) => store.records.some((r) => r.type === "set" && r.status === "done" && r.sessionId === sid);
export function missedByLog(store, s, plannedDate, todayISO = today()) {
  if (!plannedDate || modsOf(store, s.id).status) return false;
  const limit = new Date(`${todayISO}T12:00:00`); limit.setDate(limit.getDate() - 2);
  if (plannedDate > limit.toISOString().slice(0, 10)) return false;
  const work = applyMods(store, s).exercises.filter((e) => !e.warmup && !isOptional(e) && isTracked(store, s.athlete, e));
  if (!work.length) return false;
  return !store.records.some((r) => r.type === "set" && r.status === "done" && r.sessionId === s.id);
}
