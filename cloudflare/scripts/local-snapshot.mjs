import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const tables = [
  'players', 'power_roster', 'power_scans', 'duel_daily', 'duel_group_members',
  'duel_league_total', 'duel_matchups', 'duel_rank_positions', 'duel_results',
  'duel_seasons', 'duel_week_context', 'duel_week_membership', 'duel_weekly',
  'player_aliases', 'player_week_leave', 'captures', 'score_history'
];
const playerFields = [
  'uid', 'public_id', 'current_name', 'alliance_id', 'alliance_abbr',
  'alliance_name', 'server_id', 'country', 'first_seen_at', 'last_seen_at'
];

function literal(value) {
  if (value === null) return 'NULL';
  if (Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return String(value);
  if (typeof value !== 'string') throw new Error('Invalid snapshot value.');
  if (value.includes('\0')) return `CAST(X'${Buffer.from(value).toString('hex')}' AS TEXT)`;
  return `'${value.replaceAll("'", "''")}'`;
}

export function prepareSnapshot(directory) {
  const input = path.join(directory, 'mcp-snapshot.json');
  if (!fs.existsSync(input)) throw new Error('Pull a 36C snapshot through Cloudflare MCP before starting snapshot mode.');
  const source = fs.readFileSync(input, 'utf8');
  const { capturedAt, data } = JSON.parse(source);
  const date = new Date(capturedAt);
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== capturedAt ||
      !tables.every(table => Array.isArray(data?.[table]))) throw new Error('The 36C snapshot is incomplete.');

  // A new pull is loaded into its own local D1 database before it serves reads.
  const hash = createHash('sha256').update(source).digest('hex');
  const databaseId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const seed = path.join(directory, 'mcp-snapshot.sql');
  const scan = data.alliance_roster_scan;
  const importedTables = scan === undefined ? tables : [...tables, 'alliance_roster_scan'];
  if (scan !== undefined && (!Array.isArray(scan) || scan.length > 1 ||
      (scan.length && (scan[0].id !== 1 || typeof scan[0].uids_json !== 'string' ||
        !Number.isFinite(Date.parse(scan[0].captured_at)))))) throw new Error('Invalid imported roster scan.');
  const statements = [];
  for (const table of importedTables) {
    const rows = data[table];
    if (!rows.length) continue;
    const columns = table === 'players' ? playerFields : Object.keys(rows[0]);
    if (!columns.length || !columns.every(column => /^[a-z][a-z0-9_]*$/.test(column))) {
      throw new Error(`Invalid column in snapshot table ${table}.`);
    }
    const insertColumns = table === 'players' ? [...columns, 'login_enabled'] : columns;
    const insert = `INSERT OR IGNORE INTO ${table} (${insertColumns.join(',')}) VALUES `;
    let batch = '';
    for (const row of rows) {
      const values = columns.map(column => literal(row[column]));
      if (table === 'players') values.push('0');
      const tuple = `(${values.join(',')})`;
      if (batch && batch.length + tuple.length > 48000) {
        statements.push(`${insert}${batch};`);
        batch = '';
      }
      batch += batch ? `,${tuple}` : tuple;
    }
    statements.push(`${insert}${batch};`);
  }
  fs.writeFileSync(seed, statements.join('\n'), { mode: 0o600 });
  const scannedUids = scan?.length ? JSON.parse(scan[0].uids_json) : [];
  if (!Array.isArray(scannedUids) || !scannedUids.every(uid => typeof uid === 'string' && /^\d{6,24}$/.test(uid))) {
    throw new Error('Invalid member UID in the imported roster.');
  }
  return { databaseId, seed, capturedAt };
}
