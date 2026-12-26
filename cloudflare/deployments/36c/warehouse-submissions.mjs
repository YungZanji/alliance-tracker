import {gallery,photoForm} from './warehouse-gallery.mjs';
import { duelDays } from './duel-calculator-rules.mjs';
import { warehouseLimit, warehouseItems, warehousePoints } from './warehouse-catalog.mjs';
import { warehouseIcons, warehouseIconStrip } from './warehouse-icons.mjs';
import { mountWarehouseImport } from './warehouse-import.mjs';

const path = '/api/warehouse';
const counts = new Intl.NumberFormat();
const stamp = value => new Date(value).toLocaleString();

async function request(url, options) {
  let result;
  try { result=await fetch(url,options); }
  catch { throw new Error('Connection interrupted. Check your connection and try again.'); }
  if (result.status===401) throw new Error('Sign in again to access your warehouse.');
  const data=await result.json().catch(()=>null);
  if (!data) throw new Error('Warehouse service unavailable. Try again in a moment.');
  if (!result.ok) throw Object.assign(new Error(data.error || 'Warehouse request failed.'),{status:result.status});
  return data;
}

// Truncate to three significant digits so inventory never appears overstated.
export function compactWarehouseCount(count) {
  if (count < 10000) return counts.format(count);
  const [scale, suffix] = count >= 1e9 ? [1e9, 'B'] : count >= 1e6 ? [1e6, 'M'] : [1e3, 'K'];
  const precision = count >= 100 * scale ? 1 : count >= 10 * scale ? 10 : 100;
  return Math.floor(count * precision / scale) / precision + suffix;
}

// Keep minutes for scoring and editing. Truncate partial tenths like other stock.
export function compactSpeedup(minutes) {
  if (minutes < 60) return minutes+'m';
  if (minutes < 60000) return Math.floor(minutes/6)/10+'H';
  return Math.floor(minutes/144)/10+'D';
}

function category(key) {
  if (key.endsWith('-minutes')) return 'Speedups';
  if (/plugin|vehicle|blueprints|wrenches/.test(key)) return 'Vehicle';
  if (/cores|alloys|stones|minerals|pulse/.test(key)) return 'Equipment';
  if (key==='badges') return 'Research';
  return key==='fuel' ? 'Other' : 'Heroes';
}

function inventoryTiles({items}, edit) {
  const view=document.createElement('div');
  view.innerHTML=`<div class="stock-tools">
    <select class="select" aria-label="View"><option>My items</option><option>All items</option></select>
    <select class="select" aria-label="Category"><option>All categories</option></select>
    <button type="button" class="btn">Show names</button>
    <input class="input" type="search" placeholder="Find or add an item" aria-label="Find or add an item">
  </div><ul class="stock-grid"></ul><p hidden>No matching items</p>`;
  const [mode,group,names,search]=view.firstChild.children;
  search.hidden=mode.hidden=!edit;
  const grid=view.querySelector('ul');
  const keys=Object.keys(edit ? warehouseItems : items);
  for (const value of new Set(keys.map(category))) group.add(new Option(value,value));
  for (const key of keys) {
    const label=warehouseItems[key]?.label ?? key;
    const count=items[key] ?? 0;
    const li=document.createElement('li');
    const button=document.createElement('button');
    button.type='button';
    button.title=label+' · '+counts.format(count);
    button.setAttribute('aria-label',button.title);
    button.dataset.item=key;
    const icon=warehouseIcons[key]?.[0];
    if (icon) {
      const img=new Image(48,48);
      img.src='/warehouse-icons/'+icon;
      img.alt='';
      button.append(img);
    }
    const number=document.createElement('strong');
    const speedup=key.endsWith('-minutes');
    const compact=speedup ? compactSpeedup(count) : compactWarehouseCount(count);
    number.textContent=compact;
    const caption=document.createElement('span');
    const shortLabel=speedup ? label.replace(' (minutes)','') : label;
    caption.textContent=shortLabel;
    button.append(number,caption);
    button.onclick=()=>{
      if (edit) return edit(key);
      const expanded=button.classList.toggle('expanded');
      number.textContent=expanded ? counts.format(count) : compact;
      caption.textContent=expanded ? label : shortLabel;
    };
    li.append(button);
    grid.append(li);
  }
  function filter() {
    const term=search.value.trim().toLowerCase();
    keys.forEach((key,i)=>{
      grid.children[i].hidden=!!((group.selectedIndex && group.value!==category(key)) ||
        (edit && !term && !items[key] && !mode.selectedIndex) ||
        !(warehouseItems[key]?.label ?? key).toLowerCase().includes(term));
    });
    view.lastElementChild.hidden=!!grid.querySelector('li:not([hidden])');
    grid.classList.toggle('named',!!term || names.getAttribute('aria-pressed')==='true');
  }
  names.onclick=()=>{
    const show=names.getAttribute('aria-pressed')!=='true';
    names.setAttribute('aria-pressed',String(show));
    names.textContent=show ? 'Hide names' : 'Show names';
    filter();
  };
  group.onchange=mode.onchange=search.oninput=filter;
  filter();
  return view;
}

