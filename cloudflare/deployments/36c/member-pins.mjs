import { handleOwnerLogin, signInOwnerWithVerifiedPin, verifyPassword } from './src/scoring-entry-v161.js';
import { memberCanAccess, rosterDatabase } from './roster-access.mjs';

const demoUid = '3600000000000001';
const adminPath = '/api/admin/member-pins';
const loginPath = '/api/auth/login';
const setupPath = '/api/auth/member-pin';
const ownerPinPath = '/api/admin/owner-pin';
const day = 86400000;
const encoder = new TextEncoder();
const clean = value => typeof value === 'string' ? value.trim() : '';
const validUid = uid => /^\d{6,24}$/.test(uid);
const validPin = pin => /^\d{6}$/.test(pin);
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const fail = (error, status) => json({ ok: false, error }, status);
const invalidLogin = () => fail('The username or PIN is incorrect or has expired.', 401);
const invalidSetup = () => fail('This setup session has expired. Return to sign-in and enter your temporary PIN again.', 401);
const hex = bytes => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
const unhex = value => Uint8Array.from(value.match(/../g), byte => Number.parseInt(byte, 16));
const sameOrigin = request => request.headers.get('origin') === new URL(request.url).origin;

async function readFields(request, maxBytes = 1024) {
  if (!request.headers.get('content-type')?.startsWith('application/json') || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let value = '';
  let length = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return null;
      }
      value += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(value + decoder.decode());
  } catch {
    return null;
  }
}

async function keyedPin(env, purpose, pin) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.ADMIN_PASSWORD_PEPPER), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, encoder.encode(`36c-member:${purpose}:${pin}`));
}

async function pinDigest(env, pin, salt) {
  const key = await crypto.subtle.importKey('raw', await keyedPin(env, 'permanent', pin), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations: 100000, salt: unhex(salt) }, key, 256);
}

async function verifySavedPin(env, pin, saved) {
  const digest = await pinDigest(env, pin, saved?.salt ?? '0'.repeat(32));
  return crypto.subtle.timingSafeEqual(digest, unhex(saved?.digest ?? '0'.repeat(64))) && Boolean(saved?.digest);
}

async function hashToken(token) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)));
}

function reserveAttempt(db, scope, now, limit) {
  const cutoff = now - 15 * 60000;
  return db.prepare(`INSERT INTO local_member_pin_attempts(scope,window_start,attempts) VALUES(?,?,1)
    ON CONFLICT(scope) DO UPDATE SET
      attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END,
      window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END
    WHERE window_start<=? OR attempts<? RETURNING window_start`)
    .bind(scope, now, cutoff, cutoff, cutoff, limit).first();
}

const rosterSql = `SELECT p.uid,p.public_id,COALESCE(r.name,p.current_name) AS name,p.alliance_id,p.alliance_abbr,p.alliance_name,
  p.server_id,p.country,p.first_seen_at,p.last_seen_at,(m.uid IS NOT NULL) AS current,
  COALESCE(r.status,'member') AS roster_status
  FROM players p LEFT JOIN power_roster r ON r.uid=p.uid LEFT JOIN current_alliance_members m ON m.uid=p.uid
  WHERE p.is_admin=0 AND (p.alliance_abbr='36C' OR m.uid IS NOT NULL OR r.uid IS NOT NULL)`;

async function memberFor(env, uid) {
  if (!await memberCanAccess(env, uid)) return null;
  const db = await rosterDatabase(env);
  return db.prepare(`${rosterSql} AND p.uid=? AND COALESCE(r.status,'member')<>'farm'`).bind(uid).first();
}

function clearAttempts(db, uid) {
  return db.prepare('DELETE FROM local_member_pin_attempts WHERE scope=?').bind(`uid:${uid}`).run();
}

