import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {manageAccess,withPages,readArchive} from './page-access.mjs';
import {pageLabels,hasPage,evaluate} from './duel-rules.mjs';
import {reviewRows} from './duel-accountability.js';

test('only the elevated owner can grant or revoke individual read permissions',async()=>{
  const db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE players(uid TEXT PRIMARY KEY,public_id,current_name,is_admin,login_enabled);
    INSERT INTO players VALUES('1','test','Test',0,1),('2','away','Away',0,1);
    CREATE TABLE current_alliance_members(uid);
    INSERT INTO current_alliance_members VALUES('1');
    CREATE TABLE member_access_pauses(uid);`);
  db.exec(readFileSync(new URL('./migrations/0019_page_access.sql',import.meta.url),'utf8'));
  const env={DB:{prepare(sql){
    const stmt=db.prepare(sql);
    let params=[];
    return {bind(...p){params=p;return this;},all:()=>({results:stmt.all(...params)}),
      first:()=>stmt.get(...params),run:()=>stmt.run(...params)};
  }}};
  const owner={publicId:'740d86c0694d451ebf9c5520ef4d70a9',isAdmin:true};
  const member={publicId:'test',isAdmin:false};
  const url='https://test/api/admin/page-access';
  const update=(user,page,enabled=true,publicId='test',origin='https://test')=>manageAccess(
    new Request(url,{method:'PUT',headers:{origin},body:JSON.stringify({publicId,page,enabled})}),env,user);
  const session=async()=> (await (await withPages(Response.json({user:{...member,pages:['admin']}}),env)).json()).user;
  for(const user of [member,null,{...owner,isAdmin:false},{...owner,publicId:'other'}]){
    assert.equal((await manageAccess(new Request(url),env,user)).status,403);
    assert.equal((await update(user,'polls')).status,403);
  }
  for(const page of ['activity','admin','scoring','__proto__','constructor'])assert.equal((await update(owner,page)).status,400);
  assert.equal((await update(owner,'polls',true,'away')).status,404);
  assert.equal((await update(owner,'polls',true,'test','https://other')).status,403);
  assert.deepEqual((await session()).pages,[]);
  const keys=Object.keys(pageLabels);
  for(let mask=0;mask<8;mask++){
    const grants=keys.filter((_,i)=>mask&(1<<i));
    for(const key of keys)assert.equal((await update(owner,key,grants.includes(key))).status,200);
    const current=await session();
    assert.equal(current.isAdmin,false);
    assert.deepEqual([...keys,'admin','activity'].filter(key=>hasPage(current,key)),grants);
    const {players}=await (await manageAccess(new Request(url),env,owner)).json();
    assert.equal(players.length,1);
    assert.deepEqual(players[0].pages.sort(),grants.sort());
    assert.equal((await update(current,'polls')).status,403);
  }
  const detail=await readArchive(new URL('https://test/api/admin/polls/1'),env,await session(),null,
    ()=>Response.json({poll:{publisherUid:'private'},participants:[{uid:'private',playerName:'Name'}]}));
  assert.doesNotMatch(await detail.text(),/private/);
  db.exec("INSERT INTO member_access_pauses VALUES('1')");
  assert.deepEqual((await session()).pages,[]);
  db.close();
});

test('a repeat below or equal to the outstanding high is carried',()=>{
  for(const score of [9e6,20e6,25e6]){
    const result=evaluate({mode:'save',maximum:6e6,tolerance:1.5e6},score,{score:20e6},false);
    const [row]=reviewRows({players:[{dayScores:[score],targets:[result]}]});
    assert.equal(row.status,score>20e6?'issued':'held');
    assert.equal(row.target,Math.max(score,20e6)*3);
  }
});