function popup(host,title,html) {
  const dialog=document.createElement('dialog');
  dialog.className='stock-dialog';
  dialog.setAttribute('aria-label',title);
  dialog.innerHTML='<h3></h3>'+html;
  dialog.firstChild.textContent=title;
  host.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove());
  dialog.showModal();
  return dialog;
}

function editCount(host,key,input) {
  const dialog=popup(host,warehouseItems[key].label,`<form>
    <input class="input" aria-label="New count" placeholder="Count or 16.9M" required>
    <output></output><div class="stock-tools"></div>
    <div class="stock-tools"><button type="button" class="btn">Cancel</button>
    <button class="btn btn-primary">Save count</button></div></form>`);
  const form=dialog.querySelector('form');
  const field=form.querySelector('input');
  field.value=input.value || '0';
  function parse() {
    const match=/^(\d+(?:\.\d+)?)([KMBG]?)$/i.exec(field.value.trim().replace(/^(\d+),(\d{1,2}[kmbg])$/i,'$1.$2'));
    const value=match ? Number(match[1]+'e'+({'':0,K:3,M:6,B:9,G:9}[match[2].toUpperCase()])) : NaN;
    const valid=Number.isSafeInteger(value) && value>=0 && value<=warehouseLimit(key);
    field.setCustomValidity(valid ? '' : 'Enter a whole count from 0 to '+counts.format(warehouseLimit(key))+'.');
    form.querySelector('output').textContent=valid ? counts.format(value) : field.validationMessage;
    return value;
  }
  for (const delta of [-1,1,100,1000,10000,1000000]) {
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='btn';
    btn.textContent=delta===-1 ? '−1' : '+'+compactWarehouseCount(delta);
    btn.onclick=()=>{ field.value=Math.max(0,Math.min(warehouseLimit(key),(parse()||0)+delta)); parse(); };
    form.querySelector('.stock-tools').append(btn);
  }
  field.oninput=parse;
  form.querySelector('div:last-child button').onclick=()=>dialog.close();
  form.onsubmit=event=>{
    event.preventDefault();
    const value=parse();
    if (!field.checkValidity()) return;
    input.value=value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    dialog.close();
  };
  parse();
  field.select();
}

function missingChoice(host,missing) {
  const dialog=popup(host,missing.length+' items missing from this scan',`<p>Scanned counts replace existing values. Choose what happens to the rest.</p>
    <details><summary>Review missing items</summary></details>
    <button class="btn btn-primary" value="keep">Keep missing counts</button>
    <button class="btn" value="replace">Replace entire warehouse</button>
    <button class="btn" value="cancel">Cancel</button>`);
  for (const [key,value] of missing) {
    const row=document.createElement('p');
    row.textContent=warehouseItems[key].label+' · '+counts.format(value);
    dialog.querySelector('details').append(row);
  }
  for (const button of dialog.querySelectorAll('button')) button.onclick=()=>dialog.close(button.value);
  return new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue));
}

function estimateGrid(submission, selectedDay) {
  const list=document.createElement('dl');
  list.className='warehouse-estimates';
  duelDays.forEach(({name},day)=>{
    const label=document.createElement('dt');
    const value=document.createElement('dd');
    label.textContent=name;
    value.textContent=counts.format(warehousePoints(submission.items,day,submission.bonuses ?? {}))+' pts';
    const cell=document.createElement('div');
    if (day===selectedDay) cell.className='warehouse-estimate-selected';
    cell.append(label,value);
    list.append(cell);
  });
  return list;
}

