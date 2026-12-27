const path = '/api/admin/member-pins';
const site = 'https://36c.state261.app';
const localDate = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'America/Vancouver', timeZoneName: 'short'
});

async function request(body) {
  const response = await fetch(path, body ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  } : { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not load member access.');
  return result;
}

const isOpen = invite => Boolean(invite && !invite.used_at && invite.expires_at > Date.now());

const deliveryLabels = {
  unissued: 'Not issued',
  unsent: 'Not marked sent',
  sent: 'Sent'
};
const pinLabels = { unissued: '—', active: 'Active', expired: 'Expired', activated: 'Activated' };
const canInvite = member => member.current && !member.paused && !member.farm;
const canSelect = member => canInvite(member) && !member.activated;
const needsReissue = member => canSelect(member) && member.invite?.purpose === 'invite' &&
  !member.invite.used_at && member.invite.expires_at <= Date.now();

function invitationState(member) {
  const invite = member.invite?.purpose === 'invite' ? member.invite : null;
  const delivery = member.activated || invite?.used_at || invite?.sent_at ? 'sent'
    : invite ? 'unsent' : 'unissued';
  const pin = member.activated || invite?.used_at ? 'activated' : isOpen(invite) ? 'active' : member.invite ? 'expired' : 'unissued';
  return { delivery, pin, invite };
}

function statusBadge(label, status, timestamp, detail) {
  const cell = document.createElement('td');
  const badge = document.createElement('span');
  badge.className = 'member-invite-status';
  badge.dataset.state = status;
  badge.textContent = label;
  cell.append(badge);
  if (timestamp) {
    const time = document.createElement('time');
    time.dateTime = new Date(timestamp).toISOString();
    time.textContent = detail + localDate.format(timestamp);
    cell.append(time);
  }
  return cell;
}

function statusLabel(member) {
  if (isOpen(member.invite)) {
    if (member.invite.purpose === 'recovery') return member.invite.sent_at ? 'Recovery sent' : 'Recovery ready';
    return member.invite.sent_at ? 'Sent' : 'Active';
  }
  if (member.activated) return member.invite?.purpose === 'recovery' && !member.invite.used_at ? 'Recovery expired' : 'Activated';
  return member.invite ? 'Needs reissue' : 'Not issued';
}

function instructions(member, recovery) {
  const expires = localDate.format(member.invite.expires_at);
  return recovery
    ? `Hey ${member.name}, here’s your 36C Alliance Tracker PIN reset. Your username is ${member.uid}. Open the link I send next, enter that username, and paste the recovery PIN from the following message. It expires on ${expires}. Choose and confirm a new six-digit PIN. If your browser asks to save or update your sign-in, save the PIN you just chose.`
    : `Hey ${member.name}, the 36C Alliance Tracker is ready. Open the link in the next message. Your username is your Last Z Player UID (UUID). Copy it from the third message, then paste the temporary PIN from the fourth message. Your temporary PIN expires on ${expires}. Once you sign in, you’ll choose your own six-digit PIN. For future sign-ins, use the same UUID and the PIN you chose. If you need your username again, you can copy your Player UID from your Last Z profile.`;
}

function downloadMessagePlan(recipients) {
  const messages = recipients.flatMap(({ member, pin }) => [
    // Message Lab also accepts template fields. Treat braces in roster names as literals.
    instructions(member, false).replace(/[{}]/g, brace => brace + brace),
    site,
    member.uid,
    pin
  ].map(body => ({ uid: member.uid, body })));
  const file = new Blob([JSON.stringify({ version: 1, messages }, null, 2) + '\n'], { type: 'application/json' });
  const link = document.createElement('a');
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = `36c-invitations-${recipients.length}-members.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return messages.length;
}

export async function mountMemberPinAdmin(main) {
  if (!main || main.querySelector('#member-pin-admin')) return;
  const panel = document.createElement('section');
  panel.id = 'member-pin-admin';
  panel.className = 'card section';
  panel.innerHTML = `
    <h2 class="panel-title">Member Access</h2>
    <div class="toolbar" role="group" aria-label="Member Access section">
      <button class="btn btn-secondary" type="button" data-mode="invite" aria-pressed="true">Invitations</button>
      <button class="btn btn-secondary" type="button" data-mode="recovery" aria-pressed="false">Recovery</button>
    </div>
    <p data-overview></p>
    <div class="toolbar">
      <button class="btn btn-secondary" type="button" data-refresh-roster>Refresh roster</button>
      <button class="btn btn-secondary" type="button" data-load-pins>Reload issued PINs</button>
    </div>
    <div data-batch>
      <dl class="member-invite-summary">
        <div><dt>Not issued</dt><dd data-total-unissued>0</dd></div>
        <div><dt>Ready to send</dt><dd data-total-ready>0</dd></div>
        <div><dt>Available to reload</dt><dd data-total-reload>0</dd></div>
        <div><dt>Needs reissue</dt><dd data-total-reissue>0</dd></div>
        <div><dt>Sent</dt><dd data-total-sent>0</dd></div>
        <div><dt>Activated</dt><dd data-total-activated>0</dd></div>
      </dl>
      <div class="member-invite-filters">
        <div class="field"><label for="member-pin-group-search">Find in invitation queue</label><input id="member-pin-group-search" class="input" type="search" autocomplete="off"></div>
        <div class="field"><label for="member-pin-delivery">Delivery</label>
          <select id="member-pin-delivery" class="select">
            <option value="">All delivery</option>
            <option value="unissued">Not issued</option>
            <option value="unsent">Not marked sent</option>
            <option value="sent">Sent</option>
          </select>
        </div>
        <div class="field"><label for="member-pin-validity">Temporary PIN</label>
          <select id="member-pin-validity" class="select">
            <option value="">All PIN states</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="activated">Activated</option>
          </select>
        </div>
        <div class="field"><label for="member-pin-access">Roster access</label>
          <select id="member-pin-access" class="select">
            <option value="">All access states</option>
            <option value="current">In alliance</option>
            <option value="away">Away</option>
            <option value="paused">Manually paused</option>
          </select>
        </div>
      </div>
      <div class="toolbar">
        <button class="btn btn-secondary" type="button" data-select-pending disabled>Select all in alliance (expired + new)</button>
        <button class="btn btn-secondary" type="button" data-select-shown>Select shown</button>
        <button class="btn btn-secondary" type="button" data-select-not-issued>Select not issued</button>
        <button class="btn btn-secondary" type="button" data-clear-group>Clear selection</button>
      </div>
      <div class="member-invite-list">
        <table class="member-invite-table" aria-label="Invitation status by member">
          <thead><tr><th scope="col">Member</th><th scope="col">Delivery</th><th scope="col">Temporary PIN</th></tr></thead>
          <tbody data-group-list></tbody>
        </table>
      </div>
      <p data-group-status></p>
      <div class="toolbar">
        <button class="btn btn-primary" type="button" data-bulk-reissue disabled>Bulk reissue PINs</button>
        <button class="btn btn-primary" type="button" data-generate disabled>Generate temporary PINs</button>
        <button class="btn btn-secondary" type="button" data-mark-selected-sent disabled>Mark selected as sent</button>
        <button class="btn btn-secondary" type="button" data-export disabled>Export Message Lab JSON</button>
      </div>
      <p data-confirm hidden><span data-confirm-copy></span>
        <button class="btn btn-primary" type="button" data-generate-confirm>Generate now</button>
        <button class="btn btn-secondary" type="button" data-generate-cancel>Cancel</button>
      </p>
    </div>
    <h3 class="member-invite-actions-heading" data-member-actions tabindex="-1">Individual PIN actions</h3>
    <div class="field"><label for="member-pin-search">Find a member</label><input id="member-pin-search" class="input" type="search" autocomplete="off"></div>
    <div class="field"><label for="member-pin-player">Roster member</label><select id="member-pin-player" class="select" disabled></select></div>
    <p data-member-status></p>
    <div class="toolbar">
      <button class="btn btn-primary" type="button" data-issue disabled>Issue temporary PIN</button>
      <button class="btn btn-secondary" type="button" data-copy-instructions disabled>Copy instructions</button>
      <button class="btn btn-secondary" type="button" data-copy-link disabled>Copy link</button>
      <button class="btn btn-secondary" type="button" data-copy-uid disabled>Copy UUID</button>
      <button class="btn btn-secondary" type="button" data-copy-pin disabled>Copy temporary PIN</button>
      <button class="btn btn-secondary" type="button" data-mark-sent disabled>Mark sent</button>
      <button class="btn btn-secondary" type="button" data-access-action disabled>Pause access</button>
    </div>
    <p data-reissue-confirm hidden>Reissue this invitation? The previous PIN will stop working, and the new PIN will expire in five days.
      <button class="btn btn-primary" type="button" data-reissue-now>Reissue now</button>
      <button class="btn btn-secondary" type="button" data-reissue-cancel>Cancel</button>
    </p>
    <textarea class="input" aria-label="Message to copy" data-manual-copy readonly hidden></textarea>
    <p role="status" data-pin-status></p>`;
  const heading = main.querySelector(':scope > .page-head');
  if (heading) heading.after(panel);
  else main.prepend(panel);
  const search = panel.querySelector('#member-pin-search');
  const groupSearch = panel.querySelector('#member-pin-group-search');
  const deliveryFilter = panel.querySelector('#member-pin-delivery');
  const pinFilter = panel.querySelector('#member-pin-validity');
  const accessFilter = panel.querySelector('#member-pin-access');
  const select = panel.querySelector('#member-pin-player');
  const controls = Object.fromEntries(['overview','refresh-roster','load-pins','batch','confirm','confirm-copy','generate','generate-confirm','generate-cancel',
    'export','mark-selected-sent','group-list','group-status','select-shown','select-not-issued','select-pending','bulk-reissue','clear-group','member-status','member-actions',
    'total-unissued','total-ready','total-reload','total-reissue','total-sent','total-activated','access-action',
    'reissue-confirm','reissue-now','reissue-cancel',
    'issue','copy-instructions','copy-link','copy-uid','copy-pin','mark-sent','manual-copy','pin-status'].map(name => [name, panel.querySelector(`[data-${name}]`)]));
  const modeButtons = [...panel.querySelectorAll('[data-mode]')];
  let members = [];
  let rosterCapturedAt;
  let mode = 'invite';
  let busy = false;
  // Raw codes are held in memory only. Reloading them requires an explicit admin action.
  const codes = new Map();
  const group = new Set();
  let pendingRequest = null;
  const selected = () => members.find(member => member.uid === select.value);
  const availablePin = member => member.invite && codes.get(member.uid)?.version === member.invite.version;
  const canReload = member => canInvite(member) && isOpen(member.invite) && !member.invite.sent_at &&
    member.invite.version.startsWith('v2:') && !availablePin(member);
  function invitationLabel(member) {
    if (!isOpen(member.invite) || member.invite.sent_at) return statusLabel(member);
    if (!canInvite(member)) return 'Access unavailable';
    if (availablePin(member)) return member.activated ? 'Recovery ready' : 'Ready to send';
    if (canReload(member)) return 'Available to reload';
    return member.activated ? 'Recovery active; PIN unavailable here' : 'Active; PIN unavailable here';
  }
  async function refreshRoster() {
    controls.confirm.hidden = true;
    ({ members, rosterCapturedAt } = await request());
    for (const [uid, code] of codes) {
      const member = members.find(item => item.uid === uid);
      if (!member || !canInvite(member) || !isOpen(member.invite) || member.invite.version !== code.version) codes.delete(uid);
    }
  }

  const show = message => { controls['pin-status'].textContent = message; };
  const clearManualCopy = () => {
    controls['manual-copy'].hidden = true;
    controls['manual-copy'].value = '';
  };

  const groupMatches = () => {
    const filter = groupSearch.value.trim().toLocaleLowerCase();
    return members.filter(member => {
      if (!member.name.toLocaleLowerCase().includes(filter) && !member.uid.includes(filter)) return false;
      const { delivery, pin } = invitationState(member);
      const access = accessFilter.value;
      return (!deliveryFilter.value || delivery === deliveryFilter.value) && (!pinFilter.value || pin === pinFilter.value) &&
        (!access || (access === 'paused' ? member.paused : access === 'current' ? member.current : !member.current));
    });
  };
  const inGroup = member => !group.size || group.has(member.uid);
  const notIssued = member => rosterCapturedAt && canSelect(member) && !member.invite;
  const pendingMembers = () => members.filter(member => inGroup(member) && notIssued(member));
  const selectedExpired = () => members.filter(member => group.has(member.uid) && needsReissue(member));
  const exportable = () => members.flatMap(member => {
    const code = codes.get(member.uid);
    const invite = member.invite;
    return inGroup(member) && canSelect(member) && isOpen(invite) && invite.purpose === 'invite' && !invite.sent_at &&
      code && code.version === invite.version && /^\d{6}$/.test(code.pin) ? [{ member, pin: code.pin }] : [];
  });

  const selectedUnsent = () => members.filter(member => group.has(member.uid) &&
    member.invite?.purpose === 'invite' && invitationState(member).delivery === 'unsent');

  function renderGroupStatus() {
    const ready = exportable().length;
    const pending = pendingMembers().length;
    const matches = groupMatches();
    const expired = selectedExpired().length;
    const scope = group.size ? `${group.size} selected` : 'No selection (generate uses all eligible new members)';
    const tooMany = group.size && expired+pending>100;
    controls['group-status'].textContent = `${matches.length} shown · ${scope} · ${expired} expired selected · ${pending} new · ${ready} ready to export` +
      (tooMany ? ' · Select up to 100 invitations per batch.' : '');
    controls['select-pending'].disabled = busy || !rosterCapturedAt || !members.some(m => notIssued(m) || needsReissue(m));
    controls['bulk-reissue'].disabled = busy || !rosterCapturedAt || !expired || tooMany;
    controls['bulk-reissue'].textContent = expired && pending ? 'Bulk reissue + issue new PINs' : 'Bulk reissue PINs';
    controls.generate.hidden = expired>0;
    controls.generate.disabled = busy || !pending || expired>0 || tooMany;
    controls.export.disabled = busy || !ready;
    controls['mark-selected-sent'].disabled = busy || !selectedUnsent().length;
    controls['select-shown'].disabled = busy || !matches.some(canSelect);
    controls['select-not-issued'].disabled = busy || !matches.some(notIssued);
    controls['clear-group'].disabled = busy || !group.size;
  }

  function renderGroupList() {
    const totals = { unissued: 0, ready: 0, reload: 0, reissue: 0, sent: 0, activated: 0 };
    for (const member of members) {
      const { delivery, pin } = invitationState(member);
      if (notIssued(member)) totals.unissued++;
      if (canSelect(member) && delivery === 'unsent' && pin === 'active') {
        if (availablePin(member)) totals.ready++;
        else if (canReload(member)) totals.reload++;
      }
      if (delivery === 'sent') totals.sent++;
      if (needsReissue(member)) totals.reissue++;
      if (pin === 'activated') totals.activated++;
    }
    for (const [key, count] of Object.entries(totals)) controls[`total-${key}`].textContent = count;

    const rows = groupMatches().map(member => {
      const row = document.createElement('tr');
      const cell = document.createElement('th');
      cell.scope = 'row';
      const identity = document.createElement('div');
      identity.className = 'member-invite-identity';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = member.uid;
      input.checked = group.has(member.uid);
      input.disabled = busy || !canSelect(member);
      input.setAttribute('aria-label', `Select ${member.name}`);
      identity.append(input);
      const name = document.createElement('button');
      name.textContent = member.name;
      name.type = 'button';
      name.dataset.manageMember = member.uid;
      name.disabled = busy;
      name.setAttribute('aria-label', `Manage access for ${member.name}`);
      identity.append(name);
      cell.append(identity);
      const access = document.createElement('small');
      access.className = 'member-access-note';
      access.textContent = [
        member.current ? '' : 'Away',
        member.paused ? 'Manually paused' : '',
        member.current && !member.paused ? member.enabled ? 'Access active' : 'No sign-in yet' : ''
      ].filter(Boolean).join(' · ');
      cell.append(access);
      const { delivery, pin, invite } = invitationState(member);
      const timestamp = pin === 'activated' ? invite?.used_at : invite?.expires_at;
      const pinLabel = pin === 'expired' ? 'Needs reissue' : pinLabels[pin];
      row.append(cell, statusBadge(deliveryLabels[delivery], delivery, invite?.sent_at ?? invite?.used_at, ''),
        statusBadge(pinLabel, pin, timestamp, pin === 'active' ? 'Until ' : ''));
      return row;
    });
    if (!rows.length) {
      const empty = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 3;
      cell.textContent = members.length ? 'No members match these filters.' : 'No approved members to show.';
      empty.append(cell);
      rows.push(empty);
    }
    controls['group-list'].replaceChildren(...rows);
    renderGroupStatus();
  }

  function renderSelection() {
    clearManualCopy();
    controls['reissue-confirm'].hidden = true;
    const member = selected();
    const active = member && canInvite(member) && isOpen(member.invite) && member.invite.purpose === mode;
    const code = codes.get(member?.uid);
    const recovery = mode === 'recovery';
    controls['member-status'].textContent = member ? [
      invitationLabel(member),
      active ? 'Expires ' + localDate.format(member.invite.expires_at) : '',
      member.current ? '' : 'Away · sign-in paused by roster',
      member.paused ? 'Manually paused' : ''
    ].filter(Boolean).join(' · ') : '';
    controls.issue.textContent = recovery ? 'Issue recovery PIN' : member?.invite ? 'Reissue PIN' : 'Issue temporary PIN';
    controls.issue.disabled = busy || !rosterCapturedAt || !member || !canInvite(member) || member.activated !== recovery;
    controls['access-action'].textContent = member?.paused ? 'Restore access' : 'Pause access';
    controls['access-action'].disabled = busy || !member;
    controls['copy-instructions'].disabled = busy || !active;
    controls['copy-link'].disabled = busy || !active;
    controls['copy-uid'].hidden = recovery;
    controls['copy-uid'].disabled = busy || !active || recovery;
    controls['copy-pin'].textContent = recovery ? 'Copy recovery PIN' : 'Copy temporary PIN';
    controls['copy-pin'].disabled = busy || !active || !code || code.version !== member.invite.version;
    controls['mark-sent'].disabled = busy || !member?.invite || member.invite.purpose !== mode || Boolean(member.invite.sent_at || member.invite.used_at);
  }

  function render() {
    const previous = select.value;
    const filter = search.value.trim().toLocaleLowerCase();
    const matches = members.filter(member => (mode === 'invite' || member.activated) &&
      (member.name.toLocaleLowerCase().includes(filter) || member.uid.includes(filter)));
    select.replaceChildren(new Option(matches.length ? 'Select a member' : 'No matching members', ''));
    for (const member of matches) select.add(new Option(`${member.name} — ${invitationLabel(member)}`, member.uid));
    select.value = matches.some(member => member.uid === previous) ? previous : '';
    select.disabled = busy || !matches.length;
    controls.overview.textContent = rosterCapturedAt
      ? 'Roster imported ' + localDate.format(new Date(rosterCapturedAt)) + '. ' +
        members.filter(member => member.current).length + ' in alliance. ' +
        (mode === 'invite' ? 'Mark delivery after sending. Activation also counts as sent.' : 'Recovery PINs expire after 24 hours.')
      : 'Run Pull + Sync Duel / 36C Growth and wait for the roster upload. PIN issuance requires an imported roster.';
    controls['refresh-roster'].disabled = busy;
    controls['load-pins'].disabled = busy || !rosterCapturedAt || !members.some(canReload);
    controls.batch.hidden = mode !== 'invite';
    renderGroupList();
    renderSelection();
  }

  async function change(body) {
    if (busy) return;
    busy = true;
    show('');
    controls.confirm.hidden = true;
    render();
    try {
      const result = await request(body);
      if (body.action === 'reissue-group' && result.issued.length) {
        // Keep export scoped to this batch even when the admin had other codes loaded.
        group.clear();
        for (const code of result.issued) group.add(code.uid);
      }
      for (const code of result.issued ?? []) codes.set(code.uid, code);
      await refreshRoster();
      if (body.action === 'reissue-group') {
        const issued = result.issued.length;
        const skipped = body.invitations.length-issued;
        show(`${issued} PINs issued. ${skipped} skipped because their status changed. ` +
          (issued ? 'Check the ready count and export Message Lab JSON.' : 'Refresh the roster and select again.'));
        return;
      }
      show(body.action === 'pause' ? 'Account access paused.' :
        body.action === 'restore' ? 'Manual pause removed. Access follows the roster.' :
        body.action === 'mark-sent' ? 'Marked as sent.' :
        body.action === 'mark-group-sent' ? `Marked ${result.updated} as sent.` :
        result.issued?.length ? `${result.issued.length} PIN${result.issued.length === 1 ? '' : 's'} ${body.action === 'load-pins' ? 'reloaded' : 'issued'}. Copy individual messages or export the invitation group.` :
          body.action === 'load-pins' ? 'No additional unsent PINs are available to reload.' :
          'No PINs were issued. Check the member’s current status.');
    } catch (error) {
      show(error.message);
      try { await refreshRoster(); } catch {} // Keep the action error visible if the refresh also fails.
    } finally {
      busy = false;
      render();
    }
  }

  async function exportInvitations() {
    busy = true;
    show('');
    render();
    try {
      await refreshRoster();
      const ready = exportable();
      if (!ready.length) {
        show('There are no current unsent PINs to export in this group.');
        return;
      }
      const messageCount = downloadMessagePlan(ready);
      show(`Downloaded ${messageCount} messages for ${ready.length} members. The file contains their temporary PINs.`);
    } catch (error) {
      show(error.message);
    } finally {
      busy = false;
      render();
    }
  }

  async function copy(value, message) {
    clearManualCopy();
    try {
      await navigator.clipboard.writeText(value);
      show(message);
    } catch {
      const field = controls['manual-copy'];
      field.value = value;
      field.hidden = false;
      field.focus();
      field.select();
      show('Use your device’s Copy command to copy the selected text.');
    }
  }

  search.addEventListener('input', render);
  groupSearch.addEventListener('input', renderGroupList);
  deliveryFilter.addEventListener('change', renderGroupList);
  pinFilter.addEventListener('change', renderGroupList);
  accessFilter.addEventListener('change', renderGroupList);
  controls['group-list'].addEventListener('click', event => {
    const button = event.target.closest('button[data-manage-member]');
    if (!button || busy) return;
    search.value = '';
    render();
    select.value = button.dataset.manageMember;
    show('');
    renderSelection();
    controls['member-actions'].focus();
  });
  controls['group-list'].addEventListener('change', event => {
    const input = event.target;
    if (input.type !== 'checkbox') return;
    if (input.checked) group.add(input.value);
    else group.delete(input.value);
    controls.confirm.hidden = true;
    renderGroupStatus();
  });
  controls['select-pending'].addEventListener('click', () => {
    group.clear();
    groupSearch.value = deliveryFilter.value = pinFilter.value = '';
    accessFilter.value = 'current';
    for (const member of members) {
      if (notIssued(member) || needsReissue(member)) group.add(member.uid);
    }
    controls.confirm.hidden = true;
    show('Selected current members with expired or missing invitations. Uncheck anyone you want to skip.');
    renderGroupList();
  });
  controls['select-shown'].addEventListener('click', () => {
    for (const member of groupMatches().filter(canSelect)) group.add(member.uid);
    controls.confirm.hidden = true;
    renderGroupList();
  });
  controls['select-not-issued'].addEventListener('click', () => {
    group.clear();
    for (const member of groupMatches().filter(notIssued)) group.add(member.uid);
    controls.confirm.hidden = true;
    renderGroupList();
  });
  controls['clear-group'].addEventListener('click', () => {
    group.clear();
    controls.confirm.hidden = true;
    renderGroupList();
  });
  select.addEventListener('change', () => { show(''); renderSelection(); });
  for (const button of modeButtons) button.addEventListener('click', () => {
    if (busy) return;
    mode = button.dataset.mode;
    for (const tab of modeButtons) tab.setAttribute('aria-pressed', String(tab === button));
    controls.confirm.hidden = true;
    show('');
    render();
  });
  controls['load-pins'].addEventListener('click', () => change({ action: 'load-pins' }));
  controls['refresh-roster'].addEventListener('click', async () => {
    controls.confirm.hidden = true;
    busy = true;
    render();
    try {
      await refreshRoster();
      show('Roster refreshed.');
    } catch (error) {
      show(error.message);
    } finally {
      busy = false;
      render();
    }
  });
  controls.generate.addEventListener('click', () => {
    const pending = pendingMembers();
    if (busy || !pending.length) return;
    pendingRequest = group.size ? { action:'issue-group', uids:pending.map(m=>m.uid) } : { action:'issue-all' };
    controls['confirm-copy'].textContent = `Generate temporary PINs for ${pending.length} new members? The five-day window starts now.`;
    controls['generate-confirm'].textContent = 'Generate now';
    controls.confirm.hidden = false;
  });
  controls['bulk-reissue'].addEventListener('click', () => {
    const expired = selectedExpired();
    const fresh = pendingMembers();
    if (busy || !group.size || !expired.length || expired.length+fresh.length>100) return;
    const invitations = [...expired,...fresh].map(({uid,invite}) => ({uid,version:invite?.version ?? null}));
    pendingRequest = {action:'reissue-group',invitations};
    controls['confirm-copy'].textContent = `Reissue ${expired.length} expired PINs and issue ${fresh.length} first invitations for ${invitations.length} current members? PINs expire in five days. Export and send after confirming.`;
    controls['generate-confirm'].textContent = 'Confirm and issue';
    controls.confirm.hidden = false;
  });
  controls['generate-cancel'].addEventListener('click', () => { controls.confirm.hidden = true; });
  controls['generate-confirm'].addEventListener('click', () => {
    if (!busy && !controls.confirm.hidden && pendingRequest) change(pendingRequest);
  });
  controls.export.addEventListener('click', exportInvitations);
  controls['mark-selected-sent'].addEventListener('click', () => {
    const invitations = selectedUnsent().map(({ uid, invite }) => ({ uid, version: invite.version }));
    if (invitations.length && !busy) change({ action: 'mark-group-sent', invitations });
  });
  controls.issue.addEventListener('click', () => {
    const member = selected();
    if (!member || busy) return;
    if (mode === 'invite' && member.invite) {
      controls.confirm.hidden = true;
      controls['reissue-confirm'].hidden = false;
      return;
    }
    change({ action: mode === 'recovery' ? 'recover' : 'issue', uid: member.uid });
  });
  controls['reissue-cancel'].addEventListener('click', () => { controls['reissue-confirm'].hidden = true; });
  controls['reissue-now'].addEventListener('click', () => {
    const member = selected();
    if (member?.invite && !busy) change({ action: 'reissue', uid: member.uid, version: member.invite.version });
  });
  controls['mark-sent'].addEventListener('click', () => {
    const member = selected();
    if (member?.invite && !member.invite.sent_at && !member.invite.used_at) change({ action: 'mark-sent', uid: member.uid, version: member.invite.version });
  });
  controls['access-action'].addEventListener('click', () => {
    const member = selected();
    if (member && !busy) change({ action: member.paused ? 'restore' : 'pause', uid: member.uid });
  });
  controls['copy-instructions'].addEventListener('click', () => {
    const member = selected();
    if (isOpen(member?.invite)) void copy(instructions(member, mode === 'recovery'), 'Instructions copied.');
  });
  controls['copy-link'].addEventListener('click', () => { void copy(site, 'Website link copied.'); });
  controls['copy-uid'].addEventListener('click', () => {
    const member = selected();
    if (member) void copy(member.uid, 'UUID copied.');
  });
  controls['copy-pin'].addEventListener('click', () => {
    const member = selected();
    const code = codes.get(member?.uid);
    if (isOpen(member?.invite) && code?.version === member.invite.version) void copy(code.pin, 'PIN copied.');
  });
  try {
    await refreshRoster();
    render();
  } catch (error) {
    show(error.message);
  }
}
