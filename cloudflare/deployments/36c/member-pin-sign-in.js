const demoUid = '3600000000000001';

export const pinSignInFields = `
  <div id="local-member-fields">
    <div class="field" style="margin-top:22px">
      <label for="uid">Username (UUID)</label>
      <input id="uid" name="username" class="input" type="text" inputmode="numeric" autocomplete="username" maxlength="24" required>
      <small>Your Last Z Player UID.</small>
    </div>
    <div class="field" style="margin-top:14px">
      <label for="member-pin">PIN</label>
      <input id="member-pin" name="password" class="input" type="password" inputmode="numeric" autocomplete="current-password"
        minlength="6" maxlength="6" pattern="[0-9]{6}" required>
      <small>First time here? Enter the temporary PIN you received.</small>
    </div>
  </div>
  <div id="local-owner-fields" hidden>
    <div class="field" style="margin-top:22px">
      <label for="local-owner-password">Admin password</label>
      <input id="local-owner-password" name="admin-password" class="input" type="password" autocomplete="current-password" disabled>
    </div>
  </div>
  <button id="local-switch-sign-in" class="btn btn-secondary" type="button" style="margin-top:14px">Admin sign-in</button>`;

export function mountPinSignIn(form, allowBlankPin) {
  const memberFields = form.querySelector('#local-member-fields');
  const ownerFields = form.querySelector('#local-owner-fields');
  const uid = form.querySelector('#uid');
  const pin = form.querySelector('#member-pin');
  const owner = form.querySelector('#local-owner-password');
  const toggle = form.querySelector('#local-switch-sign-in');
  if (allowBlankPin) {
    pin.nextElementSibling.textContent += ' If you already sign in with just your UID and have no invitation yet, leave PIN blank.';
  }
  const requirePin = () => { pin.required = !allowBlankPin && !pin.disabled && uid.value.trim() !== demoUid; };
  requirePin();
  uid.addEventListener('input', requirePin);
  toggle.addEventListener('click', () => {
    const useOwner = owner.disabled;
    memberFields.hidden = uid.disabled = pin.disabled = useOwner;
    ownerFields.hidden = owner.disabled = !useOwner;
    owner.required = useOwner;
    uid.required = !useOwner;
    requirePin();
    toggle.textContent = useOwner ? 'Member sign-in' : 'Admin sign-in';
    form.querySelector('#login-error').classList.remove('show');
    (useOwner ? owner : uid).focus();
  });
}

export function signInFields(form) {
  const owner = form.querySelector('#local-owner-password');
  return {
    uid: form.querySelector('#uid').value.trim(),
    pin: form.querySelector('#member-pin').value,
    password: owner.value,
    ownerSignIn: !owner.disabled
  };
}

export function collectPersonalPin(loginForm, challenge, returnToSignIn) {
  const form = document.createElement('form');
  form.id = 'member-pin-setup';
  form.className = 'login-card';
  form.innerHTML = `
    <h2>Set your PIN</h2>
    <p>Choose a six-digit PIN for this tracker. Use it the next time you sign in.</p>
    <div class="field">
      <label for="setup-username">Username (UUID)</label>
      <input id="setup-username" name="username" class="input" type="text" autocomplete="username" readonly>
    </div>
    <div class="field" style="margin-top:14px">
      <label for="new-password">New PIN</label>
      <input id="new-password" name="new-password" class="input" type="password" autocomplete="new-password"
        inputmode="numeric" minlength="6" maxlength="6" pattern="[0-9]{6}" required>
    </div>
    <div class="field" style="margin-top:14px">
      <label for="confirm-new-password">Confirm new PIN</label>
      <input id="confirm-new-password" name="confirm-new-password" class="input" type="password" autocomplete="new-password"
        inputmode="numeric" minlength="6" maxlength="6" pattern="[0-9]{6}" required>
    </div>
    <p class="login-error" role="alert"></p>
    <button class="btn btn-primary" type="submit">Save PIN and open tracker</button>
    <button class="btn btn-secondary" type="button" data-return>Return to sign-in</button>`;
  form.querySelector('#setup-username').value = challenge.username;
  loginForm.replaceWith(form);
  const pin = form.querySelector('#new-password');
  const confirmation = form.querySelector('#confirm-new-password');
  const submit = form.querySelector('[type=submit]');
  const back = form.querySelector('[data-return]');
  const error = form.querySelector('[role=alert]');
  pin.focus();

  return new Promise(resolve => {
    back.addEventListener('click', () => { returnToSignIn(); resolve(false); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled) return;
      error.classList.remove('show');
      submit.disabled = back.disabled = true;
      try {
        if (pin.value !== confirmation.value) throw new Error('Enter the same PIN in both fields.');
        const response = await fetch('/api/auth/member-pin', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            uid: challenge.username, ticket: challenge.ticket, pin: pin.value, confirmation: confirmation.value
          })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Unable to save your PIN.');
        form.remove();
        resolve(true);
      } catch (failure) {
        error.textContent = failure.message;
        error.classList.add('show');
        submit.disabled = back.disabled = false;
      }
    });
  });
}
