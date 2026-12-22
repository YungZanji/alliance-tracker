import { rosterResponse } from './roster-access.mjs';

const events = ['alliance_duel', 'state_ruler', 'glory_war'];

import { trackedWeek, canReviewDuel, effectiveRules, historyFor, evaluate, validRule, scoreTarget } from './duel-rules.mjs';

const selectTargets = 'SELECT cycle_id AS cycle, cycle_week AS week, day_index AS day, mode, minimum, maximum, tolerance FROM duel_day_targets';

export async function adminAccountability(request, env, ctx, portal) {
  const url = new URL(request.url);
  const auth = await portal.fetch(new Request(new URL('/api/auth/me',url),{headers:request.headers}),env,ctx);
  if (!auth.ok || !canReviewDuel((await auth.json()).user)) return rosterResponse({error:'Access denied.'},403);
  if (request.method !== 'GET') return rosterResponse({error:'Method not allowed.'},405);
  if (url.searchParams.has('catalog')) return rosterResponse({weeks:(await weekCatalog(env)).results});
  url.pathname = '/api/duel';
  const response = await portal.fetch(new Request(url,{headers:request.headers}),env,ctx);
  return addDuelTargets(response,env,true);
}

export async function addDuelTargets(response, env, review=false) {
  if (!response.ok) return response;
  const data = await response.json();
  const {cycleId:cycle,cycleWeek:week} = data;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cycle) || !Number.isFinite(Date.parse(cycle)) || !Number.isInteger(week) || week<1 || week>4) return rosterResponse(data);
  const source = env.SNAPSHOT_DB || env.DB;
  const [targets,byes] = await env.DB.batch([
    env.DB.prepare(selectTargets),
    env.DB.prepare("SELECT cycle_id AS cycle,cycle_week AS week FROM duel_bye_weeks WHERE event_type='alliance_duel'")
  ]);
  const rules = effectiveRules(targets.results,byes.results,cycle,week);
  if (!review) return rosterResponse({...data, dayTargets:rules});
  if (!trackedWeek(cycle,week)) return rosterResponse({error:"Accountability starts with VaLK."},400);
  const history = historyFor(targets.results,byes.results,cycle,week);
  const prior = new Map();
  const scores = source.prepare(`SELECT public_id AS id, d.score, d.name_at_capture AS name
    FROM duel_daily d JOIN players USING(uid)
    WHERE cycle_id=? AND cycle_week=? AND day_index=? AND score>?`);
  const final = source.prepare(`SELECT public_id AS id,day_index AS day FROM duel_daily d JOIN players USING(uid)
    WHERE cycle_id=? AND cycle_week=? AND unixepoch(d.captured_at)*1000 >= week_start_time + day_index*86400000 AND week_start_time>0`);
  const [closed,...past] = await source.batch([final.bind(cycle,week),
    ...history.map(r=>scores.bind(r.cycle,r.week,r.day,r.maximum))]);
  const complete = new Set(closed.results.map(row=>row.id+'/'+row.day));
  past.forEach(({results},i)=>{
    const {cycle,week,day} = history[i];
    for (const {id,name,score} of results) {
      const key = id+'/'+day;
      if (score > (prior.get(key)?.score ?? 0) && scoreTarget(history[i],score)[0]==='red') prior.set(key,{id,cycle,week,day,name,score});
    }
  });
  for (const row of data.players) {
    row.targets = rules.map((rule,i)=>{
      const key = row.publicId+'/'+rule.day;
      const score = row.playerDayScoresAvailable?.[i] === false ? null : row.dayScores[i];
      const day = data.days[i];
      const settled = complete.has(key) || (day?.isWin != null && day.officialAllianceScore === day.calculatedTotal && Date.now() >= Date.parse(cycle)+(7*(week-1)+rule.day+1)*86400000+7200000);
      const result = evaluate(rule,score,prior.get(key),settled);
      prior.delete(key);
      return result;
    });
  }
  // A scheduled week may have no player rows yet. Keep those obligations visible.
  const absent = new Map();
  for (const previous of prior.values()) {
    const {id,name,day} = previous;
    if (!absent.has(id)) absent.set(id,{publicId:id,name,dayScores:Array(6).fill(null),
      playerDayScoresAvailable:Array(6).fill(false),targets:Array.from({length:6},()=>({}))});
    absent.get(id).targets[day-1] = evaluate(rules[day-1],null,previous,false);
  }
  return rosterResponse({cycleId:cycle,cycleWeek:week,dayTargets:rules,
    players:[...data.players,...absent.values()], recorded:data.players.length});

}

