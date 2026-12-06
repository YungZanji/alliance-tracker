const PRIMARY='0beb659cf5274a96952d91401ae41698';
const defaultWeights = {alliance_duel:.45,state_ruler:.45,glory_war:.1};

export function lifetimeStandings(rows, plannedWeights = defaultWeights) {
  const players=rows.map(row=>({publicId:String(row.public_id),name:String(row.current_name),allianceAbbr:'36C',serverId:261,totalDuelPoints:Number(row.total_points),creditedDuelPoints:Number(row.credited_points ?? row.total_points)}));
  if(players.some(p=>!Number.isSafeInteger(p.totalDuelPoints)||p.totalDuelPoints<0))throw new Error('Invalid Duel point total.');
  players.sort((a,b)=>b.creditedDuelPoints-a.creditedDuelPoints||a.name.localeCompare(b.name)||a.publicId.localeCompare(b.publicId));
  const poolTotal=players.reduce((sum,p)=>sum+p.creditedDuelPoints,0);
  if(!Number.isSafeInteger(poolTotal))throw new Error('Alliance Duel total exceeds safe integer range.');
  let rank=0,previous=null;
  players.forEach((p,i)=>{if(p.creditedDuelPoints!==previous)rank=i+1;previous=p.creditedDuelPoints;p.rank=rank;p.score=poolTotal?Math.round(p.creditedDuelPoints/poolTotal*10000)/100:0;});
  return {ok:true,players,poolTotal,scoreModel:'share-of-alliance-total',scope:'all-recorded-duel-leagues',activeEvents:['alliance_duel'],plannedWeights};
}
export async function handleLifetimeContribution(request,env,ctx,portal) {
  const auth=await portal.fetch(new Request(new URL('/api/auth/me',request.url),{headers:request.headers}),env,ctx);
  if(!auth.ok)return auth;
  const session=await auth.json();
  if(!session.user||session.user.isGuest)return Response.json({ok:false,error:'Member sign-in required.'},{status:403});
  try{
    // duel_weekly is an upserted weekly total, not a log of every sync.
    // Sum each stored week once; do not add daily rows or league ranking totals.
    const result=await env.DB.prepare(`SELECT p.public_id,p.current_name,w.cycle_id,w.cycle_week,SUM(w.score) AS total_points,MAX(w.captured_at) AS latest_capture
      FROM duel_weekly w JOIN players p ON p.uid=w.uid
      WHERE w.alliance_id=? AND w.alliance_abbr='36C' AND w.server_id=261 AND w.score>=0
      GROUP BY p.uid,w.cycle_id,w.cycle_week HAVING SUM(w.score)>0`).bind(PRIMARY).all();
    const [policies, weightRows] = await Promise.all([
      env.DB.prepare("SELECT cycle_id, cycle_week, multiplier FROM duel_bye_weeks WHERE event_type='alliance_duel'").all(),
      env.DB.prepare('SELECT event_type, weight FROM participation_weights').all()
    ]);
    const byes = new Map(policies.results.map(row => [row.cycle_id + '/' + row.cycle_week, row.multiplier]));
    const totals = new Map();
    for (const row of result.results || []) {
      const player = totals.get(row.public_id) || { ...row, total_points: 0, credited_points: 0 };
      player.total_points += row.total_points;
      player.credited_points += Math.round(row.total_points * (byes.get(row.cycle_id + '/' + row.cycle_week) ?? 1));
      totals.set(row.public_id, player);
    }
    const weights = { ...defaultWeights, ...Object.fromEntries(weightRows.results.map(row => [row.event_type, row.weight])) };
    const latestCapture = (result.results || []).reduce((latest, row) => row.latest_capture > latest ? row.latest_capture : latest, "");
    return Response.json({ ...lifetimeStandings([...totals.values()], weights), latestCapture },{headers:{'cache-control':'private, no-store'}});
  }catch{return Response.json({ok:false,error:'Lifetime Duel standings could not be loaded.'},{status:502});}
}
