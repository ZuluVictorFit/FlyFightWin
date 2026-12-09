import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validateProgram } from "../src/program.js";
const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const v2 = load("../data/archive/athletic-strength-8-v2.json");
const v3 = load("../data/archive/athletic-strength-8-v3.json");
const v4 = load("../data/program.json");
const v1 = load("../data/archive/athletic-strength-8-v1.json");
const s = (p, w, d, a) => p.sessions.find((x) => x.week === w && x.day === d && x.athlete === a);
const e = (p, w, d, a, g) => s(p, w, d, a).exercises.find((x) => x.group === g);
const strip = ({ approvalSource, ...x }) => x;

test("live master is v2 and validates", () => {
  validateProgram(v2);
  assert.equal(v2.id, "athletic-strength-8-v2");
  assert.equal(v2.version, 2);
});

test("only week 4 sessions differ from v1, for both athletes", () => {
  const changed = v1.sessions
    .filter((x) => JSON.stringify(strip(v2.sessions.find((y) => y.id === x.id))) !== JSON.stringify(x))
    .map((x) => x.id);
  assert.equal(changed.length, 12);
  assert.ok(changed.every((id) => id.includes(":w4-")));
  for (const a of ["z", "h"]) assert.ok(!v2.sessions.some((x) => x.week === 4 && x.athlete === a && !x.restDay && x.reduced));
  assert.ok(v2.sessions.some((x) => x.week === 8 && x.reduced), "week 8 stays reduced");
});

test("approved week 4 prescriptions", () => {
  for (const a of ["z", "h"]) {
    const z = e(v2, 4, "Monday", a, "B");
    assert.deepEqual([z.prescription, z.rpeCap, z.top.backPercent], ["Top 5 + 3x5", 8, [88, 90]]);
    const sq = e(v2, 4, "Wednesday", a, "C");
    assert.deepEqual([sq.prescription, sq.rpeCap, sq.top.backPercent], ["Top 4 + 3x5", 8, [85, 88]]);
    assert.equal(e(v2, 4, "Friday", a, "B").sets, 4);
  }
  assert.equal(e(v2, 4, "Friday", "z", "A").sets, 5);
  assert.equal(e(v2, 4, "Tuesday", "z", "WORK").prescription, "8 x 200 m");
  assert.equal(e(v2, 4, "Tuesday", "h", "WORK").prescription, "8 x 40 sec");
  assert.equal(e(v2, 4, "Thursday", "z", "FIN").prescription, "20 sec");
  assert.equal(e(v2, 4, "Saturday", "z", "RUN").prescription, "5.5 miles");
  assert.equal(e(v2, 4, "Saturday", "h", "RUN").prescription, "50 min");
});

test("v3 (archived): only Zack's Week 4 and Week 5 Wednesday main lifts swapped, nothing else differs from v2", () => {
  validateProgram(v3);
  assert.equal(v3.id, "athletic-strength-8-v3");
  assert.equal(v3.version, 3);
  const changed = v2.sessions.filter((x) => JSON.stringify(strip(v3.sessions.find((y) => y.id === x.id))) !== JSON.stringify(strip(x))).map((x) => x.id);
  assert.deepEqual(changed.sort(), ["athletic-strength-8:w4-wednesday-z", "athletic-strength-8:w5-wednesday-z"]);
  const lift = (p, w) => e(p, w, "Wednesday", "z", "C");
  assert.deepEqual(lift(v3, 4), lift(v2, 5)); // today gets Week 5's deadlift exactly
  assert.deepEqual(lift(v3, 5), lift(v2, 4)); // Week 5 gets Week 4's reverse SSB exactly
  for (const w of [4, 5]) {
    const a = v2.sessions.find((x) => x.week === w && x.day === "Wednesday" && x.athlete === "z"), b = v3.sessions.find((x) => x.week === w && x.day === "Wednesday" && x.athlete === "z");
    assert.deepEqual(b.exercises.filter((x) => x.group !== "C"), a.exercises.filter((x) => x.group !== "C"));
  }
  assert.equal(lift(v3, 4).intensity, "Top RPE 7-8; back 88-90% top weight");
  assert.equal(lift(v3, 5).intensity, "Top RPE 8; back 85-88% top weight");
});

test("live master is v4: Zack Wednesday main lifts alternate deadlift/SSB from Week 4; only those sessions differ from v3", () => {
  validateProgram(v4);
  assert.equal(v4.id, "athletic-strength-8-v4");
  assert.equal(v4.version, 4);
  const changed = v3.sessions.filter((x) => JSON.stringify(strip(v4.sessions.find((y) => y.id === x.id))) !== JSON.stringify(strip(x))).map((x) => x.id);
  assert.deepEqual(changed.sort(), ["athletic-strength-8:w6-wednesday-z", "athletic-strength-8:w7-wednesday-z", "athletic-strength-8:w8-wednesday-z"]);
  const lift = (p, w) => e(p, w, "Wednesday", "z", "C");
  assert.deepEqual(lift(v4, 6), lift(v3, 7));
  assert.deepEqual(lift(v4, 7), lift(v3, 6));
  const w8 = lift(v4, 8), old8 = lift(v3, 8);
  assert.deepEqual([w8.exerciseId, w8.name, w8.id], ["conventional-barbell-deadlift", "Conventional barbell deadlift", "c-conventional-barbell-deadlift"]);
  for (const k of ["prescription", "intensity", "rpeCap", "sets", "setsText", "rest", "top"]) assert.deepEqual(w8[k], old8[k]); // deload dose unchanged
  assert.deepEqual([4, 5, 6, 7, 8].map((w) => lift(v4, w).exerciseId), ["conventional-barbell-deadlift", "reverse-ssb-squat", "conventional-barbell-deadlift", "reverse-ssb-squat", "conventional-barbell-deadlift"]);
  for (const x of v3.sessions.filter((s) => s.athlete === "h")) assert.deepEqual(strip(v4.sessions.find((y) => y.id === x.id)), strip(x));
});
