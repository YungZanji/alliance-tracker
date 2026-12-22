import {cleanupPhotos} from './warehouse-photos.mjs';
import {withPages,manageAccess,readArchive} from './page-access.mjs';
import {isOwner} from './duel-rules.mjs';
import {listPolls,pollDetail} from './src/scoring-entry-v139.js';
import { handleWarehouse } from './warehouse-api.mjs';
import { adminAccountability, addDuelTargets, adminDuelTargets } from './duel-targets.mjs';
import { power } from './power.js';
import { syncOpening, reconcileTerminal, filterResetRanks } from './terminal-duel.js';
import { handleLifetimeContribution } from './lifetime-contribution.js';
import { handleLeague } from './catalog-power.js';
import { handleMemberPins } from './member-pins.mjs';
import { allianceId as ALLIANCE_ID, deniedSession, rosterDatabase, rosterResponse, rosterSummary, syncRoster } from './roster-access.mjs';
import portal from './src/scoring-entry-v164.js';

const DUEL_DATASETS = new Set([
  'alliance_duel_season', 'alliance_duel_group', 'alliance_duel_results',
  'alliance_duel_rankings', 'alliance_duel_league_totals'
]);
const pagePortal = {
  async fetch(request,env,ctx) {
    const result=await portal.fetch(request,env,ctx);
    return new URL(request.url).pathname==='/api/auth/me'?withPages(result,env):result;
  }
};
const memberPortal = {
  async fetch(request, env, ctx) {
    const response = await portal.fetch(request, env, ctx);
    if (!response.ok || new URL(request.url).pathname !== '/api/auth/login') return response;
    const headers = new Headers(response.headers);
    headers.append('set-cookie', 'at_admin=; Path=/; Max-Age=0; Secure; HttpOnly; SameSite=Lax');
    return new Response(response.body, { status: response.status, headers });
  }
};

async function withRosterStatus(response, env) {
  if (!response.ok) return response;
  const data = await response.json();
  if (!Array.isArray(data.players) || !data.players.length) return rosterResponse(data);
  const db = await rosterDatabase(env);
  const { results } = await db.prepare('SELECT p.public_id FROM current_alliance_members m JOIN players p ON p.uid=m.uid').all();
  const current = new Set(results.map(row => row.public_id));
  return rosterResponse({ ...data, players: data.players.map(player => ({ ...player, away: !current.has(player.publicId) })) });
}