function submissionHistory(memberId) {
  const section=document.createElement('details');
  section.innerHTML='<summary>Submission history</summary><p role="status"></p><div></div>'+
    '<button class="btn" type="button" hidden>Load older submissions</button>';
  const message=section.querySelector('p');
  const records=section.querySelector('div');
  const nextPage=section.querySelector('button');
  let before=null;
  let loaded=false;
  async function load() {
    if (nextPage.disabled) return;
    nextPage.disabled=true;
    message.textContent='Loading history…';
    try {
      const params=new URLSearchParams({ member:memberId });
      if (before) params.set('before',before);
      const { history,next }=await request('/api/admin/warehouse?'+params);
      for (const submission of history) {
        const record=document.createElement('details');
        const title=document.createElement('summary');
        title.textContent='Revision '+submission.revision+' · '+stamp(submission.updatedAt);
        const note=document.createElement('p');
        note.className='muted';
        note.textContent=submission.bonuses===null ? 'Base points. Bonus settings were unavailable at this revision.' : 'Uses bonuses saved at submission.';
        record.append(title,note,estimateGrid(submission),inventoryTiles(submission));
        records.append(record);
      }
      message.textContent=history.length ? '' : 'No submissions found.';
      loaded=true;
      before=next;
      nextPage.hidden=!next;
    } catch (error) {
      message.textContent=error.message;
      nextPage.hidden=false;
    } finally { nextPage.disabled=false; }
  }
  section.ontoggle=()=>{ if (section.open && !loaded) void load(); };
  nextPage.onclick=load;
  return section;
}

export function freshness(entry,now=Date.now()) {
  if (!entry || !Object.keys(entry.items).length) return 'Missing';
  const age=(now-Date.parse(entry.updatedAt))/86400000;
  return age<=7?'Current':age<=14?'Aging':'Outdated';
}

function changesView(entry) {
  const view=document.createElement('div');
  const select=document.createElement('select');
  select.className='select';
  select.setAttribute('aria-label','Compare latest with revision');
  const diff=document.createElement('div');
  const more=document.createElement('button');
  more.type='button';
  more.className='btn';
  more.textContent='Load earlier submissions';
  const message=document.createElement('p');
  view.append(message,select,diff,more);
  const snapshots=[];
  let before=entry.revision;
  select.onchange=()=>{
    const prior=snapshots[select.selectedIndex];
    if(!prior)return;
    diff.replaceChildren();
    for(const [key,{label}] of Object.entries(warehouseItems)){
      const a=prior.items[key]||0,b=entry.items[key]||0;
      if(a===b)continue;
      const row=document.createElement('p');
      row.textContent=label+' · '+counts.format(a)+' → '+counts.format(b)+' ';
      const delta=document.createElement('span');
      delta.className='stock-label '+(a<b?'current':'outdated');
      delta.textContent=(b>a?'+':'')+counts.format(b-a);
      row.append(delta);
      diff.append(row);
    }
    if(!diff.childElementCount)diff.textContent='No changes.';
  };
  more.onclick=async()=>{
    more.disabled=true;
    message.textContent='Loading changes…';
    try {
      const {history,next}=await request('/api/admin/warehouse?'+new URLSearchParams({member:entry.memberId,before}));
      for(const saved of history){
        snapshots.push(saved);
        select.add(new Option('Rev '+saved.revision+' · '+stamp(saved.updatedAt),saved.revision));
      }
      select.hidden=!snapshots.length;
      message.textContent=snapshots.length?'Latest compared with an earlier submission. Changes include gains and spending.':'No earlier submission.';
      select.onchange();
      before=next;
      more.hidden=!next;
    }catch(error){message.textContent=error.message;}
    finally{more.disabled=false;}
  };
  more.click();
  return view;
}

