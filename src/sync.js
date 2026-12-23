// Cloud sync. Does nothing at all until a pairing code is entered.
// The phone's own log stays primary: edits are saved locally first, then changed records and settings are queued here.
// Everything sync needs lives in its own storage key, so the v3 log and backup format are unchanged.
import * as M from "./model.js";

export const SYNC_KEY = "flyfightwin.sync";
export const API = "https://flyfightwin-sync.flyfightwin.workers.dev";
const BATCH = { items: 40, bytes: 90000, max: 200000 };

export const cleanCode = (v) => String(v || "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
// Short fingerprint of a value (cyrb53): tells whether a local value still matches what was last synced.
export function mark(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
export function itemsOf(store) {
  const m = new Map();
  for (const r of store.records) m.set(`r:${r.id}`, r);
  for (const [k, v] of Object.entries(store.settings)) if (v !== undefined) m.set(`s:${k}`, v);
  return m;
}
const recordTime = (v) => (v && typeof v === "object" && Date.parse(v.updatedAt)) || 0; // 0 = unknown
function valid(k, v) {
  try {
    if (k.startsWith("r:")) { if (v?.id !== k.slice(2)) return false; M.validateStore({ ...M.fresh(), records: [v] }); }
    else M.validateStore({ ...M.fresh(), settings: { [k.slice(2)]: v } });
    return true;
  } catch { return false; }
}
export function merge(store, items) {
  const next = M.clone(store), at = new Map(next.records.map((r, i) => [r.id, i])), touched = new Set();
  const group = (r) => (r.type === "set" ? `${r.sessionId}|${r.exerciseId}` : "");
  for (const { k, value } of items) {
    if (k.startsWith("s:")) next.settings[k.slice(2)] = value;
    else if (at.has(value.id)) next.records[at.get(value.id)] = value;
    else { at.set(value.id, next.records.length); next.records.push(value); touched.add(group(value)); }
  }
  // Newly arrived sets take their set order, so ties in Progress resolve the same on every phone.
  const spots = new Map();
  next.records.forEach((r, i) => { const g = group(r); if (g && touched.has(g)) spots.set(g, [...(spots.get(g) || []), i]); });
  for (const is of spots.values()) {
    const sorted = is.map((i) => next.records[i]).sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99) || String(a.side || "").localeCompare(String(b.side || "")));
    is.forEach((i, n) => (next.records[i] = sorted[n]));
  }
  return next;
}

