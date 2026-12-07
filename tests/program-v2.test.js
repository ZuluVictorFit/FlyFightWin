import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validateProgram } from "../src/program.js";
const load = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const v2 = load("../data/program.json");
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
