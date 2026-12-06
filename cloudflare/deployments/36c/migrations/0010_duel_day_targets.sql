CREATE TABLE duel_day_targets (
  cycle_id TEXT NOT NULL,
  cycle_week INTEGER NOT NULL CHECK (cycle_week BETWEEN 1 AND 4),
  day_index INTEGER NOT NULL CHECK (day_index BETWEEN 1 AND 6),
  mode TEXT NOT NULL CHECK (mode IN ('save', 'minimum')),
  minimum INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (cycle_id, cycle_week, day_index)
);

INSERT INTO duel_day_targets (cycle_id, cycle_week, day_index, mode, minimum) VALUES
  ('2026-11-22', 1, 6, 'minimum', 200000000),
  ('2026-11-22', 2, 3, 'save', 0),
  ('2026-11-22', 2, 4, 'save', 0),
  ('2026-11-22', 2, 6, 'minimum', 40000000);
