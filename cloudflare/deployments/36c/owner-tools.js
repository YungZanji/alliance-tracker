const previewKey = '36c-member-view';
const ownerPinPath = '/api/admin/owner-pin';

async function request(path, data) {
  const response = await fetch(path, data ? {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data)
  } : { cache: 'no-store' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not complete the request.');
  return result;
}

function openHome() {
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}

export async function mountOwnerTools(main, user) {
  if (!user?.isAdmin || !main || main.querySelector('#owner-tools')) return;

  const panel = document.createElement('section');
  panel.className = 'card section';
  panel.id = 'owner-tools';
  panel.innerHTML = `
    <h2 class="panel-title">Owner sign-in</h2>
    <p data-owner-pin-state></p>
    <form data-owner-pin-form hidden>
      <div class="field"><label for="owner-uuid">Username (UUID)</label>
        <input id="owner-uuid" name="username" class="input" autocomplete="username" readonly></div>
      <div class="field"><label for="owner-current-password">Current Admin password</label>
        <input id="owner-current-password" name="current-password" class="input" type="password" autocomplete="current-password" maxlength="128" required></div>
      <div class="field"><label for="owner-new-pin">New PIN</label>
        <input id="owner-new-pin" name="new-password" class="input" type="password" autocomplete="new-password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></div>
      <div class="field"><label for="owner-pin-confirmation">Confirm new PIN</label>
        <input id="owner-pin-confirmation" name="confirmation" class="input" type="password" autocomplete="new-password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required></div>
      <button class="btn btn-primary" type="submit">Set owner PIN</button>
    </form>
    <div class="section">
      <h2 class="panel-title">Member view</h2>
      <p>Preview the tracker with your account’s member permissions. Sign in again to return to Admin.</p>
      <button class="btn btn-secondary" type="button" data-start-member-view>View as member</button>
    </div>
    <p role="status" data-owner-status></p>`;
  main.prepend(panel);
  const form = panel.querySelector('[data-owner-pin-form]');
  const pinState = panel.querySelector('[data-owner-pin-state]');
  const status = panel.querySelector('[data-owner-status]');
  const save = form.querySelector('button');
  const preview = panel.querySelector('[data-start-member-view]');

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const fields = new FormData(form);
    save.disabled = true;
    status.textContent = '';
    try {
      await request(ownerPinPath, {
        password: fields.get('current-password'),
        pin: fields.get('new-password'),
        confirmation: fields.get('confirmation')
      });
      form.remove();
      pinState.textContent = 'Owner PIN set. Next time, sign in with your UUID and PIN.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      save.disabled = false;
    }
  });
  preview.addEventListener('click', async () => {
    preview.disabled = true;
    status.textContent = '';
    try {
      await request('/api/auth/admin-logout', {});
      sessionStorage.setItem(previewKey, user.publicId);
      openHome();
    } catch (error) {
      status.textContent = error.message;
      preview.disabled = false;
    }
  });
  try {
    const { uid, configured } = await request(ownerPinPath);
    pinState.textContent = configured
      ? 'Sign in with your UUID and PIN.'
      : 'Choose a private six-digit PIN for the same sign-in form members use.';
    if (!configured) {
      form.querySelector('#owner-uuid').value = uid;
      form.hidden = false;
    }
  } catch (error) {
    status.textContent = error.message;
  }
}

export function mountMemberViewBanner(user) {
  if (user.isAdmin || sessionStorage.getItem(previewKey) !== user.publicId) return;
  const banner = document.createElement('aside');
  banner.className = 'member-view-banner';
  banner.innerHTML = `<span>Member view</span>
    <button class="btn btn-secondary" type="button">Return to Admin sign-in</button>
    <span role="status"></span>`;
  const button = banner.querySelector('button');
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await request('/api/auth/logout', {});
      clearMemberView();
      openHome();
    } catch (error) {
      banner.querySelector('[role="status"]').textContent = error.message;
      button.disabled = false;
    }
  });
  document.querySelector('.site-header')?.after(banner);
}

export function clearMemberView() {
  sessionStorage.removeItem(previewKey);
}
