import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildCards, trend, chartSvg, readout, vdotFromPace, judge, repTarget } from "../src/progress.js";
import * as C from "../src/calculations.js";
const load = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url)));
const blocks = [{ id: "athletic-strength-8", title: "Block 1", start: "2026-11-16", program: load("../data/program.json") }, { id: "athletic-strength-8-block2", title: "Block 2", start: "2027-01-11", program: load("../data/block2.json") }];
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
test("range filter: last 8 weeks drops older sessions (by planned date)", () => {
  const recs = [set("w1-monday-z", "barbell-z-press", 0, 125, 5, 7.5, "2026-12-14"), set("w2-monday-z", "barbell-z-press", 0, 135, 5, 7.5, "2026-12-14")];
  assert.equal(buildCards(store(recs), blocks, "z", "8w", "x", "2027-01-15")[0].pts.length, 1);
  assert.equal(buildCards(store(recs), blocks, "z", "all", "x", "2027-01-15")[0].pts.length, 2);
});
test("back-filled logs plot on the day the session was planned, not the day they were typed", () => {
  const recs = ["w1", "w2", "w3"].map((w, i) => set(`${w}-monday-z`, "barbell-z-press", 0, 125 + i * 5, 5, 7.5, "2026-12-14"));
  const c = buildCards(store(recs, { "start:athletic-strength-8": "2026-11-16" }), blocks, "z", "all", "x")[0];
  assert.deepEqual(c.pts.map((p) => p.date), ["2026-11-16", "2026-11-23", "2026-11-30"]);
});
test("runs: quality sessions become one Running fitness card (VDOT), time-based reps use the prescribed duration", () => {
  const run = (sid, ex, slot, d, u, sec, date, hr = 160) => set(sid, ex, slot, null, null, null, date, { distance: d, distanceUnit: u, seconds: sec, averageHr: hr });
  const recs = [run("w1-tuesday-z", "cruise-tempo-run", 0, 0.66, "mi", null, "2026-11-17"), run("w1-tuesday-z", "cruise-tempo-run", 1, 0.67, "mi", null, "2026-11-17"),
    ...[44, 48].map((x, i) => run("w4-tuesday-z", "interval-repetition-run", i, 200, "m", x, "2026-12-08", null))];
  const cards = buildCards(store(recs), blocks, "z", "all", "x", "2026-12-14", { vdotRef: 44.79 });
  assert.deepEqual(cards.map((c) => c.key), ["run:fitness"]);
  const c = cards[0];
  assert.equal(c.pts.length, 1); // R-pace 200s are not counted
  // T pace run exactly at the engine's T pace for VDOT V returns V
  assert.ok(Math.abs(vdotFromPace(C.pace(44.79, "T"), "T") - 44.79) < 0.01);
  assert.ok(Math.abs(vdotFromPace(C.pace(44.79, "2M"), "2M") - 44.79) < 0.05);
  const t1 = vdotFromPace(600 / (0.66 + 0.67), "T");
  assert.equal(c.pts[0].w, Math.round(t1 * 10) / 10);
  assert.match(c.pts[0].sets[0], /^T pace · 2 × 5 min · avg 7:31 \/mi · VDOT \d+\.\d · HR 160$/);
  assert.match(chartSvg(c, blocks), /Pace VDOT 44\.8/);
});
test("easy runs get their own pace card and stay out of the fitness card", () => {
  const s = blocks[0].program.sessions.find((x) => x.athlete === "z" && x.exercises.some((e) => e.exerciseId === "long-easy-run"));
  const recs = [set(s.id.split(":")[1], "long-easy-run", 0, null, null, null, "2026-11-22", { distance: 5, distanceUnit: "mi", seconds: 2700 })];
  const cards = buildCards(store(recs), blocks, "z", "all", "x");
  assert.deepEqual(cards.map((c) => [c.key, c.stats[0][1]]), [["run:easy", "9:00 /mi"]]);
});
test("same weight, more reps: heaviest is the latest top-rep session, change and trend count reps", () => {
  const recs = [["w1", "2026-11-17", 8], ["w2", "2026-11-23", 8], ["w3", "2026-11-30", 10], ["w4", "2026-12-07", 8], ["w5", "2026-12-14", 10]].flatMap(([w, d, r]) => [0, 1, 2].map((i) => set(`${w}-monday-z`, "incline-dumbbell-bench", i, 80, r, null, d)));
  const c = buildCards(store(recs, { "trackx:z:incline-dumbbell-bench": "on" }), blocks, "z", "all", "x")[0];
  assert.deepEqual(c.stats, [["Heaviest", "80 lb", true, "× 10"], ["Change", "+2 reps"]]);
  assert.equal(c.trend, "flat"); // 80x10 matched, not beaten: maintaining
  assert.equal(c.ready, true); // W3 hit the top of 9-10, W5 beat the fixed 8: 2 of last 3
  assert.match(chartSvg(c, blocks), />80×10</);
});

