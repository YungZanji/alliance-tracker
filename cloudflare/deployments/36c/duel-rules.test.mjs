import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {evaluate,historyFor,validRule,scoreTarget} from './duel-rules.mjs';
import {adminAccountability,addDuelTargets,adminDuelTargets} from './duel-targets.mjs';
import {reviewRows} from './duel-accountability.js';
import {targetScoreCell} from './duel-target-ui.js';

const cap={mode:'save',maximum:6e6,tolerance:1.5e6};
const range={mode:'range',minimum:12e6,maximum:15e6,tolerance:1.5e6};
test('limits and tolerances',()=>{
  for(const [rule,scores,colors] of [
    [cap,[0,6e6,6000001,7499999,7500000],['yellow','green','yellow','yellow','red']],
    [range,[1,10500000,12e6,15e6,16500000,16500001],['yellow','yellow','green','green','yellow','red']],
    [{...cap,tolerance:0},[6e6,6000001],['green','red']]
  ]) assert.deepEqual(scores.map(s=>scoreTarget(rule,s)[0]),colors);
  assert.equal(validRule({...range,minimum:16e6}),false);
  assert.equal(validRule({...cap,tolerance:-1}),false);
  assert.equal(validRule({...cap,maximum:1.5}),false);
  assert.equal(evaluate(range,25e6).target,75e6);
  assert.equal(evaluate(range,30e6).target,90e6);
});
test('same-day only, no stacking or early misses',()=>{
  const prior={score:10e6};
  const push={mode:'minimum',minimum:40e6};
  assert.equal(evaluate(cap,6e6,prior,true).status,'held');
  assert.equal(evaluate({mode:'free'},60e6,prior,true).status,'held');
  assert.equal(evaluate(cap,8e6,prior,true).target,30e6);
  assert.equal(evaluate(push,null,prior,true).status,'pending');
  assert.equal(evaluate(push,20e6,prior,false).status,'pending');
  assert.equal(evaluate(push,20e6,prior,true).status,'missed');
  assert.equal(evaluate(push,30e6,prior,true).status,'met');
  assert.equal(evaluate(push,30e6,prior,true).color,'red');
  assert.equal(historyFor([{...cap,cycle:'2026-11-22',week:4,day:1}],[],'2026-12-20',2).length,0);
});
test('real migration, historical admin edits, bye exceptions, next league and filters',async()=>{
  const db=new DatabaseSync(':memory:');
  const migrate=name=>db.exec(readFileSync(new URL('./migrations/'+name+'.sql',import.meta.url),'utf8'));
  migrate('0010_duel_day_targets');
  db.exec(`CREATE TABLE duel_bye_weeks(event_type,cycle_id,cycle_week,multiplier);
    INSERT INTO duel_bye_weeks VALUES('alliance_duel','2026-11-22',4,0.1);
    CREATE TABLE players(uid,public_id);
    INSERT INTO players VALUES('1','a');
    CREATE TABLE duel_daily(uid,cycle_id,cycle_week,day_index,score,name_at_capture,captured_at,week_start_time);
    INSERT INTO duel_daily VALUES('1','2026-11-22',4,4,25000000,'Former','2026-12-20T03:00:00Z',1797213600000),
    ('1','2026-12-20',1,4,70000000,'New','2026-12-27T03:00:00Z',1797818400000);`);
  migrate('0018_duel_limits');
  migrate('0021_duel_exceptions');
  assert.equal(db.prepare('SELECT minimum FROM duel_day_targets WHERE cycle_week=1 AND day_index=6').get().minimum,200e6);
  const env={DB:{prepare(sql){
    const stmt=db.prepare(sql);
    function bind(...args){return {bind,all:()=>({results:stmt.all(...args)})}}
    return bind();
  },batch:qs=>qs.map(q=>q.all())}};
  const load=async(cycleId='2026-12-20',cycleWeek=1,review=true)=>(await addDuelTargets(Response.json({
    cycleId,cycleWeek,days:[],players:[{publicId:'a',dayScores:[0,0,0,70e6,null,null]}]
  }),env,review)).json();
  const row=(await load()).players[0];
  assert.equal(row.targets[3].target,75e6);
  const entries=reviewRows({players:[row]});
  assert.equal(entries.find(r=>r.status==='missed').gap,5e6);
  assert.equal((await load('2026-12-20',1,false)).players[0].targets,undefined);
  assert.doesNotMatch(targetScoreCell({},70e6,3,'70M',true,row),/×3/);
  const req=new Request('https://test/api/admin/duel-accountability?cycle=2026-12-20&week=1');
  const owner={publicId:'740d86c0694d451ebf9c5520ef4d70a9',isAdmin:true};
  for(const user of [null,{...owner,isAdmin:false},{...owner,publicId:'another-admin'},owner]){
    const response=await adminAccountability(req,env,{}, {fetch:r=>Response.json(r.url.includes('/auth/me')?{user}:{cycleId:'2026-12-20',cycleWeek:1,players:[],days:[]})});
    assert.equal(response.status,user===owner?200:403);
    if(user===owner){
      const [entry]=reviewRows(await response.json());
      assert.equal(entry.status,'waiting');
      assert.equal(entry.target,75e6);
      assert.equal(entry.gap,null);
    }
  }
  const put=async days=>adminDuelTargets(new Request('https://test/api/admin/duel-targets',{method:'PUT',headers:{origin:'https://test'},body:JSON.stringify({cycle:'2026-11-22',week:4,settings:'days',days})}),env,{}, {fetch:()=>Response.json({user:{isAdmin:true}})});
  const days=[{mode:'inherit'},cap,cap,{...range,maximum:26e6},{mode:'free'},{mode:'normal'}];
  assert.equal((await put(days)).status,200);
  assert.deepEqual((await load('2026-11-22',4)).dayTargets.map(r=>r.mode),['save','save','save','range','free','normal']);
  assert.equal((await load()).players[0].targets[3].status,undefined);
  assert.equal((await put([...days.slice(0,5),{mode:'minimum',minimum:0}])).status,400);
  // A later, smaller red score cannot lower the first qualifying push.
  db.exec(`INSERT INTO duel_daily VALUES
    ('1','2026-11-22',4,1,20000000,'Former','2026-12-20T03:00:00Z',1797213600000),
    ('1','2026-12-20',1,1,10000000,'New','2026-12-27T03:00:00Z',1797818400000),
    ('1','2026-11-22',3,2,40000000,'Former','2026-12-13T03:00:00Z',1796608800000)`);
  const push=(await load('2026-12-20',2)).players[0].targets;
  assert.equal(push[0].target,60e6);
  assert.equal(push[0].prior.week,4);
  assert.equal(push[1].target,undefined);
  assert.equal((await load('2026-12-20',3)).players[0].targets[0].target,undefined);
  db.close();
});

