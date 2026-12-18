import { bonusLabels, duelDays, estimateDuel } from './duel-calculator-rules.mjs';
import { mountWarehouseSubmissions } from './warehouse-submissions.mjs';
import { warehouseKeysByDay, warehouseQuantities } from './warehouse-catalog.mjs';
import { warehouseIconStrip } from './warehouse-icons.mjs';

const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const pointText = value => format.format(value);
const number = (input, integer) => {
  const value = input.valueAsNumber;
  return Number.isFinite(value) && value >= 0 && (!integer || Number.isSafeInteger(value)) ? value : 0;
};

export function renderDuelCalculator(main, memberId) {
  let active = 0;
  const drafts = duelDays.map(() => ({ quantities: {} }));
  let savedBonuses = {};
  let inventory = {};
  const levelPreferenceKey=memberId ? 'duel-calculator-levels:'+memberId : null;
  let selectedLevels={};
  if (levelPreferenceKey) {
    try { selectedLevels=JSON.parse(localStorage.getItem(levelPreferenceKey)) ?? {}; }
    catch { /* The level selectors still work without browser storage. */ }
  }
  const families = [
    ['Solo Zombie Creep','Solo Zombie Creep'],
    ['Rally Zombie Boomer','Rally Zombie Boomer'],
    ['Train','Train Units']
  ];
  const bonusPath = '/api/duel-calculator/bonuses';
  main.innerHTML = '<section class="page-head"><div><h1>Points Calculator <small class="calculator-beta">Beta</small></h1></div></section>' +
    '<div class="duel-calc"><div class="warehouse-submissions"></div>' +
    '<h2 class="duel-scenarios-title">Plan your Duel points</h2><div class="duel-calc-days" aria-label="Duel day">' +
    duelDays.map(({ name }, index) => '<button type="button" class="btn" data-day="' + index + '" aria-pressed="false"><small>Day ' + (index + 1) + '</small>' + name + '</button>').join('') +
    '</div><div class="duel-calc-layout"><section class="panel duel-calc-rows" aria-label="Manual entry"></section>' +
    '<aside class="card duel-calc-summary"><div class="eyebrow">Projected points</div><output class="duel-calc-total" aria-live="polite">0</output><p class="muted duel-calc-target"></p>' +
    '<section class="duel-calc-bonuses" aria-label="Point bonuses"><div class="duel-calc-bonus-title"><strong>Point bonuses</strong>' +
    '<button class="btn" type="button" data-edit-bonuses disabled>Edit bonuses</button></div>' +
    '<p class="muted duel-calc-bonus-note">Alliance defaults apply until you edit them. Bonuses with the same name share one setting across days.</p>' +
    '<details class="duel-calc-bonus-help"><summary>Where to find point bonuses</summary><ol>' +
    '<li>In Last Z, open the day’s scoring screen, such as <strong>Hero Progression</strong>.</li>' +
    '<li>Below the reward chests, tap the <strong>ⓘ</strong> beside <strong>Perform any of the following actions to obtain Points</strong>. This opens <strong>Extra Bonus</strong>.</li>' +
    '<li>In the calculator, select the same day and choose <strong>Edit bonuses</strong>. Copy the percentages from the popup into the matching fields, then choose <strong>Save bonuses</strong>.</li>' +
    '</ol><p class="muted">For example, enter <strong>335</strong> for All Points Bonus when the popup shows <strong>+335%</strong>. The calculator converts it to 4.35×. On Hero Day, Hero Recruiting Points and Power Core Consumption Points go in Hero Recruiting Bonus and Power Core Bonus.</p></details>' +
    '<div data-bonus-values></div><form hidden><div data-bonus-fields></div><div class="duel-calc-tools">' +
    '<button class="btn btn-primary" type="submit">Save bonuses</button>' +
    '<button class="btn" type="button" data-cancel-bonuses>Cancel</button></div></form><p role="status" data-bonus-status>Loading bonuses…</p></section>' +
    '<button class="btn" type="button" data-clear>Clear this day</button></aside></div></div>';

  const root = main.querySelector('.duel-calc');
  const warehouse = mountWarehouseSubmissions(root.querySelector('.warehouse-submissions'), (items, appliedItems) => {
    inventory=items;
    if (appliedItems) {
      for (const [day,draft] of drafts.entries()) {
        const rows=Object.keys(warehouseQuantities(appliedItems,day));
        if (!rows.length) continue;
        draft.cleared=false;
        rows.forEach(row=>delete draft.quantities[row]);
      }
    }
    const quantities=dayQuantities();
    for (const input of editor.querySelectorAll('[data-quantity]')) {
      input.value=quantities[input.dataset.quantity] ?? '';
    }
    update();
  });
  const editor = root.querySelector('.duel-calc-rows');
  const bonusValues = root.querySelector('[data-bonus-values]');
  const bonusForm = root.querySelector('.duel-calc-bonuses form');
  const bonusStatus = root.querySelector('[data-bonus-status]');
  const editBonuses = root.querySelector('[data-edit-bonuses]');
  const output = root.querySelector('.duel-calc-total');
  const targets = root.querySelector('.duel-calc-target');
  async function requestBonuses(options) {
    const result = await fetch(bonusPath,options);
    const data = await result.json();
    if (!result.ok) throw new Error(data.error || 'Point bonuses are unavailable.');
    return data;
  }

  function showBonuses() {
    bonusValues.innerHTML = duelDays[active].bonuses.map(key =>
      '<div class="duel-calc-bonus-value"><span>' + bonusLabels[key] + '</span><strong>' +
      pointText(savedBonuses[key] ?? 0) + '%</strong></div>').join('');
  }

  function closeBonusEditor() {
    bonusForm.hidden = true;
    bonusValues.hidden = false;
    editBonuses.hidden = false;
  }

  editBonuses.addEventListener('click', () => {
    bonusStatus.textContent = '';
    bonusForm.querySelector('[data-bonus-fields]').innerHTML = duelDays[active].bonuses.map(key =>
      '<label>' + bonusLabels[key] + '<span><input class="input" type="number" data-themed-number="1" inputmode="decimal" min="0" max="100000" step="any" name="' +
      key + '" value="' + (savedBonuses[key] ?? 0) + '">%</span></label>').join('');
    bonusForm.hidden = false;
    bonusValues.hidden = true;
    editBonuses.hidden = true;
    bonusForm.elements[0].focus();
  });
  root.querySelector('[data-cancel-bonuses]').addEventListener('click', () => {
    closeBonusEditor();
    editBonuses.focus();
  });
  bonusForm.addEventListener('submit', async event => {
    event.preventDefault();
    const day = active;
    const values = Object.fromEntries([...new FormData(bonusForm)]
      .map(([key,value]) => [key,Number(value)])
      .filter(([key,value]) => value !== (savedBonuses[key] ?? 0)));
    for (const control of bonusForm.elements) control.disabled = true;
    root.querySelectorAll('[data-day]').forEach(button => { button.disabled = true; });
    bonusStatus.textContent = 'Saving bonuses…';
    try {
      const { bonuses } = await requestBonuses({
        method:'PUT', headers:{'content-type':'application/json'}, body:JSON.stringify({ day, bonuses:values })
      });
      savedBonuses = bonuses;
      closeBonusEditor();
      showBonuses();
      update();
      editBonuses.focus();
      bonusStatus.textContent = 'Bonuses saved.';
    } catch (error) { bonusStatus.textContent = error.message; }
    finally {
      for (const control of bonusForm.elements) control.disabled = false;
      root.querySelectorAll('[data-day]').forEach(button => { button.disabled = false; });
    }
  });

  function dayQuantities() {
    const draft=drafts[active];
    return { ...(draft.cleared ? {} : warehouseQuantities(inventory,active)), ...draft.quantities };
  }

  function update() {
    const quantities = dayQuantities();
    const result = estimateDuel(duelDays[active], quantities, savedBonuses);
    const total = pointText(result.total);
    if (output.value !== total) output.value = total;
    output.style.setProperty('--point-length',total.length);
    const gap = 6000000 - result.total;
    targets.textContent = gap > 0 ? pointText(gap) + ' to reach 6M' : '6M daily target reached';
    for (const row of editor.querySelectorAll('[data-line]')) {
      row.textContent = pointText(result.scores[Number(row.dataset.line)]);
      row.parentElement.style.setProperty('--point-length',row.textContent.length+3);
    }
  }

  function rowMarkup(row, label, quantities, selector='') {
    return '<label class="warehouse-item-title" for="duel-quantity-'+row.id+'">' +
      warehouseIconStrip(warehouseKeysByDay[active].get(row.id))+'<span>'+label+
      '<small>'+pointText(row.rate)+' base pts / '+(row.block>1 ? pointText(row.block)+' units' : row.warehouse==='minutes' ? 'minute' : 'entry')+
      '</small></span></label>'+selector+
      '<div class="duel-calc-entry"><div class="duel-calc-points"><strong class="duel-calc-line" data-line="'+row.id+'">0</strong> pts</div>'+
      '<input class="input" type="number" inputmode="numeric" min="0" step="1" placeholder="0" id="duel-quantity-'+row.id+
      '" data-quantity="'+row.id+'" value="'+(quantities[row.id] ?? '')+'"></div>';
  }

  function familyMarkup(family) {
    const variants=duelDays[active].rows.filter(row=>row.label.startsWith(family+' Lv.'));
    const row=variants.find(row=>row.label===selectedLevels[family]) ?? variants[0];
    const label=families.find(([prefix])=>prefix===family)[1];
    const selector='<select class="select duel-level" data-family="'+family+'" aria-label="'+label+' level">'+
      variants.map(variant=>'<option value="'+variant.id+'"'+(variant.id===row.id?' selected':'')+'>'+
        variant.label.match(/Lv\. \d+(?:–\d+)?/)[0]+'</option>').join('')+'</select>';
    return rowMarkup(row,label,dayQuantities(),selector);
  }

  function showDay() {
    const day=duelDays[active];
    const quantities=dayQuantities();
    root.querySelectorAll('[data-day]').forEach(button=>{
      button.setAttribute('aria-pressed',String(Number(button.dataset.day)===active));
    });
    const visibleFamilies=new Set();
    editor.innerHTML='<div class="duel-calc-row-head"><h2>'+day.name+
      '</h2><label class="duel-calc-search">Find an item<input class="input" type="search" placeholder="Search items or actions"></label></div>'+
      '<div class="duel-calc-items">'+day.rows.map(row=>{
        const family=families.find(([prefix])=>row.label.startsWith(prefix+' Lv.'))?.[0];
        if (!family) return '<div class="duel-calc-item">'+rowMarkup(row,row.label,quantities)+'</div>';
        if (visibleFamilies.has(family)) return '';
        visibleFamilies.add(family);
        return '<div class="duel-calc-item duel-grouped-action">'+familyMarkup(family)+'</div>';
      }).join('')+'</div><p class="muted duel-calc-no-results" hidden>No matching items or actions.</p>';
    showBonuses();
    update();
  }

  editor.addEventListener('change',({ target })=>{
    const family=target.dataset.family;
    if (!family) return;
    const selected=duelDays[active].rows.find(row=>row.id===Number(target.value) && row.label.startsWith(family+' Lv.'));
    if (!selected) return;
    selectedLevels={...selectedLevels,[family]:selected.label};
    if (levelPreferenceKey) {
      try { localStorage.setItem(levelPreferenceKey,JSON.stringify(selectedLevels)); }
      catch { /* Keep the selection for the current visit. */ }
    }
    const container=target.closest('.duel-calc-item');
    container.innerHTML=familyMarkup(family);
    container.querySelector('select').focus();
    update();
  });

  root.addEventListener('input', ({ target }) => {
    if (target.matches('.duel-calc-search input')) {
      const filter = target.value.toLowerCase().trim();
      const items = [...editor.querySelectorAll('.duel-calc-item')];
      items.forEach(item => { item.hidden = !item.querySelector('label').textContent.toLowerCase().includes(filter); });
      editor.querySelector('.duel-calc-no-results').hidden = items.some(item => !item.hidden);
    } else if (target.matches('[data-quantity]')) {
      drafts[active].quantities[target.dataset.quantity] = number(target, true);
      update();
    }
  });

  root.addEventListener('click', ({ target }) => {
    const day = target.closest('[data-day]');
    if (day && active !== Number(day.dataset.day)) {
      closeBonusEditor();
      bonusStatus.textContent = '';
      active = Number(day.dataset.day);
      showDay();
    }
    if (target.closest('[data-clear]')) {
      drafts[active]={ quantities:{},cleared:true };
      showDay();
    }
  });

  showDay();
  void warehouse.load();
  void requestBonuses().then(({ bonuses }) => {
    savedBonuses = bonuses;
    editBonuses.disabled = false;
    bonusStatus.textContent = '';
    showBonuses();
    update();
  }).catch(error => { bonusStatus.textContent = error.message; });
}
