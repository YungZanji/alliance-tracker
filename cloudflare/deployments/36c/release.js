// Per-tab UI preferences. Never persist roster data, searches or scores.
const positions=new Map();
let owner;
const filters='[data-member-sort],[data-estimate-day],[data-age],[data-plan],.duel-review [data-filter]';
function protect() {
  return !!document.querySelector('[data-unsaved="true"],.warehouse-import progress:not([hidden]),[data-uploading="true"]');
}
window.addEventListener('beforeunload',e=>{
  if(protect()){e.preventDefault();e.returnValue=true;}
});
let observer;
export function leavePage(from,to,user) {
  if(owner!==user){positions.clear();owner=user;}
  if(protect() && !confirm('Leave this page? Unsubmitted edits, scan photos or uploads may be lost.')) {
    history.replaceState(null,'',from==='home'?'/':'/#'+from);
    return false;
  }
  observer?.disconnect();
  if(from && from!==to)positions.set(from,{y:scrollY,values:[...document.querySelectorAll(filters)].map(e=>e.value)});
  const prior=positions.get(to);
  if(!prior||from===to)return true;
  const main=document.querySelector('main');
  if(!main)return true;
  let restored=false,done=false;
  const watch=new MutationObserver(()=>{
    if(done)return;
    const controls=[...main.querySelectorAll(filters)];
    if(!restored&&controls.length===prior.values.length){
      restored=true;
      controls.forEach((el,i)=>{
        if(el.value!==prior.values[i]&&Array.from(el.options).some(o=>o.value===prior.values[i])){
          el.value=prior.values[i];el.dispatchEvent(new Event('change'));
        }
      });
    }
    if(restored && document.documentElement.scrollHeight>=prior.y+innerHeight){
      stop();window.scrollTo(0,prior.y);
    }
  });
  function stop(){done=true;watch.disconnect();signal.abort();}
  observer=watch;
  const signal=new AbortController();
  for(const event of ['wheel','touchstart','keydown','pointerdown'])window.addEventListener(event,stop,{once:true,signal:signal.signal});
  watch.observe(main,{childList:true,subtree:true});
  setTimeout(stop,3000);
  return true;
}

const build=document.querySelector('meta[name=tracker-build]')?.content;
let checked=Date.now(),offered=false;
async function checkRelease(){
  if(!build||document.hidden||offered||Date.now()-checked<300000)return;
  checked=Date.now();
  try{
    const res=await fetch('/tracker-release.json',{cache:'no-store',credentials:'omit'});
    if(!res.ok||(await res.json()).build===build||offered)return;
    offered=true;
    const note=document.createElement('div');
    note.className='release-note';
    note.setAttribute('role','status');
    note.innerHTML='Update available. Finish any edits before refreshing. <button class="btn">Refresh</button><button class="btn">Later</button>';
    note.firstElementChild.onclick=()=>location.reload();
    note.lastElementChild.onclick=()=>note.remove();
    document.body.append(note);
  }catch{ /* Offline users can keep their current screen. */ }
}
document.addEventListener('visibilitychange',checkRelease);
setInterval(checkRelease,600000);