const tracker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/auth/guest-login' || url.pathname === '/api/admin/guests' || url.pathname.startsWith('/api/admin/guests/')) {
      return rosterResponse({ok:false,error:'Not found.'},404);
    }
    if (url.pathname.startsWith('/api/') && !['/api/sync','/api/health','/api/auth/login','/api/auth/logout'].includes(url.pathname) &&
        await deniedSession(request, env)) return rosterResponse({ ok:false,error:'This account cannot access the tracker.' },401);
    if (env.LOCAL_36C_DEV !== '1') {
      const memberResponse = handleMemberPins(request, env, ctx, memberPortal, url.pathname);
      if (memberResponse) return memberResponse;
    }
    if (url.pathname==='/api/auth/me' && request.method==='GET') return pagePortal.fetch(request,env,ctx);
    const pollRead=request.method==='GET' && /^[/]api[/]admin[/]polls(?:[/][^/]+)?$/.test(url.pathname);
    if (pollRead || url.pathname==='/api/admin/page-access' || url.pathname==='/api/admin/activity') {
      const auth=await pagePortal.fetch(new Request(new URL('/api/auth/me',url),{headers:request.headers}),env,ctx);
      if (!auth.ok) return auth;
      const {user}=await auth.json();
      if (url.pathname==='/api/admin/page-access') return manageAccess(request,env,user);
      if (!isOwner(user)) return pollRead ? readArchive(url,env,user,listPolls,pollDetail) : rosterResponse({error:'Access denied.'},403);
    }
    if (['/api/warehouse','/api/admin/warehouse','/api/duel-calculator/bonuses'].includes(url.pathname)) {
      return handleWarehouse(request,env,ctx,url.pathname==='/api/admin/warehouse'?pagePortal:portal);
    }
    if (['/api/power','/api/admin/power'].includes(url.pathname)) return power(request,env,ctx,portal);
    if (url.pathname === '/api/duel/lifetime-contribution' && request.method === 'GET') {
      return withRosterStatus(await handleLifetimeContribution(request,env,ctx,portal),env);
    }
    if (url.pathname === '/api/admin/duel-accountability') return adminAccountability(request,env,ctx,pagePortal);
    if (url.pathname === '/api/admin/duel-targets') return adminDuelTargets(request, env, ctx, portal);
    if (url.pathname === '/api/duel' && request.method === 'GET') {
      return addDuelTargets(await withRosterStatus(await portal.fetch(request, env, ctx), env), env);
    }
    if (url.pathname === '/api/admin/summary' && request.method === 'GET') {
      const response = await portal.fetch(request,env,ctx);
      if (!response.ok) return response;
      const data = await response.json();
      return rosterResponse({ ...data, summary: { ...data.summary, ...await rosterSummary(env) } });
    }
    if (url.pathname === '/api/duel/league' && request.method === 'GET') return handleLeague(request,env,ctx,portal);
    if (url.pathname === '/api/duel/league-power') return Response.json({ok:false,error:'Migration power lookup is paused.'},{status:410});
    if (['/api/auth/owner-login', '/api/auth/admin-login', '/api/auth/admin-password'].includes(url.pathname)) {
      return Response.json({ ok: false, error: 'Not found.' }, { status: 404 });
    }
    if (url.pathname === '/api/auth/admin-logout' && request.method === 'POST') {
      if (request.headers.get('origin') !== url.origin) {
        return Response.json({ ok: false, error: 'Request is not allowed.' }, { status: 403 });
      }
      return portal.fetch(request, env, ctx);
    }
    const uploadsEnabled = Boolean(env.UPLOAD_TOKEN_36C);
    if (url.pathname === '/api/sync' && request.method === 'POST') {
      if (!uploadsEnabled) return Response.json({ ok: false, error: '36C sync is not configured.' }, { status: 503 });
      let body;
      try { body = await request.clone().json(); } catch {
        return Response.json({ ok: false, error: 'Invalid JSON.' }, { status: 400 });
      }
      const token = body?.uploadToken || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
      if (token !== env.UPLOAD_TOKEN_36C) return Response.json({ ok: false, error: 'Invalid upload token.' }, { status: 401 });
      const snapshots = body?.snapshots;
      if (Array.isArray(snapshots) && snapshots.length === 1 && snapshots[0]?.dataset === 'own_alliance_roster') {
        return syncRoster(env,snapshots[0]);
      }
      const terminalSnapshots = Array.isArray(snapshots) ? structuredClone(snapshots) : [];
      const rows = Array.isArray(snapshots) ? snapshots.flatMap(s => s?.context?.rankTypeLabel === 'weekly_own_alliance' && Array.isArray(s.rows) ? s.rows : []) : [];
      if (!rows.length || !snapshots.every(s => DUEL_DATASETS.has(s?.dataset)) ||
          !rows.every(r => r?.allianceId === ALLIANCE_ID && r.allianceAbbr === '36C' && Number(r.serverId) === 261)) {
        return Response.json({ ok: false, error: 'Sync only the validated 36C State 261 Direct Duel session.' }, { status: 422 });
      }
      // Opponent ranking rows are used in memory to calculate team totals; only
      // primary alliance player rows are persisted by the Duel ingest pipeline.
      const own = r => r?.allianceId === ALLIANCE_ID && r.allianceAbbr === '36C' && Number(r.serverId) === 261;
      for (const snapshot of snapshots) {
        if (snapshot.dataset === 'alliance_duel_rankings' &&
            snapshot.rows?.some(row => row?.allianceAbbr === '36C' && !own(row))) {
          return Response.json({ ok: false, error: 'Invalid 36C player identity.' }, { status: 422 });
        }
        if (snapshot.dataset === 'alliance_duel_results' && Array.isArray(snapshot.rows)) {
          snapshot.rows = snapshot.rows.map(row => row?.mvp && !rows.some(member => String(member.uid) === String(row.mvp.uid)) ? { ...row, mvp: null } : row);
        }
      }
      const opening=await syncOpening(snapshots,env,ALLIANCE_ID);
      if(opening)return opening;
      // During Sunday rollover daily lists can already belong to the next opponent.
      // Keep league/group updates but never persist zero reset ranks into the prior week.
      body.snapshots=filterResetRanks(snapshots);
      const headers = new Headers(request.headers);
      headers.delete('content-length');
      const response=await portal.fetch(new Request(request.url, { method: 'POST', headers, body: JSON.stringify(body) }), { ...env, UPLOAD_TOKEN: env.UPLOAD_TOKEN_36C }, ctx);
      if(!response.ok)return response;
      const result=await response.json();
      try { result.terminalReconciliation=await reconcileTerminal(terminalSnapshots,env); }
      catch (error) {
        console.error('36C final Duel result reconciliation failed', error instanceof Error ? error.message : String(error));
        return Response.json({ok:false,error:'Scores uploaded, but final day reconciliation failed. Retrying is safe.'},{status:500});
      }
      const outputHeaders=new Headers(response.headers);outputHeaders.delete('content-length');
      return Response.json(result,{status:response.status,headers:outputHeaders});
    }
    if (url.pathname === '/api/health') {
      return Response.json({ ok: true, profileId: '36c-261', alliance: '36C',
        stateId: 261, uploadsEnabled, status: uploadsEnabled ? 'duel_sync_ready' : 'awaiting_capture_setup' });
    }
    if (url.pathname === '/api/auth/login' && request.method === 'POST') {
      return memberPortal.fetch(request, env, ctx);
    }
    // Existing portal authentication enforces administrator credentials and sessions.
    if (env.ADMIN_PASSWORD_PEPPER && url.pathname.startsWith('/api/admin/')) {
      return portal.fetch(request, env, ctx);
    }
    // Keep other legacy writes disabled.
    if (request.method !== 'GET' && request.method !== 'HEAD' &&
        !['/api/auth/login', '/api/auth/logout'].includes(url.pathname)) {
      return Response.json({ ok: false, error: '36C capture and administrator setup is pending.' }, { status: 503 });
    }
    return portal.fetch(request, env, ctx);
  }
};

const scoreReads = new Set(['/api/duel', '/api/duel-context', '/api/state-ruler']);
const isOverload = error => String(error?.message ?? error).includes('D1 DB is overloaded');

export default {
  async scheduled(event,env) { await cleanupPhotos(env); },
  async fetch(request, env, ctx) {
    if (request.method !== 'GET' || !scoreReads.has(new URL(request.url).pathname)) {
      return tracker.fetch(request, env, ctx);
    }
    try {
      const response = await tracker.fetch(request, env, ctx);
      if (response.status !== 500) return response;
      const body = await response.clone().json().catch(() => null);
      if (!isOverload(body?.error)) return response;
    } catch (error) {
      if (!isOverload(error)) throw error;
      console.error('36C score read temporarily unavailable', new URL(request.url).pathname, error.message);
    }
    return Response.json({ ok: false, error: 'Scores are temporarily busy. Please try again shortly.' }, {
      status: 503, headers: { 'cache-control': 'no-store', 'retry-after': '10' }
    });
  }
};
