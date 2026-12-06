export const allianceId = '0beb659cf5274a96952d91401ae41698';
const uidPattern = /^\d{6,24}$/;
const measures = ['power','playerMaxPower','buildingPower','sciencePower','armyPower','heroPower','tankPower','migratePower','armyKill'];
const validMeasure = value => Number.isSafeInteger(value) && value >= 0;

export function gameSunday(at) {
  // Saturday 19:00 Vancouver is Sunday 02:00 UTC, the start of game Sunday.
  const gameDay = new Date(Date.parse(at) - 2 * 3_600_000);
  return gameDay.getUTCDay() === 0 ? gameDay.toISOString().slice(0, 10) : null;
}

export async function rosterDatabase(env) {
  if (!env.SNAPSHOT_DB) return env.DB;
  const readScan = db => db.prepare('SELECT captured_at FROM alliance_roster_scan WHERE id=1').first();
  const [local, snapshot] = await Promise.all([readScan(env.DB), readScan(env.SNAPSHOT_DB)]);
  return local && (!snapshot || local.captured_at >= snapshot.captured_at) ? env.DB : env.SNAPSHOT_DB;
}

export async function membership(env) {
  const db = await rosterDatabase(env);
  const { results } = await db.prepare('SELECT DISTINCT uid FROM current_alliance_members').all();
  return new Set(results.map(row => row.uid).filter(uid => uidPattern.test(uid)));
}

export async function memberCanAccess(env, uid) {
  const roster = await rosterDatabase(env);
  const [member, pause] = await Promise.all([
    roster.prepare('SELECT 1 FROM current_alliance_members WHERE uid=?').bind(uid).first(),
    env.DB.prepare('SELECT 1 FROM member_access_pauses WHERE uid=?').bind(uid).first()
  ]);
  return Boolean(member && !pause);
}

export async function deniedSession(request, env) {
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)at_session=([\w-]+)/)?.[1];
  if (!token) return false;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  const user = await env.DB.prepare(`
    SELECT p.uid,p.is_admin,p.login_enabled,pin.digest IS NOT NULL AS has_pin
    FROM auth_sessions s JOIN players p ON p.uid=s.uid
    LEFT JOIN local_member_pins pin ON pin.uid=p.uid WHERE s.token_hash=?
  `).bind(hash).first();
  return Boolean(user && !user.is_admin &&
    (!user.login_enabled || !user.has_pin || !await memberCanAccess(env, user.uid)));
}

export async function rosterSummary(env) {
  const roster = await rosterDatabase(env);
  const [current, scan, accounts] = await Promise.all([
    membership(env),
    roster.prepare('SELECT captured_at FROM alliance_roster_scan WHERE id=1').first(),
    env.DB.prepare(`SELECT DISTINCT p.uid FROM players p JOIN local_member_pins pin ON pin.uid=p.uid AND pin.digest IS NOT NULL
      WHERE p.is_admin=0 AND p.login_enabled=1
      AND NOT EXISTS (SELECT 1 FROM member_access_pauses a WHERE a.uid=p.uid)`).all()
  ]);
  return { currentMembers: current.size, rosterCapturedAt: scan?.captured_at ?? null,
    activeMemberAccounts: accounts.results.filter(row => current.has(row.uid)).length };
}

export function rosterResponse(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
}

