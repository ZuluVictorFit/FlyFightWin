import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCards, trend, chartSvg, readout } from "../src/progress.js";
const load = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const blocks = [{ id: "athletic-strength-8", title: "Block 1", program: load("../data/program.json") }, { id: "athletic-strength-8-block2", title: "Block 2", program: load("../data/block2.json") }];
const set = (sid, ex, slot, load, reps, rpe, date, extra = {}) => ({ type: "set", status: "done", athlete: "z", sessionId: `athletic-strength-8:${sid}`, exerciseId: ex, slot, load, reps, rpe, date, ...extra });
const store = (records, settings = {}) => ({ records, settings });
test("trend needs 3 points and uses the slope against the mean", () => {
  assert.equal(trend([100, 110], 0.02), "none");
  assert.equal(trend([100, 105, 110], 0.02), "up");
  assert.equal(trend([100, 101, 100, 100], 0.02), "flat");
  assert.equal(trend([110, 105, 100], 0.02), "down");
  assert.equal(trend([445, 438, 429], 0.01, true), "up"); // pace falling = faster
});
test("deadlift card: heaviest set dot, e1RM from the top-set row, PR on best e1RM, heaviest sub-label", () => {
  const s = store([set("w1-wednesday-z", "conventional-barbell-deadlift", 0, 420, 3, 7, "2026-11-19"), set("w1-wednesday-z", "conventional-barbell-deadlift", 1, 375, 3, 6.5, "2026-11-19"), set("w1-wednesday-z", "conventional-barbell-deadlift", 2, 375, 3, 6.5, "2026-11-19"), set("w3-wednesday-z", "conventional-barbell-deadlift", 0, 430, 3, 8, "2026-12-01")]);
  const c = buildCards(s, blocks, "z", "all", "athletic-strength-8").find((x) => x.key === "conventional-barbell-deadlift");
  assert.deepEqual(c.pts.map((p) => [p.w, p.e, !!p.pr]), [[420, 502, true], [430, 498, false]]);
  assert.deepEqual(c.stats, [["e1RM now", "498 lb", true], ["Change", "-4 lb"], ["Heaviest", "430 lb", false, "× 3 @ 8"]]);
  assert.equal(c.trend, "none");
  assert.deepEqual(c.pts[0].sets, ["420 × 3 @ RPE 7", "375 × 3 @ RPE 6.5 (×2)"]);
  assert.match(readout(c, 0), /e1RM<\/span> 502 lb/);
  assert.match(chartSvg(c, blocks), /class="pt"/);
});
test("cards follow tracking toggles; untracked or unlogged lifts get no card", () => {
  const recs = [set("w1-monday-z", "incline-dumbbell-bench", 0, 80, 8, null, "2026-11-17")];
  assert.equal(buildCards(store(recs), blocks, "z", "all", "x").length, 0); // accessories default off
  const on = buildCards(store(recs, { "trackx:z:incline-dumbbell-bench": "on" }), blocks, "z", "all", "x");
  assert.deepEqual(on.map((c) => [c.key, c.useE, c.stats[0][1]]), [["incline-dumbbell-bench", false, "80 lb"]]);
  assert.equal(buildCards(store([set("w1-wednesday-z", "conventional-barbell-deadlift", 0, 420, 3, 7, "2026-11-19")], { "trackx:z:conventional-barbell-deadlift": "off" }), blocks, "z", "all", "x").length, 0);
});
test("no RPE on the top set means no e1RM point (hollow dot), never a guess", () => {
  const c = buildCards(store([set("w1-monday-z", "barbell-z-press", 0, 125, 5, null, "2026-11-17")]), blocks, "z", "all", "x")[0];
  assert.equal(c.pts[0].e, null);
  assert.match(chartSvg(c, blocks), /fill="var\(--slate\)" stroke="var\(--gold\)"/);
});
test("range filter: last 8 weeks drops older sessions", () => {
  const recs = [set("w1-monday-z", "barbell-z-press", 0, 125, 5, 7.5, "2026-09-01"), set("w2-monday-z", "barbell-z-press", 0, 135, 5, 7.5, "2026-11-23")];
  assert.equal(buildCards(store(recs), blocks, "z", "8w", "x", "2026-12-14")[0].pts.length, 1);
  assert.equal(buildCards(store(recs), blocks, "z", "all", "x", "2026-12-14")[0].pts.length, 2);
});
test("runs: one card per pace type, average pace from total time over distance", () => {
  const run = (sid, ex, slot, d, u, sec, date) => set(sid, ex, slot, null, null, null, date, { distance: d, distanceUnit: u, seconds: sec, averageHr: 160 });
  const s = blocks[0].program.sessions.find((x) => x.athlete === "z" && x.exercises.some((e) => e.exerciseId === "cruise-tempo-run"));
  const recs = [run(s.id.split(":")[1], "cruise-tempo-run", 0, 1, "mi", 450, "2026-11-18"), run(s.id.split(":")[1], "cruise-tempo-run", 1, 1, "mi", 440, "2026-11-18")];
  const c = buildCards(store(recs), blocks, "z", "all", "x").find((x) => x.run);
  assert.equal(c.pts[0].w, 445);
  assert.equal(c.stats[0][1], "7:25 /mi");
  assert.match(chartSvg(c, blocks), /Faster ↓/);
});
