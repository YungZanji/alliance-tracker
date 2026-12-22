ALTER TABLE warehouse_submissions ADD COLUMN photo_key TEXT;
ALTER TABLE warehouse_submissions ADD COLUMN photo_index TEXT NOT NULL DEFAULT '[]';
CREATE TABLE warehouse_photo_cleanup (object_key TEXT PRIMARY KEY, due INTEGER NOT NULL);
CREATE TRIGGER warehouse_photo_insert AFTER INSERT ON warehouse_submissions WHEN NEW.photo_key IS NOT NULL
BEGIN
 DELETE FROM warehouse_photo_cleanup WHERE object_key=NEW.photo_key;
END;
CREATE TRIGGER warehouse_photo_replace AFTER UPDATE OF photo_key ON warehouse_submissions
BEGIN
 DELETE FROM warehouse_photo_cleanup WHERE object_key=NEW.photo_key;
 INSERT OR IGNORE INTO warehouse_photo_cleanup SELECT OLD.photo_key,unixepoch() WHERE OLD.photo_key IS NOT NULL AND OLD.photo_key IS NOT NEW.photo_key;
END;
CREATE TRIGGER warehouse_photo_delete AFTER DELETE ON warehouse_submissions WHEN OLD.photo_key IS NOT NULL
BEGIN
 INSERT OR IGNORE INTO warehouse_photo_cleanup VALUES(OLD.photo_key,unixepoch());
END;
