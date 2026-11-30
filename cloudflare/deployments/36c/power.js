const json=(body,status=200)=>Response.json(body,{status,headers:{'cache-control':'private, no-store'}});
const uid=x=>typeof x==='string'&&/^[0-9]{1,24}$/.test(x);
const name=x=>typeof x==='string'&&x.trim()&&x.length<=150;
export const metricKeys=['power','playerMaxPower','buildingPower','sciencePower','armyPower','heroPower','tankPower','migratePower','armyKill'];
const localDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit'});
export function pairs(scans) {
 const result=new Map();
 const byDate=new Map();
 for (const s of scans) {
  const day=localDay.format(new Date(s.captured_at));
  const entries=new Map();
  byDate.set(s.captured_at,entries);
  for(const row of JSON.parse(s.rows_json)){
   entries.set(row.uid,{...row,day,date:s.captured_at});
   const list=result.get(row.uid)||[];
   if(list.length<2&&!list.some(x=>x.day===day))list.push({...row,day,date:s.captured_at});
   result.set(row.uid,list);
  }
 }
 for(const [uid,list] of result){
  const latest=list[0];
  if(latest.baselineAt){
   const baseline=byDate.get(latest.baselineAt)?.get(uid);
   result.set(uid,baseline?[latest,baseline]:[latest]);
  }
 }
 return result;
}
export const tier=p=>p>270e6?'Elite':p>160e6?'Advanced':p>60e6?'Intermediate':'Regular';
export async function power(request,env,ctx,portal) {
 const admin=new URL(request.url).pathname.startsWith('/api/admin/');
 const auth=await portal.fetch(new Request(new URL('/api/auth/me',request.url),{headers:request.headers}),env,ctx);
 const user=auth.ok?(await auth.json()).user:null;
 if(!user||user.isGuest||(admin&&!user.isAdmin))return json({error:'Access denied.'},403);
 if(request.method==='GET'){
  const roster=(await env.DB.prepare('SELECT uid,name,status FROM power_roster ORDER BY name').all()).results;
  const scans=(await env.DB.prepare('SELECT * FROM power_scans ORDER BY captured_at DESC LIMIT 24').all()).results;
  const history=pairs(scans);
  const approved=roster.filter(r=>r.status==='member');
  const rows=approved.map(r=>{
   const [current,previous]=history.get(r.uid)||[];
   return {name:r.name,power:current?.power??null,from:previous?.date??null,to:current?.date??null,
    change:current&&previous?current.power-previous.power:null};
  }).sort((a,b)=>(b.power??-1)-(a.power??-1)||a.name.localeCompare(b.name));
  rows.forEach((r,i)=>{r.rank=r.power===null?null:i&&r.power===rows[i-1].power?rows[i-1].rank:i+1;r.tier=r.power===null?null:tier(r.power);});
  const identity=user.publicId?await env.DB.prepare('SELECT uid FROM players WHERE public_id=?').bind(user.publicId).first():null;
  const member=approved.find(r=>r.uid===identity?.uid);
  const point=(date,r)=>({date,metrics:{...(r.metrics||{}),migratePower:r.power}});
  const own=member?(history.get(member.uid)||[]).map(r=>point(r.date,r)):[];
  const trend=member&&!admin?scans.slice().reverse().flatMap(s=>{
   const r=JSON.parse(s.rows_json).find(r=>r.uid===member.uid);
   return r?[point(s.captured_at,r)]:[];
  }):[];
  const tracking=await env.DB.prepare('SELECT MIN(captured_at) AS started FROM power_scans').first();
  return json({rows,own,trend,trackingSince:tracking?.started??null,pinned:approved.some(r=>history.get(r.uid)?.[0]?.baselineAt),ownName:member?.name??null,dates:[...new Map(scans.map(s=>[localDay.format(new Date(s.captured_at)),s.captured_at])).keys()].slice(0,2),...(admin?{roster}:{})});
 }
 if(!admin||request.method!=='POST'||request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Request not allowed.'},403);
 let body;
 try{const raw=await request.text();if(raw.length>600000)throw Error();body=JSON.parse(raw);}catch{return json({error:'Invalid or oversized JSON.'},400);}
 const jobs=[];
 if(body?.roster!==undefined){
  if(!Array.isArray(body.roster)||body.roster.length>150||body.roster.some(r=>!uid(r?.uid)||!name(r.name)||!['member','farm','removed','pending'].includes(r.status))||new Set(body.roster.map(r=>r.uid)).size!==body.roster.length)return json({error:'Invalid roster.'},422);
  for(const r of body.roster)jobs.push(env.DB.prepare('INSERT INTO power_roster VALUES(?,?,?) ON CONFLICT(uid) '+(body.scans?'DO NOTHING':'DO UPDATE SET name=excluded.name,status=excluded.status')).bind(r.uid,r.name,r.status));
 }
 if(body?.scans!==undefined){
  if(!Array.isArray(body.scans)||body.scans.length>12)return json({error:'Invalid scans.'},422);
  for(const s of body.scans){
   if(typeof s?.date!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(s.date)||!Number.isFinite(Date.parse(s.date))||!Array.isArray(s.rows)||!s.rows.length||s.rows.length>150||s.rows.some(r=>!uid(r?.uid)||!Number.isSafeInteger(r.power)||r.power<0)||new Set(s.rows.map(r=>r.uid)).size!==s.rows.length)return json({error:'Invalid scan date or player rows.'},422);
   jobs.push(env.DB.prepare('INSERT INTO power_scans VALUES(?,?) ON CONFLICT(captured_at) DO UPDATE SET rows_json=excluded.rows_json').bind(new Date(s.date).toISOString(),JSON.stringify(s.rows.map(({uid,power,metrics,baselineAt})=>({uid,power,...(typeof baselineAt==='string'&&Number.isFinite(Date.parse(baselineAt))&&Date.parse(baselineAt)<Date.parse(s.date)?{baselineAt:new Date(baselineAt).toISOString()}:{}),metrics:Object.fromEntries(metricKeys.filter(k=>Number.isSafeInteger(metrics?.[k])&&metrics[k]>=0).map(k=>[k,metrics[k]]))})))));
  }
 }
 if(!jobs.length)return json({error:'Nothing to save.'},422);
 await env.DB.batch(jobs);
 return json({ok:true});
}
