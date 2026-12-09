import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as M from "../src/model.js";
import * as L from "../src/live.js";
const program = JSON.parse(fs.readFileSync("data/program.json", "utf8"));
const store = () => M.readStore({ getItem: () => null, setItem() {} });
const sess = (id) => program.sessions.find((s) => s.id === id);
const ex = (s, id) => s.exercises.find((e) => e.id === id);
test("tracking defaults: runs and main lifts on, accessories and bodyweight off", () => {
  const st = store(), s = sess("athletic-strength-8:w4-monday-z");
  assert.equal(L.isTracked(st, "z", ex(s, "b-barbell-z-press")), true);
  assert.equal(L.isTracked(st, "z", ex(s, "c1-incline-dumbbell-bench")), false);
  assert.equal(L.isTracked(st, "z", ex(s, "e-regular-push-up")), false);
  assert.equal(L.isTracked(st, "z", ex(s, "d2-ab-wheel-rollout")), false);
  const t = sess("athletic-strength-8:w4-tuesday-z");
  assert.equal(L.isTracked(st, "z", ex(t, "work-interval-repetition-run")), true);
  assert.equal(L.isTracked(st, "z", ex(t, "prep-relaxed-strides")), false);
  assert.equal(L.isTracked(st, "z", ex(t, "wu-easy-running")), false);
});
test("toggles override defaults per group and per exercise", () => {
  const st = store(), s = sess("athletic-strength-8:w4-monday-z"), inc = ex(s, "c1-incline-dumbbell-bench");
  st.settings["track:z:upper"] = "on";
  assert.equal(L.isTracked(st, "z", inc), true);
  st.settings["trackx:z:incline-dumbbell-bench"] = "off";
  assert.equal(L.isTracked(st, "z", inc), false);
});
test("every edit is final and overwrites; clearing leaves no fake data", () => {
  let st = store();
  const s = sess("athletic-strength-8:w4-monday-z"), e = ex(s, "b-barbell-z-press");
  st = L.saveSet(st, program, s, e, 0, { load: "135", rpe: "8" }, 44.8, "2026-12-07");
  st = L.saveSet(st, program, s, e, 0, { load: "140", rpe: "8" }, 44.8, "2026-12-07");
  const sets = st.records.filter((r) => r.type === "set" && r.status === "done");
  assert.equal(sets.length, 1);
  assert.equal(sets[0].load, 140);
  assert.equal(sets[0].reps, 5);
  assert.ok(st.records.some((r) => r.id === `session:${s.id}`));
  st = L.saveSet(st, program, s, e, 0, { load: "", rpe: "" }, 44.8);
  assert.equal(st.records.filter((r) => r.type === "set" && r.status === "done").length, 0);
});
test("run entry derives average pace; interval reps use rep distance", () => {
  let st = store();
  const s = sess("athletic-strength-8:w4-tuesday-z"), e = ex(s, "work-interval-repetition-run");
  st = L.saveSet(st, program, s, e, 0, { time: "0:48", distance: 200, unit: "m" }, 44.8, "2026-12-08");
  const r = st.records.find((x) => x.type === "set" && x.status === "done");
  assert.equal(r.seconds, 48);
  assert.equal(r.averagePaceSecondsPerMile, Math.round(48 / (200 / 1609.34)));
});
test("pace line pairs pace with RPE", () => {
  const s = sess("athletic-strength-8:w4-tuesday-z");
  const line = L.paceLine(44.786, ex(s, "work-interval-repetition-run"));
  assert.match(line, /^R 6:2\d \/mi · 0:4\d per 200 m · /);
});
test("pace engine matches Daniels Table 3.2 within a few seconds at VDOT 45 and 50", async () => {
  const C = await import("../src/calculations.js");
  // Sanity bounds around Daniels threshold pace at VDOT 45 and 50 (full table check lives in running.test.js)
  const t45 = C.pace(45, "T"), t50 = C.pace(50, "T");
  assert.ok(t45 > 430 && t45 < 460, String(t45));
  assert.ok(t50 > 390 && t50 < 420, String(t50));
});

test("time-based reps log distance per rep; HR-only and empty trial rows behave", () => {
  let st = store();
  const s = sess("athletic-strength-8:w3-tuesday-z");
  const e = ex(s, "work-interval-repetition-run");
  st = L.saveSet(st, program, s, e, 2, { distance: 200, time: "0:40", unit: "m" }, 44.8, "2026-12-08");
  st = L.saveSet(st, program, s, e, 3, { hr: "170" }, 44.8, "2026-12-08");
  const done = st.records.filter((r) => r.type === "set" && r.status === "done");
  assert.equal(done.length, 2);
  assert.equal(done.find((r) => r.slot === 3).averageHr, 170);
  st = L.saveSet(st, program, s, e, 3, { hr: "" }, 44.8);
  assert.equal(st.records.filter((r) => r.type === "set" && r.status === "done").length, 1);
});
test("unfinished drafts become real records (ids contain a colon in the session id)", () => {
  const st = store(), s = sess("athletic-strength-8:w3-monday-z"), e = ex(s, "b-barbell-z-press");
  st.drafts = {
    [s.id]: {
      date: "2026-12-01", programVersion: program.id, prescriptionSnapshot: M.clone(s),
      sets: { [`set:${s.id}:${e.id}:0`]: { checked: true, load: "135", reps: "5", rpe: "8", date: "2026-12-01" } },
    },
  };
  const out = L.promoteDrafts(st, program);
  const r = out.records.find((x) => x.type === "set" && x.status === "done");
  assert.ok(r, "set record created");
  assert.equal(r.exerciseId, "barbell-z-press");
  assert.equal(r.load, 135);
  assert.equal(out.drafts, undefined);
});

test("clockMask builds m:ss from digits typed on the numeric keypad", async () => {
  const { clockMask } = await import("../src/live.js");
  assert.equal(clockMask("7"), "0:07");
  assert.equal(clockMask("74"), "0:74");
  assert.equal(clockMask("745"), "7:45");
  assert.equal(clockMask("1230"), "12:30");
  assert.equal(clockMask("7:45"), "7:45");
  assert.equal(clockMask(""), "");
  assert.equal(clockMask("a"), "");
});
