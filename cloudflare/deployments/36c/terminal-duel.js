// Accept only the finalized sixth-day result after the daily ranking reset.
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
 return {row,start,at:new Date(at).toISOString(),sourceHash,opponent:weekly.rows.find(r=>r.allianceId===opponents[0]).allianceAbbr};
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
 if(!saved.meta.changes)return {applied:false};
 return {applied:true,dayIndex:6,allianceScore:r.allianceScore,opponentScore:r.vsAllianceScore,isWin:r.isWin===1};
}

export function filterResetRanks(snapshots) {
 const hasWeekly=snapshots.some(s=>s.context?.rankTypeLabel==='weekly_own_alliance'&&s.rows?.some(r=>Number(r.score)>0));
 return hasWeekly?snapshots.filter(s=>!(['current_day_combined','completed_days'].includes(s.context?.rankTypeLabel)&&s.rows?.length&&s.rows.every(r=>Number(r.score)===0))):snapshots;
}
