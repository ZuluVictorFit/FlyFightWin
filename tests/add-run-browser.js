// Add a run on a lift day, against a real backup. Usage: node tests/add-run-browser.js <backup.json>
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => d.accept());
const logs = () => p.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.status === "done").map((r) => r.id + JSON.stringify([r.load, r.reps, r.rpe, r.distance, r.seconds, r.averageHr])).sort());
await p.goto("http://127.0.0.1:8123/index.html"); await p.waitForSelector("h1");
await p.setInputFiles("#restore1", process.argv[2]); await p.waitForTimeout(1200);
const before = await logs();
await p.evaluate(() => localStorage.setItem("flyfightwin.resume", JSON.stringify({ athlete: "z", tab: "Today", block: "athletic-strength-8", week: 7, day: "Wednesday", at: "2099-01-01" })));
await p.reload(); await p.waitForSelector("h1");
const openWarm = () => p.locator("details", { hasText: "Warm-up" }).first().evaluate((d) => d.open);
assert.equal(await openWarm(), true); // normal day: warm-up open
await p.check("#different");
assert.equal(await openWarm(), false); assert.equal(await p.locator("details.planned").evaluate((d) => d.open), false);
await p.screenshot({ path: "/tmp/shots/diff-min.png" });
await p.click("details.planned summary"); await p.locator("details.planned [data-include]").first().check();
assert.equal(await p.locator("details.planned").evaluate((d) => d.open), true); // stays open while picking
await p.locator("details.planned [data-include]").first().uncheck();
// the switch swaps forms in place; an open form does not survive a restart or a day change
await p.click('[data-act="add-open"]'); assert.equal(await p.locator("#fname").count(), 1);
await p.screenshot({ path: "/tmp/shots/add-switch.png" });
await p.locator('.sheet [data-act="run-open"]').click(); assert.equal(await p.locator("#rtype").count(), 1);
await p.locator('.sheet [data-act="add-open"]').click(); assert.equal(await p.locator("#fname").count(), 1);
await p.reload(); await p.waitForSelector("h1"); assert.equal(await p.locator(".sheet").count(), 0);
await p.click('[data-act="add-open"]'); await p.click('[data-day="Thursday"]'); await p.click('[data-day="Wednesday"]'); assert.equal(await p.locator(".sheet").count(), 0);
await p.click('[data-act="run-open"]');
await p.selectOption("#rtype", "interval");
await p.screenshot({ path: "/tmp/shots/run-form.png" });
await p.fill("#rsets", "0"); await p.click('[data-act="run-save"]');
assert.equal(await p.textContent("#ferr"), "Reps must be 1 to 30");
await p.fill("#rsets", "4"); await p.fill("#reach", "3"); await p.fill("#rrest", "2 min easy jog");
await p.click('[data-act="run-save"]');
const iv = p.locator('section:has(h3:text-matches("^Intervals"))');
assert.equal(await iv.locator("[data-set]").count(), 4);
assert.match(await iv.innerText(), /4 x 3 min[\s\S]*I \d:\d\d \/mi/);
await iv.locator('[data-act="add-set"]').click();
assert.equal(await iv.locator("[data-set]").count(), 5);
for (let i = 0; i < 5; i++) { await iv.locator(`[data-set="${i}"] [data-f=pace]`).pressSequentially("650"); await iv.locator(`[data-set="${i}"] [data-f=hr]`).fill("172"); }
await p.waitForTimeout(600);
// mile repeats log time only; pace follows
await p.click('[data-act="run-open"]'); await p.selectOption("#rtype", "threshold");
await p.fill("#rsets", "2"); await p.fill("#reach", "1"); await p.selectOption("#runit", "mi"); await p.click('[data-act="run-save"]');
const th = p.locator('section:has(h3:text-matches("^Threshold"))');
await th.locator('[data-set="0"] [data-f=time]').pressSequentially("715"); await p.waitForTimeout(500);
assert.equal(await th.locator('[data-set="0"] [data-f=pace]').inputValue(), "7:15");
// easy run: one block
await p.click('[data-act="run-open"]'); await p.click('[data-act="run-save"]');
const ez = p.locator('section:has(h3:text-matches("^Easy run"))').last();
await ez.locator("[data-f=distance]").fill("3.1"); await ez.locator("[data-f=time]").pressSequentially("2700"); await p.waitForTimeout(500);
await p.reload(); await p.waitForSelector("h1");
assert.equal(await iv.locator('[data-set="4"] [data-f=hr]').inputValue(), "172");
assert.match(await iv.locator('[data-set="0"] [data-f=pace]').inputValue(), /^6:(49|50|51)$/); // through distance and back
assert.equal(await ez.locator("[data-f=time]").inputValue(), "27:00");
await p.screenshot({ path: "/tmp/shots/run-day.png", fullPage: true });
let now = await logs();
assert.equal(now.filter((x) => !before.includes(x) && x.startsWith("set:")).length, 7); // 5 + 1 + 1
assert.ok(before.every((x) => now.includes(x)), "an existing log changed");
await p.click('[data-tab="Progress"]'); await p.click('[data-prange="block"]');
await p.locator('[data-key="run:fitness"]').screenshot({ path: "/tmp/shots/run-chart.png" });
assert.match(await p.textContent('[data-key="run:fitness"] .pro'), /I pace · 5 ×[\s\S]*T pace · 1 × 1 mi/);
// removing the runs restores the log exactly
await p.click('[data-tab="Today"]');
for (let i = 0; i < 3; i++) await p.locator('[data-act="add-remove"]').first().click();
now = (await logs()).filter((x) => x.startsWith("set:"));
assert.deepEqual(now, before.filter((x) => x.startsWith("set:")));
assert.deepEqual(errs, []);
console.log(`ok: ${before.length} existing entries unchanged`);
await b.close();
