import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as L from "../src/live.js";
import * as C from "../src/calculations.js";
import { trainingDays, optionalSummary } from "../src/progress.js";
import { targetLine } from "../src/targets.js";
const read = (f) => JSON.parse(fs.readFileSync(`data/${f}`, "utf8"));
const blocks = read("blocks.json").blocks.map((b) => ({ ...b, program: read(b.file) }));
const [b1, b2] = blocks;
const empty = () => ({ records: [], settings: {} });
const set = (sid, exerciseId, extra) => ({ type: "set", status: "done", athlete: sid.slice(-1), sessionId: sid, id: `set:${sid}:x:0`, slot: 0, exerciseId, ...extra });
const listed = (store, a, today) => trainingDays(store, blocks, a, "all", b1.id, today).skippedList;

test("Block 2 starts Jan 4 and is the open block from that day", () => {
  assert.equal(L.startDate(empty(), b2), "2027-01-04");
  assert.equal(L.activeBlock(empty(), blocks, "2027-01-03").id, b1.id);
  assert.equal(L.activeBlock(empty(), blocks, "2027-01-04").id, b2.id);
  assert.deepEqual(L.todaySlot(empty(), b2, 8, "2027-01-12"), { week: 2, day: "Tuesday" });
});
test("holiday deload and Block 1's cut-off Week 8 are never counted as missed", () => {
  for (const a of ["z", "h"]) {
    const list = listed(empty(), a, "2027-01-15");
    assert.ok(list.some((x) => /^Dec 22/.test(x)) && list.some((x) => /^Dec 23/.test(x)), "days before the deload still count");
    assert.ok(!list.some((x) => /^Dec (2[4-9]|3\d)|^Jan [1-3] /.test(x)), list.join());
    assert.ok(!list.some((x) => /W8/.test(x)), list.join());
    assert.ok(list.some((x) => /^Jan 4 \(W1 Mon/.test(x)), "Block 2 counts from its first day");
  }
  const st = L.setMods(empty(), `${b1.id}:w6-thursday-z`, (m) => { m.status = "skipped"; }); // marked Not done before the deload was set
  assert.ok(!listed(st, "z", "2027-01-15").some((x) => /Dec 24/.test(x)));
  assert.ok(optionalSummary(empty(), blocks, "z", "all", b1.id, "2027-01-15").every((o) => o.done === 0));
});
test("work logged during the deload still counts as a training day", () => {
  const base = trainingDays(empty(), blocks, "z", "all", b1.id, "2027-01-03");
  const st = { ...empty(), records: [set(`${b1.id}:w7-wednesday-z`, "reverse-ssb-squat", { load: 200, reps: 3 })] };
  const got = trainingDays(st, blocks, "z", "all", b1.id, "2027-01-03");
  assert.deepEqual([got.total - base.total, got.done - base.done, got.skipped - base.skipped], [1, 1, 0]);
});
test("the Week 2 trial resets paces for both, even past Zack's old baseline pin; a half-typed time does not", () => {
  const settings = { "pace:z": "program", "pace:z:referenceRevision": "z-two-mile-baseline-2026-11", "pace:h": "", "pace:h:referenceRevision": "h-two-mile-baseline-2026-11" };
  const trial = (a, seconds) => ({ settings, records: [set(`${b2.id}:w2-tuesday-${a}`, "2-mile-time-trial", { variant: "2-mile-time-trial", distance: 2, distanceUnit: "mi", seconds, date: "2027-01-12" })] });
  const v = (a, st) => C.activeReference(st, a, b2.program.paceDefaults).value;
  assert.ok(Math.abs(v("z", { settings, records: [] }) - 44.79) < 0.01);
  assert.ok(Math.abs(v("h", { settings, records: [] }) - 25.64) < 0.01);
  assert.ok(Math.abs(v("z", trial("z", 805)) - C.vdot(3218.69, 805)) < 1e-9 && v("z", trial("z", 805)) > 45);
  assert.ok(Math.abs(v("h", trial("h", 1260)) - C.vdot(3218.69, 1260)) < 1e-9);
  assert.ok(Math.abs(v("z", trial("z", 13)) - 44.79) < 0.01);
  assert.ok(Math.abs(C.activeReference(trial("z", 805), "z", b1.program.paceDefaults).value - 44.79) < 0.01); // Block 1 view unchanged
});
test("a deadlift or front squat top set logged this week feeds Hannah's Block 2 loads", () => {
  const s = b2.program.sessions.find((x) => x.id === `${b2.id}:w1-wednesday-h`), opt = { ...b2, weeks: 8 };
  const line = (st, id) => targetLine(st, blocks, opt, s, s.exercises.find((e) => e.exerciseId === id));
  assert.match(line(empty(), "front-squat"), /No e1RM/);
  const st = { ...empty(), records: [
    set(`${b1.id}:w7-wednesday-h`, "conventional-barbell-deadlift", { load: 135, reps: 3, rpe: 7 }),
    set(`${b1.id}:w7-friday-h`, "front-squat", { load: 75, reps: 3, rpe: 8, custom: "added" })] };
  assert.match(line(st, "front-squat"), /^Target \(e1RM 87\): top 70 /);
  assert.match(line(st, "conventional-deadlift-emom"), /^Target \(e1RM 161\): 115 lb$/);
});
