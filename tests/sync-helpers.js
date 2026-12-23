// Runs the real Worker code against an in-memory SQLite database shaped like D1.
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import worker, { sha } from "../cloud/worker.js";
import * as M from "../src/model.js";
import * as L from "../src/live.js";
import { createSync, SYNC_KEY } from "../src/sync.js";

export const ORIGIN = "https://app.test", PAIR = "PA1R".repeat(10), READ = "READ".repeat(10);
export function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec(fs.readFileSync(new URL("../cloud/schema.sql", import.meta.url), "utf8"));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args).map((x) => ({ ...x })) }),
    first: async () => { const x = db.prepare(sql).get(...args); return x ? { ...x } : null; },
  });
  return {
    raw: db, prepare: (sql) => stmt(sql),
    async batch(list) {
      db.exec("BEGIN");
      try { const out = []; for (const s of list) out.push(await s.all()); db.exec("COMMIT"); return out; }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}
export async function cloud() {
  const env = { DB: d1(), PAIR_HASH: await sha(PAIR), READ_HASH: await sha(READ), ALLOWED_ORIGIN: ORIGIN };
  let queue = Promise.resolve(); // D1 runs one batch at a time
  const send = (url, init = {}, origin = ORIGIN) => {
    const { headers, body, method } = init;
    const go = () => worker.fetch(new Request(url, { method, body, headers: { ...headers, ...(origin ? { origin } : {}), ...(init.ip ? { "cf-connecting-ip": init.ip } : {}) } }), env);
    return (queue = queue.then(go, go));
  };
  return { env, send, rows: () => env.DB.raw.prepare("SELECT * FROM items").all(), history: () => env.DB.raw.prepare("SELECT * FROM history").all() };
}
export function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
// A phone: the same commit() as src/app.js around the real sync module, with a clock and a network we control.
export function phone(c, person, start = M.fresh()) {
  const p = { online: true, typing: false, clock: 0, redraws: 0, calls: 0, storage: memory(), person };
  p.storage.setItem(M.KEY, JSON.stringify(start));
  p.store = M.readStore(p.storage);
  let expected = p.storage.getItem(M.KEY);
  p.commit = (next, from = "edit") => {
    const before = p.store;
    expected = M.persist(p.storage, next, expected);
    p.store = next;
    if (from !== "sync") p.sync.note(before, next, from === "restore");
  };
  p.sync = createSync({
    api: "https://cloud.test", storage: p.storage, now: () => Date.now() + p.clock,
    fetch: async (url, init) => {
      p.calls++;
      if (!p.online || p.failAfter-- === 0) throw TypeError("offline");
      const res = await c.send(url, init);
      if (p.loseReply?.(url)) throw TypeError("connection dropped");
      await p.during?.(url);
      return res;
    },
    store: () => p.store, current: () => p.storage.getItem(M.KEY) === expected, busy: () => p.typing,
    apply: (next) => { p.commit(next, "sync"); p.redraws++; }, hidden: () => false,
  });
  p.pair = async (code = PAIR) => { await p.sync.pair(code, person); await p.sync.run(); };
  p.state = () => JSON.parse(p.storage.getItem(SYNC_KEY));
  return p;
}
export const settle = async (...ps) => { for (let i = 0; i < 2; i++) for (const p of ps) await p.sync.run(); };
export const content = (store) => Object.fromEntries([
  ...store.records.map((r) => [`r:${r.id}`, M.canonical(r)]), ...Object.entries(store.settings).map(([k, v]) => [`s:${k}`, M.canonical(v)])].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
const read = (f) => JSON.parse(fs.readFileSync(new URL(`../data/${f}`, import.meta.url)));
export const blocks = read("blocks.json").blocks.map((b) => ({ ...b, program: read(b.file) }));
export function log(p, sid, exId, i, values, date) {
  const program = blocks[0].program, plan = program.sessions.find((s) => s.id.endsWith(sid)), s = L.applyMods(p.store, plan);
  const e = s.exercises.find((x) => x.id === exId || x.exerciseId === exId);
  p.commit(L.saveSet(p.store, program, s, e, i, values, 40, date || L.dateFor(p.store, blocks[0], s), plan));
  return `set:${s.id}:${e.id}:${i}`;
}
export const sidOf = (tail) => blocks[0].program.sessions.find((s) => s.id.endsWith(tail)).id;
