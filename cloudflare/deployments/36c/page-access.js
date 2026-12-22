import {pageLabels} from './duel-rules.mjs';

export async function mountPageAccess(main,api,esc) {
  const panel=document.createElement('section');
  panel.id='page-access';
  panel.className='panel';
  panel.innerHTML=`<div class="eyebrow">36C · Owner only</div><h2>Admin Access</h2>
    <p>Give active members read-only access to individual pages. Admin settings and Activity stay private.</p>
    <div class="review-controls"><label>Find member<input class="input" type="search" placeholder="Player name"></label>
    <button type="button" class="btn" aria-pressed="false">With access only</button></div>
    <p role="status">Loading members…</p><div data-members></div>`;
  main.append(panel);
  const search=panel.querySelector('input'),filter=panel.querySelector('button');
  const status=panel.querySelector('[role=status]'),list=panel.querySelector('[data-members]');
  const endpoint='/api/admin/page-access';
  try {
    const {players}=await api(endpoint);
    let only=false;
    function draw(message=''){
      const rows=players.filter(p=>(!only||p.pages.length)&&p.name.toLowerCase().includes(search.value.trim().toLowerCase()));
      status.textContent=message+'Showing '+rows.length+' of '+players.length+' members. Changes save immediately. Refresh to see updated navigation.';
      list.innerHTML=rows.map(player=>`<div class="access-row"><strong>${esc(player.name)}</strong>`+
        Object.entries(pageLabels).map(([page,label])=>`<label><input type="checkbox" data-key="${page}" data-member="${esc(player.publicId)}"
          aria-label="${esc(player.name)} · ${label}" ${player.pages.includes(page)?'checked':''}>${label}</label>`).join('')+'</div>').join('');
    }
    search.oninput=()=>draw();
    filter.onclick=()=>{only=!only;filter.setAttribute('aria-pressed',String(only));draw();};
    list.onchange=async({target})=>{
      const {key:page,member:publicId}=target.dataset;
      const player=players.find(p=>p.publicId===publicId);
      const enabled=target.checked;
      for(const el of panel.querySelectorAll('input,button')) el.disabled=true;
      status.textContent='Saving…';
      try {
        await api(endpoint,{method:'PUT',body:JSON.stringify({publicId,page,enabled})});
        player.pages=enabled?[...player.pages,page]:player.pages.filter(key=>key!==page);
        if (only&&!player.pages.length) draw();
        status.textContent=player.name+' · '+pageLabels[page]+(enabled?' granted.':' removed.')+' Refresh to see updated navigation.';
      } catch(e) {
        target.checked=!enabled;
        status.textContent=e.message;
      } finally {
        for(const el of panel.querySelectorAll('input,button')) el.disabled=false;
        if(target.isConnected) target.focus({preventScroll:true});
      }
    };
    draw();
  }catch(e){status.textContent=e.message;}
}
