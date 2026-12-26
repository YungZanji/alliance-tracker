import {rosterDatabase} from './roster-access.mjs';
import {packPhotos,readPhoto,cleanupPhotos} from './warehouse-photos.mjs';
import {hasPage} from './duel-rules.mjs';
import { warehouseLimit, warehouseItems } from './public/warehouse-catalog.mjs';
import { duelDays } from './public/duel-calculator-rules.mjs';

const ownPath = '/api/warehouse';
const leaderPath = '/api/admin/warehouse';
const bonusesPath = '/api/duel-calculator/bonuses';
const defaultBonuses = '(SELECT bonuses_json FROM duel_calculator_bonus_defaults WHERE id=1)';
const response = (body, status = 200) => Response.json(body, {
  status, headers: { 'cache-control': 'private, no-store' }
});
const fail = (error, status) => response({ error }, status);
const serialize = row => row && {
  revision: row.revision, updatedAt: row.updated_at, items: JSON.parse(row.items_json),
  bonuses: row.bonuses_json == null ? null : JSON.parse(row.bonuses_json)
};

export async function handleWarehouse(request, env, ctx, tracker) {
  const url = new URL(request.url);
  const leader = url.pathname === leaderPath;
  if (!leader && url.pathname !== ownPath && url.pathname !== bonusesPath) return null;
  const auth = await tracker.fetch(new Request(new URL('/api/auth/me', url), { headers: request.headers }), env, ctx);
  if (!auth.ok) return auth;
  const { user } = await auth.json();
  if (leader) {
    if (!hasPage(user,'warehouses')) return fail('Warehouse access is required.', 403);
    if (request.method !== 'GET') return fail('Method not allowed.', 405);
    if(url.searchParams.has('photo')){
      if(!url.searchParams.get('member') || !/^\d+$/.test(url.searchParams.get('revision')) || !/^[0-9]$/.test(url.searchParams.get('photo'))) return fail('Invalid screenshot.',400);
      return readPhoto(env,url.searchParams);
    }
    const member=url.searchParams.get('member');
    if (member !== null) {
      const before=Number(url.searchParams.get('before') ?? Number.MAX_SAFE_INTEGER);
      if (!member || member.length>100 || !Number.isSafeInteger(before) || before<1) {
        return fail('Invalid history cursor.',400);
      }
      const { results }=await env.DB.prepare(`
        SELECT h.revision,h.updated_at,h.items_json,h.bonuses_json FROM warehouse_submission_history h
        JOIN players p ON p.uid=h.uid WHERE p.public_id=? AND h.revision<?
        ORDER BY h.revision DESC LIMIT 21
      `).bind(member,before).all();
      return response({ history:results.slice(0,20).map(serialize),next:results.length>20 ? results[19].revision : null });
    }
    const { results } = await env.DB.prepare(`
      SELECT p.public_id,p.current_name,w.revision,w.updated_at,w.items_json,json_array_length(w.photo_index) AS photos,
        json_patch(${defaultBonuses},COALESCE(b.bonuses_json,'{}')) AS bonuses_json
      FROM warehouse_submissions w JOIN players p ON p.uid=w.uid
      LEFT JOIN duel_calculator_bonuses b ON b.uid=w.uid
      ORDER BY w.updated_at DESC,p.current_name
    `).all();
    const roster=await rosterDatabase(env);
    const {results:members}=await roster.prepare(`SELECT DISTINCT p.public_id AS memberId,p.current_name AS name
      FROM current_alliance_members m JOIN players p ON p.uid=m.uid WHERE p.public_id IS NOT NULL`).all();
    return response({ members, submissions:results.map(row=>({ photos:row.photos,memberId:row.public_id,name:row.current_name,...serialize(row),bonuses:JSON.parse(row.bonuses_json ?? '{}') })) });
  }
  const player = user?.publicId && await env.DB.prepare('SELECT uid FROM players WHERE public_id=?').bind(user.publicId).first();
  if (!player) return fail('A member account is required.', 403);
  if (url.pathname === bonusesPath) return memberBonuses(request,env.DB,player.uid,url.origin);
  if (request.method === 'GET') {
    const saved = await env.DB.prepare('SELECT * FROM warehouse_submissions WHERE uid=?').bind(player.uid).first();
    return response({ submission: serialize(saved), canViewTeam: user.isAdmin, memberId: user.publicId });
  }
  if (request.method !== 'PUT') return fail('Method not allowed.', 405);
  if (request.headers.get('origin') !== url.origin) return fail('Request is not allowed.', 403);
  let raw,pack;
  const type=request.headers.get('content-type')||'';
  if(type.startsWith('multipart/form-data')){
    if(Number(request.headers.get('content-length'))>6100000) return fail('Screenshots too large.',413);
    try {
      const form=await request.formData();
      if(form.get('member')!==user.publicId) return fail('Account changed. Reload first.',403);
      raw=form.get('submission');
      pack=await packPhotos(form.getAll('photo'));
      if(typeof raw!=='string') throw Error();
    } catch { return fail('Use up to ten compressed warehouse screenshots.',400); }
  } else if(type.startsWith('application/json')) raw=await request.text();
  else return fail('Invalid submission format.',415);
  if (raw.length > 4096) return fail('Submission is too large.', 413);
  let body;
  try { body = JSON.parse(raw); }
  catch { return fail('Invalid JSON.',400); }
  if (!body || Object.keys(body).some(key=>key!=='revision' && key!=='items') || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
      !body.items || Object.getPrototypeOf(body.items) !== Object.prototype ||
      Object.entries(body.items).some(([key,count]) => !Object.hasOwn(warehouseItems,key) ||
        !Number.isSafeInteger(count) || count < 0 || count > warehouseLimit(key))) {
    return fail('Enter whole quantities within the item limit.', 400);
  }
  if(pack){
    if(!Object.keys(body.items).length) return fail('Screenshots require warehouse counts.',400);
    // Reserve cleanup before upload. The successful revision atomically cancels it.
    await env.DB.prepare('INSERT INTO warehouse_photo_cleanup VALUES(?,unixepoch()+3600)').bind(pack.key).run();
    try { await env.PHOTOS.put(pack.key,pack.blob); }
    catch { return fail('Screenshot upload failed. Your previous submission is unchanged. Retry.',503); }
  }
  const saved = await env.DB.prepare(`
    INSERT INTO warehouse_submissions(uid,revision,updated_at,items_json,photo_key,photo_index)
    SELECT ?,1,?,?,?,? WHERE ?=0 OR EXISTS (SELECT 1 FROM warehouse_submissions WHERE uid=?)
    ON CONFLICT(uid) DO UPDATE SET revision=revision+1,updated_at=excluded.updated_at,items_json=excluded.items_json,photo_key=excluded.photo_key,photo_index=excluded.photo_index
    WHERE warehouse_submissions.revision=?
    RETURNING revision,updated_at,items_json
  `).bind(player.uid,new Date().toISOString(),JSON.stringify(body.items),pack?.key??null,JSON.stringify(pack?.index??[]),body.revision,player.uid,body.revision).first();
  if (!saved && pack) await env.DB.prepare('UPDATE warehouse_photo_cleanup SET due=0 WHERE object_key=?').bind(pack.key).run();
  ctx.waitUntil(cleanupPhotos(env).catch(()=>console.warn('Warehouse cleanup deferred')));
  if (!saved) return fail('Your warehouse changed in another tab. Reload the saved version before updating.', 409);
  return response({ submission: serialize(saved) });
}

