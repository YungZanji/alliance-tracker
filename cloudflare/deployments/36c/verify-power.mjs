import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {power,pairs,tier} from './power.js';
import {trendChart,weeklyPoints} from './power-page.js';
const sqlite=new DatabaseSync(':memory:');
sqlite.exec(readFileSync(new URL('./migrations/0005_power.sql',import.meta.url),'utf8'));
sqlite.exec("CREATE TABLE players(uid TEXT,public_id TEXT,is_admin INTEGER); CREATE TABLE auth_sessions(uid TEXT); INSERT INTO players VALUES('1','p1',0),('2','p2',0);");
sqlite.exec(readFileSync(new URL('./migrations/0008_roster_access.sql',import.meta.url),'utf8'));
const db={
 prepare(sql,...values){const q=sqlite.prepare(sql);return {bind:(...next)=>db.prepare(sql,...next),all:()=>({results:q.all(...values)}),first:()=>q.get(...values),run:()=>q.run(...values)};},
 async batch(jobs){sqlite.exec('BEGIN');try{jobs.forEach(j=>j.run());sqlite.exec('COMMIT');}catch(e){sqlite.exec('ROLLBACK');throw e;}}
};
const url='https://36c.state261.app';
let user={publicId:'p1',isAdmin:true};
const portal={fetch:async()=>Response.json({user})};
const call=(path,body,origin=url)=>power(new Request(url+path,body?{method:'POST',headers:{origin},body:JSON.stringify(body)}:{}),{DB:db},null,portal);
const row=(uid,power,armyKill,name)=>({uid,power,metrics:{armyKill},name});
const scan=(day,...rows)=>({date:'2026-11-'+day+'Z',rows});
const roster=[{uid:'1',name:'One',status:'member'},{uid:'2',name:'Two',status:'member'},{uid:'3',name:'Farm',status:'farm'}];
const scans=[scan('07T22:00:00',row('1',100,10,'Old name')),scan('12T12:00:00',row('2',90,13)),scan('12T22:00:00',row('2',99,15)),scan('20T22:00:00',{...row('1',200,20,'New name'),baselineAt:'2026-10-01T00:00:00Z'},row('2',299,30),row('3',999,1))];
assert.equal((await call('/api/admin/power',{roster,scans})).status,200);
assert.equal((await call('/api/admin/power',{roster},'https://example.com')).status,403);
user={publicId:'p1'};
assert.equal((await call('/api/admin/power')).status,403);
const data=await (await call('/api/power')).json();
assert.equal(data.roster,undefined);
assert.equal(data.ownName,"New name");
assert.deepEqual(data.rows.filter(r=>r.isMine).map(r=>r.name),["New name"]);
assert.ok(data.rows.every(r=>!("uid" in r)));
assert.match(trendChart(data.trend,"armyKill"),/\+10 since previous point/);
assert.deepEqual(data.rows.map(x=>[x.name,x.change,x.from.slice(0,10)]),[['Two',200,'2026-11-12'],['New name',100,'2026-11-07']]);
assert.deepEqual(data.own.map(x=>x.metrics.armyKill),[20,10]);
 assert.deepEqual(data.trend.map(x=>x.metrics.armyKill),[10,20]);
 assert.equal((trendChart(data.trend,"armyKill").match(/<circle /g)||[]).length,4);
 assert.match(trendChart(data.trend,"heroPower"),/No saved readings/);
assert.deepEqual([325e6,325e6-1,210e6,210e6-1,110e6,110e6-1,0].map(tier),
 ['Elite','Advanced','Advanced','Intermediate','Intermediate','Regular','Regular']);
user={publicId:'p1',isAdmin:true};
assert.equal((await call('/api/admin/power',{roster:[{uid:'4',name:'Unscanned',status:'member'}]})).status,200);
const unscanned=(await (await call('/api/power')).json()).rows.find(r=>r.name==='Unscanned');
assert.equal(unscanned.tier,null);
assert.equal(unscanned.rank,null);
const nearby={date:'2026-11-22T20:00:00Z',metrics:{armyKill:25}};
assert.deepEqual(weeklyPoints([...data.trend,nearby],'armyKill').map(p=>p.metrics.armyKill),[10,25]);
assert.deepEqual(weeklyPoints([nearby,{date:'2026-11-23T20:00:00Z',gameSunday:'2026-11-22',metrics:{armyKill:30}}],'armyKill').map(p=>p.metrics.armyKill),[30]);
assert.match(trendChart([...data.trend,nearby],'armyKill'),/<text.*Nov 22/);
assert.equal(data.trackingSince,'2026-11-07T22:00:00.000Z');
if(process.argv[2]){
 const payload=JSON.parse(readFileSync(process.argv[2],'utf8'));
 user={publicId:'p1',isAdmin:true};
 assert.equal((await call('/api/admin/power',payload)).status,200);
 const baseline=payload.scans.find(s=>s.date===payload.scans.at(-1).rows[0].baselineAt);
 const latest=payload.scans.at(-1);
 const pinned=latest.rows.find(r=>r.baselineAt===baseline.date);
 assert.equal((await call('/api/admin/power',{scans:[{date:'2026-11-20T00:00:00Z',rows:[row(pinned.uid,1,1)]}]})).status,200);
 assert.equal(pairs(db.prepare('SELECT * FROM power_scans ORDER BY captured_at DESC').all().results).get(pinned.uid)[1].date,payload.scans.filter(s=>s.date<latest.date&&s.rows.some(r=>r.uid===pinned.uid)).map(s=>s.date).concat('2026-11-20T00:00:00.000Z').sort().at(-1));
 const history=pairs(db.prepare('SELECT * FROM power_scans ORDER BY captured_at DESC').all().results);
 assert.equal(payload.roster.filter(r=>r.status==='member'&&history.get(r.uid)?.length===2).length,99);
 for(const r of payload.roster.filter(r=>r.status==='member')){
  assert.ok(history.get(r.uid).every(x=>Object.keys(x.metrics).length===9));
 }
}
console.log('Verified Power imports, personal stats privacy, rank tiers and per-player baseline dates.');
