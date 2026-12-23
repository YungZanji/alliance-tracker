CREATE TABLE duel_exception_log (
 id INTEGER PRIMARY KEY, member TEXT NOT NULL, cycle TEXT NOT NULL,
 week INTEGER NOT NULL, day INTEGER NOT NULL, decision TEXT NOT NULL,
 note TEXT NOT NULL, actor TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX duel_exception_lookup ON duel_exception_log(member,cycle,week,day,id);