export async function adminDuelTargets(request, env, ctx, portal) {
  const url = new URL(request.url);
  const auth = await portal.fetch(new Request(new URL('/api/auth/me', url), { headers: request.headers }), env, ctx);
  if (!auth.ok || !(await auth.json()).user?.isAdmin) return rosterResponse({ error: 'Access denied.' }, 403);
  if (request.method === 'GET') {
    const source = env.SNAPSHOT_DB || env.DB;
    const catalog = await weekCatalog(env);
    const saved = await env.DB.prepare(selectTargets).all();
    const captures = await source.prepare(`
      SELECT cycle_id AS cycle, cycle_week AS week, day_index AS day, COUNT(*) AS players
      FROM duel_daily GROUP BY cycle_id, cycle_week, day_index
    `).all();
    const results = await source.prepare(`
      SELECT cycle_id AS cycle, cycle_week AS week, day_index AS day,
        alliance_score AS allianceScore, opponent_score AS opponentScore
      FROM duel_results WHERE alliance_score IS NOT NULL AND opponent_score IS NOT NULL
    `).all();
    const byes = await env.DB.prepare('SELECT event_type AS event, cycle_id AS cycle, cycle_week AS week, multiplier FROM duel_bye_weeks').all();
    return rosterResponse({ byes: byes.results, weeks: catalog.results, targets: saved.results, captures: captures.results, results: results.results });
  }
  if (request.method !== 'PUT') return rosterResponse({ error: 'Method not allowed.' }, 405);
  if (request.headers.get('origin') !== url.origin) return rosterResponse({ error: 'Request is not allowed.' }, 403);
  const body = await request.json().catch(() => null);
  const { cycle, week, days, event = 'alliance_duel', bye, multiplier, settings } = body || {};
  if (typeof cycle !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(cycle) ||
      !Number.isFinite(Date.parse(cycle)) || new Date(cycle).toISOString().slice(0,10) !== cycle ||
      !Number.isInteger(week) || week < 1 || week > 4 || !events.includes(event) ||
      !['days', 'bye'].includes(settings)) {
    return rosterResponse({ error: 'Choose a valid event, cycle and week.' }, 400);
  }
  if (settings === 'bye') {
    if (typeof bye !== 'boolean' || (bye && (!Number.isFinite(multiplier) || multiplier < 0 || multiplier > 2))) {
      return rosterResponse({ error: 'Enter a bye multiplier from 0 to 2.' }, 400);
    }
    const statement = bye
      ? env.DB.prepare('INSERT INTO duel_bye_weeks VALUES (?,?,?,?) ON CONFLICT(event_type, cycle_id, cycle_week) DO UPDATE SET multiplier=excluded.multiplier').bind(event, cycle, week, multiplier)
      : env.DB.prepare('DELETE FROM duel_bye_weeks WHERE event_type=? AND cycle_id=? AND cycle_week=?').bind(event, cycle, week);
    await statement.run();
    return rosterResponse({ ok: true });
  }
  if (event !== 'alliance_duel' || !Array.isArray(days) || days.length !== 6 ||
      days.some(rule => !validRule(rule))) {
    return rosterResponse({ error: 'Check each target, range and buffer.' }, 400);
  }
  const remove = env.DB.prepare('DELETE FROM duel_day_targets WHERE cycle_id=? AND cycle_week=?');
  const insert = env.DB.prepare('INSERT INTO duel_day_targets (cycle_id, cycle_week, day_index, mode, minimum, maximum, tolerance) VALUES (?,?,?,?,?,?,?)');
  await env.DB.batch([
    remove.bind(cycle, week),
    ...days.flatMap((rule, index) => rule.mode === 'inherit' ? [] : [
      insert.bind(cycle, week, index + 1, rule.mode, ['minimum','range'].includes(rule.mode) ? rule.minimum : 0,
        ['save','range'].includes(rule.mode) ? rule.maximum : 6000000,
        ['save','range'].includes(rule.mode) ? rule.tolerance : 1500000)
    ])
  ]);
  return rosterResponse({ ok: true });
}

function weekCatalog(env) {
    const source = env.SNAPSHOT_DB || env.DB;
    return source.prepare(`
      SELECT w.cycle_id AS cycle, w.cycle_week AS week, m.duel_group AS leagueGroup,
        COALESCE(NULLIF(c.opponent_abbr,''), NULLIF(m.opponent_abbr,''), '') AS opponent
      FROM (
        SELECT DISTINCT cycle_id, cycle_week FROM duel_weekly
        UNION SELECT cycle_id, cycle_week FROM duel_seasons
        UNION SELECT cycle_id, cycle_week FROM duel_matchups
      ) w
      LEFT JOIN duel_matchups m USING (cycle_id, cycle_week)
      LEFT JOIN duel_week_context c USING (cycle_id, cycle_week)
      ORDER BY cycle DESC, week DESC
    `).all();
}
