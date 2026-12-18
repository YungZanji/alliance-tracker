import { warehouseItems } from './warehouse-catalog.mjs';
import { scanWarehouse } from './warehouse-grid.mjs';
import { warehouseIcons } from './warehouse-icons.mjs';

const imageTypes = new Set(['image/png','image/jpeg','image/webp']);
const maxCount = 1_000_000_000;
const usesPackSize = key => key==='fuel' || key.endsWith('-minutes');

export function mountWarehouseImport(host, applyDraft) {
  host.innerHTML = '<details class="panel duel-calc-import warehouse-import" open><summary>Import warehouse screenshots</summary>' +
    '<p class="muted">Add up to 10 screenshots. Keep each item fully visible in at least one. Images stay on this device.</p>' +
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
    '<button type="button" class="btn btn-primary warehouse-apply" data-apply hidden>Apply confirmed items to My warehouse</button></details>';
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
  let edits=[];
  let busy=false;
  let previewUrls=[];
  let resultsOutside=[];
  let activeScan;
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
    scan.disabled=!fileInput.files.length;
    status.textContent='';
    progress.hidden=true;
    progress.removeAttribute('value');
  }

  function previewRow(result) {
    const { key,reading,minutes,fuelUnits,location,uncertain,review:reviewReasons }=result;
    const row=document.createElement('div');
    row.className='warehouse-scan-row';
    const preview=document.createElement('img');
    const url=result.preview && URL.createObjectURL(result.preview);
    if (url) previewUrls.push(url);
    Object.assign(preview,{ src:url,alt:'Warehouse tile',width:96,height:96,loading:'lazy',decoding:'async' });
    const controls=document.createElement('div');
    let selected=Boolean(key && reading && minutes && (key!=='fuel' || fuelUnits) && !uncertain);
    const confirm=document.createElement('button');
    confirm.type='button';
    confirm.className='btn warehouse-confirm';
    function setConfirmed(value) {
      selected=value;
      confirm.setAttribute('aria-pressed',String(value));
      confirm.textContent=value ? '✓ Confirmed' : 'Confirm tile';
    }
    setConfirmed(selected);
    const source=document.createElement('small');
    source.className='muted';
    source.textContent=[location,
      result.excluded ? 'Likely outside scoring' : !key ? 'Unmatched icon' :
        reviewReasons.includes('Confirm icon') ? 'Suggested icon' : 'Icon matched',
      ...reviewReasons, ...(reading?.approximate ? ['Approximate game display'] : [])
    ].join(' · ');
    const item=document.createElement('select');
    item.className='select';
    item.setAttribute('aria-label','Warehouse item');
    item.add(new Option('Choose an item',''));
    for (const [id,{ label }] of Object.entries(warehouseItems)) item.add(new Option(label,id));
    item.value=key;
    const quantity=document.createElement('input');
    Object.assign(quantity,{ className:'input',type:'number',inputMode:'numeric',min:0,max:maxCount, step:1,value:reading?.count ?? '' });
    const countLabel=document.createElement('label');
    countLabel.append('Count ',quantity);
    const length=document.createElement('input');
    Object.assign(length,{ className:'input',type:'number',inputMode:'numeric',min:1,max:7200,step:1 });
    length.value=key==='fuel' ? fuelUnits ?? '' : key.endsWith('-minutes') ? minutes ?? '' : '';
    const durationLabel=document.createElement('label');
    const unitLabel=document.createElement('span');
    durationLabel.append(unitLabel,length);
    function showPackSize() {
      durationLabel.hidden=!usesPackSize(item.value);
      unitLabel.textContent=item.value==='fuel' ? 'Fuel per item' : 'Minutes each';
    }
    item.onchange=() => { length.value=''; showPackSize(); setConfirmed(false); };
    quantity.oninput=length.oninput=()=>setConfirmed(false);
    confirm.onclick=()=>{
      if (!selected && (!item.value || !quantity.value || !quantity.checkValidity() ||
        (usesPackSize(item.value) && (!length.value || !length.checkValidity())))) {
        status.textContent='Choose an item and enter its count and any pack size first.';
        return;
      }
      setConfirmed(!selected);
      status.textContent='';
    };
    showPackSize();
    controls.append(source,item,countLabel,durationLabel,confirm);
    row.append(preview,controls);
    (result.excluded ? excludedTiles : !key ? manual : selected ? ready : review).append(row);
    return { selected:()=>selected,row,item,quantity,length,file:result.file,matchedKey:key };
  }

  fileInput.onchange=reset;
  scan.onclick=async () => {
    if (busy) return;
    reset();
    const files=[...fileInput.files];
    if (files.length>10 || files.some(file => !imageTypes.has(file.type) || file.size>16*1024*1024)) {
      status.textContent='Choose up to ten PNG, JPEG, or WebP screenshots, up to 16 MB each.';
      return;
    }
    busy=true;
    activeScan=new AbortController();
    scan.disabled=fileInput.disabled=true;
    progress.hidden=false;
    status.textContent='Starting the on-device reader…';
    try {
      const { results,ignoredGear,duplicates }=await scanWarehouse(files,(index,total,name,tile,tileTotal) => {
        progress.value=Math.min(99,Math.floor(100*(index-1+(tile ? (tile-1)/tileTotal : 0))/total));
        status.textContent='Screenshot '+index+' of '+total+' · '+progress.value+'%';
      },activeScan.signal);
      progress.value=100;
      resultsOutside=results.filter(result=>result.excluded);
      edits=results.filter(result=>!result.excluded).map(previewRow);
      reviewWrap.hidden=!review.childElementCount;
      confirmed.hidden=!ready.childElementCount;
      confirmed.querySelector('summary').textContent='Ready to apply ('+ready.childElementCount+')';
      const unmatchedCount=manual.childElementCount;
      unmatched.hidden=!unmatchedCount;
      unmatched.open=unmatchedCount===results.length;
      unmatched.querySelector('summary').textContent='Unmatched tiles ('+unmatchedCount+')';
      const excludedCount=resultsOutside.length;
      excluded.hidden=!excludedCount;
      excluded.querySelector('summary').textContent='Outside the scoring list ('+excludedCount+')';
      apply.hidden=!results.length;
      status.textContent=results.length
        ? (ready.childElementCount+review.childElementCount)+' warehouse matches · '+unmatchedCount+' unmatched · '+excludedCount+' outside scoring'+
          (ignoredGear ? ' · '+ignoredGear+' gear tiles skipped' : '')+
          (duplicates ? ' · '+duplicates+' overlapping tiles skipped.' : '.')
        : 'No complete warehouse tiles found. Try a full screenshot or enter the counts manually.';
    } catch (error) {
      if (activeScan.signal.aborted) return;
      progress.hidden=true;
      console.error('Warehouse scan failed',error);
      status.textContent='This scan could not finish. Try one smaller screenshot or enter counts manually.';
    } finally {
      activeScan=null;
      busy=false;
      scan.disabled=fileInput.disabled=false;
    }
  };
  excluded.ontoggle=()=>{
    if (excluded.open && !excludedTiles.childElementCount) edits.push(...resultsOutside.map(previewRow));
  };
  apply.onclick=async () => {
    applyStatus.textContent='';
    const totals={};
    const seen=new Map();
    for (const { selected,row,item,quantity,length,file,matchedKey } of edits) {
      if (!selected()) continue;
      const key=item.value;
      const count=quantity.valueAsNumber;
      const units=usesPackSize(key) ? length.valueAsNumber : 1;
      if (!key || !Number.isSafeInteger(count) || !quantity.checkValidity() ||
          !Number.isSafeInteger(units) || units<1 || units>7200 || count*units>maxCount) {
        applyStatus.textContent='Complete each selected tile with a valid item, count, and any required duration or fuel amount.';
        return;
      }
      const icons=warehouseIcons[key];
      const variant=matchedKey===key && file ? file : icons?.length===1 ? icons[0] : null;
      const identity=/^(?:orange|purple|blue)-fragments$/.test(key) ? row :
        usesPackSize(key) ? JSON.stringify([key,units]) :
        variant ? JSON.stringify([key,variant,units]) : row;
      if (seen.has(identity)) {
        if (seen.get(identity)!==count) {
          applyStatus.textContent='Two confirmed tiles for '+warehouseItems[key].label+' show different counts. Keep the most recent reading confirmed.';
          row.closest('details').open=true;
          row.scrollIntoView({block:'center'});
          return;
        }
        continue;
      }
      seen.set(identity,count);
      totals[key]=(totals[key] ?? 0)+count*units;
      if (totals[key]>maxCount) {
        applyStatus.textContent='The total for '+warehouseItems[key].label+' is too large.';
        return;
      }
    }
    if (!seen.size) {
      applyStatus.textContent='Confirm at least one tile to apply.';
      return;
    }
    apply.disabled=true;
    try {
      await applyDraft(totals);
      applyStatus.textContent='Applied '+Object.keys(totals).length+' counts to My warehouse.';
    } catch (error) { applyStatus.textContent=error.message; }
    finally { apply.disabled=false; }
  };
  return () => {
    host.firstElementChild.open=true;
    host.firstElementChild.querySelector('summary').focus();
    host.scrollIntoView({block:'start'});
  };
}
