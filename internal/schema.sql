-- DS workspace auth + strategy schema (Phase 1 creates users/sessions/attempts;
-- Phase 2/3 tables are created now so the schema ships complete).

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT    NOT NULL UNIQUE,
  display_name  TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('super_admin','staff_admin','user')),
  password_hash TEXT    NOT NULL,
  password_salt TEXT    NOT NULL,
  must_change   INTEGER NOT NULL DEFAULT 0,
  status        TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS login_attempts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  email      TEXT    NOT NULL,
  ip         TEXT    NOT NULL,
  ok         INTEGER NOT NULL,
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_attempts_email_time ON login_attempts(email, created_at);

-- Phase 4: super-admin analytics / activity audit log.
-- Every row is server-stamped with the acting user; clients cannot spoof who acted.
CREATE TABLE IF NOT EXISTS activity_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER,                              -- NULL for failed logins of unknown emails
  user_email TEXT    NOT NULL,
  role       TEXT    NOT NULL DEFAULT '',
  event      TEXT    NOT NULL,                     -- login | login_failed | logout | view | open_doc | action
  view       TEXT    NOT NULL DEFAULT '',
  detail     TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_user_time ON activity_log(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_event ON activity_log(event, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_time ON activity_log(created_at);

-- Phase 2: December daily plan (one row per calendar day of activity)
CREATE TABLE IF NOT EXISTS strategy_days (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  day_date       TEXT    NOT NULL UNIQUE,          -- YYYY-MM-DD
  task           TEXT    NOT NULL,
  owner          TEXT    NOT NULL DEFAULT '',
  category       TEXT    NOT NULL DEFAULT '',      -- prospecting / proof / fulfilment / admin
  budget_ghs     REAL    NOT NULL DEFAULT 0,
  revenue_ghs    REAL    NOT NULL DEFAULT 0,       -- expected revenue generated
  cashflow_date  TEXT,                             -- when the cash actually lands (YYYY-MM-DD)
  status         TEXT    NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','done','skipped')),
  sort_order     INTEGER NOT NULL DEFAULT 0
);

-- Phase 3: 2027 monthly strategy
CREATE TABLE IF NOT EXISTS strategy_months (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  month          TEXT    NOT NULL UNIQUE,          -- '2027-01' .. '2027-12'
  theme          TEXT    NOT NULL,
  summary        TEXT    NOT NULL DEFAULT '',
  budget_ghs     REAL    NOT NULL DEFAULT 0,
  revenue_target_ghs REAL NOT NULL DEFAULT 0,
  cashflow_start TEXT,
  cashflow_end   TEXT,
  key_activities TEXT    NOT NULL DEFAULT '',      -- newline-separated
  status         TEXT    NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved'))
);
