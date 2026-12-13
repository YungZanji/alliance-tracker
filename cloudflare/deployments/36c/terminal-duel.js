// Identify a completed Duel week whose daily rankings have started to reset.
export function terminalResult(snapshots) {
 const find=label=>snapshots.find(s=>s.dataset==='alliance_duel_rankings'&&s.context?.rankTypeLabel===label);
 const current=find('current_day_combined'),weekly=find('weekly_combined'),completed=find('completed_days');
 const captureTime=s=>Date.parse(s.captured_at ?? s.capturedAt);
 const results=snapshots.filter(s=>s.dataset==='alliance_duel_results'&&Number.isFinite(captureTime(s)))
   .sort((a,b)=>captureTime(b)-captureTime(a))[0];
 if(!current?.rows?.length||!weekly?.rows?.length||!completed?.rows?.length||!results)return null;
 if(!current.rows.every(r=>Number(r.score)===0)||completed.rows.some(r=>Number(r.dayIndex)===6))return null;
 if(new Set(completed.rows.map(r=>Number(r.dayIndex))).size!==5)return null;
 const start=Number(results.context?.weekStartTime),at=captureTime(results);
 const sourceHash=results.source_hash ?? results.sourceHash;
 if(!Number.isSafeInteger(start)||at<start+6*86400000||at>=start+7*86400000)return null;
 if(typeof sourceHash!=='string'||!sourceHash.trim())return null;
 const own='0beb659cf5274a96952d91401ae41698';
 const opponents=[...new Set(weekly.rows.filter(r=>r.allianceId!==own).map(r=>r.allianceId))];
 if(opponents.length!==1||!weekly.rows.some(r=>r.allianceId===own&&r.allianceAbbr==='36C'))return null;
 const row=results.rows?.find(r=>Number(r.dayIndex)===6);
 if(!row||![row.allianceScore,row.vsAllianceScore].every(v=>Number.isSafeInteger(v)&&v>0)||![0,1].includes(row.isWin))return null;
 if(row.isWin!==Number(row.allianceScore>row.vsAllianceScore))return null;
 if(![own,opponents[0]].includes(row.mvp?.aid))return null;
 return {row,start,at:new Date(at).toISOString(),sourceHash,opponent:weekly.rows.find(r=>r.allianceId===opponents[0]).allianceAbbr,
   resetTeamRows: completed.rows.every(r=>Number(r.score)===0)
     ? results.rows.filter(r=>[1,2,3,4,5].includes(r.dayIndex)&&Number.isSafeInteger(r.allianceScore)&&r.allianceScore>0&&r.mvp?.aid===own)
     : []};
}

const dayNames = ['Tank Day', 'Build Day', 'Science Day', 'Hero Day', 'Training Day'];

async function recoverTeamScores(db, meta, evidence) {
 if (!evidence.resetTeamRows.length) return [];
 const {results} = await db.prepare(`SELECT day_index, SUM(score) AS total FROM duel_daily
   WHERE cycle_id=? AND cycle_week=? AND week_start_time=? GROUP BY day_index`)
   .bind(meta.cycle_id,meta.cycle_week,meta.week_start_time).all();
 const totals = new Map(results.map(r=>[r.day_index,r.total]));
 // Rollover can mix opponents in a single response. Require two previously
 // captured 36C totals to corroborate the team side before using it.
 if (evidence.resetTeamRows.filter(r=>totals.get(r.dayIndex)===r.allianceScore).length<2) return [];
 const recovered = [];
 for (const row of evidence.resetTeamRows) {
   if (totals.get(row.dayIndex)===row.allianceScore) continue;
   const saved = await db.prepare(`INSERT INTO duel_results(cycle_id,cycle_week,week_id,week_start_time,
     day_index,event_name,alliance_score,captured_at,source_hash,opponent_abbr,outcome_source)
     VALUES(?,?,?,?,?,?,?,?,?,?,'validated_terminal_own_total')
     ON CONFLICT(cycle_id,cycle_week,day_index) DO UPDATE SET
       alliance_score=excluded.alliance_score,opponent_score=NULL,is_win=NULL,
       captured_at=excluded.captured_at,source_hash=excluded.source_hash,
       opponent_abbr=excluded.opponent_abbr,outcome_source=excluded.outcome_source
     WHERE duel_results.outcome_source IN ('current_day_live','current_day_rankings','validated_terminal_own_total')
       AND duel_results.captured_at < excluded.captured_at
       AND duel_results.opponent_abbr=excluded.opponent_abbr`)
     .bind(meta.cycle_id,meta.cycle_week,meta.week_id,meta.week_start_time,
       row.dayIndex,dayNames[row.dayIndex-1],row.allianceScore,evidence.at,evidence.sourceHash,evidence.opponent).run();
   if (saved.meta.changes) recovered.push(row.dayIndex);
 }
 return recovered;
}

export async function reconcileTerminal(snapshots,env) {
 const evidence=terminalResult(snapshots);if(!evidence)return {applied:false};
 const meta=await env.DB.prepare('SELECT cycle_id,cycle_week,week_id,week_start_time FROM duel_weekly WHERE week_start_time=? AND alliance_abbr=\'36C\' ORDER BY captured_at DESC LIMIT 1').bind(evidence.start).first();
 if(!meta)return {applied:false};
 const matchup=await env.DB.prepare('SELECT opponent_abbr FROM duel_results WHERE cycle_id=? AND cycle_week=? AND opponent_abbr<>\'\' LIMIT 1').bind(meta.cycle_id,meta.cycle_week).first();
 if(!matchup||matchup.opponent_abbr!==evidence.opponent)return {applied:false};
 const r=evidence.row;
 const saved=await env.DB.prepare(`INSERT INTO duel_results(cycle_id,cycle_week,week_id,week_start_time,day_index,event_name,alliance_score,opponent_score,is_win,mvp_uid,mvp_name,mvp_score,captured_at,source_hash,opponent_abbr,outcome_source)
 VALUES(?,?,?,?,6,'Enemy Buster',?,?,?,'','',0,?,?,?,'validated_terminal_official')
 ON CONFLICT(cycle_id,cycle_week,day_index) DO UPDATE SET alliance_score=excluded.alliance_score,opponent_score=excluded.opponent_score,is_win=excluded.is_win,captured_at=excluded.captured_at,source_hash=excluded.source_hash,opponent_abbr=excluded.opponent_abbr,outcome_source=excluded.outcome_source
 WHERE duel_results.captured_at < excluded.captured_at OR
       (duel_results.captured_at = excluded.captured_at AND duel_results.outcome_source <> excluded.outcome_source)`).bind(meta.cycle_id,meta.cycle_week,meta.week_id,meta.week_start_time,r.allianceScore,r.vsAllianceScore,r.isWin,evidence.at,evidence.sourceHash,evidence.opponent).run();
 const teamDaysRecovered=await recoverTeamScores(env.DB,meta,evidence);
 if(!saved.meta.changes)return teamDaysRecovered.length ? {applied:true,teamDaysRecovered} : {applied:false};
 return {applied:true,dayIndex:6,allianceScore:r.allianceScore,opponentScore:r.vsAllianceScore,isWin:r.isWin===1,teamDaysRecovered};
}

export function filterResetRanks(snapshots) {
 const hasWeekly=snapshots.some(s=>s.context?.rankTypeLabel==='weekly_own_alliance'&&s.rows?.some(r=>Number(r.score)>0));
 return hasWeekly?snapshots.filter(s=>!(['current_day_combined','completed_days'].includes(s.context?.rankTypeLabel)&&s.rows?.length&&s.rows.every(r=>Number(r.score)===0))):snapshots;
}
