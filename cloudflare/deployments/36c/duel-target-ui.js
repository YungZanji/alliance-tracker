const names = ['Tank', 'Build', 'Science', 'Hero', 'Train', 'Enemy Buster'];
const number = value => value.toLocaleString('en-US');

export function scoreTarget(rule, value) {
  if (rule?.mode === 'save') {
    if (value < 6e6) return ['yellow', 'Below save target'];
    if (value <= 7.5e6) return ['green', 'In save range'];
    if (value <= 9.5e6) return ['yellow', 'Above save range'];
    return ['red', 'Over save limit'];
  }
  if (rule?.mode === 'minimum') {
    if (value >= rule.minimum) return ['green', 'Met minimum'];
    if (value >= rule.minimum - 5e6) return ['yellow', 'Within 5 million of minimum'];
    return ['red', 'Below minimum'];
  }
  return [];
}

export function targetScoreCell(data, value, index, formatted, playerScoreAvailable) {
  if (playerScoreAvailable === false || data.days?.[index]?.playerScoresAvailable === false) {
    return '<td class="numeric muted" data-duel-target title="Player score unavailable" aria-label="Player score unavailable"></td>';
  }
  const rule = data.dayTargets?.find(target => target.day === index + 1);
  const [color, label] = data.days?.[index]?.calculatedTotal > 0 ? scoreTarget(rule, value) : [];
  const style = { green: 'duel-daily-met', yellow: 'duel-target-yellow', red: 'duel-daily-low' }[color];
  return color
    ? `<td class="numeric duel-daily-score ${style}" data-duel-target title="${label}" aria-label="${formatted}: ${label}">${formatted}</td>`
    : `<td class="numeric"${rule ? ' data-duel-target' : ''}>${formatted}</td>`;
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
        <p>Mark Save days or set a minimum here. A full week of Save days uses normal contribution credit unless you also set a bye above.</p>
        <p data-day-override hidden>A Duel bye currently applies Strict Save to all six days. The targets below are kept for when the bye is cleared.</p>
        <button type="button" class="btn" data-save-week>Mark all six days as Save</button>
        <div class="table-wrap"><table><thead><tr><th>Day</th><th>Mode</th><th>Minimum points</th><th>Duel results</th></tr></thead>
        <tbody>${names.map((name, index) => `<tr><th scope="row">Day ${index + 1} · ${name}</th><td>
          <select class="select" aria-label="${name} mode"><option value="normal">Normal / Push</option><option value="save">Strict Save</option><option value="minimum">Minimum</option></select>
        </td><td><input class="input" aria-label="${name} minimum points" type="number" min="1" max="9007199254740991" step="1" required disabled></td><td data-duel-result></td></tr>`).join('')}</tbody></table></div>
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
    const rows = [...form.querySelectorAll('tbody tr')].map(row => ({
      mode: row.querySelector('select'), minimum: row.querySelector('input'), result: row.querySelector('[data-duel-result]')
    }));
    const cycles = [...new Set([...weeks, ...targets].map(row => row.cycle))].sort().reverse();
    if (!cycles.length) {
      status.textContent = 'Sync an Alliance Duel to configure its weeks.';
      return;
    }
    cycles.forEach(value => cycle.add(new Option(value === cycles[0] ? value + ' · Latest Duel cycle' : value, value)));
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
    const readDays = () => rows.map(row => ({ mode: row.mode.value, minimum: row.minimum.valueAsNumber }));
    function rememberDays() {
      dayDrafts.set(weekKey(), readDays());
      daysStatus.textContent = 'Unsaved day targets.';
    }
    function rememberBye() {
      byeDrafts.set(key(), { bye: bye.checked, multiplier: multiplier.value });
      byeStatus.textContent = 'Unsaved bye settings.';
    }
    function updateInput(row) { row.minimum.disabled = row.mode.value !== 'minimum'; }
    function updateByeControls() {
      multiplier.disabled = !bye.checked;
      daily.hidden = eventPicker.value !== 'alliance_duel';
      daily.querySelector('[data-day-override]').hidden = !byeRules.has(key());
      byeSummary.textContent = eventPicker.value === 'alliance_duel'
        ? 'A Duel bye applies Strict Save to all six days and uses this multiplier for credited Duel points. 1.00 means full credit.'
        : 'This event is inactive in Overall Contribution. Its bye and multiplier are saved for future use.';
    }
    function showWeek() {
      const draft = byeDrafts.get(key());
      const savedMultiplier = byeRules.get(key());
      bye.checked = draft?.bye ?? savedMultiplier !== undefined;
      multiplier.value = draft?.multiplier ?? savedMultiplier ?? 1;
      rows.forEach((row, index) => {
        const target = (dayDrafts.get(weekKey()) || rules.get(weekKey()))?.[index];
        row.mode.value = target?.mode || 'normal';
        row.minimum.value = target?.minimum || '';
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
      row.minimum.addEventListener('input', rememberDays);
    });
    form.querySelector('[data-save-week]').addEventListener('click', () => {
      rows.forEach(row => { row.mode.value = 'save'; updateInput(row); });
      rememberDays();
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const settings = event.submitter?.value;
      if (!settings) return;
      const isByeSave = settings === 'bye';
      const feedback = isByeSave ? byeStatus : daysStatus;
      const inputs = isByeSave ? [multiplier] : rows.map(row => row.minimum);
      if (inputs.some(input => !input.reportValidity())) return;
      const payload = { settings, cycle: cycle.value, week: Number(week.value), event: eventPicker.value };
      if (isByeSave) Object.assign(payload, { bye: bye.checked, multiplier: multiplier.valueAsNumber });
      else payload.days = readDays();
      const controls = [...form.querySelectorAll('button, input, select')].filter(control => !control.disabled);
      controls.forEach(control => { control.disabled = true; });
      try {
        await api('/api/admin/duel-targets', { method: 'PUT', body: JSON.stringify(payload) });
        if (isByeSave) {
          if (payload.bye) byeRules.set(key(), payload.multiplier);
          else byeRules.delete(key());
          byeDrafts.delete(key());
        } else {
          rules.set(weekKey(), payload.days);
          dayDrafts.delete(weekKey());
        }
        feedback.textContent = isByeSave ? 'Bye settings saved.' : 'Day targets saved.';
      } catch (error) {
        feedback.textContent = error.message;
      } finally {
        controls.forEach(control => { control.disabled = false; });
        updateByeControls();
      }
    });
    showCycle();
    form.hidden = false;
  } catch (error) {
    status.textContent = error.message;
  }
}
