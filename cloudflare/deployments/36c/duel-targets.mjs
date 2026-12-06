import { rosterResponse } from './roster-access.mjs';

const events = ['alliance_duel', 'state_ruler', 'glory_war'];

const selectTargets = 'SELECT day_index AS day, mode, minimum FROM duel_day_targets WHERE cycle_id=? AND cycle_week=? ORDER BY day_index';

export async function addDuelTargets(response, env) {
  if (!response.ok) return response;
  const data = await response.json();
  const targets = await env.DB.prepare(selectTargets).bind(data.cycleId, data.cycleWeek).all();
  const bye = await env.DB.prepare("SELECT multiplier FROM duel_bye_weeks WHERE event_type='alliance_duel' AND cycle_id=? AND cycle_week=?")
    .bind(data.cycleId, data.cycleWeek).first();
  const dayTargets = bye ? Array.from({ length: 6 }, (_, index) => ({ day: index + 1, mode: 'save' })) : targets.results;
  return rosterResponse({ ...data, dayTargets });
}

export async function adminDuelTargets(request, env, ctx, portal) {
  const url = new URL(request.url);
  const auth = await portal.fetch(new Request(new URL('/api/auth/me', url), { headers: request.headers }), env, ctx);
  if (!auth.ok || !(await auth.json()).user?.isAdmin) return rosterResponse({ error: 'Access denied.' }, 403);
  if (request.method === 'GET') {
    const source = env.SNAPSHOT_DB || env.DB;
    const catalog = await source.prepare(`
      SELECT w.cycle_id AS cycle, w.cycle_week AS week,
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
    const saved = await env.DB.prepare('SELECT cycle_id AS cycle, cycle_week AS week, day_index AS day, mode, minimum FROM duel_day_targets').all();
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
      days.some(rule => !rule || !['normal', 'save', 'minimum'].includes(rule.mode) ||
        (rule.mode === 'minimum' && (!Number.isSafeInteger(rule.minimum) || rule.minimum < 1)))) {
    return rosterResponse({ error: 'Choose a valid target for each Duel day.' }, 400);
  }
  const remove = env.DB.prepare('DELETE FROM duel_day_targets WHERE cycle_id=? AND cycle_week=?');
  const insert = env.DB.prepare('INSERT INTO duel_day_targets (cycle_id, cycle_week, day_index, mode, minimum) VALUES (?,?,?,?,?)');
  await env.DB.batch([
    remove.bind(cycle, week),
    ...days.flatMap((rule, index) => rule.mode === 'normal' ? [] : [
      insert.bind(cycle, week, index + 1, rule.mode, rule.mode === 'minimum' ? rule.minimum : 0)
    ])
  ]);
  return rosterResponse({ ok: true });
}