async function forwardLogin(request, env, ctx, tracker, uid, version) {
  const headers = new Headers(request.headers);
  headers.delete('content-length');
  const response = await tracker.fetch(new Request(new URL(loginPath, request.url), {
    method: 'POST', headers, body: JSON.stringify({ uid })
  }), env, ctx);
  if (!response.ok || !version) return response;

  const current = await env.DB.prepare('SELECT version FROM local_member_pins WHERE uid=?').bind(uid).first();
  if (current?.version !== version) {
    const session = response.headers.getSetCookie().find(cookie => cookie.startsWith('at_session='))?.match(/^at_session=([^;]+)/)?.[1];
    if (session) {
      await env.DB.prepare('DELETE FROM auth_sessions WHERE token_hash=?').bind(await hashToken(decodeURIComponent(session))).run();
    }
    return invalidLogin();
  }
  await clearAttempts(env.DB, uid);
  return response;
}

async function reservePinAttempts(request, env, ctx, uid) {
  const db = env.DB;
  const now = Date.now();
  const source = await hashToken(request.headers.get('cf-connecting-ip') || 'localhost');
  const shared = [];
  for (const [scope, limit] of [[`source:${source}`, 60], ['all', 600]]) {
    const reserved = await reserveAttempt(db, scope, now, limit);
    if (!reserved) return null;
    shared.push(db.prepare(`UPDATE local_member_pin_attempts SET attempts=MAX(attempts-1,0)
      WHERE scope=? AND window_start=?`).bind(scope, reserved.window_start));
    if (scope === 'all' && reserved.window_start === now) {
      ctx.waitUntil(db.prepare('DELETE FROM local_member_pin_attempts WHERE window_start<=?').bind(now - 15 * 60000).run());
    }
  }
  if (!await reserveAttempt(db, `uid:${uid}`, now, 5)) return null;
  return shared;
}

const tooManyAttempts = () => fail('Too many sign-in attempts. Try again in 15 minutes.', 429);

async function loginOwner(request, env, ctx, owner, pin, rawPin) {
  if (!owner.digest) {
    // The same form accepts the current owner password until the first PIN is set.
    if (!rawPin || rawPin.length > 128) return invalidLogin();
    const headers = new Headers(request.headers);
    headers.delete('content-length');
    const legacy = await handleOwnerLogin(new Request(request.url, {
      method: 'POST', headers, body: JSON.stringify({ password: rawPin })
    }), env, ctx);
    return legacy.ok ? legacy : legacy.status === 429 ? tooManyAttempts() : invalidLogin();
  }
  if (!validPin(pin)) return invalidLogin();
  const shared = await reservePinAttempts(request, env, ctx, owner.uid);
  if (!shared) return tooManyAttempts();
  if (!await verifySavedPin(env, pin, owner)) return invalidLogin();
  const response = await signInOwnerWithVerifiedPin(request, env, ctx, owner.uid);
  if (!response.ok) return response;
  await env.DB.batch(shared);
  await clearAttempts(env.DB, owner.uid);
  return response;
}

async function login(request, env, ctx, tracker) {
  const body = await readFields(request);
  const uid = clean(body?.uid);
  if (!validUid(uid) || !sameOrigin(request)) return invalidLogin();
  const rawPin = typeof body?.pin === 'string' ? body.pin : '';
  const pin = clean(rawPin);
  if (uid === demoUid) {
    if (env.LOCAL_36C_DEV !== '1') return invalidLogin();
    if (!pin) return forwardLogin(request, env, ctx, tracker, uid);
  }

  const db = env.DB;
  const owner = await db.prepare(`
    SELECT p.uid, c.salt, c.digest FROM players p
    LEFT JOIN owner_pin_credentials c ON c.uid=p.uid
    WHERE p.uid=? AND p.is_admin=1 AND p.login_enabled=1
  `).bind(uid).first();
  if (owner) return loginOwner(request, env, ctx, owner, pin, rawPin);
  if (!validPin(pin) || !await memberFor(env, uid)) return invalidLogin();

  const [saved, invite] = await Promise.all([
    db.prepare('SELECT salt,digest,version FROM local_member_pins WHERE uid=?').bind(uid).first(),
    db.prepare('SELECT version,pin_key,expires_at FROM local_member_invites WHERE uid=?').bind(uid).first()
  ]);
  if (!saved?.digest && !invite?.pin_key) return invalidLogin();
  const now = Date.now();
  const shared = await reservePinAttempts(request, env, ctx, uid);
  if (!shared) return tooManyAttempts();

  if (await verifySavedPin(env, pin, saved)) {
    const response = await forwardLogin(request, env, ctx, tracker, uid, saved.version);
    if (response.ok) await db.batch(shared);
    return response;
  }
  const temporary = await keyedPin(env, 'temporary', pin);
  if (!invite?.pin_key || invite.expires_at <= now ||
      !crypto.subtle.timingSafeEqual(temporary, unhex(invite.pin_key))) return invalidLogin();

  const ticket = hex(crypto.getRandomValues(new Uint8Array(32)));
  const allowed = await db.prepare(`UPDATE local_member_invites SET claim_hash=?,claim_expires_at=?
    WHERE uid=? AND version=? AND pin_key IS NOT NULL AND used_at IS NULL AND expires_at>?`)
    .bind(await hashToken(ticket), Math.min(invite.expires_at, now + 10 * 60000), uid, invite.version, Date.now()).run();
  if (!allowed.meta.changes) return invalidLogin();
  await db.batch(shared);
  await clearAttempts(db, uid);
  return json({ ok: true, setupRequired: true, username: uid, ticket });
}

