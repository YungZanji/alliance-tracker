import assert from 'node:assert/strict';import fs from 'node:fs';import {terminalResult,filterResetRanks} from './terminal-duel.js';
const own={allianceId:'0beb659cf5274a96952d91401ae41698',allianceAbbr:'36C',score:100},opp={allianceId:'opponent',allianceAbbr:'JTB',score:90};
const rank=(label,rows)=>({dataset:'alliance_duel_rankings',context:{rankTypeLabel:label},rows});
const snapshots=[rank('weekly_combined',[own,opp]),rank('current_day_combined',[{...own,score:0},{...opp,score:0}]),rank('completed_days',Array.from({length:5},(_,i)=>({...own,dayIndex:i+1}))),{dataset:'alliance_duel_results',capturedAt:'2026-11-29T03:27:37.325Z',context:{weekStartTime:1795399200000},rows:[{dayIndex:6,allianceScore:12399752751,vsAllianceScore:11842737132,isWin:1,mvp:{aid:'opponent'}}]}];
assert.equal(terminalResult(snapshots).row.allianceScore,12399752751);
for(const change of [s=>s[3].context.weekStartTime+=7*86400000,s=>s[1].rows[0].score=1,s=>s[3].rows[0].isWin=0,s=>s[3].rows[0].mvp.aid='unrelated']){const s=structuredClone(snapshots);change(s);assert.equal(terminalResult(s),null);}
const rankSource=fs.readFileSync(new URL('../../.build-36c/public/app-v062.js',import.meta.url),'utf8');assert(rankSource.includes('const allianceRank = fallbackAllianceRank;'));
const sql=fs.readFileSync(new URL('../../.build-36c/src/scoring-entry-v152.js',import.meta.url),'utf8');assert(sql.includes("WHERE duel_results.outcome_source <> 'validated_terminal_official'"));
console.log('Verified final result guards and preservation; selected-metric sequential rank rendering.');

const mixed=[{dataset:'alliance_duel_group',rows:[{roundResult:'1'}]}, {context:{rankTypeLabel:'weekly_own_alliance'},rows:[{score:100}]}, {context:{rankTypeLabel:'current_day_combined'},rows:[{score:0}]}, {context:{rankTypeLabel:'completed_days'},rows:[{score:0}]}];
assert.equal(filterResetRanks(mixed).length,2);assert.equal(mixed.length,4);
assert.equal(filterResetRanks(mixed.slice(2)).length,2);
assert.equal(filterResetRanks([...mixed.slice(0,2),{context:{rankTypeLabel:'current_day_combined'},rows:[{score:1}]}]).length,3);
console.log('Verified Sunday reset filtering preserves league updates and positive score snapshots.');
