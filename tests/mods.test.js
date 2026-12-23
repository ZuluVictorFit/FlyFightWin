import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../src/live.js";
import * as M from "../src/model.js";
import { buildCards } from "../src/progress.js";
const prog = JSON.parse(readFileSync(new URL("../data/program.json", import.meta.url)));
const blocks = [{ id: "athletic-strength-8", title: "Block 1", start: "2026-11-16", program: prog }];
const empty = () => ({ ...M.emptyData?.() ?? { schema: 3, migrationVersion: 1, records: [], imports: [], conflicts: [], revisions: [], settings: {} } });
const fri = prog.sessions.find((s) => s.athlete === "z" && s.week === 1 && s.day === "Friday");
const clean = fri.exercises.find((e) => e.exerciseId === "hang-power-clean");
test("swap replaces one exercise for one session only; program file untouched", () => {
  const before = JSON.stringify(prog);
  let st = L.setMods(empty(), fri.id, (m) => { m.swaps[clean.id] = { id: `sw-${clean.id}`, name: "Sandbag squat triple extension", exerciseId: "sandbag-squat-triple-extension", logAs: "reps" }; });
  const s = L.applyMods(st, fri);
  const sw = s.exercises.find((e) => e.id === `sw-${clean.id}`);
  assert.equal(sw.swappedFor, "Hang power clean");
  assert.equal(sw.sets, clean.sets);
  assert.ok(!s.exercises.some((e) => e.id === clean.id));
  assert.equal(JSON.stringify(prog), before);
  const fri2 = prog.sessions.find((x) => x.athlete === "z" && x.week === 2 && x.day === "Friday");
  assert.equal(L.applyMods(st, fri2), fri2); // next week unchanged
  // log on the swap; session snapshot stays the planned session
  st = L.saveSet(st, prog, s, sw, 0, { load: "150", reps: "3", rpe: "7" }, null, "2026-11-20", fri);
  M.validateStore(st);
  const rec = st.records.find((r) => r.type === "set");
  assert.deepEqual([rec.exerciseId, rec.load, rec.reps, rec.custom], ["sandbag-squat-triple-extension", 150, 3, "swap"]);
  assert.ok(!st.records.find((r) => r.type === "session").prescriptionSnapshot.exercises.some((e) => e.custom));
  // progress: the swap gets its own card in the added group; the clean card notes the swap
  const recs = [...st.records, { type: "set", status: "done", athlete: "z", sessionId: "athletic-strength-8:w2-friday-z", exerciseId: "hang-power-clean", slot: 0, load: 195, reps: 2, rpe: 7, id: "x" }];
  const cards = buildCards({ ...st, records: recs }, blocks, "z", "all", "x");
  assert.deepEqual(cards.map((c) => [c.key, !!c.added]), [["hang-power-clean", false], ["sandbag-squat-triple-extension", true]]);
  assert.deepEqual(cards[0].swapped, ["2026-11-20"]);
});
test("added exercise: own sets, no stand-in reps, extra sets, remove drops its logs", () => {
  let st = L.setMods(empty(), fri.id, (m) => { m.added.push({ id: "add-1", name: "Tricep rope pushdown", exerciseId: "tricep-rope-pushdown", logAs: "reps", sets: 2 }); });
  let s = L.applyMods(st, fri);
  const add = s.exercises.at(-1);
  assert.deepEqual([add.added, add.sets, L.isTracked(st, "z", add), L.prescribedReps(add, 0)], [true, 2, true, null]);
  st = L.saveSet(st, prog, s, add, 0, { load: "50" }, null, "2026-11-20", fri);
  assert.equal(st.records.filter((r) => r.type === "set").length, 0); // weight alone is not a set, and reps are never invented
  st = L.saveSet(st, prog, s, add, 0, { load: "50", reps: "15" }, null, "2026-11-20", fri);
  st = L.setMods(st, fri.id, (m) => { m.extra["add-1"] = 1; });
  assert.equal(L.applyMods(st, fri).exercises.at(-1).sets, 3);
  st = L.setMods(L.dropSets(st, fri.id, "add-1"), fri.id, (m) => { m.added = []; });
  assert.ok(st.records.filter((r) => r.type === "set").every((r) => r.status === "skipped"));
  assert.equal(L.applyMods(st, fri).exercises.length, fri.exercises.length);
});
test("different workout flag, distance logging, and names for autocomplete", () => {
  let st = L.setMods(empty(), fri.id, (m) => { m.different = true; m.added.push({ id: "add-2", name: "Farmer carry", exerciseId: "farmer-carry", logAs: "dist", sets: 1 }); });
  const s = L.applyMods(st, fri);
  assert.equal(s.different, true);
  st = L.saveSet(st, prog, s, s.exercises.at(-1), 0, { load: "200", distance: "40", rpe: "8" }, null, "2026-11-20", fri);
  const r = st.records.find((x) => x.type === "set");
  assert.deepEqual([r.load, r.distance, r.reps], [200, 40, null]);
  assert.ok(L.exerciseNames(st, blocks).includes("Farmer carry"));
  assert.ok(L.exerciseNames(st, blocks).includes("Hang power clean"));
});
test("optional work: Did it saves a no-number completion; numbers tick it; summary counts it", async () => {
  const { optionalSummary } = await import("../src/progress.js");
  const wed = prog.sessions.find((s) => s.athlete === "z" && s.week === 1 && s.day === "Wednesday");
  const roller = wed.exercises.find((e) => L.isOptional(e) && /roller/i.test(e.name)), press = wed.exercises.find((e) => e.exerciseId === "leg-press-optional");
  assert.ok(roller && press && !wed.exercises.filter((e) => !L.isOptional(e)).some((e) => /optional/i.test(e.name)));
  let st = L.markDone(empty(), prog, wed, roller, true, "2026-11-18");
  M.validateStore(st);
  const rec = st.records.find((r) => r.type === "set");
  assert.deepEqual([rec.completed, rec.load, rec.reps, rec.status], [true, null, null, "done"]);
  assert.equal(L.didIt(st, wed, roller), true);
  assert.equal(L.hasNumbers(st, wed, roller), false);
  st = L.saveSet(st, prog, wed, press, 0, { load: "315", reps: "10" }, null, "2026-11-18");
  assert.equal(L.didIt(st, wed, press), true);
  assert.equal(L.hasNumbers(st, wed, press), true);
  const sum = optionalSummary(st, blocks, "z", "all", "x", "2026-11-25");
  assert.deepEqual(sum.find((o) => /roller/i.test(o.name)), { name: roller.name.replace(/\s*\(optional\)/i, ""), done: 1, planned: 2 });
  st = L.markDone(st, prog, wed, roller, false);
  assert.equal(L.didIt(st, wed, roller), false);
});