test("trend means beating your previous best recently", () => {
  const wr = [(a, b) => b.w > a.w || (b.w === a.w && b.r > a.r), (best, x) => x.w < best.w * 0.97 || (x.w === best.w && x.r <= best.r - 2)];
  const P = (...xs) => xs.map(([w, r]) => ({ w, r }));
  assert.equal(judge(P([80, 8], [80, 8], [80, 10], [80, 8], [80, 10]), ...wr, "up"), "flat");
  assert.equal(judge(P([80, 8], [80, 10], [80, 8], [80, 10], [80, 11]), ...wr, "up"), "up");
  assert.equal(judge(P([65, 10], [70, 10], [75, 10]), ...wr, "up"), "up");
  assert.equal(judge(P([80, 10], [80, 10], [80, 8], [80, 7]), ...wr, "down"), "down");
  assert.equal(judge(P([80, 10], [80, 10], [80, 8], [80, 10]), ...wr, "flat"), "flat"); // one bad day is not a decline
  const e = [(a, b) => b > a * 1.01, (best, x) => x < best * 0.97];
  assert.equal(judge([156, 169, 175, 185], ...e, "up"), "up");
  assert.equal(judge([502, 498, 500], ...e, "flat"), "flat"); // within RPE noise
  assert.equal(judge([100, 110], ...e, "up"), "none");
});
test("ready to add weight only for rep ranges topped or fixed targets beaten", () => {
  assert.deepEqual(repTarget("8-10 reps"), { top: 10, range: true });
  assert.deepEqual(repTarget("8 reps"), { top: 8, range: false });
  const recs = ["w1", "w2", "w3"].flatMap((w, i) => [0, 1].map((k) => set(`${w}-monday-z`, "barbell-bent-over-row", k, 155, 8, null, "x")));
  const c = buildCards(store(recs, { "trackx:z:barbell-bent-over-row": "on" }), blocks, "z", "all", "x")[0];
  assert.equal(c.ready, false); // 8 reps prescribed, 8 done: compliance, not a cue
});
test("workout card cue: last heaviest set by program day, ready to add weight, ignores the viewed and later sessions", async () => {
  const { liftCue } = await import("../src/progress.js");
  const recs = [["w1", 8], ["w2", 8], ["w3", 10], ["w4", 8], ["w5", 10]].flatMap(([w, r]) => [0, 1, 2].map((i) => set(`${w}-monday-z`, "incline-dumbbell-bench", i, 80, r, null, "2026-12-14")));
  const inc = blocks[0].program.sessions.find((s) => s.id.endsWith("w6-monday-z")).exercises.find((e) => e.exerciseId === "incline-dumbbell-bench");
  const s6 = liftCue(store(recs), blocks, "z", inc, "athletic-strength-8:w6-monday-z");
  assert.deepEqual([s6.last.sessionId.split(":")[1], s6.last.reps, s6.last.slot, s6.ready], ["w5-monday-z", 10, 2, true]); // last set, not heaviest
  const s4 = liftCue(store(recs), blocks, "z", inc, "athletic-strength-8:w4-monday-z");
  assert.deepEqual([s4.last.sessionId.split(":")[1], s4.ready], ["w3-monday-z", false]);
  const zp = blocks[0].program.sessions.find((s) => s.id.endsWith("w6-monday-z")).exercises.find((e) => e.exerciseId === "barbell-z-press");
  assert.equal(liftCue(store([set("w1-monday-z", "barbell-z-press", 0, 125, 5, 7.5, "x")]), blocks, "z", zp, "athletic-strength-8:w6-monday-z").ready, false);
});

test("unweighted swapped/added work charts best reps; Last shows the final set even when lighter", async () => {
  const { liftCue } = await import("../src/progress.js");
  const recs = [["w1", 12], ["w2", 15], ["w3", 15]].flatMap(([w, r]) => [0, 1].map((i) => ({ ...set(`${w}-monday-z`, "hanging-leg-raise", i, null, r - i, null, "x"), custom: "swap", prescriptionSnapshot: { name: "Hanging leg raise" } })));
  const c = buildCards(store(recs), blocks, "z", "all", "x").find((x) => x.key === "hanging-leg-raise");
  assert.deepEqual([c.unit, c.pts.map((p) => p.w), c.stats], ["reps", [12, 15, 15], [["Best", "15 reps", true], ["Change", "+3 reps"]]]);
  assert.equal(c.trend, "up"); // 15 beat 12 within the last 2 sessions
  const zp = blocks[0].program.sessions.find((s) => s.id.endsWith("w6-monday-z")).exercises.find((e) => e.exerciseId === "barbell-z-press");
  const cue = liftCue(store([set("w5-monday-z", "barbell-z-press", 0, 155, 4, 8, "x"), set("w5-monday-z", "barbell-z-press", 1, 135, 5, null, "x")]), blocks, "z", zp, "athletic-strength-8:w6-monday-z");
  assert.deepEqual([cue.last.load, cue.last.reps], [135, 5]);
});
test("swapped and added lifts show the last logged set too, weighted or not", async () => {
  const { liftCue } = await import("../src/progress.js");
  const cust = (sid, ex, slot, load, reps, extra = {}) => ({ ...set(sid, ex, slot, load, reps, null, "x"), custom: "swap", ...extra });
  const bbsu = { exerciseId: "barbell-box-step-up", custom: true, swappedFor: "Dumbbell box step-up" };
  const recs = [cust("w5-wednesday-z", "barbell-box-step-up", 0, 95, 6), cust("w5-wednesday-z", "barbell-box-step-up", 1, 145, 6), cust("w5-wednesday-z", "barbell-box-step-up", 2, 145, 6)];
  const c = liftCue(store(recs), blocks, "z", bbsu, "athletic-strength-8:w6-wednesday-z");
  assert.deepEqual([c.last.load, c.last.reps, c.ready], [145, 6, false]);
  const legs = { exerciseId: "hanging-leg-raise", custom: true };
  const lr = liftCue(store([cust("w5-monday-z", "hanging-leg-raise", 0, null, 15), cust("w5-monday-z", "hanging-leg-raise", 1, null, 18)]), blocks, "z", legs, "athletic-strength-8:w6-monday-z");
  assert.equal(lr.last.reps, 18);
});