const commonPins = new Set(['012345','123456','234567','345678','456789','987654','876543','765432','654321','543210','121212','112233','123123','654654','696969']);
const weakPin = (pin, uid) => commonPins.has(pin) || /^(\d)\1{5}$/.test(pin) || uid.includes(pin);

async function manageOwnerPin(request, env, ctx, tracker) {
  const authRequest = new Request(new URL('/api/auth/me', request.url), { headers: request.headers });
  const auth = await tracker.fetch(authRequest, env, ctx);
  if (!auth.ok) return auth;
  const { user } = await auth.json();
  if (!user?.isAdmin) return fail('Administrator access is required.', 403);

  const db = env.DB;
  const owner = await db.prepare(`
    SELECT p.uid, c.password_hash, c.password_salt, pin.digest
    FROM players p JOIN admin_credentials c ON c.uid=p.uid
    LEFT JOIN owner_pin_credentials pin ON pin.uid=p.uid
    WHERE p.public_id=? AND p.is_admin=1 AND p.login_enabled=1
  `).bind(user.publicId).first();
  if (!owner) return fail('Owner sign-in is unavailable.', 403);
  if (request.method === 'GET') return json({ uid: owner.uid, configured: Boolean(owner.digest) });
  if (request.method !== 'POST' || !sameOrigin(request)) return fail('Request is not allowed.', 403);
  if (owner.digest) return fail('The owner PIN is already set.', 409);

  const fields = await readFields(request);
  const pin = clean(fields?.pin);
  if (!validPin(pin) || pin !== clean(fields?.confirmation)) return fail('Enter the same six-digit PIN in both fields.', 400);
  if (weakPin(pin, owner.uid)) return fail('Choose a less predictable PIN. Avoid repeated digits, common sequences, and digits from your username.', 400);
  const password = typeof fields?.password === 'string' ? fields.password : '';
  if (!password || password.length > 128) return fail('Enter your current administrator password.', 400);
  const scope = `owner-enroll:${owner.uid}`;
  if (!await reserveAttempt(db, scope, Date.now(), 5)) return tooManyAttempts();
  if (!await verifyPassword(password, owner, env)) return fail('Incorrect administrator password.', 403);

  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const digest = hex(await pinDigest(env, pin, salt));
  const saved = await db.prepare(`
    INSERT INTO owner_pin_credentials(uid,salt,digest)
    SELECT uid,?,? FROM players WHERE uid=? AND is_admin=1 AND login_enabled=1
    ON CONFLICT(uid) DO NOTHING
  `).bind(salt, digest, owner.uid).run();
  if (!saved.meta.changes) return fail('The owner sign-in changed. Reload the page.', 409);
  await db.prepare('DELETE FROM local_member_pin_attempts WHERE scope=?').bind(scope).run();
  return json({ ok: true });
}

