-- Sales kiosk: sales records and temporary slot holds. Safe to re-run.
CREATE TABLE IF NOT EXISTS sales (
  id            SERIAL PRIMARY KEY,
  token         TEXT NOT NULL UNIQUE,   -- one per sale, so a double tap cannot sell twice
  bowler_id     INTEGER REFERENCES bowlers(id) ON DELETE SET NULL,
  bowler_name   TEXT NOT NULL,
  slot_count    INTEGER NOT NULL,
  fee_per_slot  NUMERIC(8,2) NOT NULL,
  total         NUMERIC(10,2) NOT NULL,
  lines         JSONB NOT NULL,         -- [{bracket_id, bracket_name, quadrant, position}]
  sold_by       TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  voided_at     TIMESTAMPTZ,
  voided_by     TEXT
);

-- A number picked on a kiosk but not yet paid for
CREATE TABLE IF NOT EXISTS slot_holds (
  bracket_id  INTEGER NOT NULL REFERENCES brackets(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL CHECK (position BETWEEN 1 AND 64),
  bowler_id   INTEGER NOT NULL REFERENCES bowlers(id) ON DELETE CASCADE,
  holder      TEXT NOT NULL,            -- the sale token of the tablet holding it
  expires_at  TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (bracket_id, position)
);

ALTER TABLE entries ADD COLUMN IF NOT EXISTS sale_id INTEGER REFERENCES sales(id) ON DELETE SET NULL;
