# Cloud sync

- Off until a pairing code is entered in Settings > Sync. Without one the app makes no sync requests and stores nothing extra.
- Phone storage stays primary. `commit()` in `src/app.js` saves locally, then `src/sync.js` compares the log before and after and queues changed records and settings keys. It syncs about 2 seconds after a save, on open, on return to the app and on reconnect.
- Sync state lives in its own storage key, `flyfightwin.sync` (code, queue, edit times). The v3 log and backup format are unchanged, and the code is never in a backup.
- Newest edit wins, per record id and per settings key. `updatedAt` is used where it exists; other edit times live in the sync key. When neither time is known, each person's own phone wins for their entries and Zack's wins for shared settings. The edit time never changes a set's program day.
- Every version that is not used is kept in the `history` table. There is no delete path anywhere.
- Incoming changes go through `commit()` and wait until nobody is typing.
- Imports, conflicts and revisions stay on the phone.

## Cloud (`cloud/`)
- `worker.js` (Cloudflare Worker) and `schema.sql` (D1). Each record or setting is one row with a server sequence number, so phones fetch only what is new.
- Codes go in the `Authorization` header. Only their SHA-256 hashes are stored, as Worker secrets `PAIR_HASH` and `READ_HASH`. Browser requests are accepted only from the app's address. Ten wrong codes lock that connection out for 15 minutes.
- Free plan limits checked December 2026: 10 ms CPU per request, 50 D1 queries per request (one batch counts as one), 2 MB per row, 100 bound values per query, 100,000 rows written per day. Phones send up to 40 items or about 90 KB at a time; each push is one batch of six statements.
- Replace a code: `node cloud/codes.mjs pairing` (or `read-only`, or `both`). The old one stops working at once. Then paste the new one on each phone; nothing waiting to sync is lost.
- Deploy: run `wrangler deploy` in `cloud/`.

## Logs server for Claude (`cloud/logs-mcp/`)
- `node cloud/logs-mcp/install.mjs` copies it to `~/.local/share/flyfightwin-logs`. Run it again after changing `src/` or the server.
- Uses only the read-only code. Tools: `sync_status`, `get_sessions`, `full_export`. Start it with `node --no-use-system-ca` (loading the Mac certificate store can take 30 seconds). Each pull saves that day's copy to `~/FlyFightWin-backups` in the app's backup format.

## Tests
- `npm test` includes `tests/sync.test.js`. Full check on this computer with real backups: `node tests/sync-browser.js <zack.json> <hannah.json>` (local only, nothing is uploaded).
