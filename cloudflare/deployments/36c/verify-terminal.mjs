import assert from 'node:assert/strict';import fs from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {terminalResult,filterResetRanks,reconcileTerminal} from './terminal-duel.js';
const own={allianceId:'0beb659cf5274a96952d91401ae41698',allianceAbbr:'36C',score:100},opp={allianceId:'opponent',allianceAbbr:'JTB',score:90};
const rank=(label,rows)=>({dataset:'alliance_duel_rankings',context:{rankTypeLabel:label},rows});
const snapshots=[rank('weekly_combined',[own,opp]),rank('current_day_combined',[{...own,score:0},{...opp,score:0}]),rank('completed_days',Array.from({length:5},(_,i)=>({...own,dayIndex:i+1}))),{dataset:'alliance_duel_results',capturedAt:'2026-11-29T03:27:37.325Z',sourceHash:'fixture-source',context:{weekStartTime:1795399200000},rows:[{dayIndex:6,allianceScore:12399752751,vsAllianceScore:11842737132,isWin:1,mvp:{aid:'opponent'}}]}];
assert.equal(terminalResult(snapshots).row.allianceScore,12399752751);
for(const change of [s=>s[3].context.weekStartTime+=7*86400000,s=>s[1].rows[0].score=1,s=>s[3].rows[0].isWin=0,s=>s[3].rows[0].mvp.aid='unrelated',s=>s[3].capturedAt='invalid',s=>delete s[3].sourceHash]){const s=structuredClone(snapshots);change(s);assert.equal(terminalResult(s),null);}
const desktop=snapshots.map(({capturedAt,sourceHash,...snapshot})=>({...snapshot,captured_at:capturedAt,source_hash:sourceHash}));
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(fs.readFileSync(new URL('./migrations/0001_clean_schema.sql',import.meta.url),'utf8'));
sqlite.exec(`INSERT INTO players(uid,public_id,current_name,first_seen_at,last_seen_at) VALUES('fixture','fixture','Fixture','2026-11-22','2026-11-22');
  INSERT INTO duel_weekly(cycle_id,cycle_week,week_id,week_start_time,uid,name_at_capture,score_source,captured_at,source_hash,alliance_abbr)
  VALUES('2026-11-22',1,'week',1795399200000,'fixture','Fixture','fixture','2026-11-28','fixture','36C');
  INSERT INTO duel_results(cycle_id,cycle_week,week_id,week_start_time,day_index,captured_at,source_hash,opponent_abbr)
  VALUES('2026-11-22',1,'week',1795399200000,6,'2026-11-29T01:00:00Z','provisional','JTB');`);
const env={DB:{prepare(query){return {bind(...args){const statement=sqlite.prepare(query);return {
 first:()=>statement.get(...args),all:()=>({results:statement.all(...args)}),run:()=>({meta:statement.run(...args)})
};}};}}};
assert.equal((await reconcileTerminal(desktop,env)).applied,true);
assert.equal(sqlite.prepare('SELECT source_hash FROM duel_results').get().source_hash,'fixture-source');
assert.equal(sqlite.prepare('SELECT is_win FROM duel_results').get().is_win,1);
assert.equal((await reconcileTerminal(desktop,env)).applied,false);
const older=structuredClone(desktop);
older[3].captured_at='2026-11-29T03:27:36.325Z';
older[3].rows[0].allianceScore++;
assert.equal((await reconcileTerminal(older,env)).applied,false);
assert.equal(sqlite.prepare('SELECT alliance_score FROM duel_results').get().alliance_score,12399752751);
sqlite.exec(`
  INSERT INTO duel_daily(cycle_id,cycle_week,week_id,week_start_time,day_index,uid,name_at_capture,score,score_source,captured_at,source_hash)
  VALUES('2026-11-22',1,'week',1795399200000,1,'fixture','Fixture',120,'fixture','2026-11-28','fixture'),
        ('2026-11-22',1,'week',1795399200000,2,'fixture','Fixture',180,'fixture','2026-11-28','fixture');
  INSERT INTO duel_results(cycle_id,cycle_week,week_id,week_start_time,day_index,alliance_score,opponent_score,captured_at,source_hash,opponent_abbr,outcome_source)
  VALUES('2026-11-22',1,'week',1795399200000,1,120,70,'2026-11-28','final','JTB','completed_days_rankings'),
        ('2026-11-22',1,'week',1795399200000,2,180,80,'2026-11-28','final','JTB','completed_days_rankings'),
        ('2026-11-22',1,'week',1795399200000,4,100,90,'2026-11-28','partial','JTB','current_day_live');
`);
const reset=structuredClone(desktop);
reset[2].rows.forEach(row=>{row.score=0;});
reset[3].rows.push(...[[1,120],[2,180],[4,6795191225],[5,1984045262]].map(([dayIndex,allianceScore])=>({
 dayIndex,allianceScore,vsAllianceScore:3,isWin:1,mvp:{aid:own.allianceId}
})));
const uncorroborated=structuredClone(reset);
uncorroborated[3].rows.find(row=>row.dayIndex===2).allianceScore++;
assert.equal((await reconcileTerminal(uncorroborated,env)).applied,false);
assert.deepEqual((await reconcileTerminal(reset,env)).teamDaysRecovered,[4,5]);
assert.equal((await reconcileTerminal(reset,env)).applied,false);
const recovered=sqlite.prepare('SELECT day_index,alliance_score,opponent_score,is_win FROM duel_results WHERE day_index IN (1,4,5) ORDER BY day_index').all();
assert.deepEqual(recovered.map(row=>Object.values(row)),[[1,120,70,null],[4,6795191225,null,null],[5,1984045262,null,null]]);
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM duel_daily WHERE day_index=5').get().n,0);
const {duelWeekStatus}=await import('../../.build-36c/public/duel-week-status.mjs');
assert.deepEqual(duelWeekStatus({pointsWon:11,pointsLost:2,scoringEnded:true}),{score:'11:2',label:'Win',tone:'win'});
const outcomeUi=fs.readFileSync(new URL('../../.build-36c/public/app-v075.js',import.meta.url),'utf8');
assert(outcomeUi.includes('duelWeekStatus(outcome)'));
const rankSource=fs.readFileSync(new URL('../../.build-36c/public/app-v062.js',import.meta.url),'utf8');assert(rankSource.includes('const allianceRank = fallbackAllianceRank;'));
const sql=fs.readFileSync(new URL('../../.build-36c/src/scoring-entry-v152.js',import.meta.url),'utf8');assert(sql.includes("WHERE duel_results.outcome_source <> 'validated_terminal_official'"));
console.log('Verified final result guards and preservation; selected-metric sequential rank rendering.');

