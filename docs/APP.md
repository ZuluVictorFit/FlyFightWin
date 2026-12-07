# FlyFightWin app (PWA)

- Hosting: GitHub Pages from `main`. Install: Safari, Share, Add to Home Screen.
- Logging: every edit saves immediately as a final record (`src/live.js`). Clearing a field marks the set skipped; no values are invented.
- Tracking defaults: runs and main lifts (Z press, squat/deadlift, cleans, push press) on. Everything else off. Bodyweight work, warm-ups, strides, Pallof press, curls are never trackable. Toggles live in Settings (per group and per exercise, per athlete).
- Resume: last athlete, tab, week and day stored in `flyfightwin.resume`.
- Data: `flyfightwin.log.v3` (unchanged schema). Old unfinished drafts are converted to records on first launch or restore.
- iPhone home-screen apps keep storage separate from Safari. Export from Safari once, then Restore in the installed app.
- Offline: `sw.js` (network first, cache fallback). Bump `CACHE` when adding files to `SHELL`.
- Tests: `npm test`; browser check: `npm run test:browser` with a server on port 8123.
