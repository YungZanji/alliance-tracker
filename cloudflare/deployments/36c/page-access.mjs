import {isOwner, pageLabels, hasPage} from './duel-rules.mjs';
import {rosterResponse as reply} from './roster-access.mjs';

const eligible = `FROM players p JOIN current_alliance_members m ON m.uid=p.uid
  WHERE p.is_admin=0 AND p.login_enabled=1 AND p.uid NOT LIKE 'guest:%'
  AND NOT EXISTS (SELECT 1 FROM member_access_pauses WHERE uid=p.uid)`;

// Resolve each read against the active member session. Never change isAdmin.
export async function withPages(response,env) {
  if (!response.ok) return response;
  const data=await response.json();
  const user=data.user;
  if (user) {
    user.pages=[];
    if (user.publicId && !user.isAdmin && !user.isGuest) {
      const {results}=await env.DB.prepare(`SELECT page FROM member_page_access
        WHERE uid IN (SELECT p.uid ${eligible} AND p.public_id=?)`).bind(user.publicId).all();
      user.pages=results.map(r=>r.page).filter(key=>Object.hasOwn(pageLabels,key));
    }
  }
  const headers=new Headers(response.headers);
  headers.delete('content-length');
  headers.set('cache-control','private, no-store');
  return Response.json(data,{headers});
}

export async function manageAccess(request,env,user) {
  if (!isOwner(user)) return reply({error:'Owner access required.'},403);
  if (request.method==='GET') {
    const {results}=await env.DB.prepare(`SELECT p.public_id AS publicId,p.current_name AS name,
      (SELECT group_concat(page) FROM member_page_access WHERE uid=p.uid) AS grants
      ${eligible} ORDER BY name COLLATE NOCASE`).all();
    return reply({players:results.map(({publicId,name,grants})=>({publicId,name,pages:grants?grants.split(','):[]}))});
  }
  if (request.method!=='PUT') return reply({error:'Method not allowed.'},405);
  if (request.headers.get('origin')!==new URL(request.url).origin) return reply({error:'Invalid origin.'},403);
  const {publicId,page,enabled}=await request.json().catch(()=>null) || {};
  if (typeof publicId!=='string'||typeof page!=='string'||!Object.hasOwn(pageLabels,page)||typeof enabled!=='boolean')
    return reply({error:'Invalid player or page.'},400);
  const player=await env.DB.prepare('SELECT p.uid '+eligible+' AND p.public_id=?').bind(publicId).first();
  if (!player) return reply({error:'This member is unavailable. Refresh the roster.'},404);
  const sql=enabled?'INSERT OR IGNORE INTO member_page_access(uid,page) VALUES(?,?)':
    'DELETE FROM member_page_access WHERE uid=? AND page=?';
  await env.DB.prepare(sql).bind(player.uid,page).run();
  return reply({ok:true});
}

export async function readArchive(url,env,user,listPolls,pollDetail) {
  if (!hasPage(user,'polls')) return reply({error:'Access denied.'},403);
  if (url.pathname==='/api/admin/polls') return listPolls(env);
  const result=await pollDetail(decodeURIComponent(url.pathname.split('/').pop()),env);
  if (!result.ok) return result;
  const data=await result.json();
  delete data.poll.publisherUid;
  data.participants.forEach((row,i)=>{ row.uid='Voter '+(i+1); });
  return reply(data);
}
