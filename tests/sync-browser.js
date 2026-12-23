// End-to-end sync check with two real backups, on this computer only:
//   node tests/sync-browser.js <zack.json> <hannah.json>
// Runs the Worker in Cloudflare's local runtime, the app in Chrome (three "phones") and the logs server. Prints counts, never data.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import * as M from "../src/model.js";
import { API } from "../src/sync.js";

const root = path.resolve(import.meta.dirname, ".."), tmp = fs.mkdtempSync(path.join(process.env.FFW_TMP || os.tmpdir(), "ffw-sync-"));
const wrangler = path.join(os.homedir(), ".local/share/flyfightwin-tools/node_modules/wrangler/bin/wrangler.js");
const [zack, hannah] = process.argv.slice(2).map((f) => M.validateStore(M.safeParse(fs.readFileSync(f, "utf8"))));
const PORT = 8191, CLOUD = 8192, code = () => randomBytes(20).toString("hex").toUpperCase(), pairCode = code(), readCode = code();
const sha = (s) => createHash("sha256").update(s).digest("hex"), pass = (m) => console.log("PASS", m);
const origin = `http://127.0.0.1:${PORT}`, api = `http://127.0.0.1:${CLOUD}`;
const env = { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_HIDE_BANNER: "true", CLOUDFLARE_CF_FETCH_ENABLED: "false", NODE_OPTIONS: "--dns-result-order=ipv4first", CI: "1" }, cwd = path.join(root, "cloud");
const TYPES = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const site = http.createServer((q, r) => {
  const f = path.join(root, decodeURIComponent(q.url.split("?")[0]).replace(/\/$/, "/index.html"));
  if (!f.startsWith(root) || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { "content-type": TYPES[path.extname(f)] || "text/plain" });
  r.end(f.endsWith("src/sync.js") ? fs.readFileSync(f, "utf8").replace(API, api) : fs.readFileSync(f)); // same app, local cloud
}).listen(PORT, "127.0.0.1");
let dev, browser, mcp;
try {
  const init = spawnSync(process.execPath, [wrangler, "d1", "execute", "flyfightwin", "--local", "--persist-to", tmp, "--file", "schema.sql", "--yes"], { cwd, env, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  dev = spawn(process.execPath, [wrangler, "dev", "--local", "--ip", "127.0.0.1", "--port", CLOUD, "--persist-to", tmp, "--var", `ALLOWED_ORIGIN:${origin}`, "--var", `PAIR_HASH:${sha(pairCode)}`, "--var", `READ_HASH:${sha(readCode)}`], { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  let devLog = ""; for (const s of [dev.stdout, dev.stderr]) s.on("data", (d) => (devLog += d));
  for (let i = 0; ; i++) { if (await fetch(api).then(() => true, () => false)) break; if (i > 200) throw Error(`local cloud did not start\n${devLog}`); await new Promise((r) => setTimeout(r, 200)); }
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const errors = [], hits = [];
  async function phone(person, store) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("request", (r) => r.url().startsWith(api) && hits.push({ person, url: r.url(), auth: r.headers().authorization }));
    await p.goto(`${origin}/index.html`); await p.waitForSelector("h1");
    if (store) { await p.evaluate(([k, s, a]) => { localStorage.setItem(k, s); localStorage.setItem("flyfightwin.resume", JSON.stringify({ athlete: a, tab: "Today", block: "athletic-strength-8", week: 6, day: "Monday", at: "2099-01-01" })); }, [M.KEY, JSON.stringify(store), person]); await p.reload(); await p.waitForSelector("h1"); }
    return p;
  }
  const storeOf = async (p) => JSON.parse(await p.evaluate((k) => localStorage.getItem(k), M.KEY));
  const map = (s) => new Map([...s.records.map((r) => [`r:${r.id}`, M.canonical(r)]), ...Object.entries(s.settings).map(([k, v]) => [`s:${k}`, M.canonical(v)])]);
  const same = (a, b) => { const x = map(a), y = map(b); assert.equal(x.size, y.size); for (const [k, v] of x) assert.equal(y.get(k), v, k); };
  const tab = (p, t) => p.click(`[data-tab="${t}"]`);
  const synced = (p) => p.waitForFunction(() => { const s = JSON.parse(localStorage.getItem("flyfightwin.sync") || "null"); return s && s.last && !s.error && !Object.keys(s.queue).length; }, null, { timeout: 30000 });
  async function pair(p, person) {
    await tab(p, "Settings"); await p.selectOption("#syncwho", person); await p.fill("#synccode", pairCode.replace(/(.{5})/g, "$1-")); await p.click('[data-act="sync-pair"]');
    await synced(p); await p.waitForFunction(() => /^Synced /.test(document.querySelector("#syncstat")?.textContent || ""));
  }
  const again = async (p) => { await p.evaluate(() => { const s = JSON.parse(localStorage.getItem("flyfightwin.sync")); s.last = 0; localStorage.setItem("flyfightwin.sync", JSON.stringify(s)); dispatchEvent(new Event("online")); }); await synced(p); };
  const html = async (p, who) => { await tab(p, "Settings"); await p.selectOption("#who", who); await tab(p, "Progress"); await p.click('[data-prange="all"]'); return p.innerHTML("#app"); };

  const z = await phone("z", zack), h = await phone("h", hannah);
  const before = await html(z, "z"), beforeH = await html(h, "h");
  await tab(z, "Settings"); assert.equal(hits.length, 0); same(await storeOf(z), zack); pass("no code entered: no network use, log untouched");
  await z.fill("#synccode", "WRONG".repeat(8)); await z.click('[data-act="sync-pair"]'); await z.waitForFunction(() => /not right/.test(document.querySelector("#syncerr").textContent));
  await z.fill("#synccode", readCode); await z.click('[data-act="sync-pair"]'); await z.waitForFunction(() => /read-only/.test(document.querySelector("#syncerr").textContent)); pass("wrong code and read-only code refused in the app");
  if (process.env.FFW_SHOTS) await z.screenshot({ path: `${process.env.FFW_SHOTS}/sync-off.png`, fullPage: true });
  const t0 = Date.now(); await pair(z, "z"); await pair(h, "h"); await again(z); console.log(`first sync of both phones: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (process.env.FFW_SHOTS) await z.screenshot({ path: `${process.env.FFW_SHOTS}/sync-on.png`, fullPage: true });
  const zs = await storeOf(z), hs = await storeOf(h), union = map(zs);
  same(zs, hs);
  let sets = 0;
  for (const b of [zack, hannah]) for (const [k, v] of map(b)) { assert.equal(union.get(k), v, k); if (k.startsWith("r:set:")) sets++; }
  assert.equal(zs.records.length, zack.records.length + hannah.records.length);
  pass(`every original entry is on both phones unchanged: ${sets} sets, ${zs.records.length} records, ${Object.keys(zs.settings).length} settings`);
  for (const k of ["imports", "conflicts", "revisions"]) { assert.equal(M.canonical(zs[k]), M.canonical(zack[k])); assert.equal(M.canonical(hs[k]), M.canonical(hannah[k])); } pass("imports, conflicts and revisions stayed on their own phone");
  assert.equal(await html(z, "z"), before); assert.equal(await html(h, "h"), beforeH); pass("Progress looks the same as before sync for both people");
  const n = await phone("n"); await pair(n, "z"); same(await storeOf(n), zs);
  assert.equal(await html(n, "z"), before); assert.equal(await html(n, "h"), beforeH); pass("new empty phone restored from the code alone, Progress identical");

  const go = async (p, who, day = "Monday") => { await tab(p, "Settings"); await p.selectOption("#who", who); await tab(p, "Today"); for (let i = 0; i < 9; i++) { const w = Number((await p.textContent(".wk span")).slice(5)); if (w === 7) break; await p.click(`[data-wk="${w > 7 ? -1 : 1}"]`); } await p.click(`[data-day="${day}"]`); };
  for (const p of [z, h, n]) await go(p, "z");
  const box = (p, i = 0) => p.locator("[data-set] [data-f=load]").nth(i);
  await z.context().setOffline(true); await box(z).fill("137.5"); await z.waitForTimeout(3000);
  await tab(z, "Settings"); assert.equal(await z.textContent("#syncstat"), "Waiting for connection"); await tab(z, "Today"); assert.equal(await box(z).inputValue(), "137.5");
  await z.context().setOffline(false); await synced(z); pass("offline edit saved at once, sent on reconnect");
  await box(h, 1).focus(); await h.keyboard.type("9"); await again(h).catch(() => {}); // Hannah's phone is mid-entry
  assert.equal(await h.evaluate(() => document.activeElement?.dataset.f), "load"); assert.equal(await box(h, 1).inputValue(), "9"); assert.notEqual(await box(h).inputValue(), "137.5");
  await h.keyboard.type("0"); await h.waitForTimeout(500); await h.evaluate(() => document.activeElement.blur());
  await h.waitForFunction(() => document.querySelector("[data-set] [data-f=load]").value === "137.5", null, { timeout: 15000 }); await synced(h); pass("typing is never interrupted; the change appears afterwards");
  await again(z); await again(n); same(await storeOf(z), await storeOf(h)); same(await storeOf(z), await storeOf(n));
  const after = await storeOf(z), now = map(after);
  for (const k of union.keys()) assert.ok(now.has(k), k);
  const past = [...union].filter(([k]) => k.startsWith("r:set:") && !k.includes("w7-monday-z")); for (const [k, v] of past) assert.equal(now.get(k), v); pass(`all ${past.length} earlier sets still unchanged after edits on three phones`);
  assert.ok(hits.length && hits.every((x) => !x.url.includes(pairCode) && !/code|auth/i.test(x.url))); pass("the code is only ever sent in a header");

  // The logs server Claude uses, against the same local cloud.
  fs.writeFileSync(path.join(tmp, "code.txt"), readCode, { mode: 0o600 });
  mcp = spawn(process.execPath, [path.join(root, "cloud/logs-mcp/server.mjs")], { env: { ...process.env, FFW_API: api, FFW_SITE: origin, FFW_CODE_FILE: path.join(tmp, "code.txt"), FFW_BACKUPS: path.join(tmp, "backups") }, stdio: ["pipe", "pipe", "inherit"] });
  let buf = "", id = 0; const wait = new Map();
  mcp.stdout.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); wait.get(m.id)?.(m); } });
  const rpc = (method, params) => new Promise((ok) => { wait.set(++id, ok); mcp.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`); });
  const tool = async (name, args = {}) => { const r = (await rpc("tools/call", { name, arguments: args })).result; assert.ok(!r.isError, r.content[0].text); return JSON.parse(r.content[0].text); };
  assert.equal((await rpc("initialize", { protocolVersion: "2025-06-18" })).result.serverInfo.name, "flyfightwin-logs");
  assert.deepEqual((await rpc("tools/list")).result.tools.map((t) => t.name), ["sync_status", "get_sessions", "full_export"]);
  const st = await tool("sync_status"); assert.equal(st.access, "read-only"); assert.equal(st.counts.records, after.records.length);
  const file = JSON.parse(fs.readFileSync(st.backup.file, "utf8")); M.validateStore(file); same(file, after); assert.equal(fs.statSync(st.backup.file).mode & 0o777, 0o600);
  assert.equal((await tool("full_export")).counts.records, after.records.length); assert.equal(fs.readdirSync(path.join(tmp, "backups")).length, 1);
  const s = await tool("get_sessions", { start: "2026-11-16", end: "2027-01-10" }), logged = s.sessions.flatMap((x) => [...x.exercises.flatMap((e) => e.logged), ...x.other_logged]).length + s.outside_program.length;
  assert.equal(logged, after.records.filter((r) => r.type === "set").length); assert.equal(s.sessions.length, 112); pass(`logs server: daily copy matches, all ${logged} set entries placed on program days`);
  assert.equal((await tool("get_sessions", { start: "2026-12-28", end: "2026-12-28", person: "zack" })).sessions[0].exercises.some((e) => e.logged.some((x) => x.load === 137.5)), true);
  assert.equal((await fetch(`${api}/v1/push`, { method: "POST", headers: { authorization: `Bearer ${readCode}`, origin }, body: "{}" })).status, 403); pass("read-only code cannot write");
  assert.deepEqual(errors, []);
  console.log("ALL PASS");
} finally {
  await browser?.close(); mcp?.kill(); dev?.kill(); site.close(); fs.rmSync(tmp, { recursive: true, force: true });
}
