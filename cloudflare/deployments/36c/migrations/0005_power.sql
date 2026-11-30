CREATE TABLE power_scans (captured_at TEXT PRIMARY KEY, rows_json TEXT NOT NULL);
CREATE TABLE power_roster (uid TEXT PRIMARY KEY, name TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('member','farm','removed','pending')));