export function mountWarehouseAdmin(main) {
  const panel = document.createElement('section');
  panel.id = 'warehouse-admin';
  panel.className = 'panel duel-calc-import';
  panel.innerHTML = `<h2>Alliance warehouses</h2>
    <details class="stock-overview"><summary>Roster and daily plan</summary>
      <div data-stock-summary class="stock-summary"></div>
      <small>Plans include older submissions from current members. Player rows show full inventory with saved bonuses, including former members. Different days can reuse items.</small>
    </details>
    <div class="stock-controls"><label>Submission age <select class="select" data-age>
      <option value="">All records</option><option>Current</option><option>Aging</option><option>Outdated</option><option>Missing</option></select></label>
    <label>Plan <select class="select" data-plan><option value="100">Full inventory</option><option value="50">50% of items</option><option value="25">25% of items</option><option value="top">Top 20</option></select></label></div>
    <div class="warehouse-team-tools">
      <label>Find member<input class="input" type="search" placeholder="Player name" data-member-search></label>
      <label>Estimate day<select class="select" data-estimate-day>${duelDays.map(({name}, day) =>
        '<option value="'+day+'">'+name+'</option>').join('')}</select></label>
      <label>Sort by<select class="select" data-member-sort>
        <option value="points">Most points</option><option value="latest">Newest first</option><option value="name">Member name</option>
      </select></label>
      <button type="button" class="btn" data-team-refresh>Reload submissions</button>
    </div>
    <p role="status" class="warehouse-team-status"></p><div data-team-list></div>
    <nav class="warehouse-team-pages" aria-label="Warehouse pages" hidden>
      <button type="button" class="btn" data-page-prev>Previous</button>
      <span data-page-summary></span>
      <button type="button" class="btn" data-page-next>Next</button>
    </nav>`;
  const find = selector => panel.querySelector(selector);
  const refresh = find('[data-team-refresh]');
  const message = find('[role=status]');
  const list = find('[data-team-list]');
  const search = find('[data-member-search]');
  const day = find('[data-estimate-day]');
  const sort = find('[data-member-sort]');
  const pages = find('.warehouse-team-pages');
  const previous = find('[data-page-prev]');
  const next = find('[data-page-next]');
  const pageSize = 8;
  const memberDate = new Intl.DateTimeFormat(undefined, {dateStyle:'medium', timeStyle:'short'});
  let page = 0;
  const overview=find('.stock-overview');
  overview.open=window.matchMedia('(min-width: 860px)').matches;
  const age=find('[data-age]'),plan=find('[data-plan]');
  let members=[];
  let submissions = [];
  let loaded = false;
  let expanded = null;

  function memberRow(entry, points, selectedDay, index) {
    const row = document.createElement('article');
    row.className = 'warehouse-member';
    row.innerHTML = `<div class="warehouse-member-summary">
      <div><h3></h3><time></time></div>
      <div class="warehouse-member-estimate"><strong></strong><small></small></div>
    </div><div class="warehouse-member-actions"></div>`;
    row.querySelector('h3').textContent = entry.name;
    const time = row.querySelector('time');
    const tag=document.createElement('span');
    tag.className='stock-label '+entry.age.toLowerCase();
    tag.textContent=entry.age;
    row.querySelector('h3').append(' ',tag);
    if(!entry.updatedAt){time.textContent='No submission';row.querySelector('.warehouse-member-estimate strong').textContent='—';return row;}
    time.dateTime = entry.updatedAt;
    time.textContent = (Object.keys(entry.items).length ? 'Submitted ' : 'Cleared ') + memberDate.format(new Date(entry.updatedAt));
    row.querySelector('.warehouse-member-estimate strong').textContent = counts.format(points)+' pts';
    row.querySelector('.warehouse-member-estimate small').textContent = duelDays[selectedDay].name;
    const actions = row.querySelector('.warehouse-member-actions');
    const rowClosers = [];

    for (const [key, label, renderContent] of [
      ['points', 'Points breakdown', () => estimateGrid(entry, selectedDay)],
      ['inventory', 'Latest warehouse', () => {
        const view = inventoryTiles(entry);
        view.append(submissionHistory(entry.memberId));
        return view;
      }],
      ...(entry.revision>1 ? [['changes','Changes',()=>changesView(entry)]] : []),
      ...(entry.photos ? [['screenshots','Screenshots ('+entry.photos+')',()=>gallery(entry)]] : [])
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn';
      button.textContent = label;
      const content = document.createElement('div');
      content.className = 'warehouse-member-detail';
      content.id = 'warehouse-member-'+index+'-'+key;
      button.setAttribute('aria-controls', content.id);
      button.setAttribute('aria-label', label+' for '+entry.name);
      function setOpen(open) {
        button.setAttribute('aria-expanded', String(open));
        content.hidden = !open;
        if (open && !content.firstChild) content.append(renderContent());
      }
      setOpen(false);
      button.onclick = () => {
        const open = content.hidden;
        if (open && expanded?.row !== row) {
          for (const close of expanded?.close ?? []) close(false);
          expanded = { row, close: rowClosers };
        }
        setOpen(open);
      };
      rowClosers.push(setOpen);
      actions.append(button);
      row.append(content);
    }
    return row;
  }

  function render() {
    if (!loaded) return;
    const terms = search.value.toLocaleLowerCase().trim().split(/\s+/);
    const selectedDay = Number(day.value);
    const byName = (a,b) => a.entry.name.localeCompare(b.entry.name);
    const byId=new Map(submissions.map(entry=>[entry.memberId,entry]));
    const roster=members.map(m=>byId.get(m.memberId)||{...m,items:{},bonuses:{}});
    const entries=[...submissions,...roster.filter(m=>!byId.has(m.memberId))];
    for(const entry of entries)entry.age=freshness(entry);
    const active=roster.filter(m=>m.age!=='Missing');
    const factor=plan.value==='top'?1:Number(plan.value)/100;
    const estimates=active.map(m=>warehousePoints(Object.fromEntries(Object.entries(m.items)
      .map(([k,n])=>[k,Math.floor(n*factor)])),selectedDay,m.bonuses)).sort((a,b)=>b-a);
    if(plan.value==='top') estimates.splice(20);
    const sum=estimates.reduce((a,b)=>a+b,0);
    overview.querySelector('summary').textContent=active.length+'/'+roster.length+' submitted · '+duelDays[selectedDay].name+' plan · '+counts.format(sum)+' pts';
    const summary=find('[data-stock-summary]');
    summary.replaceChildren();
    for(const [title,value] of [['Submitted',active.length+'/'+roster.length],
      ['Current · ≤7d','Current'],['Aging · ≤14d','Aging'],['Outdated · >14d','Outdated'],['Missing','Missing'],
      [duelDays[selectedDay].name+' · plan',counts.format(sum)],['Average · plan',estimates.length?counts.format(Math.round(sum/estimates.length)):'—']]){
      const box=document.createElement('div'),n=document.createElement('strong');
      n.textContent=['Current','Aging','Outdated','Missing'].includes(value)?roster.filter(m=>m.age===value).length:value;
      box.append(title,n);summary.append(box);
    }

    const shown = entries.filter(entry=>!age.value || entry.age===age.value)
      .filter(entry => terms.every(term => entry.name.toLocaleLowerCase().includes(term)))
      .map(entry => ({ entry, points: warehousePoints(entry.items, selectedDay, entry.bonuses) }));
    shown.sort((a,b) => {
      if (sort.value === 'name') return byName(a,b);
      if (sort.value === 'latest') return (Date.parse(b.entry.updatedAt)||0)-(Date.parse(a.entry.updatedAt)||0) || byName(a,b);
      return b.points-a.points || byName(a,b);
    });
    const totalPages = Math.max(1, Math.ceil(shown.length / pageSize));
    page = Math.min(page, totalPages-1);
    const start = page * pageSize;
    expanded = null;
    list.replaceChildren(...shown.slice(start, start+pageSize).map(({entry,points},index) =>
      memberRow(entry, points, selectedDay, index)));
    message.textContent = shown.length ? 'Showing '+(start+1)+'–'+Math.min(start+pageSize, shown.length)+' of '+shown.length+(shown.length===1 ? ' member' : ' members')
      : submissions.length ? 'No matching members.' : 'No warehouse submissions yet.';
    pages.hidden = totalPages < 2;
    previous.disabled = page === 0;
    next.disabled = page === totalPages-1;
    find('[data-page-summary]').textContent = 'Page '+(page+1)+' of '+totalPages;
  }

  async function load() {
    if (refresh.disabled) return;
    refresh.disabled = true;
    message.textContent = 'Loading submissions…';
    try {
      ({submissions,members=submissions} = await request('/api/admin/warehouse'));
      loaded = true;
      render();
    } catch (error) { list.replaceChildren();find('[data-stock-summary]').replaceChildren();pages.hidden=true;loaded=false;submissions=[];members=[];overview.querySelector('summary').textContent='Roster and daily plan';message.textContent = error.message; }
    finally { refresh.disabled = false; }
  }

  refresh.onclick = load;
  const resetPage = () => { page = 0; render(); };
  age.onchange=plan.onchange=search.oninput = day.onchange = sort.onchange = resetPage;
  const movePage = direction => {
    page += direction;
    render();
    const first = list.querySelector('h3');
    if (first) {
      first.tabIndex = -1;
      first.focus({preventScroll:true});
    }
    panel.scrollIntoView({block:'start'});
  };
  previous.onclick = () => movePage(-1);
  next.onclick = () => movePage(1);
  main.append(panel);
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    void load();
  });
  observer.observe(panel);
}

