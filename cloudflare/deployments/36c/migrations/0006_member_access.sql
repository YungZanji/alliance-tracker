CREATE TABLE IF NOT EXISTS local_member_pins (
  uid TEXT PRIMARY KEY REFERENCES players(uid) ON DELETE CASCADE,
  pin_key TEXT UNIQUE,
  salt TEXT,
  digest TEXT,
  version TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_member_pin_attempts (
  scope TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_member_pin_attempts_window ON local_member_pin_attempts(window_start);

CREATE TABLE IF NOT EXISTS local_member_invites (
  uid TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK(purpose IN ('invite','recovery')),
  pin_key TEXT UNIQUE,
  expires_at INTEGER NOT NULL,
  sent_at INTEGER,
  used_at INTEGER,
  claim_hash TEXT,
  claim_expires_at INTEGER
);
