import assert from 'node:assert/strict';
import fs from 'node:fs';
import {opponentStages,leagueMarkup,roundHistory,titleStatus,cardState} from './duel-league.js';
import {readLeague,handleLeague} from './catalog-power.js';
const owner='0beb659cf5274a96952d91401ae41698';
const teams=Array.from({length:16},(_,i)=>({alliance_id:i===4?owner:String(i),league_position:i+1}));
assert.deepEqual(opponentStages(teams).map(s=>s.teams.map(t=>t.league_position)),[[6],[7,8],[1,2,3,4],[9,10,11,12,13,14,15,16]]);
for(let i=0;i<16;i++){
 const field=teams.map((t,j)=>({...t,alliance_id:j===i?owner:'other'+j}));
 const opponents=opponentStages(field).flatMap(s=>s.teams);
 assert.equal(new Set(opponents.map(t=>t.alliance_id)).size,15);
 assert(!opponents.some(t=>t.alliance_id===owner));
}
let field=teams;
const env={DB:{prepare(sql){return {first:async()=>({cycle_id:'c',duel_group:'g',cycle_week:2}),bind(){return {first:this.first,all:async()=>({results:field})};}};}}};
assert.equal((await readLeague(env)).openingAvailable,true);
field=teams.slice(1);assert.equal((await readLeague(env)).openingAvailable,false);
const denied=await handleLeague(new Request('https://example.test/api/duel/league'),env,{}, {fetch:async()=>Response.json({user:{isGuest:true}})});
assert.equal(denied.status,403);
const app=fs.readFileSync(new URL('../../.build-36c/public/app.js',import.meta.url),'utf8');
assert(app.includes("navButton('duel-league', 'Duel League')"));
assert(app.includes("if (['state-ruler','glory-war','guide'].includes(route))"));
const guide=fs.readFileSync(new URL('../../.build-36c/public/app-v072.js',import.meta.url),'utf8');
assert(guide.includes('function ensureGuideNav() { return;'));
const markup=leagueMarkup({teams:teams.map(t=>({...t,alliance_abbr:'<tag>',alliance_name:'Alliance & Name',server_id:261}))});
assert(markup.includes('&lt;tag&gt;'));assert(markup.includes('Alliance &amp; Name'));assert(markup.includes('State 261'));
const fresh=leagueMarkup({teams,latestTeams:[{alliance_id:'5',alliance_abbr:'NEW',alliance_name:'Latest name',server_id:999}]});
assert(fresh.includes('Latest name'));assert(fresh.includes('State 999'));
assert(!markup.includes('migration'));assert(!markup.includes('league-refresh'));
const ui=fs.readFileSync(new URL('./duel-league.js',import.meta.url),'utf8');assert(!ui.includes('/league-power'));
console.log('Verified compact cards, escaped alliance names, bracket branches, opening/latest field selection, guest denial and paused routes.');

const progressField=Array.from({length:16},(_,i)=>({alliance_id:i===4?owner:String(i),league_position:i+1,alliance_abbr:['Cake','UF3R','NDSY','WDZ','36C','JTB','SDT1','LIT0','VaLK','KOL1','yuen','CatX','DX10','4561','WSAA','PFB'][i],round_result:[0,1,1,0,1,0,0,1,1,0,1,0,0,1,1,0][i].toString()}));
assert(leagueMarkup({teams:progressField,latestTeams:progressField}).includes('Current opponent: LIT0'));
assert.deepEqual(opponentStages(progressField).map(s=>s.teams.filter(t=>titleStatus(t,s.week)!=='eliminated').map(t=>t.alliance_abbr)),[[],['LIT0'],['UF3R','NDSY'],['VaLK','yuen','4561','WSAA']]);
assert.deepEqual(roundHistory({round_result:'unexpected'}),[]);
assert.equal(titleStatus({round_result:'1;0'},3),'eliminated');
console.log('Verified confirmed first-round progression and unknown-result handling.');

const lit=progressField.find(t=>t.alliance_abbr==='LIT0');
assert.equal(cardState(progressField.find(t=>t.alliance_abbr==='JTB'),1,[1],lit.alliance_id).kind,'defeated');
assert.equal(cardState(lit,2,[1],lit.alliance_id).kind,'current');
assert.equal(cardState(progressField.find(t=>t.alliance_abbr==='SDT1'),2,[1],lit.alliance_id).kind,'out');
assert.equal(cardState(progressField.find(t=>t.alliance_abbr==='NDSY'),3,[1],lit.alliance_id).kind,'contender');
assert.notEqual(cardState(progressField.find(t=>t.alliance_abbr==='WDZ'),3,[1],lit.alliance_id).kind,'defeated');
console.log('Verified distinct current opponent, defeated-by-36C, other exits and potential contenders.');

const finals=leagueMarkup({teams:progressField,latestTeams:progressField,standings:[{name:'<member>',position:37,score:601585255}]});
assert(finals.includes('601,585,255') && finals.includes('>37</td>') && finals.includes('&lt;member&gt;'));
assert(!markup.includes('Final in-game standings'));

const draw=leagueMarkup({openingAvailable:true,teams,latestTeams:teams.map((t,i)=>({...t,round_result:i%2?'0':'1'})),
  cycles:['2026-12-20'],cycleId:'2026-12-20'});
assert(draw.includes('December 20, 2026 – January 16, 2027'));
assert.equal(draw.match(/draw-team win/g)?.length,8);
assert.equal(draw.match(/draw-team loss/g)?.length,8);
assert(!draw.includes('Won by'));
assert(!leagueMarkup({openingAvailable:true,teams,latestTeams:teams}).includes('draw-team win'));
assert.deepEqual(draw.split('<div class="draw-matches">').slice(1).map(round=>
  (round.match(/class="draw-slot"/g)||[]).length),[8,4,2,1]);
assert(app.includes('class="duel-actions"'));
