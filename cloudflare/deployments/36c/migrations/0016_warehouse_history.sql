CREATE TABLE warehouse_submission_history (
  uid TEXT NOT NULL REFERENCES players(uid),
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  items_json TEXT NOT NULL,
  bonuses_json TEXT,
  PRIMARY KEY (uid, revision)
) WITHOUT ROWID;

INSERT INTO warehouse_submission_history(uid,revision,updated_at,items_json)
SELECT uid,revision,updated_at,items_json FROM warehouse_submissions;

CREATE TRIGGER warehouse_history_on_insert AFTER INSERT ON warehouse_submissions
BEGIN
  INSERT INTO warehouse_submission_history VALUES (NEW.uid,NEW.revision,NEW.updated_at,NEW.items_json,
    COALESCE((SELECT bonuses_json FROM duel_calculator_bonuses WHERE uid=NEW.uid),'{}'));
END;

CREATE TRIGGER warehouse_history_on_update AFTER UPDATE ON warehouse_submissions
BEGIN
  INSERT INTO warehouse_submission_history VALUES (NEW.uid,NEW.revision,NEW.updated_at,NEW.items_json,
    COALESCE((SELECT bonuses_json FROM duel_calculator_bonuses WHERE uid=NEW.uid),'{}'));
END;
