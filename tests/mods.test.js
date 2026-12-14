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
  assert.equal(st.records.find((r) => r.type === "set").reps, null); // never invent reps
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
