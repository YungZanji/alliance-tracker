CREATE TABLE duel_calculator_bonus_defaults (
  id INTEGER PRIMARY KEY CHECK (id=1),
  bonuses_json TEXT NOT NULL CHECK (json_valid(bonuses_json))
);

INSERT INTO duel_calculator_bonus_defaults VALUES
  (1,'{"all":335,"hero":100,"power":100,"blueprint":100,"golden":100,"creep":100,"resource":100,"structure":100,"tech":100,"training":100,"enemy":100}');

-- Preserve old history. Snapshot the effective bonuses for new submissions.
DROP TRIGGER warehouse_history_on_insert;
DROP TRIGGER warehouse_history_on_update;

CREATE TRIGGER warehouse_history_on_insert AFTER INSERT ON warehouse_submissions
BEGIN
  INSERT INTO warehouse_submission_history VALUES (NEW.uid,NEW.revision,NEW.updated_at,NEW.items_json,
    json_patch((SELECT bonuses_json FROM duel_calculator_bonus_defaults WHERE id=1),
      COALESCE((SELECT bonuses_json FROM duel_calculator_bonuses WHERE uid=NEW.uid),'{}')));
END;

CREATE TRIGGER warehouse_history_on_update AFTER UPDATE ON warehouse_submissions
BEGIN
  INSERT INTO warehouse_submission_history VALUES (NEW.uid,NEW.revision,NEW.updated_at,NEW.items_json,
    json_patch((SELECT bonuses_json FROM duel_calculator_bonus_defaults WHERE id=1),
      COALESCE((SELECT bonuses_json FROM duel_calculator_bonuses WHERE uid=NEW.uid),'{}')));
END;
