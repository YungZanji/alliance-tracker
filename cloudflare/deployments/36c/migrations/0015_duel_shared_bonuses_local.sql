-- Preserve day-specific edits where available. Earlier Duel days break
-- conflicts because the day-specific records did not store timestamps.
WITH source AS (
  SELECT uid, day AS priority, bonuses_json FROM duel_calculator_day_bonuses
  UNION ALL
  SELECT uid, 6 AS priority, bonuses_json FROM duel_calculator_bonuses
), ranked AS (
  SELECT uid, entry.key, entry.value,
    ROW_NUMBER() OVER (PARTITION BY uid, entry.key ORDER BY priority) AS preferred
  FROM source, json_each(source.bonuses_json) AS entry
)
INSERT INTO duel_calculator_bonuses(uid, bonuses_json)
SELECT uid, json_group_object(key, value) FROM ranked WHERE preferred=1 GROUP BY uid
ON CONFLICT(uid) DO UPDATE SET bonuses_json=excluded.bonuses_json;
