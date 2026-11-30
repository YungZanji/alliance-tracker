const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>n==null?'—':n.toLocaleString('en-CA');
const colors={Elite:'#805700',Advanced:'#6934a8',Intermediate:'#175da5',Regular:'#535353'};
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
 panel.innerHTML='<div class="panel-head"><button type="button" data-view="rank">Rankings</button><button type="button" data-view="growth">Growth</button></div><p class="muted" data-dates></p><div class="table-wrap" data-table></div><div data-admin></div>';
 panel.querySelector('[data-dates]').textContent=data.dates.map(d=>new Date(d).toLocaleDateString('en-CA',{timeZone:'America/Vancouver',dateStyle:'medium'})).join(' · ')||'No scans uploaded yet.';
 function draw(growth){
  for(const b of panel.querySelectorAll('[data-view]'))b.setAttribute('aria-pressed',String((b.dataset.view==='growth')===growth));
  const rows=growth?[...data.rows].sort((a,b)=>(b.change??-Infinity)-(a.change??-Infinity)):data.rows;
  panel.querySelector('[data-table]').innerHTML=rows.length?'<table><thead><tr><th>Rank</th><th>Player</th><th>Tier</th>'+(growth?'<th>Previous</th>':'')+'<th>Migration Power</th><th>Change</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+num(r.rank)+'</td><td>'+esc(r.name)+'</td><td>'+(r.tier?'<span style="background:'+colors[r.tier]+';color:white;padding:.2em .45em;border-radius:.4em">'+r.tier+'</span>':'—')+'</td>'+(growth?'<td>'+num(r.previous)+'</td>':'')+'<td>'+num(r.power)+'</td><td>'+(r.change>0?'+':'')+num(r.change)+'</td></tr>').join('')+'</tbody></table>':'<p>No approved players yet.</p>';
 }
 draw(false);for(const b of panel.querySelectorAll('[data-view]'))b.onclick=()=>draw(b.dataset.view==='growth');
 const me=await api('/api/auth/me');if(!me.user?.isAdmin||!panel.isConnected)return;
 const admin=panel.querySelector('[data-admin]');
 admin.innerHTML='<details><summary>Manage roster and upload power</summary><p>Upload a reviewed roster and scans, or a local alliance-power.json snapshot. Imports do not grant sign-in access.</p><input type="file" accept=".json" aria-label="Power import file"><button type="button" data-upload>Upload</button><p role="status"></p><div data-roster></div></details>';
 const status=admin.querySelector('[role=status]');
 const refresh=async()=>{const {roster}=await api('/api/admin/power');const dest=admin.querySelector('[data-roster]');dest.replaceChildren();for(const r of roster){const row=document.createElement('p'),label=document.createElement('label'),select=document.createElement('select');label.textContent=r.name+' ';for(const k of ['member','farm','removed','pending'])select.add(new Option(k,k,false,r.status===k));label.append(select);row.append(label);const save=document.createElement('button');save.textContent='Save';save.onclick=async()=>{save.disabled=true;try{await api('/api/admin/power',{roster:[{...r,status:select.value}]});status.textContent='Roster saved. Reload to update rankings.';}catch(e){status.textContent=e.message;}finally{save.disabled=false;}};row.append(save);dest.append(row);}};
 admin.querySelector('[data-upload]').onclick=async e=>{e.target.disabled=true;try{const file=admin.querySelector('input').files[0];if(!file||file.size>2000000)throw Error('Choose a JSON file under 2 MB.');let body=JSON.parse(await file.text());if(body.dataset==='own_alliance_power'){if(body.configuredAllianceId!=='0beb659cf5274a96952d91401ae41698')throw Error('Select a 36C snapshot.');const approved=new Set((await api('/api/admin/power')).roster.filter(r=>r.status==='member').map(r=>r.uid));body={scans:[{date:new Date(body.capturedAt).toISOString(),rows:body.members.filter(r=>approved.has(r.uid)&&!r.membershipMismatch&&Number.isSafeInteger(r.metrics?.migratePower)).map(r=>({uid:r.uid,power:r.metrics.migratePower}))}]};}await api('/api/admin/power',body);status.textContent='Saved. Reload to update rankings.';await refresh();}catch(e){status.textContent=e.message;}finally{e.target.disabled=false;}};
 await refresh();
 }catch(e){if(panel.isConnected)panel.textContent=e.message;}
}
