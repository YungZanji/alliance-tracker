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

function statusLabel(member) {
  if (isOpen(member.invite)) {
    if (member.invite.purpose === 'recovery') return member.invite.sent_at ? 'Recovery sent' : 'Recovery ready';
    return member.invite.sent_at ? 'Sent' : 'Ready to send';
  }
  if (member.activated) return member.invite?.purpose === 'recovery' && !member.invite.used_at ? 'Recovery expired' : 'Activated';
  return member.invite ? 'Expired' : 'Not issued';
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
    <div data-batch>
      <details class="section">
        <summary>Choose recipients for a group</summary>
        <div class="field"><label for="member-pin-group-search">Filter group recipients</label><input id="member-pin-group-search" class="input" type="search" autocomplete="off"></div>
        <div class="toolbar">
          <button class="btn btn-secondary" type="button" data-select-shown>Select shown</button>
          <button class="btn btn-secondary" type="button" data-select-not-issued>Select not issued</button>
          <button class="btn btn-secondary" type="button" data-clear-group>Clear selection</button>
        </div>
        <div role="group" aria-label="Group recipients" data-group-list style="max-height:16rem;overflow:auto"></div>
      </details>
      <p data-group-status></p>
      <div class="toolbar">
        <button class="btn btn-primary" type="button" data-generate disabled>Generate temporary PINs</button>
        <button class="btn btn-secondary" type="button" data-export disabled>Export Message Lab JSON</button>
      </div>
      <p data-confirm hidden><span data-confirm-copy></span>
        <button class="btn btn-primary" type="button" data-generate-confirm>Generate now</button>
        <button class="btn btn-secondary" type="button" data-generate-cancel>Cancel</button>
      </p>
    </div>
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
  const select = panel.querySelector('#member-pin-player');
  const controls = Object.fromEntries(['overview','batch','confirm','confirm-copy','generate','generate-confirm','generate-cancel',
    'export','group-list','group-status','select-shown','select-not-issued','clear-group','member-status',
    'reissue-confirm','reissue-now','reissue-cancel',
    'issue','copy-instructions','copy-link','copy-uid','copy-pin','mark-sent','manual-copy','pin-status'].map(name => [name, panel.querySelector(`[data-${name}]`)]));
  const modeButtons = [...panel.querySelectorAll('[data-mode]')];
  let members = [];
  let mode = 'invite';
  let busy = false;
  // Raw codes live only in this open panel and are never returned by the queue API.
  const codes = new Map();
  const group = new Set();
  const selected = () => members.find(member => member.uid === select.value);
  const show = message => { controls['pin-status'].textContent = message; };
  const clearManualCopy = () => {
    controls['manual-copy'].hidden = true;
    controls['manual-copy'].value = '';
  };

  const groupMatches = () => {
    const filter = groupSearch.value.trim().toLocaleLowerCase();
    return members.filter(member => !member.activated && (member.name.toLocaleLowerCase().includes(filter) || member.uid.includes(filter)));
  };
  const inGroup = member => !group.size || group.has(member.uid);
  const notIssued = member => !member.activated && !member.invite;
  const pendingMembers = () => members.filter(member => inGroup(member) && notIssued(member));
  const exportable = () => members.flatMap(member => {
    const code = codes.get(member.uid);
    const invite = member.invite;
    return inGroup(member) && !member.activated && isOpen(invite) && invite.purpose === 'invite' && !invite.sent_at &&
      code && code.version === invite.version && /^\d{6}$/.test(code.pin) ? [{ member, pin: code.pin }] : [];
  });

  function renderGroupStatus() {
    const ready = exportable().length;
    const pending = pendingMembers().length;
    const scope = group.size ? `${group.size} selected` : 'All eligible members';
    controls['group-status'].textContent = `${scope} · ${pending} need an invitation · ${ready} ready to export`;
    controls['confirm-copy'].textContent = `Generate temporary PINs for ${pending} members? Their five-day window starts now.`;
    controls.generate.disabled = busy || !pending;
    controls.export.disabled = busy || !ready;
    controls['select-shown'].disabled = busy || !groupMatches().length;
    controls['select-not-issued'].disabled = busy || !groupMatches().some(notIssued);
    controls['clear-group'].disabled = busy || !group.size;
  }

  function renderGroupList() {
    const rows = groupMatches().map(member => {
      const label = document.createElement('label');
      label.style.display = 'block';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = member.uid;
      input.checked = group.has(member.uid);
      input.disabled = busy;
      label.append(input, ` ${member.name} — ${statusLabel(member)}`);
      return label;
    });
    controls['group-list'].replaceChildren(...rows);
    renderGroupStatus();
  }

  function renderSelection() {
    clearManualCopy();
    controls['reissue-confirm'].hidden = true;
    const member = selected();
    const active = isOpen(member?.invite) && member.invite.purpose === mode;
    const code = codes.get(member?.uid);
    const recovery = mode === 'recovery';
    controls['member-status'].textContent = member
      ? `${statusLabel(member)}${active ? ' · Expires ' + localDate.format(member.invite.expires_at) : ''}` : '';
    controls.issue.textContent = recovery ? 'Issue recovery PIN' : member?.invite ? 'Reissue PIN' : 'Issue temporary PIN';
    controls.issue.disabled = busy || !member || member.activated !== recovery;
    controls['copy-instructions'].disabled = busy || !active;
    controls['copy-link'].disabled = busy || !active;
    controls['copy-uid'].hidden = recovery;
    controls['copy-uid'].disabled = busy || !active || recovery;
    controls['copy-pin'].textContent = recovery ? 'Copy recovery PIN' : 'Copy temporary PIN';
    controls['copy-pin'].disabled = busy || !active || !code || code.version !== member.invite.version;
    controls['mark-sent'].disabled = busy || !active || Boolean(member.invite.sent_at);
  }

  function render() {
    const previous = select.value;
    const filter = search.value.trim().toLocaleLowerCase();
    const matches = members.filter(member => (mode === 'invite' || member.activated) &&
      (member.name.toLocaleLowerCase().includes(filter) || member.uid.includes(filter)));
    select.replaceChildren(new Option(matches.length ? 'Select a member' : 'No matching members', ''));
    for (const member of matches) select.add(new Option(`${member.name} — ${statusLabel(member)}`, member.uid));
    select.value = matches.some(member => member.uid === previous) ? previous : '';
    select.disabled = busy || !matches.length;
    const pending = members.filter(notIssued).length;
    const activated = members.filter(member => member.activated).length;
    controls.overview.textContent = mode === 'invite'
      ? `${members.length} approved members · ${activated} activated · ${pending} need an invitation. Copy or export newly issued PINs before leaving Admin.`
      : 'Verify the member before issuing a recovery PIN. Recovery PINs expire after 24 hours.';
    controls.batch.hidden = mode !== 'invite';
    renderGroupList();
    renderSelection();
  }

  async function change(body) {
    busy = true;
    show('');
    controls.confirm.hidden = true;
    render();
    try {
      const result = await request(body);
      for (const code of result.issued ?? []) codes.set(code.uid, code);
      ({ members } = await request());
      show(body.action === 'mark-sent' ? 'Marked as sent.' :
        result.issued.length ? `${result.issued.length} PIN${result.issued.length === 1 ? '' : 's'} issued. Copy individual messages or export the invitation group.` :
          'No PINs were issued. Check the member’s current status.');
    } catch (error) {
      show(error.message);
      try { ({ members } = await request()); } catch {} // Keep the action error visible if the refresh also fails.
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
      ({ members } = await request());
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
  controls['group-list'].addEventListener('change', event => {
    const input = event.target;
    if (input.type !== 'checkbox') return;
    if (input.checked) group.add(input.value);
    else group.delete(input.value);
    controls.confirm.hidden = true;
    renderGroupStatus();
  });
  controls['select-shown'].addEventListener('click', () => {
    for (const member of groupMatches()) group.add(member.uid);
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
  controls.generate.addEventListener('click', () => { controls.confirm.hidden = false; });
  controls['generate-cancel'].addEventListener('click', () => { controls.confirm.hidden = true; });
  controls['generate-confirm'].addEventListener('click', () => change(group.size ? { action: 'issue-group', uids: [...group] } : { action: 'issue-all' }));
  controls.export.addEventListener('click', exportInvitations);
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
    if (isOpen(member?.invite)) change({ action: 'mark-sent', uid: member.uid, version: member.invite.version });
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
    ({ members } = await request());
    render();
  } catch (error) {
    show(error.message);
  }
}
