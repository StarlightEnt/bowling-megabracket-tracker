-- Remembered score-import name matches: "Bobby Smith" in the file -> a roster bowler. Safe to re-run.
CREATE TABLE IF NOT EXISTS name_aliases (
  alias_key   TEXT PRIMARY KEY,                 -- the file's name, normalized
  alias_name  TEXT NOT NULL,                    -- the name as it appeared in the file
  bowler_id   INTEGER NOT NULL REFERENCES bowlers(id) ON DELETE CASCADE,
  created_by  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