test("custom fields: track only what you pick; time and RIR saved; reps, distance or time required", () => {
  let st = L.setMods(empty(), fri.id, (m) => { m.swaps[clean.id] = { id: `sw-${clean.id}`, name: "Hanging leg raise", exerciseId: "hanging-leg-raise", fields: ["reps", "rir"] }; m.added.push({ id: "add-9", name: "Plank", exerciseId: "plank", fields: ["time"], sets: 1 }); });
  const s = L.applyMods(st, fri);
  const lr = s.exercises.find((e) => e.id === `sw-${clean.id}`), pl = s.exercises.at(-1);
  assert.deepEqual([lr.fields, pl.fields], [["reps", "rir"], ["time"]]);
  st = L.saveSet(st, prog, s, lr, 0, { reps: "12", rir: "2" }, null, "2026-11-20", fri);
  st = L.saveSet(st, prog, s, pl, 0, { time: "1:30" }, null, "2026-11-20", fri);
  st = L.saveSet(st, prog, s, lr, 1, { rir: "1" }, null, "2026-11-20", fri); // RIR alone is not a set
  M.validateStore(st);
  const recs = st.records.filter((r) => r.type === "set");
  assert.deepEqual(recs.map((r) => [r.exerciseId, r.load, r.reps, r.rir, r.seconds]), [["hanging-leg-raise", null, 12, 2, null], ["plank", null, null, null, 90]]);
  assert.deepEqual(L.fieldsOf({ logAs: "dist" }), ["load", "distance", "rpe"]); // older swaps keep working
});
test("day status: done by default; not done is stored per session and counted", async () => {
  const { trainingDays, optionalSummary } = await import("../src/progress.js");
  const wed = prog.sessions.find((s) => s.athlete === "z" && s.week === 1 && s.day === "Wednesday");
  assert.equal(L.dayStatus(empty(), fri.id), "");
  let st = L.setMods(empty(), fri.id, (m) => { m.status = "skipped"; });
  M.validateStore(st);
  assert.equal(L.applyMods(st, fri).status, "skipped");
  for (const s of prog.sessions.filter((x) => x.athlete === "z" && x.week === 1 && x !== fri)) st = L.setMods(st, s.id, (m) => { m.status ||= "done"; }); // isolate from the no-log rule
  const d = trainingDays(st, blocks, "z", "all", "x", "2026-11-22");
  assert.deepEqual([d.total, d.skipped, d.done], [6, 1, 5]); // W1: Mon-Sat training, Sun rest
  assert.deepEqual(L.DAY_STATUS.map((x) => x[1]), ["Done", "Not done"]);
  assert.match(d.skippedList[0], /W1 Fri/);
  // optional work on a skipped day does not count against you
  const opt = optionalSummary(L.setMods(empty(), wed.id, (m) => { m.status = "skipped"; }), blocks, "z", "all", "x", "2026-11-22");
  assert.ok(opt.every((o) => o.planned === 0 || !/roller/i.test(o.name)));
});
test("tracked session with no log 2+ days later counts as not done; untracked-only days and late logs do not", async () => {
  const { trainingDays } = await import("../src/progress.js");
  const tue = prog.sessions.find((s) => s.athlete === "z" && s.week === 1 && s.day === "Tuesday"); // tracked run
  assert.equal(L.missedByLog(empty(), tue, "2026-11-17", "2026-11-18"), false); // within 2 days
  assert.equal(L.missedByLog(empty(), tue, "2026-11-17", "2026-11-19"), true);
  const d = trainingDays(empty(), blocks, "z", "all", "x", "2026-11-22");
  assert.ok(d.skippedList.some((x) => /W1 Tue, no log/.test(x)));
  // a late log clears it
  let st = L.saveSet(empty(), prog, tue, tue.exercises.find((e) => e.kind === "run" && !e.warmup), 0, { distance: "0.66", hr: "160" }, 44.8, "2026-11-17");
  assert.equal(L.missedByLog(st, tue, "2026-11-17", "2026-11-25"), false);
  // picking Done overrides it
  st = L.setMods(empty(), tue.id, (m) => { m.status = "done"; });
  assert.equal(L.missedByLog(st, tue, "2026-11-17", "2026-11-25"), false);
  // a day whose only tracked work is turned off keeps programmed-means-done
  const off = { records: [], settings: { "track:z:runs": "off" } };
  assert.equal(L.missedByLog(off, tue, "2026-11-17", "2026-11-25"), false);
});
