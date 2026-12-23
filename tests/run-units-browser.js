// Run distance in meters or miles: meters convert to miles for the record, pace uses the real distance,
// the choice is remembered per run type, and long runs stay in miles.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://127.0.0.1:8123/index.html"); await p.waitForSelector("h1");
const go = async (w, d) => { await p.evaluate(([w, d]) => localStorage.setItem("flyfightwin.resume", JSON.stringify({ athlete: "z", tab: "Today", block: "athletic-strength-8", week: w, day: d, at: "2099-01-01" })), [w, d]); await p.reload(); await p.waitForSelector("h1"); };
const rec = () => p.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.type === "set" && r.distance).map((r) => [r.sessionId.split(":")[1], r.slot, r.distance, r.distanceUnit]));
await go(6, "Tuesday"); // 4 x 4 min
assert.equal(await p.locator('[data-dunit="mi"]').getAttribute("aria-pressed"), "true");
await p.click('[data-dunit="m"]');
const d0 = p.locator('[data-set="0"] [data-f=distance]');
await d0.fill("945"); await p.waitForTimeout(500);
assert.equal(await p.locator('[data-set="0"] [data-conv]').textContent(), "= 0.59 mi");
assert.equal(await p.locator('[data-set="0"] [data-f=pace]').inputValue(), "6:49"); // 4:00 over 945 m
await p.locator("h1").click(); await p.waitForTimeout(300);
let r = await rec();
assert.deepEqual(r.find((x) => x[0] === "w6-tuesday-z" && x[1] === 0), ["w6-tuesday-z", 0, 0.5872, "mi"]);
await p.reload(); await p.waitForSelector("h1");
assert.equal(await d0.inputValue(), "945"); // remembered meters, exact round trip
// pace typed in meters mode fills meters
await p.locator('[data-set="1"] [data-f=pace]').pressSequentially("652"); await p.waitForTimeout(500);
assert.equal(await p.locator('[data-set="1"] [data-f=distance]').inputValue(), "937");
await p.click('[data-dunit="mi"]');
assert.equal(await d0.inputValue(), "0.59");
// another week of the same run type remembers the choice; long run defaults to miles
await p.click('[data-dunit="m"]');
await go(3, "Tuesday");
assert.equal(await p.locator('[data-dunit="m"]').getAttribute("aria-pressed"), "true");
await go(6, "Saturday");
assert.equal(await p.locator('[data-dunit="mi"]').getAttribute("aria-pressed"), "true");
await p.locator('[data-f=distance]').fill("6"); await p.locator('[data-f=time]').pressSequentially("5830"); await p.waitForTimeout(500);
assert.equal(await p.locator("[data-pace]").textContent(), "9:45");
await p.click('[data-dunit="m"]');
assert.equal(await p.locator('[data-f=distance]').inputValue(), "9656");
assert.equal(await p.locator("[data-pace]").textContent(), "9:45");
console.log("run units ok", errs); assert.deepEqual(errs, []);
await b.close();
