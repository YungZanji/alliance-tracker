UPDATE participation_weights SET weight = CASE event_type
  WHEN 'alliance_duel' THEN 0.45 WHEN 'state_ruler' THEN 0.45 WHEN 'glory_war' THEN 0.10 END
WHERE event_type IN ('alliance_duel', 'state_ruler', 'glory_war');

CREATE TABLE duel_bye_weeks (
  event_type TEXT NOT NULL CHECK (event_type IN ('alliance_duel','state_ruler','glory_war')),
  cycle_id TEXT NOT NULL,
  cycle_week INTEGER NOT NULL CHECK (cycle_week BETWEEN 1 AND 4),
  multiplier REAL NOT NULL CHECK (multiplier BETWEEN 0 AND 2),
  PRIMARY KEY (event_type, cycle_id, cycle_week)
);
