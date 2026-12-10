// Steg 2: kontovy – logga in, skapa konto, mina uppgifter, bonus och inköpshistorik (D-17–D-19).
// Formulär: etiketter, autocomplete, fel i text per fält och felsammanfattning (KR-039, KR-060, KR-062).
import { validateProfile, FIELD_LABELS, PASSWORD_MIN } from '../../shared/account.js';
import { formatKr } from '../../shared/pricing.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDate = (iso) => { try { return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(iso)); } catch { return iso; } };
const formatOre = (kr) => `${new Intl.NumberFormat('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kr)} kr`;
const fmtDay = (iso) => { try { return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long' }).format(new Date(iso)); } catch { return iso; } };

const PROFILE_FIELDS = [
  ['name', 'text', 'name'],
  ['email', 'email', 'email'],
  ['phone', 'tel', 'tel'],
  ['street', 'text', 'street-address'],
  ['postalCode', 'text', 'postal-code'],
  ['city', 'text', 'address-level2'],
];

export function createAccountView({ api, root, announce, onUserChange, cartCount }) {
  const state = {
    user: null,
    checked: false,
    orders: null,
    ordersError: null,
    forms: { login: { values: {}, errors: {}, message: null }, register: { values: {}, errors: {}, message: null }, profile: { values: null, errors: {}, message: null, saved: false } },
    bonusMessage: null,
    track: { values: {}, errors: {}, message: null, order: null },
    busy: null,
  };

  function field(form, [name, type, autocomplete], { required = true, hint = '' } = {}) {
    const f = state.forms[form];
    const id = `${form}-${name}`;
    const err = f.errors[name];
    const value = f.values?.[name] ?? '';
    const describedBy = [hint && `${id}-hint`, err && `${id}-error`].filter(Boolean).join(' ');
    const label = name === 'phone' ? FIELD_LABELS.phone : FIELD_LABELS[name];
    return `<div class="field${err ? ' has-error' : ''}">
      <label for="${id}">${esc(label)}${required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>
      ${hint ? `<p class="hint" id="${id}-hint">${esc(hint)}</p>` : ''}
      ${err ? `<p class="field-error" id="${id}-error"><span aria-hidden="true">✕ </span>${esc(err)}</p>` : ''}
      <input id="${id}" name="${name}" type="${type}" autocomplete="${autocomplete}" ${required ? 'required aria-required="true"' : ''}
        ${err ? 'aria-invalid="true"' : ''} ${describedBy ? `aria-describedby="${describedBy}"` : ''} value="${type === 'password' ? '' : esc(value)}"
        ${name === 'postalCode' ? 'inputmode="numeric"' : ''}>
    </div>`;
  }

  function errorSummary(form) {
    const f = state.forms[form];
    const entries = Object.entries(f.errors);
    if (!entries.length && !f.message) return '';
    if (f.message && !entries.length) return `<div class="form-message ${f.message.ok ? 'ok' : 'error'}" role="${f.message.ok ? 'status' : 'alert'}" tabindex="-1" id="${form}-summary">${esc(f.message.text)}</div>`;
    return `<div class="form-message error" role="alert" tabindex="-1" id="${form}-summary">
      <p><strong>${esc(f.message?.text ?? 'Kontrollera de markerade fälten:')}</strong></p>
      <ul>${entries.map(([k, v]) => `<li><a href="#konto" data-focus-field="${form}-${k}">${esc(FIELD_LABELS[k] ?? k)}: ${esc(v)}</a></li>`).join('')}</ul></div>`;
  }

  const busyBtn = (key, idle, busyText) => `${state.busy === key ? `${busyText}…` : idle}`;

  /** D-26/KR-036: följ en beställning med ordernummer och e-post (även för gäster). */
  function trackHtml() {
    const t = state.track;
    const fieldHtml = (name, label, type, autocomplete, hint) => {
      const id = `track-${name}`; const err = t.errors[name];
      return `<div class="field${err ? ' has-error' : ''}"><label for="${id}">${label} <span class="req" aria-hidden="true">*</span></label>
        ${hint ? `<p class="hint" id="${id}-hint">${hint}</p>` : ''}
        ${err ? `<p class="field-error" id="${id}-error"><span aria-hidden="true">✕ </span>${esc(err)}</p>` : ''}
        <input id="${id}" name="${name}" type="${type}" autocomplete="${autocomplete}" required aria-required="true" ${err ? 'aria-invalid="true"' : ''}
          ${[hint && `${id}-hint`, err && `${id}-error`].filter(Boolean).length ? `aria-describedby="${[hint && `${id}-hint`, err && `${id}-error`].filter(Boolean).join(' ')}"` : ''} value="${esc(t.values[name] ?? '')}"></div>`;
    };
    return `<section class="account-card track-card" aria-labelledby="track-heading">
      <h2 id="track-heading">Följ en beställning</h2>
      <p class="muted small">Beställde du som gäst? Ange ordernumret och e-postadressen från beställningen.</p>
      <form id="track-form" novalidate>
        ${t.message ? `<p class="form-message error" role="alert" tabindex="-1" id="track-summary">${esc(t.message)}</p>` : ''}
        ${fieldHtml('orderNumber', 'Ordernummer', 'text', 'off', 'Till exempel KV-20261210-ABC234')}
        ${fieldHtml('email', 'E-post', 'email', 'email')}
        <button type="submit" class="btn btn-primary btn-block" ${state.busy === 'track' ? 'disabled' : ''}>${busyBtn('track', 'Visa beställningen', 'Söker')}</button>
      </form>
      ${t.order ? `<div class="track-result" id="track-result" tabindex="-1" role="region" aria-label="Beställning ${esc(t.order.orderNumber)}"><ol class="order-list">${orderItemHtml(t.order)}</ol></div>` : ''}
    </section>`;
  }

  async function submitTrack(form) {
    const v = formValues(form);
    const t = state.track;
    t.values = v; t.errors = {}; t.message = null; t.order = null;
    if (!String(v.orderNumber).trim()) t.errors.orderNumber = 'Ange ordernumret.';
    if (!String(v.email).trim()) t.errors.email = 'Ange e-postadressen du beställde med.';
    if (Object.keys(t.errors).length) { t.message = 'Fyll i ordernummer och e-post.'; return render({ focus: 'track-summary' }); }
    state.busy = 'track'; render();
    const r = await api.account.trackOrder(v.orderNumber, v.email);
    state.busy = null;
    if (!r.ok) { t.message = r.error; return render({ focus: 'track-summary' }); }
    t.order = r.data.order;
    render({ focus: 'track-result' });
    announce(`Beställning ${t.order.orderNumber}: ${t.order.status.label}.`);
  }

  function loggedOutHtml() {
    return `<h1 id="account-heading" tabindex="-1">Mitt konto</h1>
      <p class="muted">Logga in för att slutföra köp, se dina tidigare köp och hantera ditt bonusmedlemskap.</p>
      ${cartCount() ? `<p class="notice notice-info">Du har ${cartCount()} ${cartCount() === 1 ? 'bygge' : 'byggen'} i varukorgen. Logga in eller skapa ett konto för att slutföra köpet.</p>` : ''}
      <div class="account-grid">
        <section class="account-card" aria-labelledby="login-heading">
          <h2 id="login-heading">Logga in</h2>
          <form id="login-form" novalidate>
            ${errorSummary('login')}
            ${field('login', ['email', 'email', 'email'])}
            ${field('login', ['password', 'password', 'current-password'])}
            <button type="submit" class="btn btn-primary btn-block" ${state.busy === 'login' ? 'disabled' : ''}>${busyBtn('login', 'Logga in', 'Loggar in')}</button>
          </form>
        </section>
        <section class="account-card" aria-labelledby="register-heading">
          <h2 id="register-heading">Skapa konto</h2>
          <p class="muted small">Fält markerade med <span aria-hidden="true">*</span><span class="visually-hidden">stjärna</span> är obligatoriska.</p>
          <form id="register-form" novalidate>
            ${errorSummary('register')}
            ${field('register', PROFILE_FIELDS[0])}
            ${field('register', PROFILE_FIELDS[1])}
            ${field('register', ['password', 'password', 'new-password'], { hint: `Minst ${PASSWORD_MIN} tecken. Du kan klistra in från en lösenordshanterare.` })}
            ${field('register', PROFILE_FIELDS[2], { required: false })}
            ${field('register', PROFILE_FIELDS[3])}
            <div class="field-row">${field('register', PROFILE_FIELDS[4])}${field('register', PROFILE_FIELDS[5])}</div>
            <button type="submit" class="btn btn-primary btn-block" ${state.busy === 'register' ? 'disabled' : ''}>${busyBtn('register', 'Skapa konto', 'Skapar konto')}</button>
          </form>
        </section>
        ${trackHtml()}
      </div>`;
  }

  function ordersHtml() {
    if (state.ordersError) return `<p class="form-message error" role="alert">${esc(state.ordersError)} <button type="button" class="btn btn-ghost btn-small" data-account="reload-orders">Försök igen</button></p>`;
    if (!state.orders) return '<p class="muted">Hämtar dina köp…</p>';
    if (!state.orders.length) return '<p>Du har inga tidigare köp.</p>';
    return `<ol class="order-list">${state.orders.map(orderItemHtml).join('')}</ol>`;
  }

  /** Ett orderkort: leverans, statusförlopp (KR-036) och faktura (D-24). Används även vid uppföljning (D-26). */
  function orderItemHtml(o) {
    const d = o.delivery;
    // KR-036: statusförlopp – text anger klart/pågår, inte bara färg
    const steps = o.status?.steps ? `<ol class="status-steps" aria-label="Status för order ${esc(o.orderNumber)}">${o.status.steps.map((s) => `<li class="step-${s.state}" ${s.state === 'current' ? 'aria-current="step"' : ''}>
        <span class="step-icon" aria-hidden="true">${s.state === 'done' ? '✓' : s.state === 'current' ? '●' : '○'}</span>
        <span>${esc(s.label)}<span class="visually-hidden">${s.state === 'done' ? ' (klart)' : s.state === 'current' ? ' (pågår nu)' : ' (kommer)'}</span></span></li>`).join('')}</ol>` : '';
    const inv = o.invoice;
    return `<li class="order">
    <div class="order-head"><h3>Order ${esc(o.orderNumber)}</h3><span class="tag tag-info">${esc(o.status?.label ?? 'Beställd')}</span></div>
    <p class="muted small">${esc(fmtDate(o.createdAt))} · ${o.builds.length} ${o.builds.length === 1 ? 'dator' : 'datorer'} · <strong>${esc(formatKr(o.totalKr))}</strong></p>
    ${d ? `<p class="small">Leverans: <strong>julafton ${esc(fmtDay(d.date))} kl. ${esc(d.label)}</strong> till ${esc(d.address.street)}, ${esc(d.address.postalCode)} ${esc(d.address.city)}. Monteras och slås in i julklappspapper.</p>` : ''}
    ${steps}
    <details><summary>Visa innehåll<span class="visually-hidden"> i order ${esc(o.orderNumber)}</span></summary>
      ${o.builds.map((b, i) => `<div class="order-build"><h4>${esc(b.name || `Datorbygge ${i + 1}`)} – ${esc(formatKr(b.totalKr))}</h4>
        <ul>${b.parts.map((p) => `<li><span class="muted">${esc(p.categoryLabel)}:</span> ${p.qty > 1 ? `${p.qty} × ` : ''}${esc(p.name)}</li>`).join('')}</ul></div>`).join('')}
    </details>
    ${inv ? `<details class="invoice-details"><summary>Faktura ${esc(inv.invoiceNumber)}<span class="visually-hidden"> för order ${esc(o.orderNumber)}</span></summary>
      <div class="invoice" id="invoice-${esc(o.orderNumber)}">
        <h4>Faktura ${esc(inv.invoiceNumber)}</h4>
        <p class="small">Kretsverket · Order ${esc(o.orderNumber)}</p>
        <p class="small">Till: ${esc(o.contact?.name ?? state.user?.name ?? '')}${d ? `, ${esc(d.address.street)}, ${esc(d.address.postalCode)} ${esc(d.address.city)}` : ''}</p>
        <dl class="invoice-rows">
          <dt>Fakturadatum</dt><dd>${esc(fmtDay(inv.invoiceDate))}</dd>
          <dt>Förfallodatum</dt><dd><strong>${esc(fmtDay(inv.dueDate))}</strong> (${inv.paymentTermsDays} dagar netto)</dd>
          <dt>Belopp exkl. moms</dt><dd>${esc(formatOre(inv.netKr))}</dd>
          <dt>Moms ${Math.round(inv.vatRate * 100)} %</dt><dd>${esc(formatOre(inv.vatKr))}</dd>
          <dt>Att betala</dt><dd><strong>${esc(formatKr(inv.totalKr))}</strong></dd>
        </dl>
        <button type="button" class="btn btn-ghost btn-small no-print" data-account="print-invoice" data-target="invoice-${esc(o.orderNumber)}">Skriv ut faktura<span class="visually-hidden"> ${esc(inv.invoiceNumber)}</span></button>
      </div></details>` : ''}
    </li>`;
  }

  function loggedInHtml() {
    const u = state.user;
    const pf = state.forms.profile;
    if (!pf.values) pf.values = { ...u };
    return `<div class="account-top">
        <h1 id="account-heading" tabindex="-1">Hej, ${esc(u.name)}!</h1>
        <button type="button" class="btn btn-ghost" data-account="logout">Logga ut</button>
      </div>
      ${cartCount() ? `<p class="notice notice-info">Du har ${cartCount()} ${cartCount() === 1 ? 'bygge' : 'byggen'} i varukorgen. <button type="button" class="btn btn-primary btn-small" data-account="open-cart">Öppna varukorgen och slutför köpet</button></p>` : ''}
      <div class="account-grid">
        <section class="account-card" aria-labelledby="profile-heading">
          <h2 id="profile-heading">Mina uppgifter</h2>
          <form id="profile-form" novalidate>
            ${errorSummary('profile')}
            ${field('profile', PROFILE_FIELDS[0])}
            ${field('profile', PROFILE_FIELDS[1])}
            ${field('profile', PROFILE_FIELDS[2], { required: false })}
            ${field('profile', PROFILE_FIELDS[3])}
            <div class="field-row">${field('profile', PROFILE_FIELDS[4])}${field('profile', PROFILE_FIELDS[5])}</div>
            <button type="submit" class="btn btn-primary" ${state.busy === 'profile' ? 'disabled' : ''}>${busyBtn('profile', 'Spara ändringar', 'Sparar')}</button>
          </form>
        </section>
        <div class="account-side">
          <section class="account-card bonus-card" aria-labelledby="bonus-heading">
            <h2 id="bonus-heading"><span aria-hidden="true">⭐ </span>Bonusprogram</h2>
            <p id="bonus-status">${u.bonus.member ? `<strong>Du är medlem</strong> sedan ${esc(fmtDay(u.bonus.since))}.` : 'Du är inte medlem i bonusprogrammet.'}</p>
            ${state.bonusMessage ? `<p class="form-message ${state.bonusMessage.ok ? 'ok' : 'error'}" role="${state.bonusMessage.ok ? 'status' : 'alert'}">${esc(state.bonusMessage.text)}</p>` : ''}
            <button type="button" class="btn ${u.bonus.member ? 'btn-ghost' : 'btn-primary'}" data-account="bonus" data-member="${u.bonus.member ? 'false' : 'true'}" ${state.busy === 'bonus' ? 'disabled' : ''}>
              ${busyBtn('bonus', u.bonus.member ? 'Lämna bonusprogrammet' : 'Gå med i bonusprogrammet', 'Sparar')}</button>
          </section>
          <section class="account-card" aria-labelledby="orders-heading">
            <h2 id="orders-heading">Mina köp</h2>
            ${ordersHtml()}
          </section>
        </div>
      </div>`;
  }

  function render({ focus } = {}) {
    if (!state.checked) { root.innerHTML = '<h1 id="account-heading" tabindex="-1">Mitt konto</h1><p class="muted">Laddar…</p>'; return; }
    root.innerHTML = state.user ? loggedInHtml() : loggedOutHtml();
    if (focus) (document.getElementById(focus) ?? root.querySelector('[aria-invalid="true"]'))?.focus();
  }

  const formValues = (form) => Object.fromEntries(new FormData(form).entries());

  async function loadOrders() {
    state.ordersError = null;
    const r = await api.account.orders();
    if (r.ok) state.orders = r.data.orders;
    else if (r.status === 401) return sessionLost();
    else state.ordersError = 'Dina köp kunde inte hämtas.';
    render();
  }

  function setUser(user) {
    state.user = user;
    state.forms.profile = { values: null, errors: {}, message: null };
    state.orders = null;
    onUserChange(user);
  }

  function sessionLost() {
    setUser(null);
    state.forms.login.message = { ok: false, text: 'Du har loggats ut. Logga in igen.' };
    render();
  }

  async function check() {
    const r = await api.account.me();
    state.checked = true;
    setUser(r.ok ? r.data : null);
    return state.user;
  }

  async function submitLogin(form) {
    const v = formValues(form);
    const f = state.forms.login;
    f.values = { email: v.email };
    f.errors = {};
    if (!String(v.email).trim()) f.errors.email = 'Ange din e-postadress.';
    if (!v.password) f.errors.password = 'Ange ditt lösenord.';
    if (Object.keys(f.errors).length) { f.message = null; return render({ focus: 'login-summary' }); }
    state.busy = 'login'; render();
    const r = await api.account.login(v.email, v.password);
    state.busy = null;
    if (!r.ok) { f.message = { ok: false, text: r.error }; return render({ focus: 'login-summary' }); }
    state.forms.login = { values: {}, errors: {}, message: null };
    setUser(r.data);
    render({ focus: 'account-heading' });
    announce(`Du är inloggad som ${r.data.name}.`);
    loadOrders();
  }

  async function submitRegister(form) {
    const v = formValues(form);
    const f = state.forms.register;
    const { password, ...keep } = v;
    f.values = keep; // KR-041: behåll inmatade uppgifter, men inte lösenord
    const local = validateProfile(v, { requirePassword: true });
    f.errors = local.errors;
    f.message = null;
    if (!local.ok) return render({ focus: 'register-summary' });
    state.busy = 'register'; render();
    const r = await api.account.register(v);
    state.busy = null;
    if (!r.ok) { f.errors = r.errors ?? {}; f.message = { ok: false, text: r.error }; return render({ focus: 'register-summary' }); }
    state.forms.register = { values: {}, errors: {}, message: null };
    setUser(r.data);
    render({ focus: 'account-heading' });
    announce(`Ditt konto är skapat. Välkommen, ${r.data.name}!`);
    loadOrders();
  }

  async function submitProfile(form) {
    const v = formValues(form);
    const f = state.forms.profile;
    f.values = v;
    const local = validateProfile(v);
    f.errors = local.errors;
    f.message = null;
    if (!local.ok) return render({ focus: 'profile-summary' });
    state.busy = 'profile'; render();
    const r = await api.account.update(v);
    state.busy = null;
    if (r.status === 401) return sessionLost();
    if (!r.ok) { f.errors = r.errors ?? {}; f.message = { ok: false, text: `Ändringarna sparades inte. ${r.error}` }; return render({ focus: 'profile-summary' }); }
    state.user = r.data;
    onUserChange(r.data);
    state.forms.profile = { values: { ...r.data }, errors: {}, message: { ok: true, text: 'Dina uppgifter är sparade.' } };
    render({ focus: 'profile-summary' });
    announce('Dina uppgifter är sparade.');
  }

  async function toggleBonus(member) {
    state.busy = 'bonus'; state.bonusMessage = null; render();
    const r = await api.account.setBonus(member);
    state.busy = null;
    if (r.status === 401) return sessionLost();
    if (!r.ok) state.bonusMessage = { ok: false, text: `Ändringen sparades inte. ${r.error}` };
    else {
      state.user = r.data;
      onUserChange(r.data);
      state.bonusMessage = { ok: true, text: member ? 'Välkommen som bonusmedlem!' : 'Du har lämnat bonusprogrammet.' };
    }
    render();
    root.querySelector('[data-account="bonus"]')?.focus();
    announce(state.bonusMessage.text);
  }

  async function logout() {
    await api.account.logout();
    setUser(null);
    render({ focus: 'account-heading' });
    announce('Du är utloggad.');
  }

  root.addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.busy) return;
    if (e.target.id === 'login-form') submitLogin(e.target);
    else if (e.target.id === 'register-form') submitRegister(e.target);
    else if (e.target.id === 'profile-form') submitProfile(e.target);
    else if (e.target.id === 'track-form') submitTrack(e.target);
  });
  root.addEventListener('click', (e) => {
    const jump = e.target.closest('[data-focus-field]');
    if (jump) { e.preventDefault(); document.getElementById(jump.dataset.focusField)?.focus(); return; }
    const el = e.target.closest('[data-account]');
    if (!el || state.busy) return;
    const a = el.dataset.account;
    if (a === 'logout') logout();
    else if (a === 'bonus') toggleBonus(el.dataset.member === 'true');
    else if (a === 'reload-orders') loadOrders();
    else if (a === 'print-invoice') {
      // Skriv ut bara den valda fakturan
      const target = document.getElementById(el.dataset.target);
      target?.classList.add('print-target');
      document.body.classList.add('printing-invoice');
      window.print();
      document.body.classList.remove('printing-invoice');
      target?.classList.remove('print-target');
    }
    else if (a === 'open-cart') document.getElementById('cart-button').click();
  });

  return {
    check,
    get user() { return state.user; },
    // Hämta alltid köpen på nytt – ett köp kan ha gjorts sedan senast (D-18)
    // Kontrollera sessionen varje gång vyn visas (kan ha ändrats i annan flik eller gått ut)
    async show() {
      render({ focus: 'account-heading' });
      await check();
      render({ focus: 'account-heading' });
      if (state.user) loadOrders();
    },
    render,
    refreshOrders: loadOrders,
    sessionLost,
  };
}
