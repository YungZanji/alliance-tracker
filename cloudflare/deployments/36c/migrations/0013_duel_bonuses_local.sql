CREATE TABLE IF NOT EXISTS duel_calculator_bonuses (
  uid TEXT PRIMARY KEY REFERENCES players(uid),
  bonuses_json TEXT NOT NULL
);
