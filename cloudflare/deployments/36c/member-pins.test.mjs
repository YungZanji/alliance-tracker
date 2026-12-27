import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';

// The 36C builder places the shared scoring entry under ./src in the output.
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './src/scoring-entry-v161.js') {
      return nextResolve(new URL('../../src/scoring-entry-v161.js', import.meta.url).href, context);
    }
    return nextResolve(specifier, context);
  }
});
const {handleMemberPins} = await import('./member-pins.mjs').finally(() => hooks.deregister());

function fixture(t, beforeBatch) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const migration of ['0001_clean_schema', '0005_power', '0006_member_access', '0008_roster_access']) {
    sqlite.exec(readFileSync(new URL(`./migrations/${migration}.sql`, import.meta.url), 'utf8'));
  }
  const DB = {
    prepare(sql, params = []) {
      const query = sqlite.prepare(sql);
      return {
        bind: (...args) => DB.prepare(sql, args),
        first: () => query.get(...params),
        all: () => ({results: query.all(...params)}),
        run: () => ({meta: query.run(...params)})
      };
    },
    batch(statements) {
      beforeBatch?.(sqlite);
      return statements.map(statement => statement.run());
    }
  };
  const env = {DB, ADMIN_PASSWORD_PEPPER: 'synthetic-test'};
  const tracker = {fetch: () => Response.json({user: {isAdmin: true}})};
  const path = '/api/admin/member-pins';
  const post = body => handleMemberPins(new Request('https://test' + path, {
    method: 'POST', headers: {origin: 'https://test', 'content-type': 'application/json'},
    body: JSON.stringify(body)
  }), env, {}, tracker, path);
  const members = ['fresh', 'expired', 'activated', 'away', 'farm', 'paused', 'active', 'used', 'recovery', 'stale'];
  const ids = Object.fromEntries(members.map((name, i) => [name, String(900000 + i)]));
  for (const [name, uid] of Object.entries(ids)) {
    sqlite.prepare(`INSERT INTO players(uid,public_id,current_name,alliance_abbr,first_seen_at,last_seen_at)
      VALUES(?,?,?,'36C','2026-01-01','2026-01-01')`).run(uid, uid, name);
  }
  sqlite.prepare("INSERT INTO alliance_roster_scan VALUES(1,'2026-01-01',?)")
    .run(JSON.stringify(Object.values(ids).filter(uid => uid !== ids.away)));
  sqlite.prepare("INSERT INTO power_roster VALUES(?,'farm','farm')").run(ids.farm);
  sqlite.prepare("INSERT INTO member_access_pauses VALUES(?,'2026-01-01')").run(ids.paused);
  sqlite.prepare("INSERT INTO local_member_pins(uid,digest,version) VALUES(?,'saved','permanent')").run(ids.activated);
  const now = Date.now();
  const yesterday = now - 86400000;
  const sentAt = yesterday - 86400000;
  for (const name of members.filter(name => name !== 'fresh')) {
    sqlite.prepare(`INSERT INTO local_member_invites(uid,version,purpose,pin_key,expires_at,sent_at,used_at)
      VALUES(?,?,?,?,?,?,?)`).run(ids[name], name + '-version', name === 'recovery' ? 'recovery' : 'invite',
      name + '-key', name === 'active' ? now + 86400000 : yesterday, sentAt, name === 'used' ? sentAt : null);
  }
  const rows = () => sqlite.prepare('SELECT * FROM local_member_invites ORDER BY uid').all();
  return {ids, rows, post};
}

test('reissue-group issues new and expired invitations once and protects other accounts', async t => {
  const {ids, rows, post} = fixture(t);
  const fresh = {uid: ids.fresh, version: null};
  const expired = {uid: ids.expired, version: 'expired-version'};
  const reissue = invitations => post({action: 'reissue-group', invitations});
  const before = rows();
  assert.equal((await reissue([fresh, expired, fresh])).status, 400);
  assert.deepEqual(rows(), before);
  const excluded = ['activated', 'away', 'farm', 'paused', 'active', 'used', 'recovery']
    .map(name => ({uid: ids[name], version: name + '-version'}));
  excluded.push({uid: ids.stale, version: 'outdated-version'});
  const response = await reissue([fresh, expired, ...excluded]);
  assert.equal(response.status, 200);
  const {issued} = await response.json();
  assert.deepEqual(issued.map(row => row.uid).sort(), [ids.fresh, ids.expired]);
  const after = rows();
  for (const {uid, pin, version} of issued) {
    assert.match(pin, /^\d{6}$/);
    assert.notEqual(version, expired.version);
    const saved = after.find(row => row.uid === uid);
    assert.equal(saved.version, version);
    assert.equal(saved.purpose, 'invite');
    assert.ok(saved.expires_at > Date.now());
    assert.equal(saved.sent_at, null);
    assert.equal(saved.used_at, null);
  }
  const unaffected = row => row.uid !== ids.fresh && row.uid !== ids.expired;
  assert.deepEqual(after.filter(unaffected), before.filter(unaffected));
  const retry = await reissue([fresh, expired]);
  if (retry.status !== 409) {
    assert.equal(retry.status, 200);
    assert.deepEqual((await retry.json()).issued, []);
  }
  assert.deepEqual(rows(), after);
});

test('recheck the roster and activation at write time if eligibility changes during issuance', async t => {
  const {ids, rows, post} = fixture(t, sqlite => {
    sqlite.prepare('UPDATE alliance_roster_scan SET uids_json=? WHERE id=1')
      .run(JSON.stringify([ids.expired]));
    sqlite.prepare("INSERT INTO local_member_pins(uid,digest,version) VALUES(?,'saved','permanent')").run(ids.expired);
  });
  const before = rows();
  const response = await post({action:'reissue-group', invitations:[
    {uid:ids.fresh, version:null}, {uid:ids.expired, version:'expired-version'}
  ]});
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).issued, []);
  assert.deepEqual(rows(), before);
});

test('issue-group leaves an expired invitation intact when issuing a new one', async t => {
  const {ids, rows, post} = fixture(t);
  const before = rows();
  const response = await post({action: 'issue-group', uids: [ids.fresh, ids.expired]});
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).issued.map(row => row.uid), [ids.fresh]);
  assert.deepEqual(rows().filter(row => row.uid !== ids.fresh), before);
});
