/*
 * Shared helpers for all pages: API calls, the header account link and accessible form errors.
 * Exposes window.Shop.
 */
(function () {
  'use strict';

  async function api(path, { method = 'GET', body } = {}) {
    const opts = { method, credentials: 'same-origin', headers: { Accept: 'application/json' } };
    if (method !== 'GET') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body || {});
    }
    let res;
    try {
      res = await fetch(path, opts);
    } catch {
      const e = new Error('Could not reach the shop. Check that the server is running and try again.');
      e.status = 0;
      e.fields = {};
      throw e;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = new Error(data.error || 'Something went wrong. Please try again.');
      e.status = res.status;
      e.fields = data.fields || {};
      throw e;
    }
    return data;
  }

  let mePromise;
  const me = (refresh) => {
    if (!mePromise || refresh) mePromise = api('/api/me').then((d) => d.user).catch(() => null);
    return mePromise;
  };

  // Only allow redirects to paths on this site (prevents open-redirect attacks via ?next=).
  function safeNext(fallback = '/') {
    const raw = new URLSearchParams(location.search).get('next');
    if (!raw) return fallback;
    try {
      const url = new URL(raw, location.origin);
      if (url.origin !== location.origin) return fallback;
      return url.pathname + url.search + url.hash;
    } catch {
      return fallback;
    }
  }

  async function renderAccountLink() {
    const link = document.getElementById('account-link');
    if (!link) return;
    const user = await me();
    const label = link.querySelector('.account-label');
    if (user) {
      link.href = 'account.html';
      label.textContent = `Hi, ${user.first_name}`;
      // The accessible name starts with the visible text (WCAG 2.5.3 Label in Name).
      link.setAttribute('aria-label', `Hi, ${user.first_name} – my account, ${user.bonus_points} bonus points`);
    } else {
      link.href = `login.html?next=${encodeURIComponent(location.pathname + location.hash)}`;
      label.textContent = 'Log in';
      link.removeAttribute('aria-label');
    }
    link.hidden = false;
  }

  // ---------- accessible form errors (WCAG 3.3.1 / 3.3.3) ----------
  function clearErrors(form) {
    const summary = form.querySelector('.error-summary');
    if (summary) summary.hidden = true;
    for (const el of form.querySelectorAll('.field-error')) el.remove();
    for (const input of form.querySelectorAll('[aria-invalid="true"]')) {
      input.removeAttribute('aria-invalid');
      const ids = (input.getAttribute('aria-describedby') || '').split(' ').filter((id) => id && !id.endsWith('-error'));
      if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
      else input.removeAttribute('aria-describedby');
    }
  }

  function showErrors(form, err) {
    clearErrors(form);
    const fields = err.fields || {};
    const summary = form.querySelector('.error-summary');
    const list = [];
    // Report errors in the order the fields appear in the form.
    const ordered = [...new Set([...form.elements].map((e) => e.name))].filter((n) => n in fields);
    for (const name of ordered) {
      const message = fields[name];
      const input = form.elements[name];
      if (!input || !input.id) continue;
      const msg = document.createElement('p');
      msg.className = 'field-error';
      msg.id = `${input.id}-error`;
      msg.textContent = message;
      const wrap = input.closest('.form-field') || input.parentElement;
      wrap.append(msg);
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), msg.id].filter(Boolean).join(' '));
      const label = form.querySelector(`label[for="${input.id}"]`);
      list.push({ id: input.id, text: `${label ? label.textContent.replace(/\s*\(optional\)/, '') : name}: ${message}` });
    }
    if (summary) {
      summary.replaceChildren();
      const h = document.createElement('h2');
      h.textContent = list.length ? 'There is a problem' : err.message;
      summary.append(h);
      if (list.length) {
        const ul = document.createElement('ul');
        for (const item of list) {
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = `#${item.id}`;
          a.textContent = item.text;
          a.addEventListener('click', (e) => { e.preventDefault(); document.getElementById(item.id).focus(); });
          li.append(a);
          ul.append(li);
        }
        summary.append(ul);
      }
      summary.hidden = false;
      summary.focus();
    }
  }

  // "Show / Hide password" toggles (visible text and accessible name change together) (WCAG 3.3.8 – no need to memorise or retype; password managers and paste work).
  function initPasswordToggles(root = document) {
    for (const btn of root.querySelectorAll('[data-toggle-password]')) {
      const input = document.getElementById(btn.dataset.togglePassword);
      btn.addEventListener('click', () => {
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.querySelector('.toggle-text').textContent = show ? 'Hide' : 'Show';
      });
    }
  }

  function setBusy(button, busy, busyText) {
    if (busy) {
      button.dataset.label = button.textContent;
      button.textContent = busyText;
      button.setAttribute('aria-disabled', 'true');
    } else {
      button.textContent = button.dataset.label || button.textContent;
      button.removeAttribute('aria-disabled');
    }
  }

  const sek = new Intl.NumberFormat('sv-SE', { style: 'currency', currency: 'SEK', maximumFractionDigits: 0 });
  const formatOre = (ore) => sek.format(ore / 100);
  const formatDate = (iso) => new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(iso));

  window.Shop = { api, me, safeNext, renderAccountLink, clearErrors, showErrors, initPasswordToggles, setBusy, formatOre, formatDate };

  // Sticky header: publish its height as --header-h (used for scroll-padding so focused elements and
  // anchor targets are not hidden behind it) and add a shadow once content scrolls underneath.
  function initStickyHeader() {
    const header = document.querySelector('.site-header');
    if (!header) return;
    const root = document.documentElement;
    const measure = () => {
      const sticky = getComputedStyle(header).position === 'sticky';
      root.style.setProperty('--header-h', sticky ? `${Math.ceil(header.getBoundingClientRect().height)}px` : '0px');
    };
    const onScroll = () => header.classList.toggle('is-stuck', header.getBoundingClientRect().top <= 0 && window.scrollY > 0);
    measure();
    onScroll();
    new ResizeObserver(measure).observe(header);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initStickyHeader();
    renderAccountLink();
  });
})();