async function setPin(request, env, ctx, tracker) {
  if (!sameOrigin(request)) return invalidSetup();
  const body = await readFields(request);
  const uid = clean(body?.uid);
  const ticket = clean(body?.ticket);
  const pin = clean(body?.pin);
  if (!validUid(uid) || !/^[0-9a-f]{64}$/.test(ticket)) return invalidSetup();
  if (!validPin(pin) || pin !== clean(body?.confirmation)) return fail('Enter the same six-digit PIN in both fields.', 400);
  if (weakPin(pin, uid)) {
    return fail('Choose a less predictable PIN. Avoid repeated digits, common sequences, and digits from your username.', 400);
  }

  const db = env.DB;
  const claimHash = await hashToken(ticket);
  const claimWhere = 'uid=? AND claim_hash=? AND claim_expires_at>? AND expires_at>? AND used_at IS NULL AND pin_key IS NOT NULL';
  const now = Date.now();
  const invite = await db.prepare(`SELECT pin_key,version FROM local_member_invites WHERE ${claimWhere}`)
    .bind(uid, claimHash, now, now).first();
  if (!invite) return invalidSetup();
  if (crypto.subtle.timingSafeEqual(await keyedPin(env, 'temporary', pin), unhex(invite.pin_key))) {
    return fail('Choose a new PIN that differs from your temporary PIN.', 400);
  }
  const member = await memberFor(env, uid);
  if (!member) return invalidSetup();

  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const digest = hex(await pinDigest(env, pin, salt));
  const version = crypto.randomUUID();
  const finish = Date.now();
  const claim = [uid, claimHash, finish, finish, invite.version];
  const activeClaim = `${claimWhere} AND version=?`;
  // The shared claim check makes credential creation and invite consumption atomic.
  const [, , , consumed] = await db.batch([
    db.prepare(`INSERT INTO players(uid,public_id,current_name,alliance_id,alliance_abbr,alliance_name,server_id,country,first_seen_at,last_seen_at,login_enabled,is_admin)
      SELECT ?,?,?,?,?,?,?,?,?,?,1,0 FROM local_member_invites WHERE ${activeClaim}
      ON CONFLICT(uid) DO UPDATE SET public_id=excluded.public_id,current_name=excluded.current_name,
        alliance_id=excluded.alliance_id,alliance_abbr=excluded.alliance_abbr,alliance_name=excluded.alliance_name,
        server_id=excluded.server_id,country=excluded.country,login_enabled=1 WHERE players.is_admin=0`)
      .bind(uid, member.public_id, member.name, member.alliance_id, member.alliance_abbr,
        member.alliance_name, member.server_id, member.country, member.first_seen_at, member.last_seen_at, ...claim),
    db.prepare(`INSERT INTO local_member_pins(uid,pin_key,salt,digest,version)
      SELECT uid,NULL,?,?,? FROM local_member_invites WHERE ${activeClaim}
      AND EXISTS(SELECT 1 FROM players WHERE players.uid=local_member_invites.uid AND players.is_admin=0)
      ON CONFLICT(uid) DO UPDATE SET pin_key=NULL,salt=excluded.salt,digest=excluded.digest,version=excluded.version`)
      .bind(salt, digest, version, ...claim),
    db.prepare(`DELETE FROM auth_sessions WHERE uid=? AND EXISTS(
      SELECT 1 FROM local_member_invites WHERE ${activeClaim})
      AND EXISTS(SELECT 1 FROM local_member_pins WHERE uid=? AND version=?)`).bind(uid, ...claim, uid, version),
    db.prepare(`UPDATE local_member_invites SET pin_key=NULL,used_at=?,sent_at=COALESCE(sent_at,?),claim_hash=NULL,claim_expires_at=NULL
      WHERE ${activeClaim} AND EXISTS(SELECT 1 FROM local_member_pins WHERE uid=? AND version=?)`)
      .bind(finish, finish, ...claim, uid, version)
  ]);
  if (!consumed.meta.changes) return invalidSetup();
  return forwardLogin(request, env, ctx, tracker, uid, version);
}

