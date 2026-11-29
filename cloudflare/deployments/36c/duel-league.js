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
export function leagueMarkup(league) {
  const stages=opponentStages(league.teams||[]);
  const current=new Map((league.latestTeams||[]).map(t=>[t.alliance_id,t]));
  const ownHistory=roundHistory(current.get(OWN));
  const wins=ownHistory.includes(0)?0:ownHistory.length;
  const next=stages[wins]?.teams.filter(t=>{const h=roundHistory(current.get(t.alliance_id));return h.length>=wins&&!h.slice(0,wins).includes(0);})||[];
  const nextLabel=ownHistory.includes(0)?'36C is outside the title path':wins===4?'36C won the league':next.length===1?'Next opponent: '+next[0].alliance_abbr:next.length>1?'Next opponent: awaiting results':'';
  return `<header class="league-heading"><div class="eyebrow">36C · DUEL LEAGUE</div><h1>Road to the Final</h1><p>Our path to the final. Confirmed results update after each sync.</p>${nextLabel?`<p><strong>${escapeHTML(nextLabel)}</strong></p>`:''}${league.group?`<p class="muted">Group ${escapeHTML(league.group.replaceAll('_','-'))}${ownHistory.length?' · '+ownHistory.length+' completed round'+(ownHistory.length===1?'':'s'):''}</p>`:''}</header>
    ${!stages.length?'<div class="empty">Waiting for a complete week-one league capture to establish the opening bracket.</div>':`<div class="league-path">${stages.map(stage=>`<section class="league-stage"><div class="league-stage-head"><h2>Week ${stage.week}</h2><span>${stage.teams.length===1?'Opening opponent':stage.teams.filter(t=>titleStatus(current.get(t.alliance_id)||t,stage.week)!=='eliminated').length+' contenders remaining'}</span></div><div class="league-candidates">${[...stage.teams].sort((a,b)=>(titleStatus(current.get(a.alliance_id)||a,stage.week)==='eliminated')-(titleStatus(current.get(b.alliance_id)||b,stage.week)==='eliminated')).map(seed=>{
      const team=current.get(seed.alliance_id)||seed;
      const status=titleStatus(team,stage.week);
      const message=status==='eliminated'?'Eliminated from title path':status==='advanced'?'Advanced · win confirmed':roundHistory(team).length>=stage.week-1?'In contention':'Awaiting results';
      return `<article class="league-team is-${status}"><div class="league-team-top"><strong>${escapeHTML(team.alliance_abbr)}</strong><span>State ${escapeHTML(team.server_id)}</span></div><p>${escapeHTML(team.alliance_name)}</p><span class="league-team-status">${message}</span></article>`;
    }).join('')}</div></section>`).join('<div class="league-connector" aria-hidden="true">↓</div>')}</div>`}
    <p class="muted league-note">Updated through Direct Duel Sync. Eliminated alliances remain visible as match history.</p>`;
}
export async function renderDuelLeague(main) {
  main.innerHTML='<section class="card league-page"><h1>Duel League</h1><p role="status">Loading league…</p></section>';
  const host=main.firstElementChild;
  try{
    const response=await fetch('/api/duel/league',{credentials:'same-origin',cache:'no-store'});
    let data={};try{data=await response.json();}catch{}
    if(!response.ok||data.ok===false)throw new Error(data.error||'League data is temporarily unavailable.');
    if(host.isConnected)host.innerHTML=leagueMarkup(data);
  }catch(error){
    if(host.isConnected){host.innerHTML=`<h1>Duel League</h1><p role="alert">${escapeHTML(error.message)}</p><button type="button" class="btn">Retry</button>`;host.querySelector('button').onclick=()=>renderDuelLeague(main);}
  }
}
