-- One row per training record ("r:<record id>") or settings key ("s:<key>").
CREATE TABLE IF NOT EXISTS items (
  k TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  hash TEXT NOT NULL,
  edited_at INTEGER NOT NULL,          -- ms; 0 = edit time unknown. Only picks the winner.
  by_person TEXT NOT NULL,             -- whose phone sent it
  rank INTEGER NOT NULL,               -- 1 when that phone owns the entry (breaks ties)
  seq INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_seq ON items (seq);
-- Every version that is not the current one, whether it was replaced or arrived too late.
CREATE TABLE IF NOT EXISTS history (
  id INTEGER PRIMARY KEY,
  k TEXT NOT NULL,
  value TEXT NOT NULL,
  hash TEXT NOT NULL,
  edited_at INTEGER NOT NULL,
  by_person TEXT NOT NULL,
  kept_at INTEGER NOT NULL,
  reason TEXT NOT NULL,                -- 'replaced' or 'older'
  UNIQUE (k, hash, edited_at)          -- a retried request adds nothing
);
CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK (id = 1), seq INTEGER NOT NULL, epoch TEXT NOT NULL);
INSERT OR IGNORE INTO meta VALUES (1, 0, lower(hex(randomblob(8))));
CREATE TABLE IF NOT EXISTS wrong_codes (who TEXT PRIMARY KEY, fails INTEGER NOT NULL, until INTEGER NOT NULL);
