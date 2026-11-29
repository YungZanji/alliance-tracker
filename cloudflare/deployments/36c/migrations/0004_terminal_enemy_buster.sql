CREATE TABLE IF NOT EXISTS duel_terminal_repair_backup AS SELECT * FROM duel_results WHERE week_start_time=1795399200000 AND opponent_abbr='JTB';
-- Official get.alliance.duel.week.result capture 2026-11-29T03:27:37.325Z.
-- Matches screenshot; keep individual player scores and weekly totals unchanged.
INSERT INTO duel_results(cycle_id,cycle_week,week_id,week_start_time,day_index,event_name,alliance_score,opponent_score,is_win,mvp_uid,mvp_name,mvp_score,captured_at,source_hash,opponent_abbr,outcome_source)
SELECT w.cycle_id,w.cycle_week,MAX(w.week_id),1795399200000,6,'Enemy Buster',12399752751,11842737132,1,'','',0,'2026-11-29T03:27:37.325Z','27926a8b9b3f884db1503d329373a58ba471f2bb6fb548dbacecd53266a46b10','JTB','validated_terminal_official'
FROM duel_weekly w WHERE w.week_start_time=1795399200000 AND w.alliance_abbr='36C'
AND EXISTS(SELECT 1 FROM duel_results r WHERE r.cycle_id=w.cycle_id AND r.cycle_week=w.cycle_week AND r.opponent_abbr='JTB')
GROUP BY w.cycle_id,w.cycle_week
ON CONFLICT(cycle_id,cycle_week,day_index) DO UPDATE SET alliance_score=excluded.alliance_score,opponent_score=excluded.opponent_score,is_win=excluded.is_win,captured_at=excluded.captured_at,source_hash=excluded.source_hash,opponent_abbr=excluded.opponent_abbr,outcome_source=excluded.outcome_source
WHERE duel_results.captured_at<=excluded.captured_at;
