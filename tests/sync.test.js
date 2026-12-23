import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../src/model.js";
import * as L from "../src/live.js";
import { itemsOf, merge, cleanCode, SYNC_KEY } from "../src/sync.js";
import { ownerOf, LIMITS } from "../cloud/worker.js";
import { cloud, phone, settle, content, log, sidOf, blocks, PAIR, READ, ORIGIN } from "./sync-helpers.js";

const Z = "barbell-z-press", MON = "w4-monday-z";
const get = (p, id) => p.store.records.find((r) => r.id === id);
const tick = (ms = 3) => new Promise((r) => setTimeout(r, ms));
async function pairOf(c = null) {
  c ||= await cloud();
  const z = phone(c, "z"), h = phone(c, "h");
  await z.pair(); await h.pair();
  return { c, z, h };
}
test("no code: nothing is stored, queued or sent", async () => {
  const c = await cloud(), p = phone(c, "z");
  log(p, MON, Z, 0, { load: "135", reps: "5" });
  await p.sync.run(); p.sync.soon(0); await tick(10);
  assert.equal(p.calls, 0);
  assert.equal(p.storage.getItem(SYNC_KEY), null);
  assert.equal(p.sync.view(), null);
});
test("offline edits wait on the phone and arrive after reconnecting", async () => {
  const { z, h } = await pairOf();
  z.online = false;
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" });
  await z.sync.run();
  assert.equal(z.sync.view().error, "wait");
  assert.equal(get(z, id).load, 135);
  await settle(h); assert.equal(get(h, id), undefined);
  z.online = true; await settle(z, h);
  assert.equal(get(h, id).load, 135);
  assert.equal(z.sync.view().waiting, 0);
  assert.deepEqual(content(z.store), content(h.store));
});
test("both phones edit the same set: newest edit wins, the other is kept in history", async () => {
  const { c, z, h } = await pairOf();
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" });
  await settle(z, h);
  z.online = h.online = false;
  log(h, MON, Z, 0, { load: "140", reps: "5" }); await tick();
  log(z, MON, Z, 0, { load: "145", reps: "5" });
  z.online = h.online = true;
  await settle(z, h, z); // the newer edit arrives first, the older one second
  assert.equal(get(z, id).load, 145); assert.equal(get(h, id).load, 145);
  assert.ok(c.history().some((x) => x.k === `r:${id}` && JSON.parse(x.value).load === 140 && x.reason === "older"));
  assert.ok(c.history().some((x) => x.k === `r:${id}` && JSON.parse(x.value).load === 135));
});
test("a phone with a slow clock can still correct what it has already seen; a fast clock cannot win forever", async () => {
  const { z, h } = await pairOf();
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" });
  await settle(z, h);
  h.clock = -3600e3; log(h, MON, Z, 0, { load: "150", reps: "5" }); await settle(h, z);
  assert.equal(get(z, id).load, 150);
  z.clock = 30 * 864e5; log(z, MON, Z, 0, { load: "155", reps: "5" }); await settle(z, h);
  h.clock = 0; log(h, MON, Z, 0, { load: "160", reps: "5" }); await settle(h, z);
  assert.equal(get(z, id).load, 160);
});
test("back-filled day keeps its program day on every phone", async () => {
  const { z, h } = await pairOf();
  const plan = blocks[0].program.sessions.find((s) => s.id.endsWith("w1-monday-z")), day = L.dateFor(z.store, blocks[0], plan);
  const id = log(z, "w1-monday-z", Z, 0, { load: "95", reps: "5" });
  await settle(z, h);
  log(h, "w1-monday-z", Z, 0, { load: "100", reps: "5" }, "2030-01-01"); // corrected much later on the other phone
  await settle(h, z);
  assert.equal(get(z, id).load, 100);
  assert.equal(get(z, id).date, day);
  assert.equal(get(z, `session:${plan.id}`).date, day);
  assert.equal(L.plannedDates(h.store, blocks)(plan.id), day);
});
test("cleared set stays cleared everywhere", async () => {
  const { z, h } = await pairOf();
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" });
  await settle(z, h);
  log(z, MON, Z, 0, { load: "", reps: "", rpe: "" });
  await settle(z, h);
  assert.equal(get(h, id).status, "skipped"); assert.equal(get(h, id).load, null);
});
test("swapped, added and removed exercises, and Done / Not done, reach the other phone", async () => {
  const { z, h } = await pairOf(), sid = sidOf(MON), ex = blocks[0].program.sessions.find((s) => s.id === sid).exercises.find((e) => e.exerciseId === Z);
  z.commit(L.setMods(z.store, sid, (m) => { m.swaps[ex.id] = { id: `sw-${ex.id}`, name: "Landmine press", exerciseId: "landmine-press", fields: ["load", "reps"] }; }));
  z.commit(L.setMods(z.store, sid, (m) => { m.added.push({ id: "add-1", name: "Curl", exerciseId: "curl", fields: ["load", "reps"], sets: 3 }); }));
  const sw = log(z, MON, `sw-${ex.id}`, 0, { load: "70", reps: "8" }), add = log(z, MON, "add-1", 0, { load: "25", reps: "12" });
  await settle(z, h);
  const seen = L.applyMods(h.store, blocks[0].program.sessions.find((s) => s.id === sid));
  assert.ok(seen.exercises.some((e) => e.name === "Landmine press") && seen.exercises.some((e) => e.id === "add-1"));
  assert.equal(get(h, sw).load, 70); assert.equal(get(h, add).reps, 12);
  h.commit(L.setMods(L.dropSets(h.store, sid, "add-1"), sid, (m) => { m.added = []; }));
  await settle(h, z);
  assert.equal(get(z, add).status, "skipped");
  assert.equal(L.modsOf(z.store, sid).added.length, 0);
  assert.equal(get(z, sw).load, 70);
  z.commit(L.setMods(z.store, sid, (m) => { m.status = "skipped"; })); await settle(z, h);
  assert.equal(L.dayStatus(h.store, sid), "skipped");
  h.commit(L.setMods(h.store, sid, (m) => { m.status = "done"; })); await settle(h, z);
  assert.equal(L.dayStatus(z.store, sid), "done");
});
test("wrong code, read-only code and replaced code", async () => {
  const c = await cloud(), p = phone(c, "z");
  await assert.rejects(p.pair("X".repeat(40)), /not right/);
  await assert.rejects(p.pair(READ), /read-only/);
  assert.equal(p.storage.getItem(SYNC_KEY), null);
  await p.pair(PAIR.toLowerCase().replace(/(.{4})/g, "$1-")); // pasted with dashes, lower case
  c.env.PAIR_HASH = "0".repeat(64);
  const id = log(p, MON, Z, 0, { load: "135", reps: "5" });
  await p.sync.run();
  assert.equal(p.sync.view().error, "code");
  const n = p.calls; await p.sync.run(); assert.equal(p.calls, n, "stops asking with a dead code");
  assert.equal(get(p, id).load, 135);
  c.env.PAIR_HASH = (await cloud()).env.PAIR_HASH;
  await p.pair(); assert.equal(p.sync.view().waiting, 0);
  assert.ok(c.rows().some((r) => r.k === `r:${id}`));
});
test("a retried request changes nothing", async () => {
  const { c, z, h } = await pairOf();
  log(z, MON, Z, 0, { load: "135", reps: "5" }); await settle(z, h);
  log(z, MON, Z, 0, { load: "140", reps: "5" });
  let lost = 1; z.loseReply = (url) => url.endsWith("/push") && lost-- > 0;
  await z.sync.run(); assert.equal(z.sync.view().error, "wait");
  const rows = JSON.stringify(c.rows()), hist = c.history().length;
  await z.sync.run();
  assert.equal(JSON.stringify(c.rows()), rows); assert.equal(c.history().length, hist);
  assert.equal(z.sync.view().waiting, 0);
});
test("a new phone gets everything back from the code alone", async () => {
  const { c, z, h } = await pairOf();
  for (const w of [1, 2, 3, 4, 5, 6]) for (let i = 0; i < 4; i++) { log(z, `w${w}-monday-z`, Z, i, { load: String(100 + w * i), reps: "5" }); log(h, `w${w}-monday-h`, Z, i, { load: String(60 + w * i), reps: "5" }); }
  await settle(z, h);
  const fresh = phone(c, "h"); await fresh.pair();
  assert.deepEqual(content(fresh.store), content(z.store));
  assert.equal(c.history().length, 0);
});
test("logging on a wiped phone before entering the code loses neither side", async () => {
  const { c, z, h } = await pairOf();
  const old = log(z, MON, Z, 0, { load: "135", reps: "5" }); await settle(z);
  const n = phone(c, "z"), id = log(n, MON, Z, 1, { load: "120", reps: "5" });
  await n.pair(); await settle(z, h);
  assert.equal(get(n, old).load, 135); assert.equal(get(z, id).load, 120); assert.equal(get(h, id).load, 120);
});
test("interrupted first sync carries on where it stopped", async () => {
  const c = await cloud(), z = phone(c, "z");
  for (let w = 1; w <= 8; w++) for (const d of ["monday", "wednesday", "friday"]) for (const e of blocks[0].program.sessions.find((s) => s.id.endsWith(`w${w}-${d}-z`)).exercises.filter((x) => !x.warmup && x.kind !== "run")) for (let i = 0; i < Math.min(3, e.sets); i++) log(z, `w${w}-${d}-z`, e.id, i, { load: "50", reps: "5" });
  const all = content(z.store), total = itemsOf(z.store).size;
  assert.ok(total > 100);
  z.failAfter = 4; // pairing check, one pull, two pushes, then the connection drops
  await z.pair();
  assert.ok(c.rows().length > 0 && c.rows().length < total);
  assert.deepEqual(content(z.store), all);
  const h = phone(c, "h"); h.failAfter = 2; await h.pair(); // the other phone is cut off part-way too
  z.failAfter = -1; h.failAfter = -1; await settle(z, h);
  assert.deepEqual(content(z.store), all); assert.deepEqual(content(h.store), all);
});
test("first sync with unknown edit times: own phone wins its entries, Zack's wins shared settings", async () => {
  for (const order of ["zh", "hz"]) {
    const c = await cloud(), session = (a, x) => ({ id: `session:x-${a}`, type: "session", athlete: a, sessionId: `x-${a}`, status: "completed", note: x });
    const mk = (x) => ({ ...M.fresh(), records: [session("z", x), session("h", x)], settings: { "start:b": "2026-11-16", "track:h:upper": x, "track:z:upper": x, startDate: x === "z" ? "2026-01-05" : "2026-02-02" } });
    const ps = { z: phone(c, "z", mk("z")), h: phone(c, "h", mk("h")) };
    for (const k of order) await ps[k].pair();
    await settle(ps.z, ps.h);
    for (const p of Object.values(ps)) {
      assert.equal(get(p, "session:x-z").note, "z"); assert.equal(get(p, "session:x-h").note, "h");
      assert.equal(p.store.settings["track:z:upper"], "z"); assert.equal(p.store.settings["track:h:upper"], "h");
      assert.equal(p.store.settings.startDate, "2026-01-05");
    }
    assert.equal(c.history().length, 5, "every version not used is kept");
  }
});
test("never changes the log or redraws while someone is typing, and nothing is mistaken for an edit", async () => {
  const { c, z, h } = await pairOf();
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" }); await settle(z, h);
  log(z, MON, Z, 0, { load: "140", reps: "5" }); await settle(z);
  h.typing = true; const n = h.redraws; await h.sync.run(); await h.sync.run();
  assert.equal(h.redraws, n); assert.equal(get(h, id).load, 135); assert.ok(h.sync.pending());
  h.typing = false; await h.sync.run(); await settle(z);
  assert.equal(get(h, id).load, 140); assert.equal(get(z, id).load, 140);
  // an older edit from h that loses while h is typing
  h.online = false; log(h, MON, Z, 0, { load: "111", reps: "5" }); await tick(); log(z, MON, Z, 0, { load: "150", reps: "5" }); await settle(z);
  h.online = true; h.typing = true; await h.sync.run(); assert.equal(get(h, id).load, 111);
  h.typing = false; await settle(h, z); assert.equal(get(h, id).load, 150); assert.equal(get(z, id).load, 150);
  assert.ok(c.history().some((x) => JSON.parse(x.value).load === 111));
});
test("an edit made while a sync is in flight is not lost", async () => {
  const { z, h } = await pairOf();
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" });
  let once = true;
  z.during = (url) => { if (once && url.endsWith("/push")) { once = false; log(z, MON, Z, 0, { load: "155", reps: "5" }); } };
  await settle(z, h, z, h);
  assert.equal(get(h, id).load, 155); assert.equal(get(z, id).load, 155);
});
test("another open tab: sync leaves the log alone until reload", async () => {
  const { z } = await pairOf();
  const other = M.clone(z.store); other.settings["track:z:upper"] = "on";
  z.storage.setItem(M.KEY, JSON.stringify(other));
  const n = z.calls; await z.sync.run();
  assert.equal(z.calls, n); assert.equal(z.storage.getItem(M.KEY), JSON.stringify(other));
});
test("a save the queue missed is still found", async () => {
  const { z, h } = await pairOf();
  const note = z.sync.note; z.sync.note = () => {};
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" }); z.sync.note = note;
  await settle(z, h); assert.equal(get(h, id).load, 135);
});
test("restoring an old backup on a synced phone cannot roll back newer edits", async () => {
  const { z, h } = await pairOf();
  const id = log(z, MON, Z, 0, { load: "135", reps: "5" }); const backup = M.clone(z.store); await tick();
  log(z, MON, Z, 0, { load: "145", reps: "5" }); await settle(z, h);
  z.commit(L.promoteDrafts(M.importData(z.store, backup).data, blocks[0].program), "restore"); await settle(z, h);
  assert.equal(get(h, id).load, 145); assert.equal(get(z, id).load, 145);
  assert.equal(z.store.conflicts.length, 1, "import conflicts stay on the phone");
  assert.equal(h.store.conflicts.length, 0);
});
test("imports, conflicts, revisions and codes never leave the phone; backup format unchanged", async () => {
  const c = await cloud(), secret = { ...M.fresh(), imports: [{ source: "x", data: "SECRET-IMPORT" }], revisions: [{ record: "SECRET-REV" }] };
  const z = phone(c, "z", secret); log(z, MON, Z, 0, { load: "135", reps: "5" }); await z.pair();
  assert.ok(!JSON.stringify([c.rows(), c.history()]).includes("SECRET"));
  assert.deepEqual(Object.keys(z.store), Object.keys(M.fresh()));
  assert.ok(!z.storage.getItem(M.KEY).includes(PAIR));
});
test("cloud rebuilt from empty: phones fill it again", async () => {
  const { c, z, h } = await pairOf(); log(z, MON, Z, 0, { load: "135", reps: "5" }); await settle(z, h);
  c.env.DB = (await cloud()).env.DB; await settle(z, h);
  assert.equal(c.rows().length, itemsOf(z.store).size); assert.deepEqual(content(z.store), content(h.store));
});
test("server rules: origin, roles, sizes, lockout", async () => {
  const c = await cloud(), url = "https://cloud.test/v1/", as = (code) => ({ headers: { authorization: `Bearer ${code}` } });
  const post = (code, body, origin = ORIGIN) => c.send(`${url}push`, { method: "POST", ...as(code), body: typeof body === "string" ? body : JSON.stringify(body) }, origin);
  const one = { by: "z", items: [{ k: "s:x", v: '"1"', t: 1 }] };
  assert.equal((await c.send(`${url}status`)).status, 401);
  assert.equal((await c.send(`${url}status?code=${PAIR}`)).status, 401, "a code in the address does nothing");
  assert.equal((await c.send(`${url}status`, as(PAIR), "https://evil.test")).status, 403);
  assert.equal((await c.send(`${url}status`, as(PAIR), "https://evil.test")).headers.get("access-control-allow-origin"), null);
  assert.equal((await c.send(`${url}status`, as(READ), null)).status, 200);
  assert.equal((await post(READ, one)).status, 403);
  assert.equal((await post(PAIR, one, null)).status, 403);
  assert.equal(c.rows().length, 0);
  assert.equal((await post(PAIR, "x".repeat(LIMITS.body + 1))).status, 413);
  assert.equal((await post(PAIR, "{nope")).status, 400);
  assert.equal((await post(PAIR, { by: "z", items: Array(LIMITS.items + 1).fill(one.items[0]) })).status, 400);
  const mixed = await (await post(PAIR, { by: "z", items: [one.items[0], { k: "r:a", v: '{"id":"b"}', t: 1 }, { k: "q:a", v: "1", t: 1 }, null] })).json();
  assert.equal(mixed.bad.length, 3); assert.equal(c.rows().length, 1);
  const pre = await c.send(`${url}push`, { method: "OPTIONS" });
  assert.equal(pre.status, 204); assert.equal(pre.headers.get("access-control-allow-origin"), ORIGIN);
  const ip = "203.0.113.9";
  for (let i = 0; i < LIMITS.wrong; i++) assert.equal((await c.send(`${url}status`, { ...as("N".repeat(40)), ip })).status, 401);
  const locked = await c.send(`${url}status`, { ...as(PAIR), ip });
  assert.equal(locked.status, 429); assert.ok(Number(locked.headers.get("retry-after")) > 0);
  assert.equal((await c.send(`${url}status`, { ...as(PAIR), ip: "203.0.113.10" })).status, 200, "other homes unaffected");
});
test("owners and code clean-up", () => {
  assert.equal(ownerOf("s:mods:athletic-strength-8:w5-monday-h"), "h"); assert.equal(ownerOf("s:mods:athletic-strength-8:w5-monday-z"), "z");
  assert.equal(ownerOf("s:pace:h"), "h"); assert.equal(ownerOf("s:trackx:h:hang-power-clean"), "h"); assert.equal(ownerOf("s:start:athletic-strength-8"), "z");
  assert.equal(ownerOf("r:x", { athlete: "h" }), "h"); assert.equal(ownerOf("r:x", { athlete: "both" }), "z");
  assert.equal(cleanCode(" ab-oi l\n"), "AB011");
});
test("sets arriving in any order end up in set order", () => {
  const set = (i, side = "") => ({ k: `r:${i}${side}`, value: { id: `${i}${side}`, type: "set", sessionId: "s", exerciseId: "e", slot: i, side } });
  const a = merge(M.fresh(), [set(2), set(0, "R")]), b = merge(a, [set(1), set(0, "L")]);
  assert.deepEqual(b.records.map((r) => r.id), ["0L", "0R", "1", "2"]);
});
