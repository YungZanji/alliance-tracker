import { alloyMultiplier, warehouseLimit, warehouseItems } from './warehouse-catalog.mjs';
import { warehouseIcons } from './warehouse-icons.mjs';

const imageTypes = new Set(['image/png','image/jpeg','image/jpg','image/webp']);
const supportedImage = file => imageTypes.has(file.type) ||
  ((!file.type || file.type==='application/octet-stream') && /\.(png|jpe?g|webp)$/i.test(file.name));

const usesPackSize = key => key==='fuel' || key.endsWith('-minutes');

export function mountWarehouseImport(host, applyDraft, getMemberId=()=>null, onProgress=()=>{},onSelectionChange=()=>{}) {
  host.innerHTML = '<details class="panel duel-calc-import warehouse-import" open><summary>Import warehouse screenshots</summary>' +
    '<div class="scan-guide"><p>Add up to 10 screenshots. Keep each item fully visible in at least one shot.</p>' +
    '<ul><li><strong>Items &amp; Hero</strong> All pages, including fragments</li>' +
    '<li><strong>Equipment</strong> Top of page only</li><li><strong>Speed Up</strong> Entire page</li></ul></div>' +
    '<p class="muted">Review the scan, confirm flagged items, then submit your warehouse.</p>' +
    '<div class="warehouse-scan-actions"><label class="warehouse-file-picker">Screenshot files <input class="input" type="file" multiple accept="image/png,image/jpeg,image/webp"></label>' +
    '<button type="button" class="btn btn-primary" data-scan>Scan screenshots</button></div>' +
    '<progress class="warehouse-progress" max="100" aria-label="Screenshot scan progress" hidden></progress><p role="status"></p>' +
    '<details data-confirmed hidden><summary>Ready to apply</summary><div data-ready></div></details>' +
    '<div data-review-wrap hidden><h3>Needs review</h3><div data-review></div></div>' +
    '<details data-unmatched hidden>' +
    '<summary>Unmatched tiles</summary><p class="muted">Pick an item, check its count, and tap Confirm tile.</p>' +
    '<div data-manual></div></details><details data-excluded hidden><summary>Outside the scoring list</summary>' +
    '<div data-excluded-tiles></div></details>' +
    '<div role="status" data-apply-status></div>' +
    '<button type="button" class="btn btn-primary warehouse-apply" data-apply hidden>Continue to submission</button></details>';
  const fileInput=host.querySelector('input');
  const scan=host.querySelector('[data-scan]');
  const review=host.querySelector('[data-review]');
  const reviewWrap=host.querySelector('[data-review-wrap]');
  const confirmed=host.querySelector('[data-confirmed]');
  const ready=host.querySelector('[data-ready]');
  const unmatched=host.querySelector('[data-unmatched]');
  const manual=host.querySelector('[data-manual]');
  const excluded=host.querySelector('[data-excluded]');
  const excludedTiles=host.querySelector('[data-excluded-tiles]');
  const apply=host.querySelector('[data-apply]');
  const applyStatus=host.querySelector('[data-apply-status]');
  const status=host.querySelector('[role=status]');
  const progress=host.querySelector('progress');
  const tools=document.createElement('div');
  tools.className='scan-tools';
  tools.innerHTML='<button type="button" class="btn" data-stop hidden>Cancel scan</button>'+
    '<div data-coverage></div><button type="button" class="btn" hidden data-compact>Compact review</button>'+
    '<details hidden><summary>Scan diagnostics</summary><textarea readonly aria-label="Scan details" rows="5"></textarea><button type="button" class="btn">Copy details</button></details>';
  status.after(tools);
  const stop=tools.querySelector('[data-stop]');
  const compact=tools.querySelector('[data-compact]');
  const coverage=tools.querySelector('[data-coverage]');
  const missing=document.createElement('p');
  missing.className='warehouse-missing';
  missing.hidden=true;
  coverage.after(missing);
  const info=tools.querySelector('details');
  const diagnostics=info.querySelector('textarea');
  info.querySelector('button').onclick=async ()=>{
    try { await navigator.clipboard.writeText(diagnostics.value); info.querySelector('button').textContent='Copied'; }
    catch { diagnostics.select(); }
  };
  stop.onclick=()=>activeScan?.abort();
  function setCompact(value) {
    review.classList.toggle('compact',value);
    compact.textContent=value?'Expand review':'Compact review';
    compact.setAttribute('aria-pressed',String(value));
  }
  compact.onclick=()=>setCompact(!review.classList.contains('compact'));
  let edits=[];
  let busy=false;
  let applied=false;
  function reportProgress() {
    onProgress({
      busy, applied, canScan:!scan.disabled, canApply:!apply.hidden && !apply.disabled,
      selected:edits.filter(entry=>entry.selected()).length,
      review:[...review.children].filter(row=>row.querySelector('button').getAttribute('aria-pressed')==='false').length,
      scan:()=>scan.click(), apply:()=>apply.click(),
      showReview:()=>{
        const row=[...review.children].find(row=>row.querySelector('button').getAttribute('aria-pressed')==='false');
        if (!row) return;
        host.firstElementChild.open=true;
        row.classList.add('editing');
        row.querySelector('.warehouse-confirm').focus({preventScroll:true});
        row.scrollIntoView({block:'center'});
      }
    });
  }
  let previewUrls=[];
  let resultsOutside=[];
  let activeScan;
  let previousConfirmations=new Set();
  let confirmationStorageKey='';

  function saveConfirmations() {
    if (!confirmationStorageKey) return;
    try { localStorage.setItem(confirmationStorageKey,JSON.stringify([...previousConfirmations].slice(-300))); }
    catch { /* Keep the current scan usable if browser storage is unavailable. */ }
  }

  async function confirmationFingerprint(result) {
    if (!confirmationStorageKey || !result.uncertain || !result.key || result.key==='badges' || result.alloyTier ||
        result.review?.some(reason=>reason.startsWith("Cropped tile") || reason==="Digit readings disagree") || result.excluded || !result.reading || !result.preview ||
        (result.reading.approximate && result.review?.includes('Confirm count'))) return null;
    try {
      const fields=JSON.stringify([result.key,result.file,result.reading,result.minutes,result.fuelUnits]);
      const bytes=await new Blob([fields,'\n',result.preview]).arrayBuffer();
      const hash=await crypto.subtle.digest('SHA-256',bytes);
      return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
    } catch { return null; }
  }
  const main=host.closest('main');
  if (main) {
    const pageObserver=new MutationObserver(()=>{
      if (host.isConnected) return;
      activeScan?.abort();
      previewUrls.forEach(url=>URL.revokeObjectURL(url));
      pageObserver.disconnect();
    });
    pageObserver.observe(main,{ childList:true });
  }
  scan.disabled=true;

  function reset() {
    edits=[];
    coverage.replaceChildren();
    missing.hidden=true;
    missing.textContent='';
    info.hidden=compact.hidden=true;
    setCompact(false);
    applied=false;
    resultsOutside=[];
    previewUrls.forEach(url=>URL.revokeObjectURL(url));
    previewUrls=[];
    ready.replaceChildren();
    confirmed.hidden=true;
    review.replaceChildren();
    reviewWrap.hidden=true;
    manual.replaceChildren();
    excludedTiles.replaceChildren();
    unmatched.hidden=true;
    excluded.hidden=true;
    excluded.open=false;
    confirmed.open=false;
    apply.hidden=true;
    applyStatus.textContent='';
    scan.disabled=!photos.length;
    status.textContent='';
    progress.hidden=true;
    progress.removeAttribute('value');
  }

  let activeIssues=[];
  function clearIssues() {
    for (const issue of activeIssues) issue.textContent='';
    activeIssues=[];
    applyStatus.textContent='';
  }
  function showIssue(row,message,otherRow=null) {
    clearIssues();
    const dialog=document.createElement('dialog');
    dialog.className='stock-dialog';
    dialog.setAttribute('aria-label','Check your warehouse');
    const heading=document.createElement('h3');
    heading.textContent='Check your warehouse';
    const description=document.createElement('p');
    description.textContent=message;
    dialog.append(heading,description);
    let target=row;
    for (const tile of otherRow ? [row,otherRow] : [row]) {
      if (tile) {
        const issue=tile.querySelector('[data-issue]');
        issue.textContent=message;
        activeIssues.push(issue);
      } else applyStatus.textContent=message;
      const button=document.createElement('button');
      button.type='button';
      button.className=tile===row ? 'btn btn-primary' : 'btn';
      button.textContent=otherRow ? 'Review count '+tile.querySelector('input').value :
        tile ? 'Review tile' : 'Back to review';
      button.onclick=()=>{ target=tile; dialog.close(); };
      dialog.append(button);
    }
    host.append(dialog);
    dialog.onclose=()=>{
      dialog.remove();
      if (!target?.isConnected) return;
      host.firstElementChild.open=true;
      target.closest('details').open=true;
      target.classList.add('editing');
      target.querySelector('.warehouse-confirm').focus({preventScroll:true});
      target.scrollIntoView({block:'center'});
    };
    dialog.showModal();
  }

  function previewRow(result, fingerprint=null) {
    const { key,reading,minutes,fuelUnits,location,uncertain,alloyTier,review:reviewReasons }=result;
    const row=document.createElement('div');
    row.className='warehouse-scan-row';
    const preview=document.createElement('img');
    const url=result.preview && URL.createObjectURL(result.preview);
    if (url) previewUrls.push(url);
    Object.assign(preview,{ src:url,alt:'Warehouse tile',width:96,height:96,loading:'lazy',decoding:'async' });
    const controls=document.createElement('div');
    const issue=document.createElement('div');
    issue.dataset.issue='';
    issue.setAttribute('role','alert');
    const recognized=Boolean(fingerprint && previousConfirmations.has(fingerprint));
    let selected=Boolean(key && reading && minutes && (key!=='fuel' || fuelUnits) && (!uncertain || recognized));
    const confirm=document.createElement('button');
    confirm.type='button';
    confirm.className='btn warehouse-confirm';
    function setConfirmed(value) {
      clearIssues();
      selected=value;
      confirm.setAttribute('aria-pressed',String(value));
      confirm.textContent=value ? '✓ Confirmed' : 'Confirm tile';
    }
    setConfirmed(selected);
    const source=document.createElement('small');
    source.className='muted';
    source.textContent=[location,
      result.possibleMissing ? 'Unrecognized icon' : result.excluded ? 'Likely outside scoring' : !key ? 'Unmatched icon' :
        reviewReasons.includes('Confirm icon') ? 'Suggested icon' : 'Icon matched',
      ...(recognized ? ['Previously confirmed on this device'] : reviewReasons),
      ...(reading?.approximate ? ['Approximate game display'] : [])
    ].join(' · ');
    const item=document.createElement('select');
    item.className='select';
    item.setAttribute('aria-label','Warehouse item');
    item.add(new Option('Choose an item',''));
    for (const [id,{ label }] of Object.entries(warehouseItems)) item.add(new Option(label,id));
    item.value=key;
    const quantity=document.createElement('input');
    Object.assign(quantity,{ className:'input',type:'number',inputMode:'numeric',min:0,max:warehouseLimit('enhancement-alloys'), step:1,value:reading?.count ?? '' });
    const countLabel=document.createElement('label');
    const countTitle=document.createElement('span');
    countLabel.append(countTitle);
    if (!selected && result.countPreview) {
      const crop=new Image();
      crop.className='warehouse-count-crop';
      crop.alt='Enlarged count from the screenshot';
      crop.src=URL.createObjectURL(result.countPreview);
      previewUrls.push(crop.src);
      countLabel.append(crop);
    }
    countLabel.append(quantity);
    if (reading?.approximate && reviewReasons.includes('Confirm count')) {
      const hint=document.createElement('small');
      hint.className='stock-label aging';
      hint.textContent='Check the decimal and suffix in the image. Enter the full count, e.g. 2.5M = 2,500,000.';
      countLabel.append(hint);
    }
    const length=document.createElement('input');
    Object.assign(length,{ className:'input',type:'number',inputMode:'numeric',min:1,max:7200,step:1 });
    length.value=key==='fuel' ? fuelUnits ?? '' : key.endsWith('-minutes') ? minutes ?? '' : '';
    // Keep stack counts in the review UI. Only the draft uses base units.
    const colour=document.createElement('select');
    colour.className='select';
    colour.setAttribute('aria-label','Alloy colour');
    colour.add(new Option('Choose alloy colour',''));
    colour.add(new Option('Green (×1)','green'));
    colour.add(new Option('Purple (×100)','purple'));
    colour.value=alloyTier ?? '';
    const isAlloy=()=>item.value==='enhancement-alloys';
    const unitsPerItem=()=>isAlloy() ? alloyMultiplier(colour.value) :
      usesPackSize(item.value) ? length.valueAsNumber : 1;
    const alloyTotal=document.createElement('small');
    alloyTotal.setAttribute('aria-live','polite');
    function showConversion() {
      const alloy=isAlloy();
      const units=unitsPerItem();
      countTitle.textContent=alloy && units ? (colour.value==='purple' ? 'Purple' : 'Green')+' alloy count ' : 'Count ';
      colour.hidden=!alloy || Boolean(alloyMultiplier(alloyTier));
      alloyTotal.hidden=!alloy;
      if (!alloy) return;
      const total=quantity.valueAsNumber*units;
      alloyTotal.textContent=units && Number.isSafeInteger(total) && total>=0
        ? '× '+units+' = '+total.toLocaleString('en-US')+' base alloys' : 'Select the tile colour to convert the count.';
    }
    const durationLabel=document.createElement('label');
    const unitLabel=document.createElement('span');
    durationLabel.append(unitLabel,length);
    function showPackSize() {
      durationLabel.hidden=!usesPackSize(item.value);
      unitLabel.textContent=item.value==='fuel' ? 'Fuel per item' : 'Minutes each';
      showConversion();
    }
    function clearConfirmation() {
      if (fingerprint && previousConfirmations.delete(fingerprint)) saveConfirmations();
      setConfirmed(false);
    }
    item.onchange=() => { length.value=''; showPackSize(); editTile(); };
    function editTile() {
      clearConfirmation();
      applied=false;
      reportProgress();
    }
    quantity.oninput=colour.onchange=()=>{showConversion();editTile();};
    length.oninput=editTile;
    confirm.onclick=()=>{
      if (!selected && (!item.value || !quantity.value || !quantity.checkValidity() ||
        (isAlloy() && !unitsPerItem()) || (usesPackSize(item.value) && (!length.value || !length.checkValidity())))) {
        showIssue(row,'Check the item, count, and any required colour or pack size first.');
        return;
      }
      if (selected) clearConfirmation();
      else {
        setConfirmed(true);
        row.classList.remove('editing');
        if (row.parentElement===review && review.classList.contains('compact')) {
          const next=review.querySelector('.warehouse-confirm[aria-pressed="false"]');
          if(next){next.closest('.warehouse-scan-row').classList.add('editing');next.focus();}
        }
      }
      applied=false;
      reportProgress();
    };
    showPackSize();
    controls.append(source,item,colour,countLabel,alloyTotal,durationLabel,confirm,issue);
    row.append(preview,controls);
    if ((key || result.possibleMissing) && !selected && !result.excluded) {
      const toggle=document.createElement('button');
      toggle.type='button';
      toggle.className='btn tile-summary';
      const describe=()=>{ toggle.textContent=(warehouseItems[item.value]?.label||'Choose item')+' · '+(quantity.value||'?')+(isAlloy()?' × '+(unitsPerItem()||'?'):'')+(selected?' ✓':' · Review'); };
      toggle.onclick=()=>{row.classList.add('editing');item.focus();};
      row.addEventListener('input',describe);
      confirm.addEventListener('click',describe);
      describe();
      row.append(toggle);
    }
    (result.excluded ? excludedTiles : !key && !result.possibleMissing ? manual : selected ? ready : review).append(row);
    return { selected:()=>selected,row,item,quantity,length,file:result.file,matchedKey:key, fingerprint,
      unitsPerItem, originalCount:reading?.count, originalUnits:key==='fuel' ? fuelUnits : minutes };
  }

  const thumbnails=document.createElement('div');
  thumbnails.className='stock-photos';
  const actions=scan.parentElement;
  actions.after(thumbnails);
  let photos=[];
  function choose(files) {
    reset();
    onSelectionChange();
    photos=files;
    thumbnails.replaceChildren();
    photos.slice(0,10).forEach((file,i)=>{
      const remove=document.createElement('button');
      remove.type='button';
      remove.setAttribute('aria-label','Remove '+file.name);
      remove.textContent='×';
      const image=new Image();
      image.src=URL.createObjectURL(file);
      image.onload=image.onerror=()=>URL.revokeObjectURL(image.src);
      remove.prepend(image);
      remove.onclick=()=>{ if (!busy) choose(photos.filter((_,n)=>i!==n)); };
      thumbnails.append(remove);
    });
    scan.disabled=!photos.length;
    status.textContent=photos.length ? photos.length+' selected' : '';
    reportProgress();
  }
  fileInput.onchange=()=>{ choose([...fileInput.files]); fileInput.value=''; };
  scan.onclick=async () => {
    if (busy) return;
    reset();
    const files=photos;
    if (files.length>10 || files.some(file => !supportedImage(file) || file.size>16*1024*1024)) {
      status.textContent='Choose up to ten PNG, JPEG, or WebP screenshots, up to 16 MB each.';
      return;
    }
    busy=true;
    stop.hidden=false;
    const started=performance.now();
    info.querySelector('button').textContent='Copy details';
    diagnostics.value='Scanner '+(document.querySelector('meta[name=tracker-build]')?.content||'development')+
      '\nBrowser '+(/Firefox/.test(navigator.userAgent)?'Firefox':/Chrome/.test(navigator.userAgent)?'Chromium':'WebKit or other')+' · '+files.length+' images';
    activeScan=new AbortController();
    scan.disabled=fileInput.disabled=true;
    progress.hidden=false;
    status.textContent='Starting the on-device reader…';
    try {
      const { scanWarehouse }=await import('./warehouse-grid.mjs');
      if (activeScan.signal.aborted) throw activeScan.signal.reason;
      const { results,ignoredGear,duplicates,coverage:sections={},dimensions=[],missingScreenshots=[],engine }=await scanWarehouse(files,(index,total,name,tile,tileTotal,phase) => {
        const reading=phase==='counts';
        const fraction=tile ? (reading ? .2+.8*(tile-1)/tileTotal : .2*(tile-1)/tileTotal) : 0;
        progress.value=Math.min(99,Math.floor(100*(index-1+fraction)/total));
        const task=tile ? (reading ? 'Reading counts' : 'Matching icons')+' '+tile+'/'+tileTotal : 'Opening image';
        status.textContent='Screenshot '+index+' of '+total+' · '+task+' · '+progress.value+'%';
      },activeScan.signal);
      progress.value=99;
      status.textContent='Preparing tile review…';
      const memberId=getMemberId();
      confirmationStorageKey=memberId ? 'warehouse-scan-confirmations-v1:'+memberId : '';
      previousConfirmations=new Set();
      if (confirmationStorageKey) {
        try {
          const saved=JSON.parse(localStorage.getItem(confirmationStorageKey));
          if (Array.isArray(saved)) previousConfirmations=new Set(saved);
        } catch { /* A scan can run without remembered confirmations. */ }
      }
      const candidates=results.filter(result=>!result.excluded);
      const fingerprints=await Promise.all(candidates.map(confirmationFingerprint));
      if (activeScan.signal.aborted) throw activeScan.signal.reason;
      progress.hidden=true;
      thumbnails.hidden=true;
      for(const [id,title] of Object.entries({items:'Items',hero:'Hero',equipment:'Equipment',speedup:'Speed Up'})){
        const tag=document.createElement('span');
        tag.className='stock-label'+(sections[id]?' current':'');
        tag.textContent=title+' · '+(sections[id]||'not detected');
        coverage.append(tag);
      }
      coverage.title='Detected screenshots only. Check that every item is visible.';
      const possible=candidates.filter(result=>result.possibleMissing).length;
      const warnings=[];
      if (possible) warnings.push(possible+' possible missing '+(possible===1?'item':'items')+' in Needs review. Confirm only items you can identify.');
      if (missingScreenshots.length) warnings.push('No complete tiles detected in '+missingScreenshots.join(', ')+'. Try the original screenshot.');
      missing.textContent=warnings.join(' ');
      missing.hidden=!warnings.length;
      info.hidden=false;
      diagnostics.value+='\n'+(engine||'default')+' · '+Math.round(performance.now()-started)+' ms\n'+dimensions.map(v=>v.join('×')).join(', ');
      actions.hidden=true;
      host.querySelector('.scan-guide').hidden=true;
      const change=document.createElement('button');
      change.className='btn';
      change.textContent='Change screenshots';
      change.onclick=()=>{
        actions.hidden=thumbnails.hidden=false;
        host.querySelector('.scan-guide').hidden=false;
        change.remove();
        choose(photos);
      };
      actions.before(change);
      resultsOutside=results.filter(result=>result.excluded);
      edits=candidates.map((result,index)=>previewRow(result,fingerprints[index]));
      reviewWrap.hidden=!review.childElementCount;
      confirmed.hidden=!ready.childElementCount;
      confirmed.querySelector('summary').textContent='Ready to apply ('+ready.childElementCount+')';
      compact.hidden=review.childElementCount<2;
      const unmatchedCount=manual.childElementCount;
      diagnostics.value+='\nReady '+ready.childElementCount+' · Review '+review.childElementCount+' · Unmatched '+unmatchedCount+' · Overlap '+duplicates;
      unmatched.hidden=!unmatchedCount;
      unmatched.open=unmatchedCount===results.length;
      unmatched.querySelector('summary').textContent='Unmatched tiles ('+unmatchedCount+')';
      const excludedCount=resultsOutside.length;
      excluded.hidden=!excludedCount;
      excluded.querySelector('summary').textContent='Outside the scoring list ('+excludedCount+')';
      apply.hidden=!results.length;
      status.textContent=results.length
        ? (ready.childElementCount+review.childElementCount-possible)+' warehouse matches · '+unmatchedCount+' unmatched · '+excludedCount+' outside scoring'+
          (ignoredGear ? ' · '+ignoredGear+' gear tiles skipped' : '')+
          (duplicates ? ' · '+duplicates+' overlapping tiles skipped.' : '.')
        : 'No complete warehouse tiles found. Try a full screenshot or enter the counts manually.';
    } catch (error) {
      progress.hidden=true;
      if (activeScan.signal.aborted) { status.textContent='Scan canceled. Your screenshots are ready to retry.';return; }
      info.hidden=false;
      diagnostics.value+='\nScan failed · '+(error?.name || 'Reader error');
      console.error('Warehouse scan failed',error);
      status.textContent=error?.message?.startsWith('Could not read screenshot ') ? error.message :
        'This scan could not finish. Try one smaller screenshot or enter counts manually.';
    } finally {
      stop.hidden=true;
      activeScan=null;
      busy=false;
      fileInput.disabled=false;
      scan.disabled=!photos.length;
      reportProgress();
    }
  };
  excluded.ontoggle=()=>{
    if (excluded.open && !excludedTiles.childElementCount) edits.push(...resultsOutside.map(result=>previewRow(result)));
  };
  apply.onclick=async () => {
    if (review.querySelector('[aria-pressed="false"]') &&
        !window.confirm('Continue without the unconfirmed review tiles? Their quantities will be excluded.')) return;
    clearIssues();
    const totals={};
    const seen=new Map();
    const confirmedFingerprints=[];
    for (const { selected,row,item,quantity,length,file,matchedKey,fingerprint,unitsPerItem,originalCount,originalUnits } of edits) {
      if (!selected()) continue;
      const key=item.value;
      const count=quantity.valueAsNumber;
      const alloy=key==='enhancement-alloys';
      const units=unitsPerItem();
      if (!key || !Number.isSafeInteger(count) || !quantity.checkValidity() ||
          !Number.isSafeInteger(units) || units<1 || units>7200 || count*units>warehouseLimit(key)) {
        showIssue(row,'Complete each selected tile with a valid item, count, and any required duration or fuel amount.');
        return;
      }
      const icons=warehouseIcons[key];
      // The catalog artwork for Awakening Badges is universal. A manually
      // assigned portrait has no known variant and must keep its own stack.
      const variant=matchedKey===key && file ? file :
        key!=='awakening-badges' && icons?.length===1 ? icons[0] : null;
      // Distinct portraits can share a template and count. The scanner
      // already checks screenshot overlap before these rows reach Apply.
      const portrait=/^(?:orange|purple|blue)-fragments$/.test(key) ||
        (key==='exclusive-fragments' && variant!=='UIarms_fragment_universal_1.png');
      // Colour is part of the stock identity even though the artwork matches.
      const identity=portrait ? row :
        alloy || usesPackSize(key) ? JSON.stringify([key,units]) :
        variant ? JSON.stringify([key,variant,units]) : row;
      if (seen.has(identity)) {
        const previous=seen.get(identity);
        if (previous.count!==count) {
          const describe=(amount,size)=>alloy ? amount+' × '+size : amount;
          showIssue(row,warehouseItems[key].label+' has two different counts ('+describe(previous.count,previous.units)+' and '+describe(count,units)+
            '). Tap Confirmed on the older tile to exclude it, then continue.',previous.row);
          return;
        }
        continue;
      }
      seen.set(identity,{count,units,row});
      totals[key]=(totals[key] ?? 0)+count*units;
      if (fingerprint && matchedKey===key && originalCount===count && originalUnits===units) {
        confirmedFingerprints.push(fingerprint);
      }
      if (totals[key]>warehouseLimit(key)) {
        showIssue(row,'The total for '+warehouseItems[key].label+' is too large.');
        return;
      }
    }
    if (!seen.size) {
      showIssue(null,'Confirm at least one tile to apply.');
      return;
    }
    apply.disabled=true;
    reportProgress();
    try {
      await applyDraft(totals,photos.slice());
      applied=true;
      host.firstElementChild.open=false;
      for (const fingerprint of confirmedFingerprints) {
        previousConfirmations.delete(fingerprint);
        previousConfirmations.add(fingerprint);
      }
      if (confirmedFingerprints.length) saveConfirmations();
      applyStatus.textContent='Applied '+Object.keys(totals).length+' counts to My warehouse.';
    } catch (error) {
      applyStatus.textContent=error.message;
      if (error.message!=='Draft unchanged.') showIssue(null,error.message);
    }
    finally { apply.disabled=false; reportProgress(); }
  };
  return () => {
    host.firstElementChild.open=true;
    host.firstElementChild.querySelector('summary').focus();
    host.scrollIntoView({block:'start'});
  };
}
