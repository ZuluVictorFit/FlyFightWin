// Holiday deload, Block 2 on Jan 4, Week 2 trial updating paces. Usage: node tests/dates-browser.js <zack.json>
import { chromium } from "playwright";
import assert from "node:assert/strict";
const file = process.argv[2];
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: "America/Los_Angeles" });
const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.route(/workers\.dev/, (r) => r.abort());
await p.clock.setFixedTime(new Date("2026-12-30T08:00:00-08:00"));
await p.goto("http://127.0.0.1:8123/index.html"); await p.waitForSelector("h1");
await p.setInputFiles("#restore1", file); await p.waitForTimeout(1200);
const logs = () => p.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.status === "done").map((r) => r.id + JSON.stringify([r.load, r.reps, r.rpe, r.distance, r.seconds])).sort());
const before = await logs();
const go = async (o) => { await p.evaluate((o) => localStorage.setItem("flyfightwin.resume", JSON.stringify({ athlete: "z", tab: "Today", at: "2099-01-01", ...o })), o); await p.reload(); await p.waitForSelector("h1"); };
await go({ block: "athletic-strength-8", week: 7, day: "Wednesday" });
assert.match(await p.textContent("#app"), /Holiday deload\. Not counted unless you log something\./);
assert.equal(await p.locator("#daystatus").count(), 0);
if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/deload.png` });
await go({ block: "athletic-strength-8", week: 8, day: "Tuesday" });
assert.match(await p.textContent("#app"), /Block 1 has ended/);
// Jan 4: opens Block 2 Week 1 Monday by itself
await p.clock.setFixedTime(new Date("2027-01-04T06:00:00-08:00"));
await p.evaluate(() => localStorage.setItem("flyfightwin.resume", JSON.stringify({ athlete: "z", tab: "Today", block: "athletic-strength-8", week: 7, day: "Wednesday", at: "2027-01-01" })));
await p.reload(); await p.waitForSelector("h1");
assert.match(await p.textContent(".date"), /Jan 4 · Block 2/);
// Week 2 trial, typed slowly; then Week 3 interval pace follows it
await p.clock.setFixedTime(new Date("2027-01-16T08:00:00-08:00"));
await go({ block: "athletic-strength-8-block2", week: 3, day: "Tuesday" });
const oldPace = await p.locator(".pace").first().textContent();
await go({ block: "athletic-strength-8-block2", week: 2, day: "Tuesday" });
assert.match(await p.textContent(".date"), /Jan 12/);
assert.match(await p.textContent("#app"), /2-mile time trial/); assert.doesNotMatch(await p.textContent("#app"), /Repetition run/);
const t = p.locator("[data-f=time]");
for (const d of "1320") { await t.press(d); await p.waitForTimeout(500); }
assert.equal(await t.inputValue(), "13:20");
if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/trial.png` });
await go({ block: "athletic-strength-8-block2", week: 3, day: "Tuesday" });
const newPace = await p.locator(".pace").first().textContent();
assert.notEqual(newPace, oldPace);
await p.click('[data-tab="Progress"]'); await p.click('[data-prange="all"]');
const card = (await p.locator(".pcard").first().innerText()).replace(/\n+/g, " | ");
assert.doesNotMatch(card, /Dec (2[4-9]|3\d)|W8/);
const after = await logs();
assert.equal(before.filter((x) => !after.includes(x)).length, 0);
console.log("dates ok", { oldPace, newPace, card, kept: before.length, errs }); assert.deepEqual(errs, []);
await b.close();
