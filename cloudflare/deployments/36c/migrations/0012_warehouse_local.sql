CREATE TABLE IF NOT EXISTS warehouse_submissions (
  uid TEXT PRIMARY KEY REFERENCES players(uid),
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  items_json TEXT NOT NULL
);
