// All catalog credentials remain inside the 36C Worker.
const BASE = 'https://shared-player-catalog.zanji.workers.dev';
const norm = value => String(value || '').normalize('NFKC').trim().toLocaleLowerCase();
const reply = (body, status=200) => Response.json(body,{status,headers:{'cache-control':'private, no-store'}});
export async function collectLeaguePower(teams, token, getFetch=fetch) {
  async function get(path) {
    const response=await getFetch(BASE+path,{headers:{'x-catalog-read-token':token},signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error('Catalog request failed (HTTP '+response.status+').');
    return response.json();
  }
  const current=await get('/api/catalog/current');
  if(!current.snapshot)throw new Error('Catalog has no active scan.');
  const fingerprint=JSON.stringify(current.snapshot);
  const scanId=String(current.snapshot.id||current.snapshot.importId||current.snapshot.completedAt||'');
  if(!scanId)throw new Error('Catalog scan identity unavailable.');
  const alliances=[];
  // Sequential requests bound subrequest count and avoid catalog overload.
  for(const team of teams){
    const row={allianceId:team.alliance_id,abbr:team.alliance_abbr,name:team.alliance_name,state:Number(team.server_id),totalMigratePower:null,status:'unmatched'};
    const filters=await get('/api/catalog/filters?'+new URLSearchParams({state:String(row.state),presence:'present'}));
    if(!Array.isArray(filters.alliances))throw new Error('Unexpected catalog alliance response.');
    const idMatches=filters.alliances.filter(a=>String(a.allianceId||a.id||a.key)===row.allianceId);
    const matches=idMatches.length?idMatches:filters.alliances.filter(a=>norm(a.abbreviation)===norm(row.abbr)&&norm(a.name)===norm(row.name));
    if(matches.length!==1||typeof matches[0].key!=='string'){alliances.push({...row,status:matches.length>1?'ambiguous':'unmatched'});continue;}
    row.allianceKey=matches[0].key;
    row.matchMethod=idMatches.length?'alliance-id':'state-tag-name';
    let offset=0,total=null,sum=0,known=0;
    const seen=new Set();
    for(let page=0;page<5;page++){
      const data=await get('/api/catalog/players?'+new URLSearchParams({state:String(row.state),allianceKey:row.allianceKey,presence:'present',limit:'500',offset:String(offset),includeRecord:'false'}));
      if(!Array.isArray(data.rows)||!Number.isSafeInteger(data.total)||data.total<0)throw new Error('Unexpected catalog player response.');
      if(total!==null&&total!==data.total)throw new Error('Catalog roster changed during pagination. Retry.');
      total=data.total;
      for(const player of data.rows){
        const uid=String(player.uid||'');
        if(!uid||seen.has(uid))throw new Error('Duplicate or missing catalog player identity.');
        if(Number(player.state)!==row.state||norm(player.allianceAbbr)!==norm(row.abbr)||player.presenceStatus!=='present')throw new Error('Catalog returned a player outside the requested alliance.');
        seen.add(uid);
        const raw=player.migratePower, value=typeof raw==='number'?raw:typeof raw==='string'&&raw.trim()!==''?Number(raw):NaN;
        if(Number.isSafeInteger(value)&&value>=0){sum+=value;known++;}
      }
      offset+=data.rows.length;
      if(offset===total)break;
      if(!data.rows.length||offset>total||page===4)throw new Error('Incomplete catalog pagination.');
    }
    if(!Number.isSafeInteger(sum))throw new Error('Catalog power total exceeds safe integer range.');
    alliances.push({...row,presentPlayers:seen.size,playersWithPower:known,totalMigratePower:seen.size&&known===seen.size?sum:null,knownMigratePower:sum,
      status:!seen.size?'empty':known===seen.size?'complete':'partial',scanId,scannedAt:current.snapshot.completedAt||null});
  }
  const after=await get('/api/catalog/current');
  if(JSON.stringify(after.snapshot)!==fingerprint)throw new Error('Active catalog scan changed during collection. Retry.');
  return {scanId,scannedAt:current.snapshot.completedAt||null,alliances};
}
export async function readLeague(env,cycle=null) {
  const latest=await env.DB.prepare(`SELECT cycle_id,duel_group,cycle_week,captured_at FROM duel_group_members
    WHERE (? IS NULL OR cycle_id=?) ORDER BY cycle_id DESC,cycle_week DESC,captured_at DESC LIMIT 1`).bind(cycle,cycle).first();
  if(!latest)return {ok:true,teams:[],openingAvailable:false};
  const data=await env.DB.prepare('SELECT * FROM duel_group_members WHERE cycle_id=? AND duel_group=? AND cycle_week=1 ORDER BY league_position').bind(latest.cycle_id,latest.duel_group).all();
  const teams=data.results||[];
  const complete=teams.length===16&&new Set(teams.map(t=>t.alliance_id)).size===16&&new Set(teams.map(t=>Number(t.league_position))).size===16&&teams.every(t=>Number(t.league_position)>=1&&Number(t.league_position)<=16);
  const current=await env.DB.prepare('SELECT * FROM duel_group_members WHERE cycle_id=? AND duel_group=? AND cycle_week=? ORDER BY league_position').bind(latest.cycle_id,latest.duel_group,latest.cycle_week).all();
  return {ok:true,latestTeams:current.results||[],group:latest.duel_group,cycleId:latest.cycle_id,currentWeek:latest.cycle_week,capturedAt:latest.captured_at,openingAvailable:complete,teams:complete?teams:[]};
}
export async function handleLeague(request,env,ctx,portal) {
  const auth=await portal.fetch(new Request(new URL('/api/auth/me',request.url),{headers:request.headers}),env,ctx);
  if(!auth.ok)return auth;
  const session=await auth.json();
  if(!session.user||session.user.isGuest)return reply({ok:false,error:'Member sign-in required.'},403);
  try{
    const cycle=new URL(request.url).searchParams.get('cycle');
    const league=await readLeague(env,cycle);
    if(cycle && !league.cycleId)return reply({ok:false,error:'League not found.'},404);
    const {results:cycles}=await env.DB.prepare(`SELECT DISTINCT cycle_id FROM duel_group_members ORDER BY cycle_id DESC`).all();
    const {results:matches}=await env.DB.prepare(`SELECT cycle_week,opponent_abbr,opponent_name,opponent_state
      FROM duel_matchups WHERE cycle_id=? AND duel_group=? ORDER BY cycle_week`).bind(league.cycleId||'',league.group||'').all();
    // Read one complete ranking capture. A departed member can have an
    // older row in the same week, and weekly sums may miss earlier pulls.
    const complete=league.currentWeek===4 && league.latestTeams.some(t=>
      t.alliance_abbr==='36C' && /^[01](;[01]){3}$/.test(t.round_result));
    const standings=complete ? (await env.DB.prepare(`
      SELECT position,name_at_capture AS name,score FROM duel_league_total
      WHERE cycle_id=? AND cycle_week=4 AND alliance_abbr='36C'
        AND captured_at>=? AND captured_at=(SELECT MAX(captured_at) FROM duel_league_total
          WHERE cycle_id=? AND cycle_week=4 AND alliance_abbr='36C')
      ORDER BY position`).bind(league.cycleId,new Date(Date.parse(league.capturedAt)-300000).toISOString(),league.cycleId).all()).results : [];
    const {results:weekCatalog}=await env.DB.prepare(`
      SELECT w.cycle_id AS cycle,w.cycle_week AS week,m.duel_group AS leagueGroup,m.opponent_abbr AS opponent
      FROM (SELECT cycle_id,cycle_week FROM duel_matchups
        UNION SELECT DISTINCT cycle_id,cycle_week FROM duel_weekly) w
      LEFT JOIN duel_matchups m USING(cycle_id,cycle_week)
      ORDER BY w.cycle_id DESC,w.cycle_week DESC`).all();
    return reply({...league,weekCatalog,cycles:cycles.map(r=>r.cycle_id),matches,standings});

  }catch{return reply({ok:false,error:'League capture could not be loaded.'},502);}
}
export async function handleLeaguePower(request,env,ctx,portal){
  const authURL=new URL('/api/auth/me',request.url);
  const auth=await portal.fetch(new Request(authURL,{headers:request.headers}),env,ctx);
  if(!auth.ok)return auth;
  const session=await auth.json();
  if(!session.user||session.user.isGuest)return reply({ok:false,error:'Member sign-in required.'},403);
  if(!env.CATALOG_EXTERNAL_READ_TOKEN)return reply({ok:false,error:'CATALOG_EXTERNAL_READ_TOKEN is not configured on alliance-tracker-36c.'},503);
  try{
    const data=await env.DB.prepare('SELECT * FROM duel_group_members WHERE captured_at=(SELECT MAX(captured_at) FROM duel_group_members) ORDER BY league_position').all();
    const teams=data.results||[];
    if(teams.length!==16||new Set(teams.map(t=>t.alliance_id)).size!==16||new Set(teams.map(t=>t.duel_group)).size!==1)return reply({ok:false,error:'A complete 16-alliance league capture is required.'},422);
    const result=await collectLeaguePower(teams,env.CATALOG_EXTERNAL_READ_TOKEN);
    return reply({ok:true,group:teams[0].duel_group,...result});
  }catch(error){
    // Never include upstream response bodies or credential values in errors.
    return reply({ok:false,error:String(error.message||'Catalog lookup failed.').replaceAll(String(env.CATALOG_EXTERNAL_READ_TOKEN),'[redacted]')},502);
  }
}
