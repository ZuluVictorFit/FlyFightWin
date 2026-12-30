import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as L from "../src/live.js";
import * as M from "../src/model.js";
import * as C from "../src/calculations.js";
import { buildCards, trainingDays } from "../src/progress.js";
const read = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
const p1 = read("program.json"), p2 = read("block2.json"), meta = read("blocks.json").blocks;
const blocks = meta.map((b, i) => ({ ...b, program: [p1, p2][i] }));
const empty = () => ({ schema: 3, migrationVersion: 1, records: [], imports: [], conflicts: [], revisions: [], settings: {} });
const find = (p, w, d, a) => p.sessions.find((s) => s.week === w && s.day === d && s.athlete === a);
const wed = find(p1, 7, "Wednesday", "z");
const add = (st, s, spec) => L.setMods(st, s.id, (m) => { m.different = true; m.added.push({ id: `add-${m.added.length}`, sets: 1, ...spec }); });
const get = (st, s, i = 0) => L.applyMods(st, s).exercises.find((e) => e.id === `add-${i}`);

test("starting dose comes from the athlete's own program", () => {
  assert.deepEqual(L.runDose(p1, "z", 7, "threshold").slice(0, 3), [3, 6, "min"]);
  assert.deepEqual(L.runDose(p1, "z", 7, "twomile"), [3, 800, "m", "2 min 30 sec easy jog"]);
  assert.deepEqual(L.runDose(p2, "h", 1, "threshold"), [3, 5, "min", "90 sec easy jog"]);
  assert.deepEqual(L.runDose(p2, "z", 1, "reps"), [8, 200, "m", "200 m easy jog"]); // not in Block 2 as a stand-alone run: default
  assert.equal(L.runDose(p1, "z", 7, "easy"), null);
});
test("every run type gives the right card, pace target and rep plan", () => {
  const want = { easy: "E", tempo: "T", threshold: "T", interval: "I", reps: "R", twomile: "2M", trial: null, other: null };
  for (const [run, pace] of Object.entries(want)) {
    const st = add(empty(), wed, { run, sets: 3, each: 400, eachUnit: "m" }), e = get(st, wed);
    assert.equal(L.paceType(e), pace, run);
    assert.equal(L.isTracked(st, "z", e), true);
    assert.equal(e.sets, L.RUN_TYPES[run].dose ? 3 : 1);
    assert.equal(Boolean(L.paceLines(45, e).length), Boolean(pace), run);
  }
  assert.equal(L.runPlan(get(add(empty(), wed, { run: "trial" }), wed)).trial, true);
});
test("intervals on a lift day save, count the day, and reach the fitness chart; the plan is untouched", () => {
  const before = JSON.stringify(wed);
  let st = add(empty(), wed, { run: "interval", sets: 4, each: 3, eachUnit: "min", rest: "2 min jog" });
  const e = get(st, wed);
  assert.equal(e.prescription, "4 x 3 min");
  for (let i = 0; i < 4; i++) st = L.saveSet(st, p1, L.applyMods(st, wed), e, i, { distance: "0.44", time: "3:00", hr: "170", unit: "mi" }, 45, "2026-12-30", wed);
  M.validateStore(st);
  assert.equal(st.records.filter((r) => r.type === "set").length, 4);
  assert.ok(st.records.every((r) => !r.custom));
  const c = buildCards(st, blocks, "z", "all", meta[0].id, "2026-12-31").find((x) => x.key === "run:fitness");
  assert.equal(c.pts.length, 1);
  assert.match(c.pts[0].sets[0], /^I pace · 4 ×/);
  assert.equal(trainingDays(st, blocks, "z", "all", meta[0].id, "2026-12-31").different, 1); // counts, even in the deload
  assert.equal(JSON.stringify(wed), before);
  // removing it clears the numbers and the chart point
  st = L.setMods(L.dropSets(st, wed.id, e.id), wed.id, (m) => { m.added = []; });
  M.validateStore(st);
  assert.ok(!buildCards(st, blocks, "z", "all", meta[0].id, "2026-12-31").some((x) => x.key === "run:fitness"));
});
test("two added runs in one day keep their own type", () => {
  let st = add(add(empty(), wed, { run: "threshold", sets: 2, each: 1, eachUnit: "mi" }), wed, { run: "easy" });
  const s = L.applyMods(st, wed), [t, e] = [get(st, wed, 0), get(st, wed, 1)];
  st = L.saveSet(st, p1, s, t, 0, { distance: 1609, time: "7:10", unit: "m" }, 45, "2026-12-30", wed);
  st = L.saveSet(st, p1, s, e, 0, { distance: "3", time: "27:00", unit: "mi" }, 45, "2026-12-30", wed);
  M.validateStore(st);
  const cards = buildCards(st, blocks, "z", "all", meta[0].id, "2026-12-31");
  assert.match(cards.find((x) => x.key === "run:fitness").pts[0].sets[0], /T pace · 1 × 1 mi · avg 7:10/);
  assert.equal(cards.find((x) => x.key === "run:easy").pts[0].w, 540);
});
test("an easy run added on a day that already has one stays separate from it", () => {
  const thu = find(p2, 1, "Thursday", "z");
  let st = add(empty(), thu, { run: "easy" });
  const s = L.applyMods(st, thu);
  st = L.saveSet(st, p2, s, get(st, thu), 0, { distance: "2", time: "18:00", unit: "mi" }, 45, "2027-01-07", thu);
  st = L.saveSet(st, p2, s, s.exercises.find((e) => e.group === "RUN"), 0, { distance: "4", time: "36:00", unit: "mi" }, 45, "2027-01-07", thu);
  assert.equal(st.records.filter((r) => r.type === "set").length, 2);
});
test("an added 2-mile time trial updates Block 2 paces", () => {
  const w1 = find(p2, 1, "Wednesday", "z");
  let st = add(empty(), w1, { run: "trial" });
  st = L.saveSet(st, p2, L.applyMods(st, w1), get(st, w1), 0, { time: "13:20" }, 45, "2027-01-06", w1);
  assert.equal(C.activeReference(st, "z", p2.paceDefaults).value, C.vdot(3218.69, 800));
});
