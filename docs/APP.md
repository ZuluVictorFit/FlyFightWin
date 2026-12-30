# FlyFightWin app (PWA)

- Hosting: GitHub Pages from `main`. Install: Safari, Share, Add to Home Screen.
- Logging: every edit saves immediately as a final record (`src/live.js`). Clearing a field marks the set skipped; no values are invented.
- Tracking defaults: runs and main lifts (Z press, squat/deadlift, cleans, push press) on. Everything else off. Bodyweight work, warm-ups, strides, Pallof press, curls are never trackable. Toggles live in Settings (per group and per exercise, per athlete).
- Resume: last athlete, tab, week and day stored in `flyfightwin.resume`.
- Data: `flyfightwin.log.v3` (unchanged schema). Old unfinished drafts are converted to records on first launch or restore.
- iPhone home-screen apps keep storage separate from Safari. Export from Safari once, then Restore in the installed app.
- Offline: `sw.js` (network first, cache fallback). Bump `CACHE` when adding files to `SHELL`.
- Tests: `npm test`; browser check: `npm run test:browser` with a server on port 8123.

## Blocks
- `data/blocks.json` lists blocks (id, title, file, default start date). The app opens the block whose start date has passed, and resumes where you left off unless a newer block has started since.
- Each block is its own program file with its own session ids, so history from earlier blocks is never touched. Settings lists every block and its start date; tapping one opens it.
- Written programs (TXT) are converted with `scripts/import_block_txt.py`; text is copied verbatim and `tests/block2.test.js` rebuilds the source file from the JSON and compares it line for line. Source files live in `docs/blocks/`.
- Block 2 percent-of-1RM tops carry `top.loadBasis = "e1rm-percent"`. Target weights from e1RM are not calculated yet.

## Top-set targets
- Percent-of-e1RM rows (Block 2) show exact targets; RPE-prescribed top sets show a range (`src/targets.js`).
- e1RM = highest estimate among the athlete's last 4 logged top sets (slot 1) of the same lift, from the RTS chart (needs load, reps and RPE; sets without RPE are ignored). Range = load for the prescribed reps at the low and high end of the prescribed RPE band, rounded to 5 lb.
- No progression factor is assumed. The range moves with logged data and with the week's prescribed reps and RPE.