// env: storage, fetch, now(), store(), current() (no other tab saved since), busy() (someone is typing),
// apply(nextStore) (commit and redraw), changed() (status line), hidden()
export function createSync(env) {
  const api = env.api || API, now = env.now || (() => Date.now());
  let running = null, again = false, timer = null, deferred = false;
  const load = () => { try { return JSON.parse(env.storage.getItem(SYNC_KEY)) || null; } catch { return null; } };
  const save = (s) => env.storage.setItem(SYNC_KEY, JSON.stringify(s));

  async function call(s, path, body) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
    try {
      const text = body && JSON.stringify(body);
      const res = await env.fetch(api + path, {
        method: body ? "POST" : "GET", body: text, signal: stop.signal, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer",
        headers: { authorization: `Bearer ${s.code}`, ...(body ? { "content-type": "application/json" } : {}) },
        ...(text && text.length < 30000 && env.hidden?.() ? { keepalive: true } : {}),
      });
      if (res.status === 401) throw Object.assign(Error("wrong code"), { code: true });
      if (!res.ok) throw Object.assign(Error(`sync ${res.status}`), { status: res.status });
      return await res.json();
    } finally { clearTimeout(t); }
  }
  // Safety net: queue anything that differs from what was last synced, however it got there.
  function reconcile(s) {
    for (const [k, v] of itemsOf(env.store())) {
      if (k in s.queue) continue;
      const seen = s.seen[k];
      if (!seen) s.queue[k] = recordTime(v);
      else if (seen[1] !== mark(M.canonical(v))) s.queue[k] = Math.max(recordTime(v), seen[0] + 1);
    }
  }
  // Take versions from the cloud. Returns false, changing nothing, when someone is typing.
  function take(s, items) {
    const local = itemsOf(env.store()), use = [], agreed = [];
    for (const { k, v, t } of items) {
      const here = local.has(k) ? M.canonical(local.get(k)) : null;
      if (here !== v) {
        if (k in s.queue) continue; // edited here too: the push decides which is newer
        let value;
        try { value = M.safeParse(v); } catch { continue; }
        if (!valid(k, value)) continue;
        use.push({ k, value });
      } else if (s.queue[k] > t) continue;
      agreed.push([k, [t, mark(v)]]);
    }
    if (use.length) {
      if (env.busy()) { deferred = true; return false; }
      env.apply(merge(env.store(), use));
    }
    for (const [k, seen] of agreed) { delete s.queue[k]; s.seen[k] = seen; } // only once the log really holds them
    return true;
  }
  function startOver(s, epoch) { // first contact, or the cloud was rebuilt: offer everything again
    const old = s.seen;
    Object.assign(s, { epoch, cursor: 0, seen: {} });
    for (const [k, v] of itemsOf(env.store())) s.queue[k] ??= Math.max(recordTime(v), old[k]?.[0] || 0);
  }
  async function cycle() {
    let s = load();
    if (!s || s.error === "code" || !env.current()) return;
    deferred = false;
    reconcile(s); save(s);
    for (let more = !(s.epoch && env.hidden?.()); more; ) { // leaving the app: just send
      const res = await call(s, `/v1/changes?since=${s.cursor}`);
      s = load();
      if (!env.current()) return;
      if (res.epoch !== s.epoch) { const first = !s.epoch; startOver(s, res.epoch); save(s); if (!first) continue; }
      if (!take(s, res.items)) break;
      s.cursor = res.next; save(s);
      more = res.more;
    }
    const tried = new Set();
    for (;;) {
      const local = itemsOf(env.store()), items = [];
      let bytes = 0;
      for (const [k, t] of Object.entries(s.queue)) {
        if (tried.has(k)) continue;
        if (!local.has(k)) { delete s.queue[k]; continue; }
        const v = M.canonical(local.get(k)), size = v.length * 1.1;
        if (size > BATCH.max) { tried.add(k); continue; }
        if (items.length && (items.length >= BATCH.items || bytes + size > BATCH.bytes)) break;
        items.push({ k, v, t }); bytes += size;
      }
      if (!items.length) break;
      const res = await call(s, "/v1/push", { by: s.person, items });
      s = load();
      if (!env.current()) return;
      const lost = new Map(res.winners.map((w) => [w.k, w])), swap = [];
      for (const { k, v, t } of items) {
        tried.add(k);
        if (s.queue[k] !== t || res.bad.includes(k)) continue; // edited again meanwhile, or refused: stays queued
        if (lost.has(k)) swap.push([k, t]);
        else { delete s.queue[k]; s.seen[k] = [t, mark(v)]; }
      }
      const queued = { ...s.queue };
      for (const [k] of swap) delete s.queue[k];
      if (swap.length && !take(s, swap.map(([k]) => lost.get(k)))) s.queue = queued;
      if (s.cursor === res.from) s.cursor = res.to;
      save(s);
    }
    s.last = now(); s.error = ""; save(s);
  }
  function run() {
    clearTimeout(timer); timer = null;
    if (!load()) return Promise.resolve();
    if (running) { again = true; return running; }
    const locked = env.locks ? () => env.locks.request("flyfightwin-sync", { ifAvailable: true }, (l) => (l ? cycle() : undefined)) : cycle;
    running = (async () => {
      do {
        again = false;
        try { await locked(); }
        catch (err) {
          const s = load();
          if (s) { s.error = err.code ? "code" : "wait"; try { save(s); } catch {} }
          if (!err.code) soon(60000);
          again = false;
        }
      } while (again);
    })().finally(() => { running = null; env.changed?.(); });
    return running;
  }
  function soon(ms = 2000) {
    if (!load()) return;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
    timer.unref?.();
  }
  // Called after every save with the log before and after it.
  function note(before, after, restored = false) {
    try {
      const s = load();
      if (!s) return;
      const old = itemsOf(before);
      for (const [k, v] of itemsOf(after)) {
        const was = old.get(k);
        if (was !== undefined && (JSON.stringify(was) === JSON.stringify(v) || M.canonical(was) === M.canonical(v))) continue;
        // Data from a backup file keeps its own edit time; only a real edit counts as "now".
        s.queue[k] = restored ? recordTime(v) : Math.max(now(), (s.seen[k]?.[0] || 0) + 1, (s.queue[k] || 0) + 1);
      }
      save(s);
      soon();
    } catch {} // never get in the way of logging; reconcile() finds anything missed
  }
  async function pair(raw, person) {
    const code = cleanCode(raw);
    if (code.length < 20) throw Error("That code looks too short.");
    let res;
    try { res = await call({ code }, "/v1/status"); }
    catch (err) { throw Error(err.code ? "That code is not right." : err.status === 429 ? "Too many wrong codes. Try again in 15 minutes." : "No connection. Try again when you are online."); }
    if (res.role !== "write") throw Error("That is the read-only code. Use the pairing code.");
    save({ epoch: "", cursor: 0, queue: {}, seen: {}, last: 0, ...load(), code, person, error: "" });
    run();
  }
  function setPerson(person) { const s = load(); if (s) { s.person = person; save(s); } }
  function view() {
    const s = load();
    return s && { person: s.person, error: s.error, last: s.last, waiting: Object.keys(s.queue).length };
  }
  return { note, run, soon, pair, setPerson, view, pending: () => deferred };
}
