// flyfightwin-logs: a local MCP server that lets Claude read the training logs. It can never change them:
// it only has the read-only code and only ever sends GET requests. No packages needed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { setDefaultResultOrder } from "node:dns";
import { fileURLToPath } from "node:url";

setDefaultResultOrder("ipv4first"); // some networks stall on IPv6
const here = path.dirname(fileURLToPath(import.meta.url));
const app = fs.existsSync(path.join(here, "src")) ? here : path.join(here, "../..");
const [M, L, { effectiveSession }, { merge, cleanCode, API }] = await Promise.all(["model", "live", "program", "sync"].map((f) => import(path.join(app, `src/${f}.js`))));
const api = process.env.FFW_API || API, site = process.env.FFW_SITE || "https://zuluvictorfit.github.io/FlyFightWin";
const codeFile = process.env.FFW_CODE_FILE || path.join(os.homedir(), ".config/flyfightwin/read-only-code.txt");
const backups = process.env.FFW_BACKUPS || path.join(os.homedir(), "FlyFightWin-backups");
const NAMES = { z: "Zack", h: "Hannah" };

async function get(p) {
  const code = cleanCode(fs.readFileSync(codeFile, "utf8"));
  let res;
  for (let left = 3; !res; ) { // reads are safe to repeat when the connection stalls
    try { res = await fetch(api + p, { headers: { authorization: `Bearer ${code}` }, signal: AbortSignal.timeout(8000) }); }
    catch { if (!--left) throw Error("No connection to the sync service. Check this Mac's internet and try again."); }
  }
  if (res.status === 401) throw Error("The read-only code was not accepted. It may have been replaced.");
  if (!res.ok) throw Error(`The sync service answered ${res.status}. Try again later.`);
  return res.json();
}
const local = (d) => new Date(d).toLocaleDateString("en-CA");
const counts = (s) => {
  const n = (a, t) => s.records.filter((r) => r.athlete === a && r.type === t).length;
  return { records: s.records.length, settings: Object.keys(s.settings).length, ...Object.fromEntries(["z", "h"].map((a) => [NAMES[a], { sets: n(a, "set"), sessions: n(a, "session"), older_entries: n(a, "legacy") + n(a, "baseline") }])) };
};
// One copy per day in the app's own backup format. Records are never deleted, so a smaller copy means trouble: keep the old one.
function backup(store) {
  fs.mkdirSync(backups, { recursive: true, mode: 0o700 });
  const last = fs.readdirSync(backups).filter((f) => /^flyfightwin-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().at(-1);
  const file = path.join(backups, `flyfightwin-${local(Date.now())}.json`);
  if (last) {
    let had = 0;
    try { had = JSON.parse(fs.readFileSync(path.join(backups, last), "utf8")).records.length; } catch {}
    if (store.records.length < had) return { file: path.join(backups, last), warning: `The cloud has ${store.records.length} records but the last copy has ${had}. No new copy was saved.` };
  }
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(`${file}.tmp`, file);
  return { file };
}
let store = M.fresh(), cursor = 0, epoch = "", saved = null;
async function pull() {
  for (;;) {
    const r = await get(`/v1/changes?since=${cursor}`);
    if (epoch && r.epoch !== epoch) { store = M.fresh(); cursor = 0; epoch = ""; continue; }
    epoch = r.epoch;
    store = merge(store, r.items.map(({ k, v }) => ({ k, value: M.safeParse(v) })));
    cursor = r.next;
    if (!r.more) break;
  }
  M.validateStore(store);
  saved = backup(store);
  return store;
}
let blocks = null, blocksAt = 0;
async function loadBlocks() { // the live program, or the installed copy when offline
  if (blocks && Date.now() - blocksAt < 36e5) return blocks;
  const from = async (read) => Promise.all((await read("blocks.json")).blocks.map(async (b) => ({ ...b, program: await read(b.file) })));
  try { blocks = await from(async (f) => { const r = await fetch(`${site}/data/${f}`, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw Error(); return r.json(); }); blocksAt = Date.now(); }
  catch { return from(async (f) => JSON.parse(fs.readFileSync(path.join(app, "data", f), "utf8"))); }
  return blocks;
}
function setOf(r) {
  const out = { set: r.completed ? "did it" : `${(r.slot ?? 0) + 1}${r.side || ""}` };
  if (r.status !== "done") return { ...out, status: "cleared" };
  if (r.unit === "running") Object.assign(out, { distance: r.distance ?? undefined, distance_unit: r.distance ? r.distanceUnit : undefined, time: r.seconds ? L.toClock(r.seconds) : undefined, pace_per_mile: r.averagePaceSecondsPerMile ? L.toClock(r.averagePaceSecondsPerMile) : undefined, average_hr: r.averageHr ?? undefined });
  else Object.assign(out, { load: r.load ?? undefined, load_unit: r.load != null ? r.unit : undefined, reps: r.reps ?? undefined, rpe: r.rpe ?? undefined, rir: r.rir ?? undefined, distance_yd: r.distance ?? undefined, time: r.seconds ? L.toClock(r.seconds) : undefined });
  if (r.notes) out.notes = r.notes;
  return out;
}
async function sessions({ start, end, person = "both" }) {
  const ok = (d) => /^\d{4}-\d\d-\d\d$/.test(d || "") && !isNaN(Date.parse(d));
  if (!ok(start) || !ok(end) || start > end) throw Error("Give start and end as YYYY-MM-DD, start first.");
  if (Date.parse(end) - Date.parse(start) > 100 * 864e5) throw Error("Ask for 100 days or fewer at a time.");
  const s = await pull(), bs = await loadBlocks(), today = local(Date.now()), who = person === "zack" ? ["z"] : person === "hannah" ? ["h"] : ["z", "h"];
  const known = new Set(), out = [];
  const bySession = Map.groupBy(s.records.filter((r) => r.type === "set"), (r) => r.sessionId);
  for (const b of bs) for (const plan of b.program.sessions) {
    known.add(plan.id);
    const date = L.dateFor(s, b, plan);
    if (!who.includes(plan.athlete) || date < start || date > end) continue;
    const base = effectiveSession(s, plan), full = L.applyMods(s, base), sets = bySession.get(plan.id) || [], used = new Set();
    const picked = L.dayStatus(s, plan.id), logged = sets.some((r) => r.status === "done"), why = L.excused(s, bs, b, date);
    const exercises = full.exercises.filter((e) => !e.warmup).map((e) => {
      const mine = sets.filter((r) => r.id.startsWith(`set:${plan.id}:${e.id}:`)).sort((x, y) => (x.slot ?? 0) - (y.slot ?? 0));
      mine.forEach((r) => used.add(r.id));
      return { name: e.name, planned: e.added ? undefined : [e.prescription || e.swapRx, e.intensity].filter(Boolean).join(" · "), added: e.added || undefined, swapped_for: e.swappedFor, kept: full.different && !e.added ? (full.include || []).includes(e.id.replace(/^sw-/, "")) || mine.some((r) => r.status === "done") : undefined, tracked: L.isTracked(s, plan.athlete, e), logged: mine.map(setOf) };
    });
    out.push({
      date, person: NAMES[plan.athlete], block: b.title, week: plan.week, day: plan.day, title: plan.title,
      status: !L.isWorkDay(full) ? "rest day" : why && !logged ? `not counted (${why})` : picked === "skipped" && !why ? "not done" : picked === "done" ? "done" : date > today && !logged ? "upcoming" : L.missedByLog(s, base, date) ? "not done (nothing logged)" : logged ? "done" : date === today ? "today, nothing logged yet" : "done (programmed means done)",
      different_workout: full.different || undefined, exercises,
      other_logged: sets.filter((r) => !used.has(r.id)).map((r) => ({ name: r.prescriptionSnapshot?.name || r.exerciseId, ...setOf(r) })),
    });
  }
  const older = s.records.filter((r) => r.type === "set" && !known.has(r.sessionId) && who.includes(r.athlete) && r.date >= start && r.date <= end).map((r) => ({ date: r.date, person: NAMES[r.athlete], name: r.prescriptionSnapshot?.name || r.exerciseId, ...setOf(r) }));
  return { note: "Dates are program days, not the day it was typed in. Untracked work has no logged sets; that does not mean it was skipped.", sessions: out.sort((a, b) => a.date.localeCompare(b.date) || a.person.localeCompare(b.person)), outside_program: older, ...(saved.warning ? { warning: saved.warning } : {}) };
}
const TOOLS = {
  sync_status: {
    description: "FlyFightWin training logs: checks the cloud connection, counts what is stored for Zack and Hannah, shows when something last changed, and saves today's backup copy.",
    schema: { type: "object", properties: {}, additionalProperties: false },
    run: async () => { const st = await get("/v1/status"), s = await pull(); return { connected: true, access: st.role === "read" ? "read-only" : st.role, last_edit: st.lastEdit ? new Date(st.lastEdit).toLocaleString() : null, counts: counts(s), backup: saved }; },
  },
  get_sessions: {
    description: "FlyFightWin training sessions between two dates for Zack, Hannah or both: the planned work and the sets actually logged, placed on their program days.",
    schema: { type: "object", properties: { start: { type: "string", description: "First day, YYYY-MM-DD" }, end: { type: "string", description: "Last day, YYYY-MM-DD" }, person: { type: "string", enum: ["zack", "hannah", "both"], description: "Default both" } }, required: ["start", "end"], additionalProperties: false },
    run: sessions,
  },
  full_export: {
    description: "Saves everything from the FlyFightWin cloud as a normal app backup file on this Mac and returns its location and counts. Set include_data to also return the full contents (large).",
    schema: { type: "object", properties: { include_data: { type: "boolean" } }, additionalProperties: false },
    run: async ({ include_data }) => { const s = await pull(); return { ...saved, counts: counts(s), ...(include_data ? { data: s } : {}) }; },
  },
};
async function handle({ method, params }) {
  if (method === "initialize") return { protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "flyfightwin-logs", version: "1.0.0" } };
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.schema, annotations: { readOnlyHint: true, destructiveHint: false } })) };
  if (method === "tools/call") {
    const tool = Object.hasOwn(TOOLS, params?.name) && TOOLS[params.name];
    if (!tool) throw Object.assign(Error("Unknown tool"), { rpc: -32602 });
    try { return { content: [{ type: "text", text: JSON.stringify(await tool.run(params.arguments || {})) }] }; }
    catch (e) { return { isError: true, content: [{ type: "text", text: e.code === "ENOENT" ? "The read-only code file is missing from ~/.config/flyfightwin." : e.message }] }; }
  }
  throw Object.assign(Error("Method not found"), { rpc: -32601 });
}
let turn = Promise.resolve(); // one at a time, so two calls never pull over each other
readline.createInterface({ input: process.stdin }).on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined || !msg.method) return;
  turn = turn.then(async () => {
    let out;
    try { out = { result: await handle(msg) }; } catch (e) { out = { error: { code: e.rpc || -32603, message: e.message } }; }
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: msg.id, ...out })}\n`);
  });
});
