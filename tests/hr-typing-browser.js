// Slow HR typing must not show "Not saved"; a real bad value still does when leaving the box.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://127.0.0.1:8123/index.html"); await p.waitForSelector("h1");
await p.evaluate(() => localStorage.setItem("flyfightwin.resume", JSON.stringify({ athlete: "h", tab: "Today", block: "athletic-strength-8", week: 6, day: "Tuesday", at: "2099-01-01" })));
await p.reload(); await p.waitForSelector("h1");
const toasts = [];
await p.exposeFunction("seen", (x) => toasts.push(x));
await p.evaluate(() => new MutationObserver(() => { const t = document.body.innerText.match(/Not saved:[^\n]*/); if (t) window.seen(t[0]); }).observe(document.body, { childList: true, subtree: true, characterData: true }));
const hr = p.locator("[data-f=hr]").first();
for (const d of "146") { await hr.press(d); await p.waitForTimeout(700); } // slower than the 350 ms autosave
await p.locator("h1").click(); await p.waitForTimeout(400);
console.log("toasts:", toasts); assert.deepEqual(toasts, [], "no error while typing a valid HR slowly");
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.find((r) => r.type === "set" && r.athlete === "h" && r.averageHr)?.averageHr);
assert.equal(saved, 146);
await hr.fill(""); await hr.press("5"); await p.waitForTimeout(700);
assert.deepEqual(toasts, [], "still quiet mid-typing");
await p.locator("h1").click(); await p.waitForTimeout(400);
assert.ok(toasts.some((x) => /Average HR/.test(x)), "a real bad HR is flagged when leaving the box");
console.log("hr typing ok", errs);
assert.deepEqual(errs, []);
await b.close();
