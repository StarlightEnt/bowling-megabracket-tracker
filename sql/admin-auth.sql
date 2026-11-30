-- Who may use the admin area. Sign-in proves identity; this table grants access.
CREATE TABLE IF NOT EXISTS admin_users (
  email        TEXT PRIMARY KEY CHECK (email = lower(email)),
  name         TEXT,
  role         TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('owner', 'admin')),
  status       TEXT NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at  TIMESTAMPTZ,
  approved_by  TEXT
);

-- Backup password attempts, for rate limiting and audit.
CREATE TABLE IF NOT EXISTS admin_login_attempts (
  id           BIGSERIAL PRIMARY KEY,
  ip           TEXT NOT NULL,
  result       TEXT NOT NULL DEFAULT 'pending',
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_time ON admin_login_attempts(attempted_at);
