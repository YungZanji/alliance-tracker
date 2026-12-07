import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

// Run after build-36c.mjs. The Worker uses only an in-memory local D1 database.
const artifact = new URL('../.build-36c/', import.meta.url);
const { outputFiles } = await build({
  stdin: {
    resolveDir: fileURLToPath(artifact),
    contents: `
      import tracker from './entry.js';
      export default {
        fetch(request, env, ctx) {
          const fault = request.headers.get('x-test-d1-fault');
          if (!fault) return tracker.fetch(request, env, ctx);
          const DB = {
            prepare(sql) {
              if (sql.includes(fault)) throw new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.');
              return env.DB.prepare(sql);
            },
            batch(statements) { return env.DB.batch(statements); }
          };
          return tracker.fetch(request, { ...env, DB }, ctx);
        }
      };
    `
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  write: false
});
const config = JSON.parse(await readFile(new URL('wrangler.jsonc', artifact), 'utf8'));
const pepper = randomBytes(32).toString('hex');
const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: outputFiles[0].text,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    bindings: { ...config.vars, ADMIN_PASSWORD_PEPPER: pepper },
    d1Databases: ['DB']
}));

const origin = 'https://tracker.test';
const cycle = 'test-league';
const members = Array.from({ length: 100 }, (_, i) => ({
  uid: String(9000000000000000n + BigInt(i)),
  publicId: `test-player-${i}`,
  ip: `192.0.2.${i + 1}`,
  temp: String(614800 + i),
  pin: String(738100 + i)
}));

async function request(route, member, { body, cookie, fault } = {}) {
  const headers = { origin, 'cf-connecting-ip': member.ip };
  if (cookie) headers.cookie = cookie;
  if (fault) headers['x-test-d1-fault'] = fault;
  if (body) headers['content-type'] = 'application/json';
  const response = await mf.dispatchFetch(origin + route, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body && JSON.stringify(body)
  });
  const data = await response.json();
  const session = response.headers.getSetCookie().find(value => value.startsWith('at_session='))?.split(';')[0];
  return { status: response.status, data, session, retryAfter: response.headers.get('retry-after') };
}

async function burst(label, operation, validate) {
  const results = await Promise.allSettled(members.map(async (member, i) => {
    const start = performance.now();
    const result = await operation(member, i);
    return { result, ms: performance.now() - start };
  }));
  const statuses = {};
  const durations = [];
  let verified = 0;
  for (const [i, entry] of results.entries()) {
    if (entry.status === 'rejected') {
      const type = entry.reason?.name || 'request error';
      statuses[type] = (statuses[type] || 0) + 1;
      continue;
    }
    const { result, ms } = entry.value;
    statuses[result.status] = (statuses[result.status] || 0) + 1;
    durations.push(ms);
    if (validate(result, members[i])) verified++;
  }
  const sorted = durations.sort((a, b) => a - b);
  console.log(label, { statuses, verified, p95Ms: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]), maxMs: Math.round(sorted.at(-1)) });
  assert.equal(verified, members.length, label);
  return results.map(entry => entry.value.result);
}

