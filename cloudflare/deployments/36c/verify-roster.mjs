import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { allianceId, deniedSession, gameSunday, memberCanAccess, rosterSummary, syncRoster } from './roster-access.mjs';

const sqlite = new DatabaseSync(':memory:');
for (const file of ['0001_clean_schema.sql','0005_power.sql','0006_member_access.sql']) {
  sqlite.exec(fs.readFileSync(new URL('./migrations/'+file,import.meta.url),'utf8'));
}
function insert(uid, isAdmin = 0) {
  sqlite.prepare(`INSERT INTO players(uid,public_id,current_name,alliance_abbr,first_seen_at,last_seen_at,login_enabled,is_admin)
    VALUES(?,?,?,'36C','2026-11-01','2026-11-01',1,?)`).run(uid,uid,uid,isAdmin);
}
const uids = Array.from({length:10},(_,i)=>String(3600990000000010+i));
const [owner, first, away, departed, ...others] = uids;
insert(owner,1);
for (const uid of uids.slice(1)) insert(uid);
for (const uid of [owner,first,away,...others]) sqlite.prepare("INSERT INTO power_roster VALUES(?,?,'member')").run(uid,uid);
sqlite.exec(fs.readFileSync(new URL('./migrations/0008_roster_access.sql',import.meta.url),'utf8'));
const db = {
  prepare(sql,values=[]) {
    const query=sqlite.prepare(sql);
    return { bind:(...args)=>db.prepare(sql,args), first:()=>query.get(...values),
      all:()=>({results:query.all(...values)}), run:()=>({meta:query.run(...values)}) };
  },
  async batch(statements) {
    sqlite.exec('BEGIN');
    try {
      const results=statements.map(statement=>statement.run());
      sqlite.exec('COMMIT');
      return results;
    } catch(error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
};
const env={DB:db};
assert.equal((await rosterSummary(env)).currentMembers,9);
assert.equal(await memberCanAccess(env,departed),false);
assert.equal(gameSunday('2026-12-06T01:59:59Z'),null);
assert.equal(gameSunday('2026-12-06T02:00:00Z'),'2026-12-06');
assert.equal(gameSunday('2026-12-07T01:59:59Z'),'2026-12-06');
assert.equal(gameSunday('2026-12-07T02:00:00Z'),null);

const token='away-before-roster-update';
const hash=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
sqlite.prepare(`INSERT INTO auth_sessions(token_hash,uid,created_at,expires_at,last_seen_at)
  VALUES(?,?,datetime('now'),datetime('now','+1 day'),datetime('now'))`).run(hash,away);
const session = new Request('https://36c.state261.app/api/auth/me',{headers:{cookie:'at_session='+token}});
assert.equal(await deniedSession(session,env),true);
sqlite.prepare("INSERT INTO local_member_pins(uid,salt,digest,version) VALUES(?,?,?,?)").run(away,'fixture-salt','fixture-digest','fixture-version');
assert.equal(await deniedSession(session,env),false);
sqlite.prepare("INSERT INTO auth_sessions(token_hash,uid,created_at,expires_at,last_seen_at) VALUES('owner-hash',?,datetime('now'),datetime('now','+1 day'),datetime('now'))").run(owner);
sqlite.exec(fs.readFileSync(new URL('./migrations/0009_require_member_pin.sql',import.meta.url),'utf8'));
assert.deepEqual(sqlite.prepare('SELECT uid FROM auth_sessions').all().map(row=>row.uid),[owner]);
assert.equal(sqlite.prepare('SELECT login_enabled FROM players WHERE uid=?').get(first).login_enabled,0);
sqlite.prepare("INSERT INTO auth_sessions(token_hash,uid,created_at,expires_at,last_seen_at) VALUES(?,?,datetime('now'),datetime('now','+1 day'),datetime('now'))").run(hash,away);
const current=[owner,first,...others];
const scan=(date, ids=current, power=25)=>({
  dataset:'own_alliance_roster',source:'al.rank',allianceId,schemaVersion:1,
  rosterObservedAt:date,capturedAt:date,members:ids.map(uid=>({uid,name:'Fixture '+uid,metrics:{migratePower:power}}))
});
const start='2026-11-22T02:00:00Z';
assert.equal((await syncRoster(env,scan(start,[first]))).status,422);
assert.equal((await syncRoster(env,{...scan(start),allianceId:'other'})).status,422);
assert.equal((await (await syncRoster(env,scan(start))).json()).growthUpdated,true);
assert.equal(await memberCanAccess(env,away),false);
assert.ok(sqlite.prepare('SELECT uid FROM players WHERE uid=?').get(away));
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM auth_sessions WHERE uid=?').get(away).n,0);
const newer='2026-11-22T05:00:00Z';
assert.equal((await (await syncRoster(env,scan(newer,current,30))).json()).growthUpdated,true);
assert.equal((await (await syncRoster(env,scan(start,current,24))).json()).growthUpdated,false);
const reading=sqlite.prepare('SELECT captured_at,rows_json FROM power_scans WHERE game_sunday=?').all('2026-11-22');
assert.equal(reading.length,1);
assert.equal(reading[0].captured_at,'2026-11-22T05:00:00.000Z');
assert.equal(JSON.parse(reading[0].rows_json)[0].power,30);
sqlite.prepare('INSERT INTO member_access_pauses VALUES(?,?)').run(away,newer);
assert.equal((await (await syncRoster(env,scan('2026-11-23T02:30:00Z',[...current,away]))).json()).growthUpdated,false);
assert.equal(await memberCanAccess(env,away),false);
sqlite.prepare('DELETE FROM member_access_pauses WHERE uid=?').run(away);
assert.equal(await memberCanAccess(env,away),true);
assert.equal((await rosterSummary(env)).activeMemberAccounts,1);
assert.equal((await (await syncRoster(env,scan('2026-11-29T02:00:00Z',[...current,away]))).json()).growthUpdated,true);
assert.equal(sqlite.prepare('SELECT count(*) AS n FROM power_scans').get().n,2);
sqlite.prepare('UPDATE alliance_roster_scan SET uids_json=?').run(JSON.stringify([...current,away,away]));
assert.equal((await rosterSummary(env)).currentMembers,9);
console.log('Verified roster gates, session revocation, manual overrides, Sunday boundaries and latest scan replacement.');
