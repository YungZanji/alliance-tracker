const names = ['Tank', 'Build', 'Science', 'Hero', 'Train', 'Enemy Buster'];
const number = value => value.toLocaleString('en-US');

import {scoreTarget,leaguePrefix,effectiveRules,isSave,trackedWeek} from './duel-rules.mjs';

export function targetScoreCell(data, value, index, formatted, available) {
  const rule = data.dayTargets?.[index];
  const missing = available === false || data.days?.[index]?.playerScoresAvailable === false;
  const [tone,label] = missing ? [] : scoreTarget(rule,value);
  const style = {green:'duel-daily-met',yellow:'duel-target-yellow',red:'duel-daily-low'}[tone] || '';
  return '<td data-duel-target class="numeric duel-daily-score '+style+'" title="'+
    (missing ? 'Player score unavailable' : label || '')+'">'+(missing ? '—' : formatted)+'</td>';
}

export async function mountDuelTargets(main, api) {
  const panel = document.createElement('section');
  panel.id = 'duel-target-admin';
  panel.className = 'section panel';
  panel.innerHTML = `
    <div class="panel-head"><h2 class="panel-title">Save days & bye weeks</h2></div>
    <div class="duel-target-form">
      <p>Choose an event, cycle and week. Save each section separately.</p>
      <p role="status">Loading Duel weeks&hellip;</p>
      <form hidden novalidate>
        <div class="toolbar">
          <label>Cycle <select name="cycle" class="select"></select></label>
          <label>Event <select name="event" class="select"><option value="alliance_duel">Alliance Duel</option><option value="state_ruler">State Ruler</option><option value="glory_war">Glory War</option></select></label>
          <label>Week <select name="week" class="select"></select></label>
        </div>
        <fieldset class="duel-settings-group">
          <legend>Bye week</legend>
          <div class="toolbar">
          <label><input name="bye" type="checkbox"> Mark as a bye week</label>
          <label>Bye multiplier <input name="multiplier" class="input" type="number" min="0" max="2" step="0.01" required disabled></label>
        </div>
          <p data-bye-summary></p>
          <button type="submit" value="bye" class="btn">Save bye settings</button>
          <p role="status" data-bye-status></p>
        </fieldset>
        <fieldset class="duel-settings-group" data-daily-controls>
        <legend>Duel day targets</legend>
        <p>Enter millions of points. For 12M–15M with a 1.5M buffer, enter 12, 15 and 1.5. Strict Save triggers ×3 at the cap plus the buffer. A range includes both buffer edges. Low scores stay yellow and never trigger ×3.</p>
        <p data-day-override hidden>Week default is Strict Save. Explicit day settings override the bye.</p>
        <button type="button" class="btn" data-save-week>Set all six to 6M Save</button>
        <p>A push checks ×3 from the highest red score since the last push on that weekday. Free days carry it forward. The six-day preset resets caps to 6M and buffers to 1.5M.</p>
        <div class="target-days">${names.map((name,index)=>`<div class="target-day">
          <label>Day ${index+1} · ${name}<select class="select" aria-label="${name} mode">
          <option value="inherit">Week default</option><option value="normal">Normal / Push</option><option value="minimum">Push minimum</option>
          <option value="save">Strict Save</option><option value="range">Save range</option><option value="free">Free day</option></select></label>
          ${['minimum','maximum','buffer'].map(key=>`<label hidden>${key[0].toUpperCase()+key.slice(1)} (M)<input data-themed-number="1" inputmode="decimal" class="input" aria-label="${name} ${key} in millions" data-key="${key}" type="number" min="${key==='buffer'?0:0.000001}" max="1000000" step="0.000001" required disabled></label>`).join('')}
          <small data-preview></small><small data-duel-result></small></div>`).join('')}</div>
        <button type="submit" value="days" class="btn">Save day targets</button>
        <p role="status" data-days-status></p>
        </fieldset>
      </form>
    </div>`;
  main.append(panel);
  const status = panel.querySelector('[role=status]');
  const byeStatus = panel.querySelector('[data-bye-status]');
  const daysStatus = panel.querySelector('[data-days-status]');
  const form = panel.querySelector('form');
  try {
    const { weeks, targets, captures, results, byes } = await api('/api/admin/duel-targets');
    const cycle = form.elements.cycle;
    const week = form.elements.week;
    const eventPicker = form.elements.event;
    const bye = form.elements.bye;
    const multiplier = form.elements.multiplier;
    const daily = form.querySelector('[data-daily-controls]');
    const byeSummary = form.querySelector('[data-bye-summary]');
    const byeRules = new Map(byes.map(row => [row.event + '/' + row.cycle + '/' + row.week, row.multiplier]));
    const rows = [...form.querySelectorAll('.target-day')].map(row => ({
      mode: row.querySelector('select'), minimum: row.querySelector('[data-key=minimum]'), maximum: row.querySelector('[data-key=maximum]'), tolerance: row.querySelector('[data-key=buffer]'), preview:row.querySelector('[data-preview]'), result: row.querySelector('[data-duel-result]')
    }));
    const cycles = [...new Set([...weeks, ...targets].map(row => row.cycle))].sort().reverse();
    if (!cycles.length) {
      status.textContent = 'Sync an Alliance Duel to configure its weeks.';
      return;
    }
    cycles.forEach(value => cycle.add(new Option(leaguePrefix(weeks.find(w=>w.cycle===value && w.leagueGroup)?.leagueGroup)+value+(value===cycles[0]?' · Latest':''),value)));
    const rules = new Map();
    const dayDrafts = new Map();
    const byeDrafts = new Map();
    const weekKey = () => cycle.value + '/' + week.value;
    const key = () => eventPicker.value + '/' + weekKey();
    for (const target of targets) {
      const targetKey = target.cycle + '/' + target.week;
      if (!rules.has(targetKey)) rules.set(targetKey, []);
      rules.get(targetKey)[target.day - 1] = target;
    }
    const resultsByDay = new Map(results.map(result => [result.cycle + '/' + result.week + '/' + result.day, result]));
    const capturesByDay = new Map(captures.map(capture => [capture.cycle + '/' + capture.week + '/' + capture.day, capture.players]));
    const points = input => Math.round(input.valueAsNumber * 1e6);
    const readDays = () => rows.map(row => ({ mode: row.mode.value, minimum: points(row.minimum), maximum:points(row.maximum), tolerance:points(row.tolerance) }));
    function rememberDays() {
      form.dataset.unsaved='true';
      dayDrafts.set(weekKey(), readDays());
      daysStatus.textContent = 'Unsaved day targets.';
    }
    function rememberBye() {
      form.dataset.unsaved='true';
      byeDrafts.set(key(), { bye: bye.checked, multiplier: multiplier.value });
      byeStatus.textContent = 'Unsaved bye settings.';
    }
    function updateInput(row) {
      const fallback = byeRules.has('alliance_duel/'+weekKey()) ? 'save' : 'normal';
      row.mode.options[0].textContent = fallback==='save' ? 'Default · Save' : 'Default · Push';
      const mode = row.mode.value;
      for (const input of [row.minimum,row.maximum,row.tolerance]) {
        input.disabled = !(input===row.minimum ? ['minimum','range'] : ['save','range']).includes(mode);
        input.closest("label").hidden = input.disabled;
      }
      const max = points(row.maximum), buffer = points(row.tolerance);
      row.maximum.setCustomValidity(mode==='range' && max < points(row.minimum) ? 'Maximum must be at least the minimum.' : '');
      row.preview.textContent = !row.maximum.disabled && Number.isFinite(max+buffer)
        ? '×3 '+(mode==='range'||!buffer?'above ':'at ')+number(max+buffer) : '';
    }
    function updateByeControls() {
      multiplier.disabled = !bye.checked;
      daily.hidden = eventPicker.value !== 'alliance_duel';
      daily.querySelector('[data-day-override]').hidden = !byeRules.has(key());
      byeSummary.textContent = eventPicker.value === 'alliance_duel'
        ? 'A bye sets the week default to Strict Save. The multiplier changes contribution credit only. 1.00 gives full credit.'
        : 'This event is inactive in Overall Contribution. Its bye and multiplier are saved for future use.';
    }
    function showWeek() {
      const draft = byeDrafts.get(key());
      const savedMultiplier = byeRules.get(key());
      bye.checked = draft?.bye ?? savedMultiplier !== undefined;
      multiplier.value = draft?.multiplier ?? savedMultiplier ?? 1;
      rows.forEach((row, index) => {
        const target = (dayDrafts.get(weekKey()) || rules.get(weekKey()))?.[index];
        row.mode.value = target?.mode || 'inherit';
        row.minimum.value = target?.minimum ? target.minimum/1e6 : '';
        row.maximum.value = (target?.maximum ?? 6000000)/1e6;
        row.tolerance.value = (target?.tolerance ?? 1500000)/1e6;
        updateInput(row);
        const dayKey = weekKey() + '/' + (index + 1);
        const result = resultsByDay.get(dayKey);
        const players = capturesByDay.get(dayKey);
        row.result.textContent = [
          result && '36C ' + number(result.allianceScore) + ' vs ' + number(result.opponentScore),
          players && number(players) + ' player scores'
        ].filter(Boolean).join(' \u00b7 ') || 'No scores captured';
      });
      updateByeControls();
      status.textContent = '';
      byeStatus.textContent = byeDrafts.has(key()) ? 'Unsaved bye settings.' : '';
      daysStatus.textContent = dayDrafts.has(weekKey()) ? 'Unsaved day targets.' : '';
    }
    function showCycle() {
      const entries = weeks.filter(row => row.cycle === cycle.value);
      week.replaceChildren(...[1, 2, 3, 4].map(value => {
        const opponent = entries.find(row => row.week === value)?.opponent;
        return new Option('Week ' + value + (opponent ? ' · ' + opponent : ''), value);
      }));
      week.value = entries[0]?.week ?? 1;
      showWeek();
    }
    cycle.addEventListener('change', showCycle);
    week.addEventListener('change', showWeek);
    eventPicker.addEventListener('change', showWeek);
    bye.addEventListener('change', () => { updateByeControls(); rememberBye(); });
    multiplier.addEventListener('input', rememberBye);
    rows.forEach(row => {
      row.mode.addEventListener('change', () => { updateInput(row); rememberDays(); });
      for (const input of [row.minimum,row.maximum,row.tolerance]) input.addEventListener('input', () => { updateInput(row); rememberDays(); });
    });
    form.querySelector('[data-save-week]').addEventListener('click', () => {
      rows.forEach(row => { row.mode.value = 'save'; row.maximum.value=6; row.tolerance.value=1.5; updateInput(row); });
      rememberDays();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const settings = event.submitter?.value;
      if (!settings) return;
      const isByeSave = settings === 'bye';
      const feedback = isByeSave ? byeStatus : daysStatus;
      const inputs = isByeSave ? [multiplier] : rows.flatMap(row => [row.minimum,row.maximum,row.tolerance]);
      if (inputs.some(input => !input.reportValidity())) return;
      const payload = { settings, cycle: cycle.value, week: Number(week.value), event: eventPicker.value };
      if (isByeSave) Object.assign(payload, { bye: bye.checked, multiplier: multiplier.valueAsNumber });
      else payload.days = readDays();
      const controls = [...form.querySelectorAll('button, input, select')].filter(control => !control.disabled);
      controls.forEach(control => { control.disabled = true; });
      try {
        if (payload.event==='alliance_duel' && trackedWeek(payload.cycle,payload.week)) {
          feedback.textContent='Checking impact…';
          const data=await api('/api/admin/duel-accountability?cycle='+payload.cycle+'&week='+payload.week).catch(()=>null);
          if(!data?.dayTargets?.length || !data?.players?.length){
            if(!confirm('Week '+payload.week+' · No score preview available. Save these settings without a preview?')){
              feedback.textContent='Draft kept. No changes saved.';return;
            }
          } else {
          const saved=rules.get(weekKey())||[];
          const overrides=Array.from({length:6},(_,i)=>isByeSave?saved[i]:payload.days[i])
            .flatMap((r,i)=>!r||r.mode==='inherit'?[]:[{...r,cycle:payload.cycle,week:payload.week,day:i+1}]);
          const byeActive=isByeSave?payload.bye:byeRules.has(key());
          const proposed=effectiveRules(overrides,byeActive?[payload]:[],payload.cycle,payload.week);
          const preview=proposed.map((rule,i)=>{
            const scores=data.players.filter(p=>p.playerDayScoresAvailable?.[i]!==false && Number.isFinite(p.dayScores[i])).map(p=>p.dayScores[i]);
            const violations=r=>scores.filter(n=>scoreTarget(r,n)[0]==='red').length;
            return names[i]+' · '+(rule.label||'Push')+' · '+violations(data.dayTargets[i])+' → '+violations(rule);
          });
          if(!confirm('Week '+payload.week+' · Red scores before → after\n'+preview.join('\n')+
            '\n\nBased on recorded scores only. Exceptions and future carryovers are excluded. Save these settings?')){
            feedback.textContent='Draft kept. No changes saved.';return;
          }
          }
        }
        await api('/api/admin/duel-targets', { method: 'PUT', body: JSON.stringify(payload) });
        if (isByeSave) {
          if (payload.bye) byeRules.set(key(), payload.multiplier);
          else byeRules.delete(key());
          byeDrafts.delete(key());
        } else {
          rules.set(weekKey(), payload.days);
          dayDrafts.delete(weekKey());
        }
        form.dataset.unsaved=String(Boolean(byeDrafts.size||dayDrafts.size));
        feedback.textContent = isByeSave ? 'Bye settings saved.' : 'Day targets saved.';
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        controls.forEach(control => { control.disabled = false; });
        updateByeControls();
        rows.forEach(updateInput);
      }
    });
    showCycle();
    form.hidden = false;
  } catch (error) {
    status.textContent = error.message;
  }
}
