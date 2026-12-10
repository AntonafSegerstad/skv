(function () {
  'use strict';
  const { api, safeNext, showErrors, clearErrors, initPasswordToggles, setBusy, me } = window.Shop;

  const form = document.getElementById('register-form');
  const next = safeNext('/account.html');
  document.getElementById('login-link').href = `login.html?next=${encodeURIComponent(next)}`;
  initPasswordToggles();
  me().then((user) => { if (user) location.replace(next); });

  // Friendly length feedback (the server enforces the real policy).
  const pw = form.elements.password;
  const meter = document.getElementById('password-meter');
  let meterTimer;
  pw.addEventListener('input', () => {
    clearTimeout(meterTimer);
    meterTimer = setTimeout(() => {
      const n = [...pw.value].length;
      meter.textContent = n === 0 ? '' : n < 12 ? `${12 - n} more character${12 - n === 1 ? '' : 's'} needed.` : 'Length looks good.';
      meter.classList.toggle('is-ok', n >= 12);
    }, 400);
  });

  const FIELDS = ['username', 'email', 'password', 'first_name', 'last_name', 'street', 'postal_code', 'city', 'country', 'phone'];
  const REQUIRED_MSG = {
    username: 'Choose a username.', email: 'Enter your email address.', password: 'Choose a password.',
    first_name: 'Enter your first name.', last_name: 'Enter your last name.', street: 'Enter your street address.',
    postal_code: 'Enter your postal code.', city: 'Enter your city.', country: 'Enter your country.',
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (button.getAttribute('aria-disabled') === 'true') return;
    clearErrors(form);

    const body = {};
    for (const f of FIELDS) body[f] = f === 'password' ? form.elements[f].value : form.elements[f].value.trim();
    body.marketing_opt_in = form.elements.marketing_opt_in.checked;

    const fields = {};
    for (const [f, msg] of Object.entries(REQUIRED_MSG)) if (!body[f]) fields[f] = msg;
    if (!fields.password && [...body.password].length < 12) fields.password = 'Use at least 12 characters.';
    if (Object.keys(fields).length) {
      showErrors(form, { message: 'There is a problem', fields });
      return;
    }

    setBusy(button, true, 'Creating account…');
    try {
      await api('/api/register', { method: 'POST', body });
      location.assign(next);
    } catch (err) {
      setBusy(button, false);
      showErrors(form, err);
    }
  });
})();