## Progress page
- `src/progress.js`. One card per tracked exercise (follows the Settings tracking toggles) plus one card per run pace type (E, T, I, R, 2-mile).
- Gold dot = heaviest set of the session. Grey line = e1RM from the top-set row (same basis as the target range), only for main barbell, SSB and trap bar lifts. Crimson (#B5303F, a lighter screen tint of brand crimson) dotted line joins the heaviest sets. Gold ring = best e1RM.
- Trend: least-squares fit over the last 6 points; ±2% of the mean for lifts (e1RM when available, else weight), ±1% for runs (faster = progressing). Fewer than 3 points shows "–".
- Range: Block, Last 8 weeks (default), All. Run charts use a normal axis, so a falling line means faster.
- Running fitness: each T, I, M and 2-mile-pace session converts to the VDOT whose prescribed pace equals the average pace run (inverse of the app's pace engine); time trials use the race formula and get a gold ring. Distance-weighted per session. R sessions and easy runs are excluded. Time-based reps use the prescribed duration as the time. Dashed line = current pace VDOT.
- Easy runs: separate pace card (E and long easy runs), falling line = faster.
- Lifts without e1RM: dot labels show weight × reps; if the weight is unchanged the Change stat and trend count reps.
- Trend (replaces the slope-only rule): Progressing = one of the last 2 sessions beat every earlier session (e1RM by more than 1%; otherwise more weight, or more reps at the same weight; VDOT by 1%; easy pace 1% faster). Declining = the last 2 are both clearly below the best (3%, or 2+ reps fewer at the same weight) and the slope is down. Otherwise Maintaining. Under 3 sessions: "–".
- "Ready to add weight" (non-barbell, non-power lifts): at the current weight, every set hit the top of a prescribed rep range, or beat a fixed rep target, in 2 of the last 3 sessions.

## Swap, add, different workout
- Log-side only: stored per session in `settings["mods:<sessionId>"]` (swaps, added, extra sets, different flag). The program files are never changed, and the session record keeps the planned snapshot.
- Swap: replaces one exercise for that session with a named lift (`sw-<id>`); Undo restores the planned lift and keeps any logged swap sets in history.
- + Add exercise: appended after the workout (`add-<id>`); Remove marks its sets skipped.
- Swaps and adds track only the fields picked (Weight, Reps, RPE, RIR, Distance, Time; default Weight, Reps, RPE). A set needs reps, distance or time to count. Older specs with `logAs` map to fields. Unweighted custom work charts best reps, distance or time.
- Did a different workout: the planned work folds into a "Planned workout · keep N of M" list with a switch per exercise. Kept items become normal cards (loggable, swappable); items with logged sets always stay kept.
- Custom lifts are tracked by default (Settings > Your added exercises to turn off), never get stand-in reps, and chart under "Your added exercises". Program lift cards list the dates they were swapped out.
- Browser check: `node tests/mods-browser.js <backup.json>` (asserts no existing log changes).
- Optional work (name contains "(optional)"): a "Did it" check saves a completion record with no numbers (`completed: true`, the one allowed exception to "a done set needs reps, time or distance"). Entering numbers ticks and locks it. Untracked optional work (bodyweight) gets an optional Reps box. Progress shows an "Optional work" card: done of planned sessions so far. Prescribed work keeps "programmed means done".
- Weight carry-over on main lifts: the top set never carries; a back-off weight carries into later back-offs.
- Workout card "Last:" line: the final set logged in the most recent earlier session by program day (not entry date). Adds "Ready to add weight" (same rule as Progress, via `liftCue` in `src/progress.js`) on tracked accessory and dumbbell lifts; no suggested load.
- Autosave while typing skips a heart rate under 20 (a number still being typed); leaving the HR box saves and flags a real mistake. A run rep may be saved with heart rate only. Check: `node tests/hr-typing-browser.js`.
- Day status (work days only): a small "Day" picker under the title: Done (default; programmed means done) or Not done (stored as "skipped"). Stored in the session's mods. Skipped folds the plan away (still visible, nothing deleted) and hides Did a different workout. Progress shows a "Training days" card (as planned, different workout, not done, with the not-done dates); past days count, future days only once marked. Optional work on a skipped day is not counted as missed.
- No-log rule: a session with tracked work (runs, main lifts, anything tracked; optional work aside) and no logged set 2+ days after its programmed day counts as Not done automatically (`missedByLog` in `src/live.js`). The Day picker shows Not done with a note; logging late or picking Done (stored as status "done") overrides it. Untracked-only days keep "programmed means done".
- Run distance entry: run cards with typed distance (continuous runs and time-based reps) have a "Distance in mi | m" switch, remembered per athlete and run type (`settings["dunit:<athlete>:<exerciseId>"]`). Meters convert to the card's stored unit on save (4 decimals so they round-trip), a "= 0.59 mi" hint shows under each meters box, and pace uses the real distance. Fixed-distance reps (200 m) and the 2-mile trial have no switch. Check: `node tests/run-units-browser.js`.
- Swapped and added lifts show the same "Last:" line as programmed lifts: the final set logged for that exercise name in the most recent earlier session (weight × reps, or reps, distance or time for unweighted work, with RPE or RIR). Same exercise name = same history, so pick it from the suggestions.

## Block changeover and holiday deload (Dec 2026)
- `data/blocks.json`: Block 2 starts 2027-01-04. `pauses` on a block (from, to, label) marks planned time off; Block 1 has "Holiday deload" 2026-12-24 to 2027-01-03.
- `excused` in `src/live.js`: days in a pause, or past the next block's start (Block 1 Week 8), never count as Not done. Anything logged on them still counts. The day shows a short note instead of the Day picker.
- Block 2 v2: Week 2 Tuesday is the 2-mile time trial for both athletes (was 200 m reps); v1 is in `data/archive`. In Block 2 both athletes' paces follow their latest logged 2-mile trial. A pin from an older pace baseline no longer applies once a block carries a newer `referenceRevision`, and times under 7:30 are ignored as half-typed.
- Check: `node tests/dates-browser.js <zack.json>`.

## Add run
- "+ Add run" sits next to "+ Add exercise" on every day (use it with "Did a different workout" to run instead of lift). Types in `RUN_TYPES` (`src/live.js`): easy, tempo, threshold intervals, hard intervals (I), short fast reps (R), 2-mile pace reps, 2-mile time trial, other.
- Stored log-side in `settings["mods:<sessionId>"].added` as `{ id, run, sets, each, eachUnit, rest }`; the program file never changes. The card and records are the normal run ones, with the current VDOT pace target.
- Rep types ask for reps, length (min, sec, meters, miles) and recovery, prefilled from that athlete's own programmed dose (`runDose`), and have "+ Add rep". Mile repeats log time and are saved in meters.
- Added runs feed Running fitness and Easy runs (R reps and "other" are not charted, same as before). An added 2-mile trial counts as a trial for paces.
- Checks: `tests/add-run.test.js`, `node tests/add-run-browser.js <backup.json>`.
- The add form has an Exercise | Run switch. An open add or swap form closes when the day, week, tab or person changes, on restart, and after 5+ minutes away.
- With "Did a different workout" on, Warm-up and Planned workout start minimized. The planned list stays open while you pick items to keep.