test('live gaps, completed failures and held scores stay separate',()=>{
  const prior={score:10e6};
  const push={mode:'normal'};
  const entries=reviewRows({players:[{publicId:'a',dayScores:[20e6,30e6,6e6,29e6],
    targets:[evaluate(push,20e6,prior,false),evaluate(push,30e6,prior,true),
      evaluate(cap,6e6,prior,true),evaluate(push,29e6,prior,true)]}]});
  assert.deepEqual(entries.map(r=>[r.status,r.gap,r.owed]),[
    ['pending',10e6,true],['missed',1e6,true],['met',0,false],['held',null,true]
  ]);
});

test('VaLK cutoff and maximum across a run of saves',()=>{
  const saves=[3,4].map(week=>({...cap,cycle:'2026-11-22',week,day:1}));
  for (const week of [1,2,3]) saves.push({...cap,cycle:'2026-12-20',week,day:1});
  assert.deepEqual(historyFor(saves,[],'2026-12-20',4).map(r=>r.week),[3,2,1,4]);
  const high={score:20e6};
  assert.equal(evaluate(cap,9e6,high,true).prior,high);
  assert.equal(evaluate(cap,25e6,high,true).target,75e6);
  assert.equal(evaluate({mode:'normal'},59999999,high,true).status,'missed');
  assert.equal(evaluate({mode:'normal'},60e6,high,true).status,'met');
});
