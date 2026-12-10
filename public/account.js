(function () {
  'use strict';
  const { api, showErrors, clearErrors, initPasswordToggles, setBusy, formatOre, formatDate } = window.Shop;
  const $ = (id) => document.getElementById(id);

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') node.className = v;
      else if (v !== null && v !== undefined && v !== false) node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  const PROFILE_FIELDS = ['first_name', 'last_name', 'email', 'phone', 'street', 'postal_code', 'city', 'country'];
  let user;

  const goToLogin = () => location.replace(`login.html?next=${encodeURIComponent('/account.html' + location.hash)}`);

  async function load() {
    let data;
    try {
      data = await api('/api/account');
    } catch (err) {
      if (err.status === 401) { goToLogin(); return; }
      $('loading').textContent = err.message;
      return;
    }
    user = data.user;
    renderOverview();
    renderOrders(data.orders);
    renderBonus(data.bonus_history);
    fillProfile();
    $('loading').hidden = true;
    $('account').hidden = false;
    if (location.hash) {
      const target = document.querySelector(location.hash);
      if (target) { target.scrollIntoView(); target.focus(); }
    }
  }

  function renderOverview() {
    $('welcome-name').textContent = user.first_name;
    $('member-since').textContent = `Member since ${formatDate(user.created_at)} · Username: ${user.username}`;
    $('points-balance').textContent = user.bonus_points.toLocaleString('en-US');
    $('pw-username').value = user.username;
    document.title = `My account (${user.first_name}) – Kretsverket`;
  }

  // Identical parts in one computer (e.g. two memory kits) are shown as "2× …".
  function groupItems(items) {
    const groups = new Map();
    for (const i of items) {
      const k = `${i.category}|${i.part_id}`;
      const g = groups.get(k) || { ...i, n: 0 };
      g.n += 1;
      groups.set(k, g);
    }
    return [...groups.values()];
  }

  function renderOrders(orders) {
    const box = $('orders-list');
    if (!orders.length) {
      box.replaceChildren(el('p', { class: 'empty-state' }, 'You have no orders yet. ', el('a', { href: '/' }, 'Build your first computer!')));
      return;
    }
    box.replaceChildren(el('ul', { class: 'order-list' }, orders.map((o) => {
      const computers = new Map();
      for (const item of o.items) {
        if (!computers.has(item.computer_no)) computers.set(item.computer_no, []);
        computers.get(item.computer_no).push(item);
      }
      const home = o.delivery && o.delivery.method === 'home';
      return el('li', { class: 'order' },
        el('details', null,
          el('summary', null,
            el('span', { class: 'order-number' }, `Order ${o.order_number}`),
            el('span', { class: 'order-meta' }, `${formatDate(o.created_at)} · ${computers.size} computer${computers.size === 1 ? '' : 's'}${home ? ` · Santa delivers 24 Dec ${o.delivery.slot_label}` : ''}`),
            el('span', { class: 'order-status' }, o.status === 'confirmed' ? 'Confirmed' : o.status),
            el('span', { class: 'order-total' }, formatOre(o.total_inc_vat_ore))),
          el('div', { class: 'order-body' },
            [...computers.entries()].map(([no, items]) => el('div', { class: 'order-computer' },
              el('h3', null, `Computer ${no}`),
              el('ul', null, groupItems(items).map((g) => el('li', null,
                `${g.category}: ${g.n > 1 ? `${g.n}× ` : ''}${g.part_name} – ${formatOre(g.price_ore)}${g.n > 1 ? ' each' : ''}`))))),
            el('dl', { class: 'totals' },
              o.assembly ? el('div', null, el('dt', null, 'Assembly'), el('dd', null, formatOre(o.assembly_fee_ore))) : null,
              el('div', null, el('dt', null, 'Total excl. VAT'), el('dd', null, formatOre(o.total_ex_vat_ore))),
              el('div', null, el('dt', null, 'VAT'), el('dd', null, formatOre(o.vat_ore))),
              el('div', { class: 'grand-total' }, el('dt', null, 'Total incl. VAT'), el('dd', null, formatOre(o.total_inc_vat_ore)))),
            el('p', null, `Assembly: ${o.assembly ? 'assembled and tested by our elves' : 'parts in their boxes'}`),
            el('p', null, home
              ? `Delivery: Santa's sleigh on 24 December, ${o.delivery.slot_label}, to ${o.shipping.name}, ${o.shipping.street}, ${o.shipping.postal_code} ${o.shipping.city}`
              : 'Delivery: collect in store'),
            el('p', { class: 'points-earned' }, `Bonus points earned: ${o.points_earned}`))),
        home ? el('p', { class: 'order-actions' },
          el('a', { class: 'button-primary button-small', href: `track.html?order=${encodeURIComponent(o.order_number)}` },
            'Track delivery', el('span', { class: 'visually-hidden' }, ` for order ${o.order_number}`))) : null);
    })));
  }

  function renderBonus(history) {
    const box = $('bonus-list');
    if (!history.length) {
      box.replaceChildren(el('p', { class: 'empty-state' }, 'No bonus points yet.'));
      return;
    }
    box.replaceChildren(el('table', { class: 'bonus-table' },
      el('caption', { class: 'visually-hidden' }, 'Bonus point transactions, newest first'),
      el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Date'), el('th', { scope: 'col' }, 'Description'), el('th', { scope: 'col', class: 'num' }, 'Points'))),
      el('tbody', null, history.map((h) => el('tr', null,
        el('td', null, formatDate(h.created_at)),
        el('td', null, h.reason),
        el('td', { class: 'num' }, `${h.points > 0 ? '+' : ''}${h.points}`))))));
  }

  // ---------- profile ----------
  const profileForm = $('profile-form');

  function fillProfile() {
    for (const f of PROFILE_FIELDS) profileForm.elements[f].value = user[f] || '';
    profileForm.elements.marketing_opt_in.checked = user.marketing_opt_in;
    $('email-password-field').hidden = true;
  }

  profileForm.elements.email.addEventListener('input', () => {
    $('email-password-field').hidden = profileForm.elements.email.value.trim().toLowerCase() === user.email;
  });

  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = profileForm.querySelector('[type="submit"]');
    if (button.getAttribute('aria-disabled') === 'true') return;
    clearErrors(profileForm);
    $('profile-status').textContent = '';
    const body = Object.fromEntries(PROFILE_FIELDS.map((f) => [f, profileForm.elements[f].value.trim()]));
    body.marketing_opt_in = profileForm.elements.marketing_opt_in.checked;
    if (!$('email-password-field').hidden) body.current_password = profileForm.elements.current_password.value;

    setBusy(button, true, 'Saving…');
    try {
      const data = await api('/api/account/profile', { method: 'PUT', body });
      user = data.user;
      fillProfile();
      profileForm.elements.current_password.value = '';
      renderOverview();
      $('profile-status').textContent = 'Your details have been saved.';
    } catch (err) {
      if (err.status === 401) { goToLogin(); return; }
      showErrors(profileForm, err);
    } finally {
      setBusy(button, false);
    }
  });

  // ---------- password ----------
  const passwordForm = $('password-form');
  passwordForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = passwordForm.querySelector('[type="submit"]');
    if (button.getAttribute('aria-disabled') === 'true') return;
    clearErrors(passwordForm);
    $('password-status').textContent = '';
    const body = { current_password: passwordForm.elements.current_password.value, new_password: passwordForm.elements.new_password.value };
    const fields = {};
    if (!body.current_password) fields.current_password = 'Enter your current password.';
    if (!body.new_password) fields.new_password = 'Enter a new password.';
    else if ([...body.new_password].length < 12) fields.new_password = 'Use at least 12 characters.';
    if (Object.keys(fields).length) { showErrors(passwordForm, { message: 'There is a problem', fields }); return; }

    setBusy(button, true, 'Changing password…');
    try {
      await api('/api/account/password', { method: 'POST', body });
      passwordForm.reset();
      $('pw-username').value = user.username;
      $('password-status').textContent = 'Your password has been changed. You have been logged out on all other devices.';
    } catch (err) {
      if (err.status === 401) { goToLogin(); return; }
      showErrors(passwordForm, err);
    } finally {
      setBusy(button, false);
    }
  });

  // ---------- security ----------
  $('logout').addEventListener('click', async () => {
    try { await api('/api/logout', { method: 'POST' }); } finally { location.assign('/'); }
  });

  $('logout-all').addEventListener('click', async () => {
    try { await api('/api/account/logout-all', { method: 'POST' }); } finally { location.assign('/'); }
  });

  const deleteForm = $('delete-form');
  deleteForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = deleteForm.querySelector('[type="submit"]');
    if (button.getAttribute('aria-disabled') === 'true') return;
    clearErrors(deleteForm);
    const fields = {};
    if (!deleteForm.elements.current_password.value) fields.current_password = 'Enter your password.';
    if (!deleteForm.elements.confirm.checked) fields.confirm = 'Tick the box to confirm.';
    if (Object.keys(fields).length) { showErrors(deleteForm, { message: 'There is a problem', fields }); return; }

    setBusy(button, true, 'Deleting…');
    try {
      await api('/api/account/delete', { method: 'POST', body: { current_password: deleteForm.elements.current_password.value } });
      localStorage.removeItem('kretsverket.basket');
      location.assign('/');
    } catch (err) {
      setBusy(button, false);
      if (err.status === 401) { goToLogin(); return; }
      showErrors(deleteForm, err);
    }
  });

  initPasswordToggles();
  load();
})();
