import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { targetLine, e1rmOf, round5 } from "../src/targets.js";
const b2 = JSON.parse(readFileSync(new URL("../data/block2.json", import.meta.url)));
const blocks = [{ id: "athletic-strength-8" }, { id: "athletic-strength-8-block2" }];
const block = { ...blocks[1], weeks: 8 };
const ex = (a, w, day, id) => {
  const s = b2.sessions.find((x) => x.athlete === a && x.week === w && x.day === day);
  return [s, s.exercises.find((e) => e.exerciseId === id)];
};
const rec = (athlete, sessionId, exerciseId, load, reps, rpe) => ({ type: "set", status: "done", athlete, sessionId, exerciseId, load, reps, rpe });
test("e1RM uses the RTS chart and rejects missing RPE or off-chart RPE", () => {
  assert.ok(Math.abs(e1rmOf(rec("z", "x", "y", 300, 5, 7)) - 300 / 0.786) < 0.1);
  assert.equal(e1rmOf(rec("z", "x", "y", 300, 5, null)), null);
  assert.equal(e1rmOf(rec("z", "x", "y", 300, 5, 5)), null);
  assert.equal(round5(237.4), 235);
});
test("SSB squat week 1 is by RPE, weeks 2-4 come from week 1 top set (highest), no decimals", () => {
  const store = { records: [] };
  const [s1, e1] = ex("z", 1, "Wednesday", "ssb-squat");
  assert.match(targetLine(store, blocks, block, s1, e1), /Load by RPE/);
  store.records.push(rec("z", "athletic-strength-8-block2:w1-wednesday-z", "ssb-squat", 300, 5, 7), rec("z", "athletic-strength-8-block2:w1-wednesday-z", "ssb-squat", 290, 5, 7));
  const m = 300 / 0.786;
  const [s2, e2] = ex("z", 2, "Wednesday", "ssb-squat");
  assert.equal(targetLine(store, blocks, block, s2, e2), `Target (e1RM ${Math.round(m)}): top ${round5(m * 0.82)} · back-offs ${round5(m * 0.77)} lb`);
  // Reverse SSB from block 1 must not feed SSB squat
  store.records.length = 0;
  store.records.push(rec("z", "athletic-strength-8:w3-wednesday-z", "reverse-ssb-squat", 250, 3, 8));
  assert.match(targetLine(store, blocks, block, s2, e2), /No e1RM/);
});
test("front squat and deadlift use last block's highest top set; week 8 rebases on this block", () => {
  const store = { records: [rec("h", "athletic-strength-8:w2-wednesday-h", "front-squat", 150, 5, 8), rec("h", "athletic-strength-8:w3-wednesday-h", "front-squat", 155, 5, 8)] };
  const [s, e] = ex("h", 1, "Wednesday", "front-squat");
  const m = 155 / 0.811;
  assert.equal(targetLine(store, blocks, block, s, e), `Target (e1RM ${Math.round(m)}): top ${round5(m * 0.78)} · back-offs ${round5(m * 0.74)} lb`);
  const [s8, e8] = ex("h", 8, "Wednesday", "front-squat");
  assert.match(targetLine(store, blocks, block, s8, e8), /No e1RM/);
  store.records.push(rec("h", "athletic-strength-8-block2:w4-wednesday-h", "front-squat", 175, 2, 8));
  const m8 = 175 / 0.892;
  assert.equal(targetLine(store, blocks, block, s8, e8), `Target (e1RM ${Math.round(m8)}): ${round5(m8 * 0.75)} lb`);
});
test("strict press pairs and EMOM deadlift", () => {
  const store = { records: [rec("z", "athletic-strength-8-block2:w1-monday-z", "barbell-strict-press", 115, 2, 7), rec("z", "athletic-strength-8:w2-wednesday-z", "conventional-barbell-deadlift", 400, 3, 8)] };
  const [s, e] = ex("z", 2, "Monday", "barbell-strict-press");
  const m = 115 / 0.9 / 1;
  assert.match(targetLine(store, blocks, block, s, e), /^Target \(e1RM \d+\): 6s \d+ · 4s \d+ · 2s \d+ lb$/);
  const [sd, ed] = ex("z", 1, "Wednesday", "conventional-deadlift-emom");
  assert.match(targetLine(store, blocks, block, sd, ed), /^Target \(e1RM \d+\): \d+ lb$/);
});
test("rows with no percent prescription get no target", () => {
  const [s, e] = ex("z", 1, "Monday", "weighted-chin-up");
  assert.equal(targetLine({ records: [] }, blocks, block, s, e), "");
});

test("RPE-prescribed top sets get a range from the highest of the last 4 logged top sets", async () => {
  const { readFileSync } = await import("node:fs");
  const p1 = JSON.parse(readFileSync(new URL("../data/program.json", import.meta.url)));
  const s = p1.sessions.find((x) => x.week === 4 && x.day === "Wednesday" && x.athlete === "z");
  const e = s.exercises.find((x) => x.group === "C");
  assert.equal(e.exerciseId, "conventional-barbell-deadlift");
  assert.match(e.intensity, /RPE 7-8/);
  const r = (sid, load, reps, rpe, slot = 0, date = "2026-11-18") => ({ ...rec("z", sid, "conventional-barbell-deadlift", load, reps, rpe), slot, date });
  assert.match(targetLine({ records: [] }, blocks, block, s, e), /No top set logged yet/);
  const store = { records: [r("athletic-strength-8:w1-wednesday-z", 400, 3, 8), r("athletic-strength-8:w1-wednesday-z", 360, 3, null, 1), r(s.id, 999, 1, 10)] };
  const m = 400 / 0.863; // RPE 8 x 3
  const [lo, hi] = [round5((m * 83.7) / 100), round5((m * 86.3) / 100)]; // RPE 7-8 x 3, today's own session ignored
  assert.equal(targetLine(store, blocks, block, s, e), `Top set range (e1RM ${Math.round(m)}): ${lo}–${hi} lb`);
});