const mixed=[{dataset:'alliance_duel_group',rows:[{roundResult:'1'}]}, {context:{rankTypeLabel:'weekly_own_alliance'},rows:[{score:100}]}, {context:{rankTypeLabel:'current_day_combined'},rows:[{score:0}]}, {context:{rankTypeLabel:'completed_days'},rows:[{score:0}]}];
assert.equal(filterResetRanks(mixed).length,2);assert.equal(mixed.length,4);
assert.equal(filterResetRanks(mixed.slice(2)).length,2);
assert.equal(filterResetRanks([...mixed.slice(0,2),{context:{rankTypeLabel:'current_day_combined'},rows:[{score:1}]}]).length,3);
console.log('Verified Sunday reset filtering preserves league updates and positive score snapshots.');

 // Sunday can carry a new draw while the results clock still refers to Week 4.
const {syncOpening}=await import('./terminal-duel.js');
const ownId='0beb659cf5274a96952d91401ae41698';
const field=Array.from({length:16},(_,i)=>({allianceId:i===15?ownId:'team'+i,
  allianceAbbr:i===15?'36C':'team'+i,serverId:261,group:'new',position:i+1,roundResult:''}));
const draw=[
 {dataset:'alliance_duel_season',rows:[{duelInfo:{group:'new',position:16,roundResult:''},lastDuelInfo:{group:'old',roundResult:'1;1;1;1'}}]},
 {dataset:'alliance_duel_group',captured_at:'2026-12-20T17:48:36Z',source_hash:'opening',rows:field,id:12},
 {dataset:'alliance_duel_results',context:{weekStartTime:1797213600000}},
 {dataset:'alliance_duel_rankings',context:{rankTypeLabel:'current_day_combined'},rows:field.slice(14).map(t=>({...t,score:0}))}
];
const local={DB:{...env.DB,batch:statements=>statements.map(s=>s.run())}};
const final=structuredClone(draw);
final[0].rows[0].duelInfo=final[0].rows[0].lastDuelInfo;
assert.equal(await syncOpening(final,local,ownId),null);
for(const change of [s=>s[1].captured_at='2026-12-21T02:01:00Z',s=>s[1].rows.pop(),s=>s[1].rows[0].position=2,s=>s[3].rows[0].allianceId='wrong']){
 const bad=structuredClone(draw);change(bad);
 assert.equal((await syncOpening(bad,local,ownId)).status,422);
}
for(let repeat=0;repeat<2;repeat++){
 const result=await (await syncOpening(draw,local,ownId)).json();
 assert.equal(result.cycleId,'2026-12-20');
 assert.equal(result.matchup.opponent.abbr,'team14');
 assert.equal(result.rankSync.skipped,true);
}
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM duel_group_members WHERE cycle_id='2026-12-20' AND cycle_week=1").get().n,16);
assert.equal(sqlite.prepare("SELECT COUNT(*) n FROM duel_weekly WHERE cycle_id='2026-12-20'").get().n,0);
console.log('Verified Sunday opening, replay, prior final and conflicting draw rejection.');