export function mountWarehouseSubmissions(host, useWarehouse) {
  host.innerHTML = '<section class="panel warehouse-guide" aria-label="Warehouse workflow">' +
    '<ol class="warehouse-steps"><li>Upload</li><li>Review</li><li>Submit</li></ol>' +
    '<p data-warehouse-state role="status">Loading warehouse…</p><p data-warehouse-receipt hidden></p></section>' +
    '<div data-import></div><details data-warehouse class="panel duel-calc-import" open><summary>My warehouse</summary>' +
    '<p class="muted">Review or edit your counts, then share them with your leaders.</p>' +
    '<p data-status role="status"></p><button type="button" class="btn" data-retry hidden>Retry loading warehouse</button>' +
    '<button type="button" class="btn" data-compare hidden>Compare with latest submission</button>' +
    '<form hidden novalidate><div class="duel-calc-tools">' +
    '<button class="btn btn-primary" type="submit">Submit warehouse to leaders</button></div>' +
    '<div data-draft-list></div><details data-edit-inventory><summary>Warehouse options</summary><div class="warehouse-items" hidden></div>' +
    '<div class="duel-calc-tools"><button class="btn" type="button" data-reset>Clear draft</button>' +
    '<button class="btn" type="button" data-view>Reload submitted counts</button>' +
    '<button class="btn" type="button" data-clear>Clear submitted warehouse</button></div></details></form>' +
    '<details><summary>Last submitted</summary><div data-saved></div></details></details>' +
    '<div class="warehouse-mobile-action" hidden><button type="button" class="btn btn-primary"></button></div>';
  const find=selector=>host.querySelector(selector);
  const form=find('form');
  const status=find('[data-status]');
  const warehouse=find('[data-warehouse]');
  const savedView=find('[data-saved]');
  const draftList=find('[data-draft-list]');
  let attachments=[];
  const submit=form.querySelector('[type=submit]');
  form.append(submit.parentElement);
  const retry=find('[data-retry]');
  const compare=find('[data-compare]');
  const inputs=new Map();
  const firstInvalid=()=>[...inputs.values()].find(input=>!input.validity.valid);
  let replacing=false;
  let dirty=false;
  let progress=null;
  const mobileBar=find('.warehouse-mobile-action');
  const mobileAction=mobileBar.querySelector('button');
  const steps=[...find('.warehouse-steps').children];
  function updateWorkflow() {
    host.dataset.uploading=String(Boolean(pending&&dirty));
    host.dataset.unsaved=String(Boolean(attachments.length || progress?.busy || (!progress?.applied && (progress?.canScan || progress?.canApply))));
    const state=find('[data-warehouse-state]');
    const receipt=find('[data-warehouse-receipt]');
    const saved=Object.keys(current?.items ?? {}).length;
    receipt.hidden=!saved;
    receipt.textContent=saved ? 'Last submitted '+stamp(current.updatedAt)+' · '+saved+' item counts' : '';
    let step=-1;
    let instruction='Scan screenshots or enter counts in My warehouse.';
    let action, label;
    if (progress?.busy) {
      step=0;
      instruction='Scanning screenshots on this device…';
    } else if (progress?.canApply && !progress.applied) {
      step=1;
      instruction=progress.selected+' confirmed'+(progress.review ? ' · '+progress.review+' to review' : '');
      if (progress.selected && !progress.review) {
        label='Continue with '+progress.selected+' confirmed';
        action=progress.apply;
      } else if (progress.review) {
        label='Review detected items';
        action=progress.showReview;
      }
    } else if (pending) {
      instruction='Updating your warehouse…';
    } else if (!compare.hidden) {
      step=2;
      instruction='A newer submission is available. Your draft is still here.';
      label='Compare submissions';
      action=()=>compare.click();
    } else if (dirty) {
      step=2;
      instruction=submit.disabled ? 'Enter counts to submit your warehouse.' : attachments.length ? 'Review '+Object.keys(readDraft()).length+' counts and '+attachments.length+' screenshots. '+(saved?'Submitting replaces your previous warehouse.':'Submit to share with your leaders.') : 'Counts only. Submitting removes prior screenshots. Rescan to attach images.';
      label=replacing ? 'Replace latest submission' : 'Submit to leaders';
      if (!submit.disabled) action=()=>{
        warehouse.open=true;
        warehouse.scrollIntoView({block:'start',behavior:'instant'});
        form.requestSubmit(submit);
      };
    } else if (progress?.canScan && !progress.applied) {
      step=0;
      instruction='Screenshots ready to scan.';
      label='Scan screenshots';
      action=progress.scan;
    } else if (saved) {
      instruction='Warehouse shared with leaders.';
    } else if (form.hidden) {
      instruction=retry.hidden ? 'Loading warehouse…' : 'Warehouse unavailable. Try loading it again.';
      if (!retry.hidden) {
        label='Retry loading warehouse';
        action=()=>retry.click();
      }
    }
    if (instruction!==state.textContent) state.textContent=instruction;
    steps.forEach((element,index)=>{
      if (index===step) element.setAttribute('aria-current','step');
      else element.removeAttribute('aria-current');
    });
    mobileBar.hidden=!action;
    mobileAction.textContent=label ?? '';
    mobileAction.onclick=action ?? null;
  }
  function updateSubmit() {
    submit.textContent=attachments.length ? 'Submit counts + '+attachments.length+' screenshots' : replacing ? 'Replace latest submission with this draft' : 'Submit warehouse to leaders';
    submit.disabled=!!pending || !!progress?.busy || (progress?.canApply && !progress.applied) || !dirty || (!Object.keys(readDraft()).length && !firstInvalid());
    updateWorkflow();
  }
  let current=null;
  let memberId='';
  let draftRevision=0;
  let pending=null;
  let loading=null;
  for (const [key,{label}] of Object.entries(warehouseItems)) {
    const field=document.createElement('label');
    const icons=document.createElement('span');
    icons.className='warehouse-field-icons';
    icons.innerHTML=warehouseIconStrip(key);
    const name=document.createElement('span');
    name.className='warehouse-field-name';
    name.textContent=label;
    const input=document.createElement('input');
    Object.assign(input,{className:'input',type:'number',min:'0',max:String(warehouseLimit(key)),step:'1',inputMode:'numeric'});
    field.append(icons,name,input);
    find('.warehouse-items').append(field);
    inputs.set(key,input);
  }
  function readDraft() {
    return Object.fromEntries([...inputs].filter(([,input])=>input.value!=='' && input.validity.valid)
      .map(([key,input])=>[key,input.valueAsNumber]));
  }
  function storedDraft() {
    if (!memberId) return null;
    try {
      const draft=JSON.parse(localStorage.getItem('warehouse-draft:'+memberId));
      return Number.isSafeInteger(draft?.revision) && draft.revision>=0 && draft.items &&
        Object.entries(draft.items).every(([key,count])=>inputs.has(key) &&
          Number.isSafeInteger(count) && count>=0 && count<=warehouseLimit(key)) ? draft : null;
    } catch { return null; }
  }
  function storeDraft(items) {
    if (!memberId) return;
    try {
      const key='warehouse-draft:'+memberId;
      if (items) localStorage.setItem(key,JSON.stringify({ revision:draftRevision,items }));
      else localStorage.removeItem(key);
    } catch { /* The current page still holds the draft if storage is unavailable. */ }
  }
  function showDraft(appliedItems) {
    const items=readDraft();
    const grid=inventoryTiles({items},key=>editCount(host,key,inputs.get(key)));
    const changes=document.createElement('details');
    const summary=document.createElement('summary');
    changes.append(summary);
    const old=current?.items ?? {};
    let flagged=0;
    for (const key of new Set([...Object.keys(old),...Object.keys(items)])) {
      const before=old[key] ?? 0, after=items[key] ?? 0;
      if (before===after) continue;
      const row=document.createElement('p');
      const unusual=before>=10 && (after>=before*5 || after<=before/5);
      if (unusual) flagged++;
      row.textContent=(unusual ? 'Check · ' : '')+warehouseItems[key].label+' · '+
        counts.format(before)+' → '+counts.format(after)+' ('+(after>before?'+':'')+counts.format(after-before)+')';
      changes.append(row);
    }
    summary.textContent=(changes.childElementCount-1)+' changes since submission'+(flagged ? ' · '+flagged+(flagged===1?' large change':' large changes') : '');
    if (flagged) { summary.style.color='var(--amber)';changes.open=Boolean(appliedItems); }
    changes.hidden=!Object.keys(old).length || changes.childElementCount===1;
    draftList.replaceChildren(changes,grid);
    updateSubmit();
    useWarehouse(items,appliedItems);
  }
  function restore(items={}) {
    for (const [key,input] of inputs) input.value=items[key] ?? '';
    showDraft();
  }
  function show(submission, draft=null) {
    current=submission;
    dirty=Boolean(draft);
    draftRevision=draft?.revision ?? submission?.revision ?? 0;
    restore(draft?.items ?? submission?.items);
    savedView.replaceChildren(submission ? inventoryTiles(submission) : 'Nothing submitted yet.');
  }
  function run(operation) {
    if (pending) return pending;
    for (const field of form.elements) field.disabled=true;
    status.textContent='Working…';
    pending=(async ()=>{
      try { await operation(); }
      catch (error) {
        retry.hidden=!form.hidden;
        if (error.status===409) {
          compare.hidden=false;
          replacing=false;
          status.textContent='Your saved warehouse changed. Compare it with your draft before submitting.';
        } else status.textContent=error.message;
      }
      finally {
        pending=null;
        for (const field of form.elements) field.disabled=false;
        updateSubmit();
        find('[data-clear]').disabled=!Object.keys(current?.items || {}).length;
      }
    })();
    updateWorkflow();
    return pending;
  }
  function load(reloadSubmitted=false) {
    if (loading) return loading;
    loading=run(async ()=>{
      const data=await request(path);
      memberId=data.memberId;
      if (reloadSubmitted) { attachments=[]; storeDraft(null); }
      let draft=storedDraft();
      // A reload can interrupt the PUT response before the browser clears its draft.
      // Only reconcile an acknowledged revision with exactly the same snapshot.
      const saved=data.submission;
      if (draft && saved && saved.revision>draft.revision &&
          Object.keys(saved.items).length===Object.keys(draft.items).length &&
          Object.entries(draft.items).every(([key,count])=>saved.items[key]===count)) {
        storeDraft(null);
        draft=null;
      }
      show(data.submission,draft);
      replacing=false;
      retry.hidden=true;
      compare.hidden=!draft || draftRevision===(data.submission?.revision ?? 0);
      form.hidden=false;
      status.textContent=draft
        ? draftRevision===(data.submission?.revision ?? 0)
          ? 'Draft restored. Submit it when you’re ready to share it with leaders.'
          : 'Your submitted warehouse changed since this draft was saved. Review Last submitted before reloading those counts.'
        : '';
    }).finally(()=>{ loading=null; });
    return loading;
  }
  retry.onclick=()=>load();
  compare.onclick=()=>run(async ()=>{
    const { submission,memberId:owner }=await request(path);
    if (owner!==memberId) throw new Error('Your account changed. Refresh the page.');
    replacing=true;
    current=submission;
    savedView.replaceChildren(submission ? inventoryTiles(submission) : 'Nothing submitted yet.');
    savedView.parentElement.open=false;
    status.textContent='Check Last submitted against your draft. Submit again to replace the saved counts with your draft.';
    draftRevision=submission?.revision ?? 0;
    compare.hidden=true;
    savedView.parentElement.scrollIntoView({block:'center'});
  });
  mountWarehouseImport(find('[data-import]'),async (items,files)=>{
    if (form.hidden) await load();
    if (form.hidden) throw new Error('Could not load My warehouse. Try applying the scan again.');
    if (pending) throw new Error('Wait for the warehouse to finish saving, then apply again.');
    const previous=readDraft();
    const missing=Object.entries(previous).filter(([key,value])=>value && !Object.hasOwn(items,key));
    if (missing.length) {
      const choice=await missingChoice(host,missing);
      if (!choice || choice==='cancel') throw new Error('Draft unchanged.');
      if (choice==='replace') for (const input of inputs.values()) input.value='';
    }
    attachments=files;
    dirty=true;
    for (const [key,value] of Object.entries(items)) inputs.get(key).value=value;
    warehouse.open=true;
    const needsRecruitReview=previous['prime-recruits'] && !Object.hasOwn(items,'prime-recruits') &&
      !Object.keys(previous).some(key=>key.startsWith('season-')) && Object.keys(items).some(key=>key.startsWith('season-'));
    if (needsRecruitReview) find('[data-edit-inventory]').open=true;
    status.textContent=needsRecruitReview
      ? 'Review your previous Prime Recruits count. Earlier scans could include seasonal tickets in that total.'
      : 'Warehouse updated. Review the counts, then submit them to leaders.';
    if (!firstInvalid()) storeDraft(readDraft());
    showDraft(items);
    warehouse.querySelector('summary').focus({preventScroll:true});
    warehouse.scrollIntoView({block:'start',behavior:'instant'});
  },()=>memberId,next=>{ progress=next; updateSubmit(); },()=>{ attachments=[]; });
  function save(items) {
    return run(async ()=>{
      const files=Object.keys(items).length ? attachments : [];
      const data=JSON.stringify({revision:Object.keys(items).length ? draftRevision : current?.revision ?? 0,items});
      status.textContent=files.length?'Preparing and uploading screenshots…':'Saving counts…';
      const { submission }=await request(path,files.length
        ? {method:'PUT',body:await photoForm(files,memberId,data)}
        : {method:'PUT',headers:{'content-type':'application/json'},body:data});
      attachments=[];
      storeDraft(null);
      replacing=false;
      compare.hidden=true;
      show(submission);
      savedView.parentElement.open=false;
      status.textContent=Object.keys(items).length ? 'Warehouse submitted to leaders.' : 'Submitted warehouse cleared.';
    });
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if (submit.disabled) return;
    const invalid=firstInvalid();
    if (invalid) {
      find('[data-edit-inventory]').open=true;
      const label=invalid.closest('label').querySelector('.warehouse-field-name').textContent;
      status.textContent=label+' needs a whole count within the item limit.';
      invalid.focus({preventScroll:true});
      invalid.scrollIntoView({block:'center'});
      invalid.reportValidity();
      return;
    }
    if (!compare.hidden) { compare.click(); return; }
    const items=readDraft();
    if (Object.keys(items).length) void save(items);
  });
  form.addEventListener('input',()=>{
    dirty=true;
    if (!firstInvalid()) {
      storeDraft(readDraft());
      status.textContent='Draft changed. Submit to share these counts with leaders.';
    }
    showDraft();
  });
  find('[data-reset]').onclick=()=>{ attachments=[]; dirty=false; if (progress) progress.applied=false; replacing=false; compare.hidden=true; restore(); storeDraft(null); draftRevision=current?.revision ?? 0; status.textContent='Draft cleared.'; };
  find('[data-view]').onclick=()=>load(true);
  find('[data-clear]').onclick=()=>{
    if (window.confirm('Clear all submitted warehouse counts and screenshots?')) void save({});
  };
  warehouse.addEventListener('toggle',()=>{
    if (warehouse.open && form.hidden) void load();
  });
  return { load };
}
