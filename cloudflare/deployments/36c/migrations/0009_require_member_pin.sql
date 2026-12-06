DROP VIEW current_alliance_members;
CREATE VIEW current_alliance_members AS
SELECT CAST(value AS TEXT) AS uid FROM alliance_roster_scan, json_each(uids_json)
UNION
SELECT uid FROM power_roster WHERE status='member' AND NOT EXISTS (SELECT 1 FROM alliance_roster_scan);

-- Revoke pre-cutover sessions while leaving the owner's session intact.
DELETE FROM auth_sessions
WHERE NOT EXISTS (SELECT 1 FROM players p WHERE p.uid=auth_sessions.uid AND p.is_admin=1);

UPDATE players SET login_enabled=0
WHERE is_admin=0 AND NOT EXISTS (
  SELECT 1 FROM local_member_pins pin WHERE pin.uid=players.uid AND pin.digest IS NOT NULL
);
