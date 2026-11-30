const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>n==null?'—':n.toLocaleString('en-CA');
const metrics={migratePower:'Migration power',power:'Total power',playerMaxPower:'Max power',armyKill:'Kills',buildingPower:'Building power',sciencePower:'Science power',armyPower:'Army power',heroPower:'Hero power',tankPower:'Tank power'};
const date=d=>d?new Date(d.length===10?d+'T20:00:00Z':d).toLocaleDateString('en-CA',{timeZone:'America/Vancouver',dateStyle:'medium'}):'';
const delta=n=>n==null?'—':(n>0?'+':'')+num(n);
const growthBadge=n=>{
 const [tone,icon,label]=n==null?['neutral','—','No comparison']:n>0?['up','↑','Increase']:n<0?['down','↓','Decrease']:['neutral','→','No change'];
 return '<span class="power-change '+tone+'" aria-label="'+label+(n==null?'':': '+delta(n))+'"><span aria-hidden="true">'+icon+'</span> '+(n==null?label:delta(n))+'</span>';
};
const range=(a,b)=>a&&b?date(a)+' → '+date(b):b?'Only '+date(b):'No scan';
const chartDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',year:'numeric',month:'2-digit',day:'2-digit'});
const shortDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Vancouver',month:'short',day:'numeric'});
const compact=new Intl.NumberFormat('en-CA',{notation:'compact',maximumSignificantDigits:4});
export function weeklyPoints(points,key){
 const weeks=new Map();
 for(const p of points){
  const value=p.metrics[key], time=Date.parse(p.date);
  if(!Number.isFinite(value)||!Number.isFinite(time))continue;
  const day=Date.parse(chartDay.format(new Date(time))+'T00:00:00Z');
  const offset=(new Date(day).getUTCDay()+3)%7-3;
  const week=day-offset*86400000, distance=Math.abs(offset), old=weeks.get(week);
  if(!old||distance<old.distance||(distance===old.distance&&time>old.time))weeks.set(week,{p,distance,time});
 }
 return [...weeks.values()].sort((a,b)=>a.time-b.time).map(x=>x.p);
}
export function trendChart(points,key){
 const series=weeklyPoints(points,key);
 if(!series.length)return '<p class="muted">No saved readings for this stat.</p>';
 const values=series.map(p=>p.metrics[key]), min=Math.min(...values),max=Math.max(...values);
 const start=Date.parse(series[0].date), end=Date.parse(series.at(-1).date);
 const xy=series.map((p,i)=>[start===end?202:60+284*(Date.parse(p.date)-start)/(end-start),min===max?78:142-128*(values[i]-min)/(max-min)]);
 const ticks=min===max?[[78,min]]:[[14,max],[78,(min+max)/2],[142,min]];
 const dates=series.length===1?[0]:series.length===2?[0,1]:[0,Math.floor((series.length-1)/2),series.length-1];
 return '<svg viewBox="0 0 370 174" role="img" aria-label="'+metrics[key]+' over '+series.length+' weekly scans">'+
  ticks.map(([y,v])=>'<path class="power-chart-grid" d="M60 '+y+'H344"/><text x="54" y="'+(y+4)+'" text-anchor="end">'+compact.format(v)+'</text>').join('')+
  '<path class="power-chart-grid" d="M60 14V142H344"/>'+
  '<polyline class="power-chart-line" points="'+xy.map(p=>p.join(',')).join(' ')+'"/>'+
  xy.map(([x,y],i)=>'<circle cx="'+x+'" cy="'+y+'" r="4"><title>'+date(series[i].date)+': '+num(values[i])+'</title></circle>').join('')+
  dates.map(i=>'<text x="'+xy[i][0]+'" y="163" text-anchor="'+(dates.length===1?'middle':i===0?'start':i===series.length-1?'end':'middle')+'">'+shortDay.format(new Date(series[i].date))+'</text>').join('')+'</svg>'+
  '<p class="muted">'+range(series.length>1?series[0].date:null,series.at(-1).date)+' · '+series.length+(series.length===1?' weekly scan':' weekly scans')+'</p>'+
  '<details><summary>Scan values</summary><ul>'+series.map((p,i)=>'<li>'+date(p.date)+': <strong>'+num(values[i])+'</strong></li>').join('')+'</ul></details>';
}
async function api(path,body){
 const r=await fetch(path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to load Power.');return data;
}
export async function renderPower(main){
 main.innerHTML='<section class="page-head"><div><h1>Power Rankings</h1><p>Migration power and recent growth</p></div></section><section class="panel section" data-power>Loading…</section>';
 const panel=main.querySelector('[data-power]');
 try{
 const data=await api('/api/power');
 if(!panel.isConnected)return;
 panel.classList.add('power-panel');
 panel.innerHTML='<div class="panel-head power-tabs" role="group" aria-label="Power view"><button class="btn btn-secondary" type="button" data-view="rank"><span aria-hidden="true">≡</span> Rankings</button><button class="btn btn-secondary" type="button" data-view="growth"><span aria-hidden="true">↗</span> Growth</button></div><p class="muted power-range" data-dates></p><div class="table-wrap" data-table></div>';
 const table=panel.querySelector('[data-table]');
 function draw(growth){
  for(const b of panel.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String((b.dataset.view==='growth')===growth));
  const [current,previous]=data.own;
  panel.querySelector('[data-dates]').textContent=growth?range(previous?.date,current?.date):data.trackingSince?'Tracking growth since '+date(data.trackingSince):'No scans uploaded yet.';
  if(growth){
   table.innerHTML=current?'<section class="power-growth"><h2>'+esc(data.ownName)+'</h2><div class="power-grid">'+Object.entries(metrics).map(([key,label])=>{
    const now=current.metrics[key], before=previous?.metrics[key];
    return '<button type="button" class="card power-stat" data-stat="'+key+'" aria-haspopup="dialog"><span class="metric-label">'+label+'</span><strong>'+num(now)+'</strong>'+growthBadge(now==null||before==null?null:now-before)+'<span class="power-chart-link">View trend ↗</span></button>';
   }).join('')+'</div><dialog class="card power-dialog" aria-labelledby="power-chart-title"><form method="dialog"><button class="btn btn-secondary" autofocus>Close</button></form><h3 id="power-chart-title"></h3><div data-chart></div></dialog></section>':'<p class="power-range">No power history is linked to your player account.</p>';
   const dialog=table.querySelector('dialog');
   for(const card of table.querySelectorAll('[data-stat]'))card.onclick=()=>{
    const key=card.dataset.stat;
    dialog.querySelector('h3').textContent=metrics[key]+' trend';
    dialog.querySelector('[data-chart]').innerHTML=trendChart(data.trend?.length?data.trend:[...data.own].reverse(),key);
    dialog.showModal();
   };
   return;
  }
  table.innerHTML=data.rows.length?'<table class="responsive-table power-rankings"><thead><tr><th>Rank</th><th>Player</th><th>Tier</th><th class="numeric">Migration Power</th><th class="numeric">Change</th></tr></thead><tbody>'+data.rows.map(r=>'<tr><td data-label="Rank" class="rank-cell">'+ (r.rank==null?"—":"#"+num(r.rank)) +'</td><td data-label="Player" class="player-cell"><div class="power-player"><strong>'+esc(r.name)+'</strong></div></td><td class="power-tier-cell">'+(r.tier?'<span class="duel-result-badge power-tier '+r.tier.toLowerCase()+'">'+r.tier+'</span>':'—')+'</td><td data-label="Migration Power" class="numeric">'+num(r.power)+'</td><td data-label="Change" class="numeric">'+ (r.change>0?'<span class="power-rank-up">'+delta(r.change)+'</span>':delta(r.change)) +'</td></tr>').join('')+'</tbody></table>':'<p class="power-range">No approved players yet.</p>';
 }
 draw(false);for(const b of panel.querySelectorAll('[data-view]'))b.onclick=()=>draw(b.dataset.view==='growth');
 const me=await api('/api/auth/me');if(!me.user?.isAdmin||!panel.isConnected)return;
 const admin=document.createElement('section');admin.className='card section power-admin';panel.after(admin);
 admin.innerHTML='<details><summary class="panel-title">Manage roster and upload power</summary><p>Upload a reviewed roster and scans, or a local alliance-power.json snapshot. Imports do not grant sign-in access.</p><input class="input" type="file" accept=".json" aria-label="Power import file"><button class="btn btn-primary" type="button" data-upload>Upload</button><p role="status"></p><div class="power-roster" data-roster></div></details>';
 const status=admin.querySelector('[role=status]');
 const refresh=async()=>{const {roster}=await api('/api/admin/power');const dest=admin.querySelector('[data-roster]');dest.replaceChildren();for(const r of roster){const row=document.createElement('p'),label=document.createElement('label'),select=document.createElement('select');select.className='select';label.textContent=r.name+' ';for(const k of ['member','farm','removed','pending'])select.add(new Option(k,k,false,r.status===k));label.append(select);row.append(label);const save=document.createElement('button');save.className='btn btn-secondary';save.textContent='Save';save.onclick=async()=>{save.disabled=true;try{await api('/api/admin/power',{roster:[{...r,status:select.value}]});status.textContent='Roster saved. Reload to update rankings.';}catch(e){status.textContent=e.message;}finally{save.disabled=false;}};row.append(save);dest.append(row);}};
 admin.querySelector('[data-upload]').onclick=async e=>{e.target.disabled=true;try{const file=admin.querySelector('input').files[0];if(!file||file.size>2000000)throw Error('Choose a JSON file under 2 MB.');let body=JSON.parse(await file.text());if(body.dataset==='own_alliance_power'){if(body.configuredAllianceId!=='0beb659cf5274a96952d91401ae41698')throw Error('Select a 36C snapshot.');const approved=new Set((await api('/api/admin/power')).roster.filter(r=>r.status==='member').map(r=>r.uid));body={scans:[{date:new Date(body.capturedAt).toISOString(),rows:body.members.filter(r=>approved.has(r.uid)&&!r.membershipMismatch&&Number.isSafeInteger(r.metrics?.migratePower)).map(r=>({uid:r.uid,power:r.metrics.migratePower,metrics:r.metrics}))}]};}await api('/api/admin/power',body);status.textContent='Saved. Reload to update rankings.';await refresh();}catch(e){status.textContent=e.message;}finally{e.target.disabled=false;}};
 await refresh();
 }catch(e){if(panel.isConnected)panel.textContent=e.message;}
}
