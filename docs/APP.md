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
