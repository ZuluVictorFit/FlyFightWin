import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
const base = process.env.FFW_URL || "http://127.0.0.1:8123";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "allow" });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
await fs.mkdir("/tmp/shots", { recursive: true });
await page.goto(base + "/index.html");
await page.waitForSelector("h1");
// restore Zack's real backup
await page.setInputFiles("#restore1", "/home/claude/bk/b.json");
await page.waitForTimeout(600);
assert.match(await page.textContent("#notice"), /Restored/);
// Go to Week 4 Monday
await page.evaluate(() => localStorage.removeItem("flyfightwin.resume"));
await page.reload(); await page.waitForSelector("h1");
await page.click('[data-day="Monday"]');
// pin to Week 4 so the test does not depend on today's date
for (let i = 0; i < 8 && !(await page.textContent(".wk span")).endsWith(" 4"); i++) await page.click((await page.textContent(".wk span")) > "Week 4" ? '[data-wk="-1"]' : '[data-wk="1"]');
console.log("title:", await page.textContent("h1"), "|", await page.textContent(".wk span"));
// Only Z press and main tracked by default; check incline has no inputs
assert.equal(await page.locator('[data-section="c1-incline-dumbbell-bench"] input').count(), 0);
assert.ok(await page.locator('[data-section="b-barbell-z-press"] input').count() > 0);
assert.equal(await page.locator('[data-section="e-regular-push-up"] input').count(), 0);
// enter Z press top set
const top = page.locator('[data-section="b-barbell-z-press"] [data-set="0"]');
await top.locator("[data-f=load]").fill("135");
await top.locator("[data-f=rpe]").fill("8");
await page.waitForTimeout(700);
console.log("back:", await page.textContent("[data-back]"));
await page.screenshot({ path: "/tmp/shots/today.png", fullPage: true });
// resume after reload
await page.reload(); await page.waitForSelector("h1");
assert.equal(await page.locator('[data-section="b-barbell-z-press"] [data-set="0"] [data-f=load]').inputValue(), "135");
// session + set record exist
const rec = await page.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => /w\d+-monday-z$/.test(r.sessionId || "")).map((r) => `${r.type}:${r.status}:${r.load}x${r.reps}@${r.rpe}`));
console.log(rec);
assert.ok(rec.some((x) => /^set:done:135x\d+@8$/.test(x)));
// clear value -> set skipped, not fake data
await page.locator('[data-section="b-barbell-z-press"] [data-set="0"] [data-f=load]').fill("");
await page.locator('[data-section="b-barbell-z-press"] [data-set="0"] [data-f=rpe]').fill("");
await page.waitForTimeout(700);
// Tuesday run
await page.click('[data-day="Tuesday"]');
const sums = await page.locator("details > summary").allTextContents();
assert.ok(sums.some((x) => x.startsWith("Warm-up")) && sums.some((x) => x.startsWith("Cool-down")), JSON.stringify(sums));
assert.equal(await page.locator("details[open] > summary").count(), 2, "warm-up and cool-down start open");
await page.click('[data-day="Wednesday"]');
const wed = await page.locator("#app section h3").allTextContents();
assert.ok(wed.some((x) => x.startsWith("Main lift ramp-up")), JSON.stringify(wed));
assert.ok(wed.indexOf(wed.find((x) => x.startsWith("Main lift ramp-up"))) < wed.findIndex((x) => x.startsWith("Conventional barbell deadlift")));
await page.click('[data-day="Tuesday"]');
console.log("tue:", await page.textContent("h1"));
console.log(await page.locator(".pace").allTextContents());
await page.screenshot({ path: "/tmp/shots/run.png", fullPage: true });
const reps = page.locator('[data-section="work-interval-repetition-run"] .sets.rep');
assert.equal(await reps.count(), 8);
await reps.nth(0).locator("[data-f=time]").fill("0:44");
await reps.nth(0).locator("[data-f=hr]").fill("172");
await page.waitForTimeout(700);
console.log("rep1 pace:", await reps.nth(0).locator("[data-f=pace]").inputValue());
await page.screenshot({ path: "/tmp/shots/run.png", fullPage: true });
// week stepper to week 3 (4 x 3 min, time based)
await page.click('[data-wk="-1"]'); await page.click('[data-day="Tuesday"]');
const tr = page.locator('[data-section="work-interval-repetition-run"] .sets.rep');
console.log("w3 reps:", await tr.count(), await page.textContent(".date"));
await tr.nth(0).locator("[data-f=distance]").fill("0.4");
await page.waitForTimeout(700);
console.log("w3 rep1 pace:", await tr.nth(0).locator("[data-f=pace]").inputValue());
await page.screenshot({ path: "/tmp/shots/run2.png", fullPage: true });
// type a pace, distance fills in; type a distance, pace fills in
await tr.nth(1).locator("[data-f=pace]").fill("7:30");
await page.waitForTimeout(700);
console.log("pace->distance:", await tr.nth(1).locator("[data-f=distance]").inputValue());
assert.equal(await tr.nth(1).locator("[data-f=distance]").inputValue(), "0.40");
assert.equal(await tr.nth(0).locator("[data-f=pace]").inputValue(), "7:30");
assert.equal(await page.locator('[data-tab="Plan"]').count(), 0);
// carry weight across sets (accessory with tracking turned on)
await page.click('[data-tab="Settings"]');
await page.locator('[data-group="upper"]').check();
await page.click('[data-tab="Today"]'); await page.click('[data-wk="1"]'); await page.click('[data-day="Monday"]');
const inc = page.locator('[data-section="c1-incline-dumbbell-bench"] [data-set]');
const n = await inc.count();
await inc.nth(0).locator("[data-f=load]").fill("75");
await page.waitForTimeout(800);
for (let i = 0; i < n; i++) assert.equal(await inc.nth(i).locator("[data-f=load]").inputValue(), "75");
await inc.nth(1).locator("[data-f=load]").fill("70");
await page.waitForTimeout(800);
assert.equal(await inc.nth(0).locator("[data-f=load]").inputValue(), "75");
assert.equal(await inc.nth(n - 1).locator("[data-f=load]").inputValue(), "70");
const wkNow = (await page.textContent(".wk span")).match(/\d+/)[0];
const saved = await page.evaluate((w) => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.exerciseId === "incline-dumbbell-bench" && r.sessionId.endsWith(`:w${w}-monday-z`) && r.status === "done").map((r) => r.load), wkNow);
console.log("incline saved:", saved);
assert.equal(saved.length, n);
// Z press top set must NOT carry into back-offs
assert.equal(await page.locator('[data-section="b-barbell-z-press"] [data-set="1"] [data-f=load]').inputValue(), "");
// Block 2: open from Settings, program shows exactly as written
await page.click('[data-tab="Settings"]');
await page.click('[data-block="athletic-strength-8-block2"]');
assert.match(await page.textContent("h1"), /Upper Strength \| Strict Press/);
assert.match(await page.textContent(".date"), /Block 2/);
const rows = page.locator('[data-section="b-barbell-strict-press"] [data-set]');
assert.equal(await rows.count(), 6);
assert.equal(await rows.nth(0).locator("[data-f=reps]").getAttribute("placeholder"), "6");
assert.equal(await rows.nth(4).locator("[data-f=reps]").getAttribute("placeholder"), "2");
assert.equal(await rows.nth(5).locator("[data-f=rpe]").count(), 1);
await rows.nth(0).locator("[data-f=load]").fill("95");
await page.waitForTimeout(800);
assert.equal(await rows.nth(5).locator("[data-f=load]").inputValue(), "95");
await rows.nth(2).locator("[data-f=load]").fill("105");
await rows.nth(4).locator("[data-f=load]").fill("115");
await rows.nth(5).locator("[data-f=rpe]").fill("7");
await page.waitForTimeout(800);
const sp = await page.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.type === "set" && r.sessionId.startsWith("athletic-strength-8-block2") && r.status === "done").map((r) => `${r.slot}:${r.load}x${r.reps}${r.rpe ? "@" + r.rpe : ""}`));
console.log("strict press:", sp.join(" "));
assert.deepEqual([...sp].sort(), ["0:95x6", "1:95x6", "2:105x4", "3:105x4", "4:115x2", "5:115x2@7"]);
// Wednesday top set: no back-off calculator in percent mode, set rows are 4
await page.click('[data-day="Wednesday"]');
assert.equal(await page.locator('[data-section="b-ssb-squat"] [data-set]').count(), 4);
assert.equal(await page.locator("[data-back]").count(), 0);
// Week 7 Tuesday: three timed reps then four 200s
for (let i = 0; i < 6; i++) await page.click('[data-wk="1"]');
await page.click('[data-day="Tuesday"]');
const seg = page.locator('[data-section="work-cruise-interval-reps"] .sets.rep');
assert.equal(await seg.count(), 7);
assert.equal(await seg.nth(0).locator("[data-f=distance]").count(), 1);
assert.equal(await seg.nth(3).locator("[data-f=time]").count(), 1);
console.log("segment paces:", await page.locator(".pace").allTextContents());
await seg.nth(3).locator("[data-f=time]").fill("0:46");
await page.waitForTimeout(800);
// back to block 1: previous data untouched
await page.click('[data-tab="Settings"]');
await page.click('[data-block="athletic-strength-8"]');
assert.match(await page.textContent(".date"), /Block 1/);
const b1 = await page.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.type === "set" && r.sessionId.startsWith("athletic-strength-8:") && r.status === "done").length);
assert.ok(b1 > 100, "block 1 records still present: " + b1);
// Settings
await page.click('[data-tab="Settings"]');
await page.screenshot({ path: "/tmp/shots/settings.png", fullPage: true });
await page.click('[data-tab="Progress"]');
await page.screenshot({ path: "/tmp/shots/progress.png", fullPage: true });
// overflow check at 320
await page.setViewportSize({ width: 320, height: 700 }); await page.click('[data-tab="Today"]');
const w = await page.evaluate(() => document.documentElement.scrollWidth);
assert.ok(w <= 320, "horizontal overflow " + w);
// offline
await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForTimeout(500);
await ctx.setOffline(true); await page.reload(); await page.waitForSelector("h1");
console.log("offline ok:", await page.textContent("h1"));
console.log("errors:", errors);
assert.deepEqual(errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e)), []);
await browser.close();