try {
  const db = await mf.getD1Database('DB');
  const migrations = new URL('migrations/', artifact);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    const sql = (await readFile(new URL(file, migrations), 'utf8')).replace(/^\s*--.*$/gm, '');
    const statements = sql.split(/;\s*(?:\r?\n|$)/).map(statement => statement.trim()).filter(Boolean);
    for (let i = 0; i < statements.length; i += 50) {
      await db.batch(statements.slice(i, i + 50).map(statement => db.prepare(statement)));
    }
  }
  const now = new Date().toISOString();
  await db.prepare('INSERT INTO alliance_roster_scan (id,captured_at,uids_json) VALUES (1,?,?)')
    .bind(now, JSON.stringify(members.map(member => member.uid))).run();
  await db.prepare("INSERT INTO duel_week_context (cycle_id,cycle_week,opponent_abbr,updated_at) VALUES (?,1,'TEST',?)")
    .bind(cycle, now).run();
  for (const member of members) {
    const key = createHmac('sha256', pepper).update(`36c-member:temporary:${member.temp}`).digest('hex');
    await db.batch([
      db.prepare("INSERT INTO players (uid,public_id,current_name,alliance_abbr,server_id,first_seen_at,last_seen_at,login_enabled) VALUES (?,?,?,'36C',261,?,?,0)")
        .bind(member.uid, member.publicId, member.publicId, now, now),
      db.prepare("INSERT INTO local_member_invites (uid,version,purpose,pin_key,expires_at) VALUES (?,'fixture','invite',?,?)")
        .bind(member.uid, key, Date.now() + 86400000),
      db.prepare("INSERT INTO duel_weekly (cycle_id,cycle_week,week_id,week_start_time,uid,name_at_capture,score,score_source,captured_at,alliance_abbr,source_hash) VALUES (?,1,'fixture',?,?,?,7500000,'capture',?,'36C','fixture')")
        .bind(cycle, Date.now(), member.uid, member.publicId, now),
      db.prepare("INSERT INTO event_week_scores (event_type,cycle_id,cycle_week,uid,raw_score,credited_score,captured_at,source_hash) VALUES ('state_ruler',?,1,?,4000000,4000000,?,'fixture')")
        .bind(cycle, member.uid, now)
    ]);
  }

  const isSession = (result, member) => result.status === 200 && result.session && result.data.user?.publicId === member.publicId;
  const claims = await burst('Temporary PIN sign-in', member =>
    request('/api/auth/login', member, { body: { uid: member.uid, pin: member.temp } }),
  (result, member) => result.status === 200 && result.data.setupRequired && result.data.username === member.uid && /^[a-f0-9]{64}$/.test(result.data.ticket));
  await burst('Personal PIN setup', (member, i) =>
    request('/api/auth/member-pin', member, { body: { uid: member.uid, ticket: claims[i].data.ticket, pin: member.pin, confirmation: member.pin } }),
  isSession);
  const logins = await burst('Personal PIN sign-in', member =>
    request('/api/auth/login', member, { body: { uid: member.uid, pin: member.pin } }),
  isSession);
  const sourceScopes = await db.prepare("SELECT COUNT(*) AS count FROM local_member_pin_attempts WHERE scope LIKE 'source:%'").first();
  assert.equal(sourceScopes.count, members.length, 'The Worker must see 100 distinct client addresses');
  assert.equal(new Set(logins.map(result => result.session)).size, members.length);
  await burst('Session verification', (member, i) =>
    request('/api/auth/me', member, { cookie: logins[i].session }),
  (result, member) => result.status === 200 && result.data.user?.publicId === member.publicId);

  const query = `?cycle=${cycle}&week=1`;
  const scores = [
    ['/api/duel-context', result => result.data.currentOpponent?.abbr === 'TEST'],
    ['/api/duel', result => result.data.players?.length === members.length],
    ['/api/state-ruler', result => result.data.players?.length === members.length]
  ];
  for (const [route, verify] of scores) {
    await burst(route, (member, i) => request(route + query, member, { cookie: logins[i].session }),
      result => result.status === 200 && verify(result));
  }
  await Promise.all([
    burst('Mixed load: personal PIN sign-in', member =>
      request('/api/auth/login', member, { body: { uid: member.uid, pin: member.pin } }), isSession),
    ...scores.map(([route, verify]) =>
      burst('Mixed load: ' + route, (member, i) => request(route + query, member, { cookie: logins[i].session }),
        result => result.status === 200 && verify(result)))
  ]);
  const member = members[0];
  const cookie = logins[0].session;
  assert.equal((await request('/api/duel-context' + query, member)).status, 401);
  for (const [route, fault] of [
    ['/api/duel-context' + query, 'FROM duel_week_context'],
    ['/api/state-ruler', 'WHERE event_type=? AND credited_score>0']
  ]) {
    const result = await request(route, member, { cookie, fault });
    assert.equal(result.status, 503, route);
    assert.equal(result.retryAfter, '10');
    assert.equal((await request(route, member, { cookie })).status, 200);
  }
  for (const [route, fault] of [
    ['/api/duel' + query, 'FROM duel_league_total l JOIN'],
    ['/api/state-ruler' + query, 'FROM event_week_context']
  ]) {
    const result = await request(route, member, { cookie, fault });
    assert.equal(result.status, 200, route);
    assert.equal(result.data.players.length, members.length);
  }
  console.log('Verified successful fallback score responses and recovery after an injected D1 overload.');
} finally {
  await mf.dispose();
}
