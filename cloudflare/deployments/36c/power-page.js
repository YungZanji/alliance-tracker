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
  const sunday=Date.parse((p.gameSunday||'')+'T00:00:00Z');
  const official=Number.isFinite(sunday);
  const week=official?sunday:day-offset*86400000, distance=official?-1:Math.abs(offset), old=weeks.get(week);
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
 return '<svg viewBox="0 0 370 174" role="group" aria-label="'+metrics[key]+' over '+series.length+' weekly scans">'+
  ticks.map(([y,v])=>'<path class="power-chart-grid" d="M60 '+y+'H344"/><text x="54" y="'+(y+4)+'" text-anchor="end">'+compact.format(v)+'</text>').join('')+
  '<path class="power-chart-grid" d="M60 14V142H344"/>'+
  '<polyline class="power-chart-line" points="'+xy.map(p=>p.join(',')).join(' ')+'"/>'+
  xy.map(([x,y],i)=>{
   const detail=date(series[i].date)+': '+num(values[i])+' · '+(i?delta(values[i]-values[i-1])+' since previous point':'First reading');
   return '<g class="power-point" role="button" tabindex="0" data-reading="'+esc(detail)+'" aria-label="'+esc(detail)+'" aria-pressed="false"><circle class="power-point-hit" cx="'+x+'" cy="'+y+'" r="11"/><circle cx="'+x+'" cy="'+y+'" r="4"><title>'+esc(detail)+'</title></circle></g>';
  }).join('')+
  dates.map(i=>'<text x="'+xy[i][0]+'" y="163" text-anchor="'+(dates.length===1?'middle':i===0?'start':i===series.length-1?'end':'middle')+'">'+shortDay.format(new Date(series[i].date))+'</text>').join('')+'</svg><p class="power-chart-reading" data-reading-output role="status">Select a point to see its value and change.</p>'+
  '<p class="muted">'+range(series.length>1?series[0].date:null,series.at(-1).date)+' · '+series.length+(series.length===1?' weekly scan':' weekly scans')+'</p>'+
  '<details><summary>Scan values</summary><ul>'+series.map((p,i)=>'<li>'+date(p.date)+': <strong>'+num(values[i])+'</strong></li>').join('')+'</ul></details>';
}
async function api(path,body){
 const r=await fetch(path,body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{cache:'no-store'});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Unable to load Power.');return data;
}
export async function renderPower(main){
 main.innerHTML='<section class="page-head"><div><h1>Power Rankings</h1><p>Migration power and recent growth</p></div></section><section class="panel section" data-power><div class="empty power-loading" role="status">Loading power rankings…</div></section>';
 const panel=main.querySelector('[data-power]');
 try{
 const data=await api('/api/power');
 if(!panel.isConnected)return;
 panel.classList.add('power-panel');
 panel.innerHTML='<div class="panel-head power-tabs" role="group" aria-label="Power view"><button class="btn btn-secondary" type="button" data-view="rank"><span aria-hidden="true">≡</span> Rankings</button><button class="btn btn-secondary" type="button" data-view="growth"><span aria-hidden="true">↗</span> My Growth History</button><button class="btn btn-secondary power-jump" type="button" data-jump hidden>Jump to My Rank</button></div><p class="muted power-range" data-dates></p><div class="table-wrap" data-table></div>';
 const table=panel.querySelector('[data-table]');
 const jump=panel.querySelector('[data-jump]');
 const hasRank=data.rows.some(r=>r.isMine&&r.rank!=null);
 function draw(growth){
  jump.hidden=growth||!hasRank;
  for(const b of panel.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String((b.dataset.view==='growth')===growth));
  const [current,previous]=data.own;
  panel.querySelector('[data-dates]').textContent=growth?range(previous?.date,current?.date):data.trackingSince?'Tracking growth since '+date(data.trackingSince):'No scans uploaded yet.';
  if(growth){
   table.innerHTML=current?'<section class="power-growth"><h2>'+esc(data.ownName)+'</h2><div class="power-grid">'+Object.entries(metrics).map(([key,label])=>{
    const now=current.metrics[key], before=previous?.metrics[key];
    const formatted = num(now);
    return '<button type="button" class="card power-stat" data-stat="'+key+'" aria-haspopup="dialog"><span class="metric-label">'+label+'</span><strong style="--power-chars:'+Math.max(8, formatted.length)+'">'+formatted+'</strong>'+growthBadge(now==null||before==null?null:now-before)+'<span class="power-chart-link">View trend ↗</span></button>';
   }).join('')+'</div><dialog class="card power-dialog" aria-labelledby="power-chart-title"><form method="dialog"><button class="btn btn-secondary" autofocus>Close</button></form><h3 id="power-chart-title"></h3><div data-chart></div></dialog></section>':'<p class="power-range">No power history is linked to your player account.</p>';
   const dialog=table.querySelector('dialog');
   for(const card of table.querySelectorAll('[data-stat]'))card.onclick=()=>{
    const key=card.dataset.stat;
    dialog.querySelector('h3').textContent=metrics[key]+' trend';
    dialog.querySelector('[data-chart]').innerHTML=trendChart(data.trend?.length?data.trend:[...data.own].reverse(),key);
    const output=dialog.querySelector('[data-reading-output]');
    const dots=[...dialog.querySelectorAll('[data-reading]')];
    for(const dot of dots){
     const select=()=>{output.textContent=dot.dataset.reading;for(const d of dots)d.setAttribute('aria-pressed',String(d===dot));};
     dot.addEventListener('click',select);
     dot.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();select();}});
    }
    dialog.showModal();
   };
   return;
  }
  table.innerHTML=data.rows.length?'<table class="responsive-table power-rankings"><thead><tr><th>Rank</th><th>Player</th><th>Tier</th><th class="numeric">Migration Power</th><th class="numeric">Latest Change</th></tr></thead><tbody>'+data.rows.map(r=>'<tr'+(r.isMine&&r.rank!=null?' data-own-rank tabindex="-1"':'')+'><td data-label="Rank" class="rank-cell">'+ (r.rank==null?"—":"#"+num(r.rank)) +'</td><td data-label="Player" class="player-cell"><div class="power-player"><strong>'+esc(r.name)+'</strong>'+(r.away?' <span class="badge badge-amber">Away</span>':'')+'</div></td><td class="power-tier-cell">'+(r.tier?'<span class="duel-result-badge power-tier '+r.tier.toLowerCase()+'">'+r.tier+'</span>':'—')+'</td><td data-label="Migration Power" class="numeric">'+num(r.power)+'</td><td data-label="Latest Change" class="numeric">'+ (r.change>0?'<span class="power-rank-up">'+delta(r.change)+'</span>':delta(r.change)) +'</td></tr>').join('')+'</tbody></table>':'<p class="power-range">No approved players yet.</p>';
 }
 jump.onclick=()=>{
  const row=table.querySelector('[data-own-rank]');
  if(!row)return;
  row.classList.add('power-rank-target');
  row.focus({preventScroll:true});
  row.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 };
 draw(false);for(const b of panel.querySelectorAll('[data-view]'))b.onclick=()=>draw(b.dataset.view==='growth');
 }catch(e){if(panel.isConnected)panel.innerHTML='<div class="empty" role="alert">'+esc(e.message)+'</div>';}
}
