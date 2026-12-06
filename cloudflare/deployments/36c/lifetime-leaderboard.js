const updateDate = new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'America/Vancouver' });
export function compactScoreUpdate(timestamp) {
  const date = new Date(timestamp || NaN);
  return Number.isFinite(date.getTime()) ? 'Updated ' + updateDate.format(date) : 'Awaiting scores';
}

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const points=value=>new Intl.NumberFormat('en').format(value);
export function lifetimeTable(players, weights = { alliance_duel: .45, state_ruler: .45, glory_war: .10 }) {
  const label = (name, event) => name + ' \u00b7 ' + (weights[event] * 100).toLocaleString('en', { maximumFractionDigits: 2 }) + '%';
  const duel = label('Alliance Duel', 'alliance_duel');
  const ruler = label('State Ruler', 'state_ruler');
  const glory = label('Glory War', 'glory_war');
  if(!players.length)return '<div class="empty">No matching players.</div>';
  return `<table class="responsive-table lifetime-contribution-table"><thead><tr><th>Rank</th><th>Player</th><th class="numeric">Overall Contribution </th><th class="numeric">${duel}</th><th class="numeric">${ruler}</th><th class="numeric">${glory}</th></tr></thead><tbody>${players.map(p=>`<tr data-player="${esc(p.publicId)}"><td class="rank-cell" data-label="Rank">#${p.rank}</td><td class="player-cell" data-label="Player"><strong>${esc(p.name)}</strong>${p.away ? ' <span class="badge badge-amber">Away</span>' : ''}</td><td class="numeric score" data-label="Overall Contribution">${Number(p.score).toFixed(1)}</td><td class="numeric" data-label="${duel}">${points(p.totalDuelPoints)}</td><td class="numeric muted" data-label="${ruler}">N/A</td><td class="numeric muted" data-label="${glory}">N/A</td></tr>`).join('')}</tbody></table>`;
}
export async function renderLifetimeLeaderboard(main) {
  main.innerHTML='<section class="page-head"><div><h1>Alliance Leaderboards</h1><p>Loading standings…</p></div></section>';
  const pending=main.firstElementChild;
  try{
    const response=await fetch('/api/duel/lifetime-contribution',{credentials:'same-origin',cache:'no-store'});
    const data=await response.json();
    if(!response.ok||data.ok===false)throw new Error(data.error||'Could not load standings.');
    if(!pending.isConnected)return;
    main.innerHTML=`<section class="page-head"><div><h1>Alliance Leaderboards</h1><p>Current season standings.</p></div></section><section class="panel section lifetime-leaderboard"><div class="panel-head"><div><div class="panel-title">Overall Contribution</div><div class="muted">Current season standings.</div></div><input class="input" id="lifetime-search" type="search" aria-label="Search player" placeholder="Search player" style="max-width:310px"></div><div class="table-wrap" id="lifetime-table"></div></section>`;
    const table=main.querySelector('#lifetime-table');
    const draw=query=>{const q=query.trim().toLocaleLowerCase();table.innerHTML=lifetimeTable(data.players.filter(p=>p.name.toLocaleLowerCase().includes(q)), data.plannedWeights);};
    draw('');main.querySelector('#lifetime-search').addEventListener('input',event=>draw(event.target.value));
  }catch(error){if(pending.isConnected)main.innerHTML=`<section class="page-head"><div><h1>Alliance Leaderboards</h1><p role="alert">${esc(error.message)}</p></div></section>`;}
}
