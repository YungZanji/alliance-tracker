import { duelDays } from './duel-calculator-rules.mjs';
import { warehouseItems, warehousePoints } from './warehouse-catalog.mjs';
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

function renderCount(count) {
  const short = compactWarehouseCount(count);
  const exact = counts.format(count);
  if (short === exact) return document.createTextNode(exact);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'warehouse-count-toggle';
  toggle.title = exact;
  toggle.textContent = short;
  toggle.setAttribute('aria-label', 'Exact count ' + exact + ', toggle display');
  toggle.setAttribute('aria-pressed', 'false');
  toggle.onclick = () => {
    const expand = toggle.textContent === short;
    toggle.textContent = expand ? exact : short;
    toggle.setAttribute('aria-pressed', String(expand));
  };
  return toggle;
}

function describe(submission) {
  const view = document.createElement('div');
  const lines = Object.entries(submission.items);
  const heading = document.createElement('p');
  heading.textContent = (lines.length ? 'Submitted ' : 'Cleared ') + stamp(submission.updatedAt);
  view.append(heading);
  if (!lines.length) return view;
  const itemList = document.createElement('ul');
  for (const [key,count] of lines) {
    const line = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'warehouse-item-title';
    name.innerHTML = warehouseIconStrip(key);
    name.append((warehouseItems[key]?.label || key) + ' · ', renderCount(count));
    line.append(name);
    itemList.append(line);
  }
  view.append(itemList);
  return view;
}