async function listMembers(env) {
  const rosterDb = await rosterDatabase(env);
  const [roster, members, invites, pauses, enabled] = await Promise.all([
    rosterDb.prepare(`${rosterSql} AND p.uid<>? ORDER BY name COLLATE NOCASE,p.uid`).bind(demoUid).all(),
    env.DB.prepare('SELECT uid FROM local_member_pins WHERE digest IS NOT NULL').all(),
    env.DB.prepare('SELECT uid,version,purpose,expires_at,sent_at,used_at FROM local_member_invites').all(),
    env.DB.prepare('SELECT uid FROM member_access_pauses').all(),
    env.DB.prepare('SELECT p.uid FROM players p JOIN local_member_pins pin ON pin.uid=p.uid AND pin.digest IS NOT NULL WHERE p.login_enabled=1 AND p.is_admin=0').all()
  ]);
  const activated = new Set(members.results.map(row => row.uid));
  const byUid = new Map(invites.results.map(row => [row.uid, row]));
  const paused = new Set(pauses.results.map(row => row.uid));
  const login = new Set(enabled.results.map(row => row.uid));
  return roster.results.filter(row => validUid(row.uid)).map(({ uid, name, current, roster_status: status }) => ({
    uid,name,current:Boolean(current),paused:paused.has(uid),farm:status==='farm',
    enabled:login.has(uid),activated:activated.has(uid),invite:byUid.get(uid) ?? null
  }));
}

const retrievableVersion = version => typeof version === 'string' && version.startsWith('v2:');

async function temporaryPinFor(env, uid, version) {
  const digest = await keyedPin(env, 'issued-pin-v2', uid + ':' + version);
  return String(new DataView(digest).getUint32(0) % 1000000).padStart(6, '0');
}

async function issueInvites(env, targets, purpose, previousVersion = null) {
  const db = env.DB;
  const rosterIsLocal = await rosterDatabase(env) === db;
  const currentMemberGuard = rosterIsLocal
    ? "AND EXISTS(SELECT 1 FROM current_alliance_members WHERE uid=?) AND NOT EXISTS(SELECT 1 FROM power_roster WHERE uid=? AND status='farm')"
    : '';
  const blocked = new Set((await db.prepare('SELECT pin_key FROM local_member_invites WHERE pin_key IS NOT NULL').all()).results.map(row => row.pin_key));
  const now = Date.now();
  const isRecovery = purpose === 'recovery';
  const expiresAt = now + (isRecovery ? day : 5 * day);
  const issued = [];
  const statements = [];
  for (const { uid, expectedVersion = previousVersion, expiredOnly = false } of targets) {
    let pin, fingerprint, version;
    const saved = isRecovery ? await db.prepare('SELECT salt,digest FROM local_member_pins WHERE uid=?').bind(uid).first() : null;
    do {
      version = 'v2:' + crypto.randomUUID();
      pin = await temporaryPinFor(env, uid, version);
      fingerprint = hex(await keyedPin(env, 'temporary', pin));
    } while (blocked.has(fingerprint) || (saved?.digest && await verifySavedPin(env, pin, saved)));
    blocked.add(fingerprint);
    statements.push(db.prepare(`INSERT INTO local_member_invites(uid,version,purpose,pin_key,expires_at)
        SELECT ?,?,?,?,? WHERE (SELECT EXISTS(SELECT 1 FROM local_member_pins WHERE uid=? AND digest IS NOT NULL))=?
        AND NOT EXISTS(SELECT 1 FROM players WHERE uid=? AND is_admin=1)
        AND NOT EXISTS(SELECT 1 FROM member_access_pauses WHERE uid=?)
        ${currentMemberGuard}
        AND (? IS NULL OR EXISTS(SELECT 1 FROM local_member_invites WHERE uid=? AND version=? AND purpose='invite'
          AND (?=0 OR (used_at IS NULL AND expires_at<=?))))
        ON CONFLICT(uid) DO UPDATE SET version=excluded.version,purpose=excluded.purpose,
        pin_key=excluded.pin_key,expires_at=excluded.expires_at,sent_at=NULL,used_at=NULL,claim_hash=NULL,claim_expires_at=NULL
        WHERE ?=1 OR local_member_invites.version=?`)
      .bind(uid, version, purpose, fingerprint, expiresAt, uid, Number(isRecovery), uid, uid,
        ...(rosterIsLocal ? [uid, uid] : []), expectedVersion, uid, expectedVersion,
        Number(expiredOnly), now, Number(isRecovery), expectedVersion));
    issued.push({ uid, version, pin, expiresAt, purpose });
  }
  if (!statements.length) return json({ ok: true, issued: [] });
  try {
    const result = await db.batch(statements);
    const saved = issued.filter((_, index) => result[index].meta.changes);
    if (!saved.length && previousVersion) return fail('The invitation changed. Refresh the queue before reissuing.', 409);
    return json({ ok: true, issued: saved });
  } catch (error) {
    if (!String(error.message).includes('UNIQUE constraint failed: local_member_invites.pin_key')) throw error;
    return fail('A PIN was issued in another request at the same time. Please try again.', 409);
  }
}

