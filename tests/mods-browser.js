// Swap / add / different-workout flow against a real backup. Usage: node tests/mods-browser.js <backup.json>
import { chromium } from "playwright";
import assert from "node:assert/strict";
const file = process.argv[2] || "/home/claude/bk/b.json";
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })).newPage();
const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => d.accept());
await p.goto("http://127.0.0.1:8123/index.html"); await p.waitForSelector("h1");
await p.setInputFiles("#restore1", file); await p.waitForTimeout(1200);
const logBefore = await p.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.status === "done").map((r) => r.id + JSON.stringify([r.load, r.reps, r.rpe, r.distance, r.seconds])).sort());
await p.evaluate(() => { const r = JSON.parse(localStorage.getItem("flyfightwin.resume") || "{}"); localStorage.setItem("flyfightwin.resume", JSON.stringify({ ...r, athlete: "z", tab: "Today", block: "athletic-strength-8", week: 6, day: "Friday", at: "2099-01-01" })); });
await p.reload(); await p.waitForSelector("h1");
// swap the clean
await p.click('[data-section="b1-hang-power-clean"] [data-act="swap-open"]').catch(async () => { await p.locator('section:has(h3:text-matches("Hang power clean")) [data-act="swap-open"]').click(); });
await p.fill("#fname", "Sandbag squat triple extension");
await p.click('[data-act="swap-save"]');
const sw = p.locator('section:has(h3:text-matches("Sandbag squat triple extension"))');
assert.match(await sw.innerText(), /Swapped for Hang power clean/);
await sw.locator('[data-set="0"] [data-f=load]').fill("150");
await sw.locator('[data-set="0"] [data-f=reps]').fill("3");
await sw.locator('[data-set="0"] [data-f=rpe]').fill("7");
await p.waitForTimeout(600);
// add exercise
await p.click('[data-act="add-open"]');
await p.click('[data-act="add-save"]');
assert.equal(await p.textContent("#ferr"), "Enter an exercise name");
await p.fill("#fname", "Tricep rope pushdown"); await p.fill("#fsets", "2");
await p.click('[data-act="add-save"]');
const add = p.locator('section:has(h3:text-matches("Tricep rope pushdown"))');
assert.equal(await add.locator("[data-set]").count(), 2);
await add.locator('[data-act="add-set"]').click();
assert.equal(await add.locator("[data-set]").count(), 3);
await add.locator('[data-set="0"] [data-f=load]').fill("50");
await add.locator('[data-set="0"] [data-f=reps]').fill("15");
await p.waitForTimeout(600);
// survives reload
await p.reload(); await p.waitForSelector("h1");
assert.equal(await p.locator('section:has(h3:text-matches("Sandbag squat")) [data-set="0"] [data-f=load]').inputValue(), "150");
assert.equal(await p.locator('section:has(h3:text-matches("Tricep rope")) [data-set="0"] [data-f=reps]').inputValue(), "15");
// different workout toggle collapses the plan, keeps it loggable
await p.check("#different");
assert.equal(await p.locator("details.planned").count(), 1);
assert.match(await p.textContent("details.planned summary"), /Planned workout · keep 1 of \d+/); // the swap already has a logged set
// keep a planned item: it becomes a normal loggable card outside the folded list
const firstPlanned = p.locator("details.planned [data-include]:not([disabled])").first();
const keepId = await firstPlanned.getAttribute("data-include");
await p.locator("details.planned").evaluate((d) => (d.open = true));
await firstPlanned.check();
assert.equal(await p.locator(`#app > section[data-section="${keepId}"] [data-set]`).count() > 0 || await p.locator(`section[data-section="${keepId}"]`).count() > 0, true);
assert.match(await p.textContent("details.planned summary"), /keep 2 of/);
await p.locator(`details.planned [data-include="${keepId}"]`).uncheck();
assert.match(await p.textContent("details.planned summary"), /keep 1 of/);
await p.screenshot({ path: "/tmp/shots/mods.png", fullPage: true });
await p.uncheck("#different");
// progress shows the swap and the add under Your added exercises; the clean notes the swap
await p.click('[data-tab="Progress"]'); await p.click('[data-prange="all"]');
const titles = await p.$$eval(".pcard h3", (x) => x.map((y) => y.textContent));
assert.ok(titles.includes("Sandbag squat triple extension") && titles.includes("Tricep rope pushdown"), JSON.stringify(titles));
assert.match(await p.textContent("#app"), /Your added exercises/);
await p.screenshot({ path: "/tmp/shots/mods-progress.png", fullPage: true });
// remove the added exercise; undo the swap
await p.click('[data-tab="Today"]');
await p.click('section:has(h3:text-matches("Tricep rope")) [data-act="add-remove"]');
assert.equal(await p.locator('section:has(h3:text-matches("Tricep rope"))').count(), 0);
await p.click('section:has(h3:text-matches("Sandbag squat")) [data-act="swap-undo"]');
assert.equal(await p.locator('section:has(h3:text-matches("^Hang power clean"))').count(), 1);
// swap with only the fields you pick: leg raises tracked by reps only
await p.click('[data-day="Monday"]');
const abw = p.locator('section:has(h3:text-matches("^Ab wheel"))').first();
if (await abw.count()) {
  await abw.locator('[data-act="swap-open"]').click();
  await p.fill("#fname", "Hanging leg raise");
  for (const f of ["load", "rpe", "reps"]) await p.locator(`input[name=ffield][value=${f}]`).uncheck();
  await p.click('[data-act="swap-save"]');
  assert.equal(await p.textContent("#ferr"), "Track reps, distance or time");
  await p.locator("input[name=ffield][value=reps]").check();
  await p.click('[data-act="swap-save"]');
  const lr = p.locator('section:has(h3:text-matches("Hanging leg raise"))');
  assert.deepEqual(await lr.locator('[data-set="0"] [data-f]').evaluateAll((x) => x.map((i) => i.dataset.f)), ["reps"]);
  await lr.locator('[data-set="0"] [data-f=reps]').fill("12");
  await p.waitForTimeout(600);
  await lr.locator('[data-act="swap-undo"]').click();
} else throw Error("ab wheel not found on Monday");
// back-offs on a main lift carry among themselves; the top set does not carry
await p.click('[data-day="Monday"]');
const zp = p.locator('section:has(h3:text-matches("^Barbell Z press"))');
const zn = await zp.locator("[data-set]").count();
for (let i = 0; i < zn; i++) await zp.locator(`[data-set="${i}"] [data-f=load]`).fill("");
await zp.locator('[data-set="0"] [data-f=load]').pressSequentially("155");
assert.equal(await zp.locator('[data-set="1"] [data-f=load]').inputValue(), "");
await zp.locator('[data-set="1"] [data-f=load]').pressSequentially("135");
for (let i = 2; i < zn; i++) assert.equal(await zp.locator(`[data-set="${i}"] [data-f=load]`).inputValue(), "135");
await p.waitForTimeout(600);
for (let i = 0; i < zn; i++) await zp.locator(`[data-set="${i}"] [data-f=load]`).fill("");
await p.waitForTimeout(600);
// optional work: roller has Did it + reps box; reps tick Did it
await p.click('[data-day="Wednesday"]');
const ro = p.locator('section:has(h3:text-matches("roller", "i"))');
assert.equal(await ro.locator("[data-did]").count(), 1);
await ro.locator("[data-did]").check();
await p.reload(); await p.waitForSelector("h1");
assert.equal(await p.locator('section:has(h3:text-matches("roller", "i")) [data-did]').isChecked(), true);
await p.locator('section:has(h3:text-matches("roller", "i")) [data-did]').uncheck();
await p.locator('section:has(h3:text-matches("roller", "i")) [data-set="0"] [data-f=reps]').fill("8");
await p.waitForTimeout(700);
assert.equal(await p.locator('section:has(h3:text-matches("roller", "i")) [data-did]').isChecked(), true);
assert.equal(await p.locator('section:has(h3:text-matches("roller", "i")) [data-did]').isDisabled(), true);
await p.locator('section:has(h3:text-matches("roller", "i")) [data-set="0"] [data-f=reps]').fill("");
await p.waitForTimeout(700);
assert.equal(await p.locator('section:has(h3:text-matches("roller", "i")) [data-did]').isChecked(), false);
// day status: skip a day, it folds away and is counted; back to done as planned
await p.click('[data-day="Tuesday"]');
await p.selectOption("#daystatus", "skipped");
assert.match(await p.textContent(".skipnote"), /Not done/);
assert.equal(await p.locator("#different").count(), 0);
await p.reload(); await p.waitForSelector("h1");
assert.equal(await p.locator("#daystatus").inputValue(), "skipped");
await p.click('[data-tab="Progress"]'); await p.click('[data-prange="all"]');
assert.match(await p.textContent("#app"), /Training days[\s\S]*Not done[\s\S]*W6 Tue/);
await p.click('[data-tab="Today"]');
await p.selectOption("#daystatus", "done");
assert.equal(await p.locator(".skipnote").count(), 0);
// every log that existed before is untouched
const logAfter = await p.evaluate(() => JSON.parse(localStorage.getItem("flyfightwin.log.v3")).records.filter((r) => r.status === "done").map((r) => r.id + JSON.stringify([r.load, r.reps, r.rpe, r.distance, r.seconds])).sort());
const lost = logBefore.filter((x) => !logAfter.includes(x));
console.log("before:", logBefore.length, "after:", logAfter.length, "lost:", lost.length, "errors:", errs);
assert.equal(lost.length, 0);
assert.deepEqual(errs, []);
await b.close();
