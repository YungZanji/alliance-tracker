CREATE TABLE duel_limits (
 cycle_id TEXT NOT NULL,
 cycle_week INTEGER NOT NULL CHECK(cycle_week BETWEEN 1 AND 4),
 day_index INTEGER NOT NULL CHECK(day_index BETWEEN 1 AND 6),
 mode TEXT NOT NULL CHECK(mode IN ('save','range','normal','minimum','free')),
 minimum INTEGER NOT NULL DEFAULT 0,
 maximum INTEGER NOT NULL DEFAULT 6000000,
 tolerance INTEGER NOT NULL DEFAULT 1500000,
 PRIMARY KEY(cycle_id,cycle_week,day_index)
);
INSERT INTO duel_limits(cycle_id,cycle_week,day_index,mode,minimum)
 SELECT cycle_id,cycle_week,day_index,mode,minimum FROM duel_day_targets;
DROP TABLE duel_day_targets;
ALTER TABLE duel_limits RENAME TO duel_day_targets;

-- Keep contribution multipliers independent from day exceptions.
INSERT OR REPLACE INTO duel_day_targets VALUES
 ('2026-11-22',4,1,'save',0,6000000,1500000),
 ('2026-11-22',4,2,'save',0,6000000,1500000),
 ('2026-11-22',4,3,'save',0,6000000,1500000),
 ('2026-11-22',4,4,'range',12000000,15000000,1500000),
 ('2026-11-22',4,5,'free',0,6000000,1500000),
 ('2026-11-22',4,6,'free',0,6000000,1500000),
 ('2026-12-20',1,1,'save',0,6000000,1500000);