function inventoryTiles(submission) {
  const view = document.createElement('div');
  const entries = Object.entries(submission.items);
  if (!entries.length) {
    view.textContent = 'This warehouse was cleared.';
    return view;
  }

  const grid = document.createElement('ul');
  grid.className = 'warehouse-tile-grid';
  for (const [key, count] of entries) {
    const tile = document.createElement('li');
    const label = document.createElement('span');
    label.className = 'warehouse-tile-label';
    label.textContent = warehouseItems[key]?.label ?? key;
    tile.title = label.textContent;
    const icon = warehouseIcons[key]?.[0];
    if (icon) {
      const image = document.createElement('img');
      Object.assign(image, {
        src: '/warehouse-icons/' + icon, alt: '', width: 40, height: 40,
        loading: 'lazy', decoding: 'async'
      });
      tile.append(image);
    }
    const number = document.createElement('strong');
    number.className = 'warehouse-tile-count';
    number.append(renderCount(count));
    tile.append(number, label);
    grid.append(tile);
  }
  view.append(grid);
  return view;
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

export function mountWarehouseAdmin(main) {
  const panel = document.createElement('section');
  panel.id = 'warehouse-admin';
  panel.className = 'panel duel-calc-import';
  panel.innerHTML = `<h2>Alliance warehouses</h2>
    <p class="muted">Estimates use each member’s current saved bonuses. Each day assumes the full submitted inventory, so daily totals may reuse items.</p>
    <div class="warehouse-team-tools">
      <label>Find member<input class="input" type="search" placeholder="Player name" data-member-search></label>
      <label>Estimate day<select class="select" data-estimate-day>${duelDays.map(({name}, day) =>
        '<option value="'+day+'">'+name+'</option>').join('')}</select></label>
      <label>Sort by<select class="select" data-member-sort>
        <option value="points">Highest points</option><option value="latest">Newest first</option><option value="name">Member name</option>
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
      }]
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
    const shown = submissions
      .filter(entry => terms.every(term => entry.name.toLocaleLowerCase().includes(term)))
      .map(entry => ({ entry, points: warehousePoints(entry.items, selectedDay, entry.bonuses) }));
    shown.sort((a,b) => {
      if (sort.value === 'name') return byName(a,b);
      if (sort.value === 'latest') return Date.parse(b.entry.updatedAt)-Date.parse(a.entry.updatedAt) || byName(a,b);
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
      ({submissions} = await request('/api/admin/warehouse'));
      loaded = true;
      render();
    } catch (error) { message.textContent = error.message; }
    finally { refresh.disabled = false; }
  }

  refresh.onclick = load;
  const resetPage = () => { page = 0; render(); };
  search.oninput = day.onchange = sort.onchange = resetPage;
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
    '<ol class="warehouse-steps"><li>Scan</li><li>Review</li><li>Apply</li><li>Submit</li></ol>' +
    '<p data-warehouse-state role="status">Loading warehouse…</p><p data-warehouse-receipt hidden></p></section>' +
    '<div data-import></div><details data-warehouse class="panel duel-calc-import" open><summary>My warehouse</summary>' +
    '<p class="muted">Review or edit your counts, then share them with your leaders.</p>' +
    '<p data-status role="status"></p><button type="button" class="btn" data-retry hidden>Retry loading warehouse</button>' +
    '<button type="button" class="btn" data-compare hidden>Compare with latest submission</button>' +
    '<form hidden novalidate><div class="duel-calc-tools">' +
    '<button class="btn btn-primary" type="submit">Submit warehouse to leaders</button></div>' +
    '<div data-draft-list></div><details data-edit-inventory><summary>Edit warehouse counts</summary><div class="warehouse-items"></div>' +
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
  const submit=form.querySelector('[type=submit]');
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
      step=progress.review ? 1 : 2;
      instruction=progress.selected+' confirmed'+(progress.review ? ' · '+progress.review+' to review' : '');
      if (progress.selected) {
        label='Apply '+progress.selected+' confirmed';
        action=progress.apply;
      } else if (progress.review) {
        label='Review detected items';
        action=progress.showReview;
      }
    } else if (pending) {
      instruction='Updating your warehouse…';
    } else if (!compare.hidden) {
      step=3;
      instruction='A newer submission is available. Your draft is still here.';
      label='Compare submissions';
      action=()=>compare.click();
    } else if (dirty) {
      step=3;
      instruction=submit.disabled ? 'Enter counts to submit your warehouse.' : 'Draft ready to submit. Leaders can see it after you submit.';
      label=replacing ? 'Replace latest submission' : 'Submit to leaders';
      if (!submit.disabled) action=()=>{
        warehouse.open=true;
        warehouse.scrollIntoView({block:'start'});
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
    submit.textContent=replacing ? 'Replace latest submission with this draft' : 'Submit warehouse to leaders';
    submit.disabled=!!pending || (!Object.keys(readDraft()).length && !firstInvalid());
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
    Object.assign(input,{className:'input',type:'number',min:'0',max:'1000000000',step:'1',inputMode:'numeric'});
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
          Number.isSafeInteger(count) && count>=0 && count<=1_000_000_000) ? draft : null;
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
    const list=document.createElement('ul');
    for (const [key,count] of Object.entries(items)) {
      const row=document.createElement('li');
      row.append(warehouseItems[key].label+' · ', renderCount(count));
      list.append(row);
    }
    draftList.replaceChildren(list.childElementCount ? list : 'Your warehouse draft is empty.');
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
    savedView.replaceChildren(submission ? describe(submission) : 'Nothing submitted yet.');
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
      if (reloadSubmitted) storeDraft(null);
      const draft=storedDraft();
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
    savedView.replaceChildren(submission ? describe(submission) : 'Nothing submitted yet.');
    savedView.parentElement.open=true;
    status.textContent='Check Last submitted against your draft. Submit again to replace the saved counts with your draft.';
    draftRevision=submission?.revision ?? 0;
    compare.hidden=true;
    savedView.parentElement.scrollIntoView({block:'center'});
  });
  mountWarehouseImport(find('[data-import]'),async items=>{
    if (form.hidden) await load();
    if (form.hidden) throw new Error('Could not load My warehouse. Try applying the scan again.');
    if (pending) throw new Error('Wait for the warehouse to finish saving, then apply again.');
    dirty=true;
    const previous=readDraft();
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
    warehouse.scrollIntoView({block:'start'});
  },()=>memberId,next=>{ progress=next; updateWorkflow(); });
  function save(items) {
    return run(async ()=>{
      const { submission }=await request(path,{
        method:'PUT',headers:{'content-type':'application/json'},
        body:JSON.stringify({ revision:Object.keys(items).length ? draftRevision : current?.revision ?? 0,items })
      });
      storeDraft(null);
      replacing=false;
      compare.hidden=true;
      show(submission);
      savedView.parentElement.open=true;
      status.textContent=Object.keys(items).length ? 'Warehouse submitted to leaders.' : 'Submitted warehouse cleared.';
    });
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const invalid=firstInvalid();
    if (invalid) {
      find('[data-edit-inventory]').open=true;
      const label=invalid.closest('label').querySelector('.warehouse-field-name').textContent;
      status.textContent=label+' needs a whole count between 0 and 1 billion.';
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
  find('[data-reset]').onclick=()=>{ dirty=false; if (progress) progress.applied=false; replacing=false; compare.hidden=true; restore(); storeDraft(null); draftRevision=current?.revision ?? 0; status.textContent='Draft cleared.'; };
  find('[data-view]').onclick=()=>load(true);
  find('[data-clear]').onclick=()=>{
    if (window.confirm('Clear all submitted warehouse counts?')) void save({});
  };
  warehouse.addEventListener('toggle',()=>{
    if (warehouse.open && form.hidden) void load();
  });
  return { load };
}