async function memberBonuses(request,db,uid,origin) {
  if (request.method === 'GET') {
    const row = await db.prepare(`
      SELECT json_patch(${defaultBonuses},COALESCE(
        (SELECT bonuses_json FROM duel_calculator_bonuses WHERE uid=?),'{}')) AS bonuses_json
    `).bind(uid).first();
    return response({ bonuses:JSON.parse(row.bonuses_json) });
  }
  if (request.method !== 'PUT') return fail('Method not allowed.',405);
  if (request.headers.get('origin') !== origin) return fail('Request is not allowed.',403);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail('Use JSON.',415);
  const raw = await request.text();
  if (raw.length > 4096) return fail('Submission is too large.',413);
  let body;
  try { body = JSON.parse(raw); }
  catch { return fail('Invalid JSON.',400); }
  const { day, bonuses } = body ?? {};
  if (!Number.isInteger(day) || !duelDays[day] || !bonuses || Object.getPrototypeOf(bonuses) !== Object.prototype ||
      Object.entries(bonuses).some(([key,value]) => !duelDays[day].bonuses.includes(key) ||
        !Number.isFinite(value) || value < 0 || value > 100_000)) {
    return fail('Enter valid bonuses for this day from 0 to 100,000%.',400);
  }
  const saved = await db.prepare(`
    INSERT INTO duel_calculator_bonuses(uid,bonuses_json) VALUES (?,?)
    ON CONFLICT(uid) DO UPDATE SET bonuses_json=json_patch(duel_calculator_bonuses.bonuses_json,excluded.bonuses_json)
    RETURNING json_patch(${defaultBonuses},bonuses_json) AS bonuses_json
  `).bind(uid,JSON.stringify(bonuses)).first();
  return response({ bonuses:JSON.parse(saved.bonuses_json) });
}
