CREATE TABLE IF NOT EXISTS duel_calculator_day_bonuses (
  uid TEXT NOT NULL REFERENCES players(uid),
  day INTEGER NOT NULL CHECK (day BETWEEN 0 AND 5),
  bonuses_json TEXT NOT NULL,
  PRIMARY KEY (uid, day)
);
