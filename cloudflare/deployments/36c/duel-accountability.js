import {isSave,trackedWeek,leaguePrefix} from './duel-rules.mjs';

const names = ['Tank','Build','Science','Hero','Holistic Growth','Enemy Buster'];
const fmt = n => n == null ? '—' : n.toLocaleString('en-US');
const states = {
  issued:'New ×3', held:'Carried ×3', waiting:'Awaiting score', pending:'Below ×3 so far',
  missed:'Missed ×3', met:'Met ×3'
};
const open = ['issued','held','waiting','pending','missed'];

export function reviewRows(data) {
  return data.players.flatMap(player => player.targets.map((t,index)=>{
    const score = player.playerDayScoresAvailable?.[index] === false ? null : player.dayScores[index];
    const status = t.status==='issued' && t.prior ? 'held' : t.status === 'pending' && score == null ? 'waiting' : t.status;
    const gap = ['pending','missed','met'].includes(status) ? Math.max(0,t.target-score) : null;
    return {...t,status,gap,index,score,id:player.publicId,name:player.name,owed:open.includes(status)};
  }).filter(r=>r.score!=null || r.status)).sort((a,b)=>
    (b.gap || 0)-(a.gap || 0) || (b.target || 0)-(a.target || 0) || (b.score || 0)-(a.score || 0));
}
const people = rows => new Set(rows.map(r=>r.id)).size;
const period = w => {
  const start = Date.parse(w.cycle)+7*(w.week-1)*86400000;
  const date = offset => new Date(start+offset*86400000).toLocaleDateString('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
  return leaguePrefix(w.leagueGroup)+date(1)+' – '+date(6)+' · W'+w.week+(w.opponent?' · '+w.opponent:'');
};

export async function renderAccountability(main,api,esc) {
  const host = document.createElement('section');
  host.className='duel-review';
  host.innerHTML=`<div class="eyebrow">36C · Leadership</div><h1>Duel Accountability</h1>
    <div class="review-controls"><label>Match week<select class="select" data-week></select></label>
    <button class="btn" data-current>Latest week</button><button class="btn" data-reload>Refresh</button></div>
    <p role="status">Loading weeks…</p><div data-report hidden>
    <div class="review-summary"></div><div class="review-days"></div>
    <div class="review-controls">
    <label>Show<select class="select" data-filter>
      <option value="owed">All outstanding ×3</option><option value="missed">Missed ×3 · final</option>
      <option value="pending">Below ×3 · in progress</option><option value="waiting">Awaiting score</option>
      <option value="held">Carried ×3</option><option value="issued">New ×3</option>
      <option value="over">Over save cap</option><option value="met">Met ×3</option><option value="all">All scores</option>
    </select></label><label>Find player<input type="search" class="input" placeholder="Player name" data-search></label>
    <button class="btn" data-all>All six days</button></div>
    <p data-count aria-live="polite"></p><div class="panel" data-list></div>
    <p class="muted">Tracking starts with VaLK. The highest red score sets the ×3 minimum for the next push of that day type. A save or free day carries it forward. A final miss stays in that week’s record. Missing scores never count as failures.</p></div>`;
  main.replaceChildren(host);
  const find = sel => host.querySelector(sel);
  const week=find('[data-week]'),filter=find('[data-filter]'),search=find('[data-search]');
  const report=find('[data-report]'),status=find('[role=status]');
  let weeks=[],day=-1,rows=[],version=0;
  function draw(){
    const q=search.value.trim().toLowerCase();
    const visible=rows.filter(r=>(day===-1||day===r.index) && r.name.toLowerCase().includes(q) &&
      (filter.value==='all'||(filter.value==='owed'?r.owed:filter.value==='over'?r.over:r.status===filter.value)));
    for(const button of host.querySelectorAll('[data-day]'))button.setAttribute('aria-pressed',String(+button.dataset.day===day));
    find('[data-all]').setAttribute('aria-pressed',String(day===-1));
    find('[data-count]').textContent=(names[day]||'All six days')+' · '+people(visible)+' players · '+visible.length+' entries';
    find('[data-list]').innerHTML=visible.length?visible.map(r=>{
      const origin=r.prior || (r.status==='issued'?{...weeks[week.selectedIndex],score:r.score}:null);
      const savedOn=origin && new Date(Date.parse(origin.cycle)+(7*(origin.week-1)+r.index+1)*86400000);
      const matchup=origin && weeks.find(w=>w.cycle===origin.cycle && w.week===origin.week);
      const source=origin ? 'Week '+origin.week+(matchup?.opponent?' vs '+esc(matchup.opponent):'')+
        ' · '+savedOn.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}) : '';
      return `<article class="review-row">
        <div><strong>${esc(r.name)}</strong><small>${names[r.index]}</small></div>
        <div><small>Save day score</small>${fmt(origin?.score)}<small>${source}</small></div>
        <div><small>Selected day score</small>${fmt(r.score)}${r.over?'<small class="review-'+r.color+'">+'+fmt(r.over)+' over cap</small>':''}</div>
        <div><small>×3 target</small>${fmt(r.target)}</div>
        <div><strong class="review-pill review-${r.status || r.color}">${states[r.status] || r.label || 'No ×3'}</strong>
        <small>${r.gap ? fmt(r.gap)+' short' : r.status==='held'||r.status==='issued'?'Next '+names[r.index]+' push':''}</small></div>
      </article>`;
    }).join(''):'<div class="empty">No matching scores or requirements.</div>';
  }
  async function load(refresh=false,latest=false){
    const token=++version;
    status.textContent='Loading scores…';
    report.hidden=true;
    try{
      if(refresh){
        const catalog=await api('/api/admin/duel-accountability?catalog=1');
        if(token!==version||!host.isConnected)return;
        const previous=week.value;
        weeks=catalog.weeks.filter(w=>trackedWeek(w.cycle,w.week));
        week.replaceChildren(...weeks.map(w=>new Option(period(w),w.cycle+'/'+w.week)));
        if(!latest && weeks.some(w=>w.cycle+'/'+w.week===previous))week.value=previous;
        if(!weeks.length)throw Error('No Duel weeks have been synced.');
      }
      const w=weeks[week.selectedIndex];
      const data=await api('/api/admin/duel-accountability?cycle='+encodeURIComponent(w.cycle)+'&week='+w.week);
      if(token!==version||!host.isConnected)return;
      rows=reviewRows(data);
      status.textContent=data.recorded?'':'No player scores synced for this week yet. Only prior obligations are shown.';
      find('.review-summary').innerHTML=[['Players owing',people(rows.filter(r=>r.owed))],['New ×3',rows.filter(r=>r.status==='issued').length],
        ['Below so far',rows.filter(r=>r.status==='pending').length],['Final misses',rows.filter(r=>r.status==='missed').length]]
        .map(([label,n])=>'<div><small>'+label+'</small><strong>'+n+'</strong></div>').join('');
      find('.review-days').innerHTML=data.dayTargets.map((rule,i)=>{
        const group=rows.filter(r=>r.index===i);
        const summary=isSave(rule)?group.filter(r=>r.over).length+' over cap':
          rule.mode==='free'?'Unrestricted':group.some(r=>r.score!=null)?group.filter(r=>r.status==='missed').length+' missed':'No scores yet';
        return `<button type="button" data-day="${i}">${names[i]}<small><span class="review-pill">${esc(rule.label||'PUSH')}</span></small><strong>${group.filter(r=>r.owed).length} owing</strong><small>${summary}</small></button>`;
      }).join('');
      draw();
      report.hidden=false;
    }catch(e){if(token===version)status.textContent=e.message;}
  }
  find('.review-days').onclick=e=>{const button=e.target.closest('[data-day]');if(button){day=+button.dataset.day;draw();}};
  find('[data-all]').onclick=()=>{day=-1;draw();};
  find('[data-current]').onclick=()=>{week.selectedIndex=0;day=-1;filter.value='owed';search.value='';load(true,true);};
  find('[data-reload]').onclick=()=>load(true);
  week.onchange=()=>load();
  filter.onchange=search.oninput=draw;
  await load(true);
}
