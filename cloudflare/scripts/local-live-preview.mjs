import tracker from './entry.js';
import { handleMemberPins } from './member-pins.mjs';

const accountId = 'ad42b4eeac0bb0fd416580bb9aa4d19b';
const databaseId = '06149f7a-3efc-48c9-af66-f91ea4144465';
const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
const powerTables = new Set(['power_roster', 'power_scans']);
const duelTables = new Set([
  'duel_daily', 'duel_group_members', 'duel_league_total', 'duel_matchups',
  'duel_rank_positions', 'duel_results', 'duel_seasons', 'duel_week_context',
  'duel_week_membership', 'duel_weekly', 'player_aliases', 'player_week_leave',
  'captures', 'players', 'score_history'
]);
const readRoutes = new Map([
  ['/api/power', powerTables],
  ['/api/admin/power', powerTables],
  ['/api/admin/duel-targets', duelTables],
  ['/api/dashboard', duelTables],
  ['/api/duel', duelTables],
  ['/api/duel-context', duelTables],
  ['/api/duel/league', duelTables],
  ['/api/duel/lifetime-contribution', duelTables]
]);
const playerLookup = 'SELECT * FROM players WHERE public_id=?';

function previewSelect(sql, tables, isPlayerPage) {
  if (!/^\s*SELECT\b/i.test(sql) || /;|--|\/\*/.test(sql)) return null;
  if (/\b(?:admin_credentials|admin_sessions|admin_login_audit|auth_sessions|guest_accounts|login_audit)\b/i.test(sql)) return null;
  if (isPlayerPage && sql === playerLookup) {
    return 'SELECT uid,public_id,current_name,alliance_abbr,alliance_name,server_id,country FROM players WHERE public_id=?';
  }
  const sources = [...sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]\w*)/gi)].map(match => match[1].toLowerCase());
  // Standalone player lookups are used by local identity and permission checks.
  return sources.some(table => table !== 'players') && sources.every(table => tables.has(table)) ? sql : null;
}

async function queryProduction(token, sql, params) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sql, params }),
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error(`Cloudflare D1 returned HTTP ${response.status}.`);
  const data = await response.json();
  const result = data.result?.[0];
  if (!data.success || !result?.success || !Array.isArray(result.results)) {
    throw new Error('Cloudflare D1 did not return query results.');
  }
  return result;
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const pinResponse = handleMemberPins(request, env, ctx, tracker, pathname);
    if (pinResponse) return pinResponse;
    if (!env.SNAPSHOT_DB && !env.LIVE_D1_READ_TOKEN) return tracker.fetch(request, env, ctx);
    const isPlayerPage = /^\/api\/player\/[^/]+$/.test(pathname);
    const tables = isPlayerPage ? duelTables : readRoutes.get(pathname);
    if (request.method !== 'GET' || !tables) return tracker.fetch(request, env, ctx);

    let readError;
    const localStatements = new WeakMap();
    const readPreview = async (sql, params) => {
      try {
        if (env.SNAPSHOT_DB) {
          const statement = env.SNAPSHOT_DB.prepare(sql);
          return await (params.length ? statement.bind(...params) : statement).all();
        }
        return await queryProduction(env.LIVE_D1_READ_TOKEN, sql, params);
      } catch (error) {
        readError = error;
        throw new Error('36C preview data could not be read.');
      }
    };

    const db = {
      prepare(sql) {
        const localStatement = env.DB.prepare(sql);
        const select = previewSelect(sql, tables, isPlayerPage);
        if (!select) return localStatement;

        function wrap(statement, params) {
          const read = () => readPreview(select, params);
          const preview = {
            bind: (...values) => wrap(statement.bind(...values), values),
            all: read,
            async first(column) {
              const row = (await read()).results[0];
              return (column === undefined ? row : row?.[column]) ?? null;
            },
            run: () => statement.run(),
            raw: options => statement.raw(options)
          };
          localStatements.set(preview, statement);
          return preview;
        }
        return wrap(localStatement, []);
      },
      batch: statements => statements.every(statement => localStatements.has(statement))
        ? Promise.all(statements.map(statement => statement.all()))
        : env.DB.batch(statements.map(statement => localStatements.get(statement) ?? statement)),
      exec: sql => env.DB.exec(sql)
    };

    let response;
    try {
      response = await tracker.fetch(request, { ...env, DB: db }, ctx);
    } catch (error) {
      if (!readError) throw error;
    }
    if (readError) {
      const error = env.SNAPSHOT_DB ? 'The 36C snapshot is unavailable. Refresh the snapshot and restart the server.' :
        'Live 36C data is unavailable. Check the Cloudflare D1 read token and retry.';
      return Response.json({ ok: false, error }, {
        status: 502, headers: { 'cache-control': 'no-store' }
      });
    }
    return response;
  }
};
