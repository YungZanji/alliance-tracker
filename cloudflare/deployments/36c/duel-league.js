import {leaguePrefix} from './duel-rules.mjs';
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const OWN = '0beb659cf5274a96952d91401ae41698';
export function opponentStages(teams) {
  const ordered=[...teams].sort((a,b)=>a.league_position-b.league_position);
  const own=ordered.findIndex(t=>t.alliance_id===OWN);
  if(ordered.length!==16||own<0)return [];
  return [1,2,4,8].map((size,index)=>{
    const start=Math.floor(own/size)*size;
    const other=start%(size*2)===0?start+size:start-size;
    return {week:index+1,teams:ordered.slice(other,other+size)};
  });
}
export function roundHistory(team) {
 const raw=String(team?.round_result||'').trim();
 if(!raw)return [];
 const parts=raw.split(';');
 return parts.length<=4&&parts.every(p=>p==='0'||p==='1')?parts.map(Number):[];
}
export function titleStatus(team,week) {
 const history=roundHistory(team);
 if(history.slice(0,week).includes(0))return 'eliminated';
 if(history.length>=week)return 'advanced';
 return 'pending';
}
export function cardState(team,week,ownHistory,currentId) {
 const history=roundHistory(team);
 const defeated=ownHistory.length>=week&&ownHistory.slice(0,week).every(x=>x===1)&&history.length>=week&&history.slice(0,week-1).every(x=>x===1)&&history[week-1]===0;
 if(defeated)return {kind:'defeated',label:'✓ Defeated by 36C'};
 if(team.alliance_id===currentId)return {kind:'current',label:'⚔ Current opponent'};
 if(titleStatus(team,week)==='eliminated')return {kind:'out',label:'× Eliminated'};
 return {kind:'contender',label:'◆ Potential opponent'};
}
export function leagueTitle(league,id) {
  const group=league?.weekCatalog?.find(w=>w.cycle===id && w.leagueGroup)?.leagueGroup;
  return leaguePrefix(group || (league?.cycleId===id ? league.group : null))+leagueDates(id);
}
export function leagueDates(start) {
  const date=new Date(start+'T00:00:00Z');
  if(!Number.isFinite(+date))return start;
  const format=new Intl.DateTimeFormat('en',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
  return format.format(date)+' – '+format.format(new Date(+date+27*86400000));
}
function titleDraw(league) {
  if (!league.openingAvailable) return '';
  const field=[...league.teams].sort((a,b)=>a.league_position-b.league_position);
  const records=new Map(league.latestTeams.map(t=>[t.alliance_id,roundHistory(t)]));
  const rounds=[];
  for (let week=0,slots=field; week<4; week++) {
    const lines=[],winners=[];
    for(let i=0;i<slots.length;i+=2) {
      const a=slots[i],b=slots[i+1];
      const x=records.get(a?.alliance_id)?.[week],y=records.get(b?.alliance_id)?.[week];
      const winner=a && b && x+y===1 ? (x===1?a:b) : null;
      winners.push(winner);
      const label=t=>{
        if(!t)return '<div class="draw-team muted">TBD</div>';
        const result=!winner?'':winner===t?'win':'loss';
        const mark=result?'<span aria-label="'+(result==='win'?'Won':'Lost')+'">'+(result==='win'?'✓':'×')+'</span>':'';
        return `<div class="draw-team ${result}"><strong>${escapeHTML(t.alliance_abbr)}</strong>${mark}<small>State ${Number(t.server_id)}</small></div>`;
      };
      lines.push(`<div class="draw-slot"><div class="draw-pair">${label(a)}${label(b)}</div></div>`);
    }
    rounds.push(`<section><h3>Week ${week+1} · ${['Round of 16','Quarterfinal','Semifinal','Final'][week]}</h3><div class="draw-matches">${lines.join('')}</div></section>`);
    slots=winners;
  }
  return `<details class="league-panel"><summary>All 16 alliances · Title bracket</summary>
    <div class="draw-scroll" tabindex="0" role="region" aria-label="Championship bracket, scroll horizontally for later rounds"><div class="draw-grid">${rounds.join('')}</div></div></details>`;
}
function finalScores(rows) {
  if(!rows?.length)return '';
  return `<details class="league-panel"><summary>Final in-game standings · ${rows.length} players</summary>
    <p>Game ranks and league points from the last Week 4 ranking capture. Save-week adjustments apply separately to contribution.</p>
    <label>Find player <input class="input" type="search" data-final-player maxlength="80" style="width:100%"></label>
    <div style="overflow:auto;max-height:52vh;margin-top:10px"><table style="width:100%;min-width:0;font-variant-numeric:tabular-nums">
    <thead><tr><th>Rank</th><th>Player</th><th>Points</th></tr></thead><tbody>${rows.map(row=>
      `<tr><td>${Number(row.position)}</td><td style="white-space:normal;overflow-wrap:anywhere">${escapeHTML(row.name)}</td><td style="text-align:right">${Number(row.score).toLocaleString('en-US')}</td></tr>`).join('')}</tbody></table></div></details>`;
}
function leagueHistory(league,history) {
  const list=league.cycles||[];
  const select=list.length?`<label style="display:grid;gap:6px;margin:14px auto;max-width:390px">League history
    <select class="select" style="width:100%;min-width:0" data-league-cycle>${list.map((id,i)=>
    `<option value="${escapeHTML(id)}" ${league.cycleId===id?'selected':''}>${i?'':'Latest · '}${escapeHTML(leagueTitle(league,id))}</option>`).join('')}</select></label>`:'';
  const games=(league.matches||[]).filter(m=>history.length || m.cycle_week!==1).map(m=>{
    const outcome=history[m.cycle_week-1];
    return `<div class="league-result ${outcome===1?'win':outcome===0?'loss':''}" >
      <small>Week ${Number(m.cycle_week)} · ${outcome===1?'Won':outcome===0?'Lost':'Pending'}</small>
      <div><strong>${escapeHTML(m.opponent_abbr)}</strong> · State ${escapeHTML(m.opponent_state)}</div>
      <small>${escapeHTML(m.opponent_name)}</small></div>`;
  }).join('');
  return select+(games?`<section aria-label="36C opponents" class="league-results">${games}</section>`:'');
}
export function leagueMarkup(league) {
  const stages=opponentStages(league.teams||[]);
  const current=new Map((league.latestTeams||[]).map(t=>[t.alliance_id,t]));
  const ownHistory=roundHistory(current.get(OWN));
  const wins=ownHistory.includes(0)?0:ownHistory.length;
  const next=stages[wins]?.teams.filter(t=>{const h=roundHistory(current.get(t.alliance_id));return h.length>=wins&&!h.slice(0,wins).includes(0);})||[];
  const nextLabel=ownHistory.includes(0)?'36C is outside the title path':wins===4?'36C won the league':next.length===1?'Current opponent: '+next[0].alliance_abbr:next.length>1?'Next opponent: awaiting results':'';
  const currentId=!ownHistory.includes(0)&&next.length===1?next[0].alliance_id:null;
  return `<header class="league-heading"><div class="eyebrow">36C · STATE 261</div><h1>Duel League</h1>${leagueHistory(league,ownHistory)}${finalScores(league.standings)}${titleDraw(league)}${nextLabel?`<div class="league-matchup"><span class="league-matchup-label">${currentId?'CURRENT MATCHUP':'LEAGUE RESULT'}</span><strong aria-label="${escapeHTML(nextLabel)}">${currentId?'36C <span aria-hidden="true">vs</span> '+escapeHTML(next[0].alliance_abbr):escapeHTML(nextLabel)}</strong><p>${currentId?'State '+escapeHTML(next[0].server_id)+' · '+escapeHTML(next[0].alliance_name):''}</p></div>`:''}${league.group?`<p class="muted">Group ${escapeHTML(league.group.replaceAll('_','-'))}${ownHistory.length?' · '+ownHistory.length+' completed round'+(ownHistory.length===1?'':'s'):''}</p>`:''}</header>
    ${!stages.length?'<div class="empty">Waiting for a complete week-one league capture to establish the opening bracket.</div>':`<div class="league-path">${stages.map(stage=>`<section class="league-stage ${stage.week<=wins?'round-complete':stage.week===wins+1?'round-current':'round-future'}"><div class="league-stage-head"><h2><span class="league-round-number">${stage.week}</span> ${['Opening Match','Quarterfinal','Semifinal','Final'][stage.week-1]}</h2><span>${stage.teams.length===1?'Opening opponent':stage.teams.filter(t=>titleStatus(current.get(t.alliance_id)||t,stage.week)!=='eliminated').length+' contenders remaining'}</span></div><div class="league-candidates">${[...stage.teams].sort((a,b)=>(titleStatus(current.get(a.alliance_id)||a,stage.week)==='eliminated')-(titleStatus(current.get(b.alliance_id)||b,stage.week)==='eliminated')).map(seed=>{
      const team=current.get(seed.alliance_id)||seed;
      const visual=cardState(team,stage.week,ownHistory,currentId);
      return `<article class="league-team card-${visual.kind}"><div class="league-team-top"><strong>${escapeHTML(team.alliance_abbr)}</strong><span>State ${escapeHTML(team.server_id)}</span></div><p>${escapeHTML(team.alliance_name)}</p><span class="league-team-status">${visual.label}</span></article>`;
    }).join('')}</div></section>`).join('<div class="league-connector" aria-hidden="true">↓</div>')}</div>`}`;
}
export async function renderDuelLeague(main,cycle='') {
  main.innerHTML='<section class="card league-page"><h1>Duel League</h1><p role="status">Loading league…</p></section>';
  const host=main.firstElementChild;
  try{
    const response=await fetch('/api/duel/league'+(cycle?'?cycle='+encodeURIComponent(cycle):''),{credentials:'same-origin',cache:'no-store'});
    let data={};try{data=await response.json();}catch{}
    if(!response.ok||data.ok===false)throw new Error(data.error||'League data is temporarily unavailable.');
    if(host.isConnected){
      host.innerHTML=leagueMarkup(data);
      host.querySelector('[data-final-player]')?.addEventListener('input',event=>{
        const needle=event.target.value.trim().toLowerCase();
        for(const row of host.querySelectorAll('tbody tr'))row.hidden=!row.cells[1].textContent.toLowerCase().includes(needle);
      });
      host.querySelector('[data-league-cycle]')?.addEventListener('change',event=>renderDuelLeague(main,event.target.value));
    }
  }catch(error){
    if(host.isConnected){host.innerHTML=`<h1>Duel League</h1><p role="alert">${escapeHTML(error.message)}</p><button type="button" class="btn">Retry</button>`;host.querySelector('button').onclick=()=>renderDuelLeague(main,cycle);}
  }
}
