CREATE TABLE alliance_roster_scan (
  id INTEGER PRIMARY KEY CHECK (id=1),
  captured_at TEXT NOT NULL,
  uids_json TEXT NOT NULL CHECK (json_valid(uids_json))
);

CREATE VIEW current_alliance_members AS
SELECT CAST(value AS TEXT) AS uid FROM alliance_roster_scan, json_each(uids_json)
UNION ALL
SELECT uid FROM power_roster WHERE status='member' AND NOT EXISTS (SELECT 1 FROM alliance_roster_scan);

CREATE TABLE member_access_pauses (
  uid TEXT PRIMARY KEY,
  paused_at TEXT NOT NULL
);

ALTER TABLE power_scans ADD COLUMN game_sunday TEXT;
CREATE UNIQUE INDEX power_scans_game_sunday ON power_scans(game_sunday);

DELETE FROM auth_sessions WHERE uid IN (
  SELECT p.uid FROM players p
  WHERE p.is_admin=0 AND p.uid NOT LIKE 'guest:%'
    AND NOT EXISTS (SELECT 1 FROM current_alliance_members m WHERE m.uid=p.uid)
);
