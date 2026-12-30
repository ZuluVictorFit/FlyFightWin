import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { validateProgram } from "../src/program.js";
const prog = JSON.parse(fs.readFileSync("data/block2.json", "utf8"));
const source = fs.readFileSync("docs/blocks/block2_source.txt", "utf8");
const render = (p) => {
  const out = [...p.overview, ""];
  for (const a of ["z", "h"]) {
    out.push(`======== ${a === "z" ? "ZACK" : "HANNAH"} ========`, "");
    for (let w = 1; w <= p.weeks; w++) {
      out.push(`WEEK ${w}`);
      for (const s of p.sessions.filter((x) => x.athlete === a && x.week === w && !x.restDay)) {
        out.push(`${s.day.slice(0, 3)} | ${s.title}`);
        for (const e of s.exercises) out.push(`  ${e.group}. ${e.name} | ${e.prescription} | ${e.intensity} | rest ${e.rest}`);
      }
      out.push("");
    }
  }
  out.pop();
  return out.join("\n") + "\n";
};
test("block 2 passes program integrity checks", () => {
  assert.equal(validateProgram(prog), prog);
  assert.equal(prog.sessions.length, 112);
});
test("block 2 reproduces the written program line for line (nothing changed)", () => {
  const got = render(prog).split("\n"), want = source.split("\n");
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `line ${i + 1}`);
});
test("block 2 data points back at the source file", async () => {
  const { createHash } = await import("node:crypto");
  assert.equal(prog.sourceSha256, createHash("sha256").update(source).digest("hex"));
});
test("block 2 ids never collide with block 1", () => {
  const b1 = JSON.parse(fs.readFileSync("data/program.json", "utf8"));
  const ids = new Set(b1.sessions.map((s) => s.id));
  assert.ok(prog.sessions.every((s) => !ids.has(s.id)));
});
test("block 2 v2 changes only Week 2 Tuesday's work row, for both athletes", () => {
  const v1 = JSON.parse(fs.readFileSync("data/archive/athletic-strength-8-block2-v1.json", "utf8"));
  assert.equal(prog.version, 2);
  const changed = [];
  for (const s of prog.sessions) {
    const old = v1.sessions.find((x) => x.id === s.id);
    if (JSON.stringify(old) === JSON.stringify(s)) continue;
    changed.push(s.id);
    assert.deepEqual(s.exercises.filter((e) => e.group !== "WORK"), old.exercises.filter((e) => e.group !== "WORK")); // warm-up and cool-down kept
    const trial = prog.sessions.find((x) => x.athlete === s.athlete && x.week === 8 && x.day === "Tuesday").exercises.find((e) => e.group === "WORK");
    assert.deepEqual(s.exercises.find((e) => e.group === "WORK"), trial); // same test as Week 8
  }
  assert.deepEqual(changed.sort(), ["athletic-strength-8-block2:w2-tuesday-h", "athletic-strength-8-block2:w2-tuesday-z"]);
});
