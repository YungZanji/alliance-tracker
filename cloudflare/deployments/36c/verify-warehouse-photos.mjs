import worker from '../../.build-36c/entry.js';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new DatabaseSync(':memory:');
for(const f of fs.readdirSync('.build-36c/migrations').filter(f=>f.endsWith('.sql')).sort())db.exec(fs.readFileSync('.build-36c/migrations/'+f,'utf8'));
const token='local-test-only';
db.exec(`INSERT INTO players(uid,public_id,current_name,first_seen_at,last_seen_at) VALUES('12345678','test','Tester','2026','2026');
INSERT INTO local_member_pins(uid,digest,version) VALUES('12345678','test','1');
INSERT INTO power_roster VALUES('12345678','Test','member');
INSERT INTO auth_sessions(token_hash,uid,created_at,expires_at,last_seen_at) VALUES('${createHash('sha256').update(token).digest('hex')}','12345678','2026','2099-01-01','2026');`);
const env={ADMIN_PASSWORD_PEPPER:'local-only',DB:{prepare(sql){
 const st=db.prepare(sql);let args=[];
 return {bind(...a){args=a;return this},async first(){return st.get(...args)||null},async all(){return {results:st.all(...args)}},async run(){return {meta:st.run(...args)}}};
},batch:stmts=>Promise.all(stmts.map(s=>s.all()))}};

const objects=new Map();
let fail=false;
env.PHOTOS={async put(k,b){if(fail)throw Error();objects.set(k,b)},async get(k,{range:r}){return {body:objects.get(k).slice(r.offset,r.offset+r.length)}},async delete(keys){keys.forEach(k=>objects.delete(k))}};
db.exec("INSERT INTO member_page_access(uid,page) VALUES('12345678','warehouses')");

const waiting=[];
const call=(path,body)=>worker.fetch(new Request('https://test/api/'+path,{
  method:body?'PUT':'GET',body,headers:{cookie:'at_session='+token,origin:'https://test',
    ...(typeof body==='string'?{'content-type':'application/json'}:{})}
}),env,{waitUntil:p=>waiting.push(p)});
const put=async(revision,count,expected)=>{
  const form=new FormData();
  form.set('member','test');
  form.set('submission',JSON.stringify({revision,items:{fuel:9}}));
  for(let i=0;i<count;i++) form.append('photo',new Blob([new Uint8Array([255,216,255,i,255,217])]),'test.jpg');
  assert.equal((await call('warehouse',form)).status,expected);
  await Promise.all(waiting);
};
const photo=(rev,i)=>call('admin/warehouse?member=test&revision='+rev+'&photo='+i);
await put(0,11,400);
await put(0,10,200);
const team=await (await call('admin/warehouse')).json();
assert.equal(team.members[0].memberId,'test');
assert.equal(team.submissions[0].photos,10);
assert.equal(new Uint8Array(await (await photo(1,9)).arrayBuffer())[3],9);
fail=true;
await put(1,3,503);
fail=false;
await put(0,2,409);
assert.equal(objects.size,1);
assert.equal((await photo(1,9)).status,200);
await put(1,2,200);
assert.equal(objects.size,1);
assert.equal((await photo(1,0)).status,404);
assert.equal((await photo(2,1)).status,200);
assert.equal((await photo(2,2)).status,404);
db.exec('DELETE FROM member_page_access');
assert.equal((await photo(2,0)).status,403);
assert.equal((await call('warehouse',JSON.stringify({revision:2,items:{fuel:5}}))).status,200);
await Promise.all(waiting);
assert.equal(objects.size,0);
await put(3,1,200);
assert.equal((await call('warehouse',JSON.stringify({revision:4,items:{}}))).status,200);
await Promise.all(waiting);
assert.equal(objects.size,0);
assert.equal((await call('admin/warehouse')).status,403);
const inventory=(key,n)=>call('warehouse',JSON.stringify({revision:5,items:{[key]:n}}));
assert.equal((await inventory('badges',1250000000)).status,400);
assert.equal((await inventory('enhancement-alloys',1000000000000)).status,400);
assert.equal((await inventory('enhancement-alloys',1250000000)).status,200);
assert.equal((await (await call('warehouse')).json()).submission.items['enhancement-alloys'],1250000000);
console.log('Private gallery lifecycle and alloy limits passed');

const {adminAccountability,addDuelTargets}=await import('../../.build-36c/duel-targets.mjs');
const person={publicId:'test',name:'Tester',dayScores:[1000000,0,0,0,0,0]};
db.exec(`DELETE FROM duel_day_targets;DELETE FROM duel_bye_weeks;INSERT INTO duel_daily(cycle_id,cycle_week,week_id,week_start_time,day_index,uid,name_at_capture,score,score_source,captured_at,source_hash)
 VALUES ('2026-11-22',4,'test',1,1,'12345678','Tester',20000000,'test','2026','test');
 INSERT INTO duel_day_targets(cycle_id,cycle_week,day_index,mode,minimum,maximum,tolerance)
 VALUES ('2026-11-22',4,1,'save',0,6000000,1500000)`);
const read=async(week,owner=false)=>(await (await addDuelTargets(Response.json({
 cycleId:'2026-12-20',cycleWeek:week,players:[person],days:[{},{},{},{},{},{}]
}),env,true,owner)).json()).players[0].targets[0];
const owner={publicId:'740d86c0694d451ebf9c5520ef4d70a9',isAdmin:true};
const change=(decision,version,user=owner,origin='https://test')=>adminAccountability(new Request('https://test/api/admin/duel-accountability',{
 method:'POST',headers:{origin},body:JSON.stringify({cycle:'2026-12-20',week:1,day:1,member:'test',note:'private reason',decision,version})
}),env,{}, {fetch:()=>Response.json({user})});
assert.equal((await read(1)).target,60000000);
assert.equal((await read(2)).target,undefined);
assert.equal((await change('defer',0,{publicId:'test',pages:['duel-accountability']})).status,403);
assert.equal((await change('defer',0,owner,'https://foreign.example')).status,403);
assert.equal((await change('defer',0)).status,200);
assert.equal((await read(1)).decision,undefined);
assert.equal((await read(1,true)).decision.note,'private reason');
assert.equal((await read(2)).target,60000000);
assert.equal((await change('waive',0)).status,409);
assert.equal((await change('waive',1)).status,200);
assert.equal((await read(1)).status,'waived');
assert.equal((await read(2)).target,undefined);
assert.equal((await change('restore',2)).status,200);
assert.equal((await read(1)).status,'pending');
console.log('Owner exceptions, revision checks, private reasons and carryover passed');

