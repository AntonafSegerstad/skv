(function () {
  'use strict';
  const { api, safeNext, showErrors, clearErrors, initPasswordToggles, setBusy, me } = window.Shop;

  const form = document.getElementById('login-form');
  const next = safeNext('/');
  document.getElementById('register-link').href = `register.html?next=${encodeURIComponent(next)}`;
  initPasswordToggles();

  // Already logged in? Go straight on.
  me().then((user) => { if (user) location.replace(next); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (button.getAttribute('aria-disabled') === 'true') return;
    clearErrors(form);
    const identifier = form.elements.identifier.value.trim();
    const password = form.elements.password.value;

    const fields = {};
    if (!identifier) fields.identifier = 'Enter your username or email.';
    if (!password) fields.password = 'Enter your password.';
    if (Object.keys(fields).length) {
      showErrors(form, { message: 'There is a problem', fields });
      return;
    }

    setBusy(button, true, 'Logging in…');
    try {
      await api('/api/login', { method: 'POST', body: { identifier, password } });
      location.assign(next);
    } catch (err) {
      setBusy(button, false);
      form.elements.password.value = '';
      showErrors(form, err);
    }
  });
})();