export async function syncRoster(env, scan) {
  const observed = Date.parse(scan?.rosterObservedAt);
  const measured = Date.parse(scan?.capturedAt);
  const members = scan?.members;
  const now = Date.now();
  if (scan?.schemaVersion !== 1 || scan.allianceId !== allianceId || scan.source !== 'al.rank' ||
      !Number.isFinite(observed) || !Number.isFinite(measured) || observed > measured || measured-observed > 20*60_000 ||
      measured > now+5*60_000 || !Array.isArray(members) || !members.length || members.length > 150 ||
      members.some(row => typeof row?.uid !== 'string' || !uidPattern.test(row.uid) || typeof row.name !== 'string' ||
        !row.name.trim() || row.name.length > 150) || new Set(members.map(row => row.uid)).size !== members.length) {
    return rosterResponse({ ok:false,error:'Upload a complete, live 36C alliance roster capture.' },422);
  }
  const db = env.DB;
  const prev = await db.prepare('SELECT captured_at,json_array_length(uids_json) AS size FROM alliance_roster_scan WHERE id=1').first();
  const at = new Date(observed).toISOString();
  const captured = new Date(measured).toISOString();
  if (prev?.captured_at > at) return rosterResponse({ ok:true,rosterUpdated:false,growthUpdated:false,reason:'A newer roster is already stored.' });
  const baseline = prev?.size ?? (await membership(env)).size;
  if (members.length < Math.ceil(baseline * .8)) {
    return rosterResponse({ ok:false,error:'The roster has over 20% fewer players than the previous roster. Capture it again before changing access.' },422);
  }
  const uids = JSON.stringify(members.map(row => row.uid).sort());
  const identities = JSON.stringify(members.map(({uid,name}) => ({uid,name:name.trim(),id:crypto.randomUUID()})));
  const current = 'EXISTS(SELECT 1 FROM alliance_roster_scan WHERE id=1 AND captured_at=? AND uids_json=?)';
  const jobs = [
    db.prepare(`INSERT INTO alliance_roster_scan(id,captured_at,uids_json) VALUES(1,?,?)
      ON CONFLICT(id) DO UPDATE SET captured_at=excluded.captured_at,uids_json=excluded.uids_json
      WHERE excluded.captured_at>alliance_roster_scan.captured_at
        AND json_array_length(excluded.uids_json)*5>=json_array_length(alliance_roster_scan.uids_json)*4`).bind(at,uids),
    db.prepare(`INSERT INTO players(uid,public_id,current_name,alliance_id,alliance_abbr,alliance_name,server_id,first_seen_at,last_seen_at,login_enabled,is_admin)
      SELECT json_extract(value,'$.uid'),json_extract(value,'$.id'),json_extract(value,'$.name'),?,'36C','36C',261,?,?,0,0
      FROM json_each(?) WHERE ${current}
      ON CONFLICT(uid) DO UPDATE SET current_name=excluded.current_name
      WHERE players.last_seen_at<=excluded.last_seen_at`).bind(allianceId,at,at,identities,at,uids),
    db.prepare(`INSERT INTO power_roster(uid,name,status)
      SELECT json_extract(value,'$.uid'),json_extract(value,'$.name'),'member' FROM json_each(?) WHERE ${current}
      ON CONFLICT(uid) DO UPDATE SET name=excluded.name`).bind(identities,at,uids),
    db.prepare(`DELETE FROM auth_sessions WHERE ${current} AND uid IN (
      SELECT p.uid FROM players p WHERE p.is_admin=0 AND p.uid NOT LIKE 'guest:%'
      AND NOT EXISTS(SELECT 1 FROM current_alliance_members m WHERE m.uid=p.uid))`).bind(at,uids)
  ];
  const sunday = gameSunday(at);
  const growth = sunday ? members.filter(row => validMeasure(row.metrics?.migratePower)).map(row => ({
    uid:row.uid,name:row.name,power:row.metrics.migratePower,
    metrics:Object.fromEntries(measures.filter(key => validMeasure(row.metrics[key])).map(key => [key,row.metrics[key]]))
  })) : [];
  if (growth.length) {
    jobs.push(db.prepare(`INSERT INTO power_scans(captured_at,rows_json,game_sunday)
      SELECT ?,?,? WHERE ${current}
      ON CONFLICT(game_sunday) DO UPDATE SET captured_at=excluded.captured_at,rows_json=excluded.rows_json
      WHERE excluded.captured_at>power_scans.captured_at`).bind(captured,JSON.stringify(growth),sunday,at,uids));
  }
  const result = await db.batch(jobs);
  return rosterResponse({ok:true, rosterUpdated:Boolean(result[0].meta.changes), rosterCount:members.length,
    rosterObservedAt:at, growthUpdated:growth.length>0&&Boolean(result.at(-1).meta.changes),
    growthRows:growth.length, gameSunday:sunday});
}