async function manage(request, env, ctx, tracker) {
  if (env.LOCAL_36C_DEV === '1' && !env.SNAPSHOT_DB) return fail('Open snapshot mode to manage member access.', 404);
  const auth = await tracker.fetch(new Request(new URL('/api/auth/me', request.url), { headers: request.headers }), env, ctx);
  if (!auth.ok) return auth;
  if (!(await auth.json()).user?.isAdmin) return fail('Administrator access is required.', 403);
  const roster = await rosterDatabase(env);
  const scan = await roster.prepare('SELECT captured_at FROM alliance_roster_scan WHERE id=1').first();
  if (request.method === 'GET') return json({ members: await listMembers(env), rosterCapturedAt: scan?.captured_at ?? null });
  if (request.method !== 'POST' || !sameOrigin(request)) return fail('Request is not allowed.', 403);

  const body = await readFields(request, 16384);
  if (body?.action === 'mark-group-sent') {
    const { invitations } = body;
    if (!Array.isArray(invitations) || invitations.length < 1 || invitations.length > 100 ||
        invitations.some(row => !validUid(clean(row?.uid)) || !clean(row?.version) || row.version.length > 64) ||
        new Set(invitations.map(row => clean(row.uid))).size !== invitations.length) {
      return fail('Select up to 100 invitations to mark as sent.', 400);
    }
    const update = env.DB.prepare(`UPDATE local_member_invites SET sent_at=COALESCE(used_at,?)
      WHERE uid=? AND version=? AND purpose='invite' AND sent_at IS NULL`);
    const now = Date.now();
    const result = await env.DB.batch(invitations.map(row => update.bind(now, clean(row.uid), clean(row.version))));
    return json({ ok: true, updated: result.reduce((count, row) => count + row.meta.changes, 0) });
  }
  const issuanceActions = ['issue-all', 'issue-group', 'reissue-group', 'issue', 'reissue', 'recover', 'load-pins'];
  if (issuanceActions.includes(body?.action) && !scan) {
    return fail('Run Pull + Sync Duel / 36C Growth and wait for the roster upload before managing PINs.', 409);
  }
  if (body?.action === 'load-pins') {
    const uid = clean(body.uid);
    if (body.uid != null && !validUid(uid)) return fail('Choose a valid member.', 400);
    const now = Date.now();
    const members = await listMembers(env);
    const available = members.filter(member => member.current && !member.paused && !member.farm &&
      (!uid || member.uid === uid) && !member.invite?.sent_at && !member.invite?.used_at &&
      member.invite?.expires_at > now && retrievableVersion(member.invite.version));
    const issued = await Promise.all(available.map(async ({ uid, invite }) => ({
      uid, version: invite.version, purpose: invite.purpose, expiresAt: invite.expires_at,
      pin: await temporaryPinFor(env, uid, invite.version)
    })));
    return json({ ok: true, issued });
  }
  if (body?.action === 'reissue-group') {
    // A null version is a first invitation. Never turn a stale selection
    // into permission to replace a newer PIN or to start account recovery.
    const { invitations } = body;
    if (!Array.isArray(invitations) || !invitations.length || invitations.length>100 ||
        invitations.some(row => typeof row?.uid!=='string' || !validUid(row.uid) ||
          (row.version!==null && (!clean(row.version) || row.version.length>64))) ||
        new Set(invitations.map(row=>row.uid)).size!==invitations.length) {
      return fail('Select up to 100 distinct members for invitations.', 400);
    }
    const roster = new Map((await listMembers(env)).map(member => [member.uid,member]));
    const now = Date.now();
    const targets = [];
    for (const {uid,version} of invitations) {
      const member = roster.get(uid);
      if (!member?.current || member.activated || member.paused || member.farm) continue;
      const invite = member.invite;
      if ((invite?.version ?? null) !== version) continue;
      if (invite && (invite.purpose!=='invite' || invite.used_at || !(invite.expires_at<=now))) continue;
      targets.push({ uid, expectedVersion:version, expiredOnly:true });
    }
    return issueInvites(env, targets, 'invite');
  }
  if (body?.action === 'issue-all' || body?.action === 'issue-group') {
    const roster = await listMembers(env);
    let group;
    if (body.action === 'issue-group') {
      if (!Array.isArray(body.uids) || body.uids.length < 1 || body.uids.length > 100 ||
          !body.uids.every(uid => typeof uid === 'string' && validUid(uid))) {
        return fail('Select up to 100 approved 36C roster members.', 400);
      }
      group = new Set(body.uids);
      const eligible = new Set(roster.map(member => member.uid));
      if ([...group].some(uid => !eligible.has(uid))) return fail('Refresh the group. It includes a player outside the approved roster.', 409);
    }
    const targets = roster.filter(member => (!group || group.has(member.uid)) &&
      member.current && !member.paused && !member.farm && !member.activated && !member.invite);
    return issueInvites(env, targets, 'invite');
  }
  const uid = clean(body?.uid);
  if (!validUid(uid) || uid === demoUid) return fail('Choose a 36C roster member.', 404);
  if (body.action === 'pause' || body.action === 'restore') {
    const roster = await rosterDatabase(env);
    if (!await roster.prepare(`${rosterSql} AND p.uid=?`).bind(uid).first()) return fail('Choose a 36C roster member.', 404);
    if (body.action === 'pause') {
      await env.DB.batch([
        env.DB.prepare('INSERT INTO member_access_pauses(uid,paused_at) VALUES(?,?) ON CONFLICT(uid) DO NOTHING').bind(uid,new Date().toISOString()),
        env.DB.prepare('DELETE FROM auth_sessions WHERE uid=?').bind(uid)
      ]);
    } else {
      await env.DB.prepare('DELETE FROM member_access_pauses WHERE uid=?').bind(uid).run();
    }
    return json({ok:true});
  }
  if (body.action === 'mark-sent') {
    const result = await env.DB.prepare(`UPDATE local_member_invites SET sent_at=COALESCE(sent_at,used_at,?)
      WHERE uid=? AND version=?`)
      .bind(Date.now(), uid, clean(body.version)).run();
    return result.meta.changes ? json({ ok: true }) : fail('This invitation was replaced. Refresh the queue.', 409);
  }
  if (!await memberFor(env, uid)) return fail('Choose a current member whose access is available.', 404);
  const activated = await env.DB.prepare('SELECT 1 FROM local_member_pins WHERE uid=? AND digest IS NOT NULL').bind(uid).first();
  if (body.action === 'issue' && !activated) {
    const existing = await env.DB.prepare('SELECT 1 FROM local_member_invites WHERE uid=?').bind(uid).first();
    if (existing) return fail('This member already has an invitation. Use Reissue PIN to replace it.', 409);
    return issueInvites(env, [{ uid }], 'invite');
  }
  if (body.action === 'reissue' && !activated && clean(body.version)) {
    return issueInvites(env, [{ uid }], 'invite', clean(body.version));
  }
  if (body.action === 'recover' && activated) return issueInvites(env, [{ uid }], 'recovery');
  return fail('Refresh the queue and choose the action that matches the player’s account status.', 409);
}

export function handleMemberPins(request, env, ctx, tracker, pathname) {
  if (![loginPath, setupPath, adminPath, ownerPinPath].includes(pathname)) return null;
  if (!env.ADMIN_PASSWORD_PEPPER) return fail('Member access is temporarily unavailable.', 503);
  if (pathname === loginPath && request.method === 'POST') return login(request, env, ctx, tracker);
  if (pathname === setupPath && request.method === 'POST') return setPin(request, env, ctx, tracker);
  if (pathname === adminPath) return manage(request, env, ctx, tracker);
  if (pathname === ownerPinPath) return manageOwnerPin(request, env, ctx, tracker);
  return null;
}
