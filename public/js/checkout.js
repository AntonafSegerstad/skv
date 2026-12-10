// Steg 3: kassa – leveransadress, leveranstid på julafton, faktura och granskning före bekräftelse (KR-027–KR-035, KR-044).
import { validateAddress, validateContact, FIELD_LABELS } from '../../shared/account.js';
import { formatKr } from '../../shared/pricing.js';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtDay = (d) => { try { return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long' }).format(new Date(`${d}T12:00:00`)); } catch { return d; } };
const newRequestId = () => (globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random().toString(36).slice(2)}`);

const CONTACT_FIELDS = [['name', 'text', 'name', true], ['email', 'email', 'email', true], ['phone', 'tel', 'tel', false]];
const ADDRESS_FIELDS = [['street', 'shipping street-address'], ['postalCode', 'shipping postal-code'], ['city', 'shipping address-level2']];

export function createCheckoutView({ api, root, getCart, getUser, checkUser, onOrderPlaced, announce }) {
  const state = {
    slots: null, slotsError: null, plan: null,
    windowId: null, address: null, contact: null, errors: {}, error: null,
    busy: false, requestId: null, cartKey: null, order: null,
  };

  const cartKey = () => JSON.stringify(getCart().map((b) => b.id));

  async function loadSlots() {
    state.slotsError = null;
    const r = await api.account.deliverySlots(Math.max(1, getCart().length));
    if (!r.ok) { state.slotsError = 'Leveranstiderna kunde inte hämtas.'; state.slots = []; return; }
    state.plan = r.data;
    state.slots = r.data.slots;
    if (state.windowId && !state.slots.find((s) => s.id === state.windowId)?.available) state.windowId = null;
  }

  function errorSummary() {
    const entries = Object.entries(state.errors);
    if (!entries.length && !state.error) return '';
    const label = (k) => (k === 'windowId' ? 'Leveranstid' : FIELD_LABELS[k] ?? k);
    const target = (k) => (k === 'windowId' ? (state.slots?.find((s) => s.available) ? `slot-${state.slots.find((s) => s.available).id}` : 'slots-legend') : `checkout-${k}`);
    return `<div class="form-message error" role="alert" tabindex="-1" id="checkout-summary">
      <p><strong>${esc(state.error ?? 'Kontrollera följande:')}</strong></p>
      ${entries.length ? `<ul>${entries.map(([k, v]) => `<li><a href="#kassa" data-focus-field="${target(k)}">${esc(label(k))}: ${esc(v)}</a></li>`).join('')}</ul>` : ''}</div>`;
  }

  function addressField([name, autocomplete]) {
    const id = `checkout-${name}`;
    const err = state.errors[name];
    return `<div class="field${err ? ' has-error' : ''}">
      <label for="${id}">${esc(FIELD_LABELS[name])} <span class="req" aria-hidden="true">*</span></label>
      ${err ? `<p class="field-error" id="${id}-error"><span aria-hidden="true">✕ </span>${esc(err)}</p>` : ''}
      <input id="${id}" name="${name}" type="text" autocomplete="${autocomplete}" required aria-required="true" ${err ? `aria-invalid="true" aria-describedby="${id}-error"` : ''}
        value="${esc(state.address?.[name] ?? '')}" ${name === 'postalCode' ? 'inputmode="numeric"' : ''}>
    </div>`;
  }

  function contactField([name, type, autocomplete, required]) {
    const id = `checkout-${name}`;
    const err = state.errors[name];
    return `<div class="field${err ? ' has-error' : ''}">
      <label for="${id}">${esc(FIELD_LABELS[name])}${required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</label>
      ${err ? `<p class="field-error" id="${id}-error"><span aria-hidden="true">✕ </span>${esc(err)}</p>` : ''}
      <input id="${id}" name="${name}" type="${type}" autocomplete="${autocomplete}" ${required ? 'required aria-required="true"' : ''} ${err ? `aria-invalid="true" aria-describedby="${id}-error"` : ''}
        value="${esc(state.contact?.[name] ?? '')}">
    </div>`;
  }

  function slotsHtml() {
    if (!state.slots) return '<p class="muted">Hämtar lediga tider…</p>';
    if (state.slotsError) return `<p class="form-message error" role="alert">${esc(state.slotsError)} <button type="button" class="btn btn-ghost btn-small" data-checkout="reload-slots">Försök igen</button></p>`;
    const err = state.errors.windowId;
    const kalle = (state.plan?.blackouts ?? []).map((b) => `<p class="slot-note"><span aria-hidden="true">🦆 </span>Ingen leverans ${esc(b.from)}–${esc(b.to)}: då tittar tomten på ${esc(b.reason ?? 'tv')}.</p>`).join('');
    return `<fieldset class="slots${err ? ' has-error' : ''}" ${err ? 'aria-describedby="slots-error"' : ''}>
      <legend id="slots-legend" tabindex="-1">Välj leveranstid på julafton ${esc(fmtDay(state.plan.date))} <span class="req" aria-hidden="true">*</span></legend>
      ${err ? `<p class="field-error" id="slots-error"><span aria-hidden="true">✕ </span>${esc(err)}</p>` : ''}
      ${!state.plan.bookable ? '<p class="form-message error">Sista beställningsdag har passerat.</p>' : ''}
      <div class="slot-grid">
      ${state.slots.map((s) => `<label class="slot-option${s.available ? '' : ' is-full'}${state.windowId === s.id ? ' is-chosen' : ''}">
        <input type="radio" name="windowId" id="slot-${esc(s.id)}" value="${esc(s.id)}" ${s.available ? '' : 'disabled'} ${state.windowId === s.id ? 'checked' : ''}>
        <span class="slot-time">${esc(s.label)}</span>
        <span class="slot-info">${s.available ? `${s.remainingStops} ${s.remainingStops === 1 ? 'plats' : 'platser'} kvar` : esc(s.reason)}</span>
      </label>`).join('')}
      </div>
      ${kalle}
    </fieldset>`;
  }

  function summaryHtml() {
    const cart = getCart();
    const total = cart.reduce((n, b) => n + (b.totalKr ?? 0), 0);
    const slot = state.slots?.find((s) => s.id === state.windowId);
    const a = state.address ?? {};
    return `<dl class="review">
      <dt>Datorer</dt><dd>${cart.length} st, monterade och inslagna i julklappspapper</dd>
      <dt>Leveransadress</dt><dd>${a.street && a.postalCode && a.city ? `${esc(a.street)}, ${esc(a.postalCode)} ${esc(a.city)}` : '<span class="muted">Ej ifylld</span>'}</dd>
      <dt>Leveranstid</dt><dd>${slot ? `Julafton ${esc(fmtDay(state.plan.date))} kl. ${esc(slot.label)}` : '<span class="muted">Ingen tid vald</span>'}</dd>
      <dt>Betalning</dt><dd>Faktura, ${esc(state.plan?.paymentTermsDays ?? 14)} dagars betalningstid</dd>
      <dt>Att betala</dt><dd><strong>${esc(formatKr(total))}</strong> inkl. moms</dd>
    </dl>`;
  }

  function confirmationHtml(o) {
    return `<h1 id="checkout-heading" tabindex="-1"><span aria-hidden="true">🎄 </span>Tack för din beställning!</h1>
      <div class="account-card order-confirmation" role="status">
        <p>Ordernummer <strong>${esc(o.orderNumber)}</strong></p>
        <p>Tomten levererar på <strong>julafton ${esc(fmtDay(o.delivery.date))} kl. ${esc(o.delivery.label)}</strong> till ${esc(o.delivery.address.street)}, ${esc(o.delivery.address.postalCode)} ${esc(o.delivery.address.city)}.</p>
        <p>Datorn monteras och slås in i julklappspapper.</p>
        <p>Faktura <strong>${esc(o.invoice.invoiceNumber)}</strong> på ${esc(formatKr(o.invoice.totalKr))} ska betalas senast <strong>${esc(fmtDay(o.invoice.dueDate))}</strong> (${o.invoice.paymentTermsDays} dagar).</p>
        ${o.contact ? `<p><strong>Spara ordernumret.</strong> Du följer beställningen och ser fakturan under <a href="#konto">Mitt konto → Följ en beställning</a> med ordernumret och ${esc(o.contact.email)}.</p>` : '<p><a href="#konto">Följ din beställning och se fakturan under Mitt konto</a></p>'}
      </div>`;
  }

  function render({ focus } = {}) {
    if (state.order) { root.innerHTML = confirmationHtml(state.order); }
    else if (!getCart().length) {
      root.innerHTML = `<h1 id="checkout-heading" tabindex="-1">Kassa</h1><p>Varukorgen är tom.</p><p><a href="#">Tillbaka till datorbyggena</a></p>`;
    } else {
      const cart = getCart();
      root.innerHTML = `<h1 id="checkout-heading" tabindex="-1">Kassa</h1>
        <form id="checkout-form" novalidate>
          ${errorSummary()}
          <div class="checkout-grid">
            <div class="checkout-main">
              ${getUser() ? '' : `<section class="account-card" aria-labelledby="co-contact"><h2 id="co-contact">Kontaktuppgifter</h2>
                <p>Har du ett konto? <a href="#konto">Logga in</a> så sparas köpet i din historik. Annars beställer du som gäst.</p>
                ${CONTACT_FIELDS.map(contactField).join('')}
                <p class="muted small">Som gäst följer du beställningen och ser fakturan med ordernumret och din e-postadress.</p>
              </section>`}
              <section class="account-card" aria-labelledby="co-items"><h2 id="co-items">1. Din beställning</h2>
                <ul class="co-builds">${cart.map((b, i) => `<li><strong>${esc(b.name || `Datorbygge ${i + 1}`)}</strong> – ${esc(formatKr(b.totalKr))}
                  <ul class="co-extras"><li><span aria-hidden="true">🔧 </span>Montering: ingår</li><li><span aria-hidden="true">🎁 </span>Inslagen i julklappspapper: ingår</li></ul></li>`).join('')}</ul>
              </section>
              <section class="account-card" aria-labelledby="co-address"><h2 id="co-address">2. Leveransadress</h2>
                ${addressField(ADDRESS_FIELDS[0])}
                <div class="field-row">${addressField(ADDRESS_FIELDS[1])}${addressField(ADDRESS_FIELDS[2])}</div>
              </section>
              <section class="account-card" aria-labelledby="co-time"><h2 id="co-time">3. Leveranstid</h2>
                <p class="muted small">Tomten har en släde och kör en tur per tidsfönster, med högst ${esc(state.plan?.maxComputersPerTrip ?? 6)} datorer per tur.</p>
                ${slotsHtml()}
              </section>
              <section class="account-card" aria-labelledby="co-pay"><h2 id="co-pay">4. Betalning</h2>
                <p>Du betalar mot <strong>faktura med ${esc(state.plan?.paymentTermsDays ?? 14)} dagars betalningstid</strong>. Fakturan finns under Mitt konto direkt efter beställningen.</p>
              </section>
            </div>
            <section class="account-card checkout-review" aria-labelledby="co-review"><h2 id="co-review">5. Kontrollera och bekräfta</h2>
              ${summaryHtml()}
              <button type="submit" class="btn btn-primary btn-block" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Skickar beställningen…' : 'Bekräfta beställning'}</button>
              <p class="muted small">Genom att bekräfta beställer du montering och hemleverans enligt ovan.</p>
            </section>
          </div>
        </form>`;
    }
    if (focus) document.getElementById(focus)?.focus();
  }

  function readForm() {
    const form = root.querySelector('#checkout-form');
    if (!form) return;
    const fd = new FormData(form);
    state.address = { street: fd.get('street') ?? '', postalCode: fd.get('postalCode') ?? '', city: fd.get('city') ?? '' };
    state.windowId = fd.get('windowId') || null;
    if (!getUser()) state.contact = { name: fd.get('name') ?? '', email: fd.get('email') ?? '', phone: fd.get('phone') ?? '' };
  }

  async function submit() {
    if (state.busy) return;
    readForm();
    const addr = validateAddress(state.address);
    const contact = getUser() ? null : validateContact(state.contact);
    state.errors = { ...(contact ? contact.errors : {}), ...addr.errors };
    if (!state.windowId) state.errors.windowId = 'Välj en ledig leveranstid.';
    state.error = null;
    if (Object.keys(state.errors).length) { render({ focus: 'checkout-summary' }); return; }
    // KR-045: samma id vid omförsök av samma köp; nytt id om varukorgen ändrats
    if (!state.requestId || state.cartKey !== cartKey()) { state.requestId = newRequestId(); state.cartKey = cartKey(); }
    state.busy = true; render();
    const cart = getCart();
    const r = await api.account.placeOrder(state.requestId, cart.map((b) => ({ name: b.name, selection: b.selection })), { windowId: state.windowId, address: addr.value }, contact?.value);
    state.busy = false;
    if (r.ok) {
      state.order = r.data.order;
      state.requestId = null;
      onOrderPlaced(r.data.order);
      render({ focus: 'checkout-heading' });
      announce(`Tack för din beställning! Ordernummer ${r.data.order.orderNumber}. Leverans på julafton kl. ${r.data.order.delivery.label}.`);
      return;
    }
    if (r.status === 401) { render(); return; }
    if (r.status === 409) {
      // KR-044: tiden hann bli full – hämta nya tider och låt kunden välja igen
      state.requestId = null;
      await loadSlots();
      state.windowId = null;
      state.errors = { windowId: r.error };
      state.error = 'Beställningen har inte skickats.';
    } else {
      state.errors = r.errors ?? {};
      state.error = `Beställningen kunde inte genomföras och har inte registrerats. ${r.error}`; // KR-040
    }
    render({ focus: 'checkout-summary' });
  }

  root.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
  root.addEventListener('change', (e) => {
    if (e.target.name === 'windowId') { readForm(); const keep = document.activeElement?.id; render(); if (keep) document.getElementById(keep)?.focus(); }
  });
  root.addEventListener('click', (e) => {
    const jump = e.target.closest('[data-focus-field]');
    if (jump) { e.preventDefault(); document.getElementById(jump.dataset.focusField)?.focus(); return; }
    if (e.target.closest('[data-checkout="reload-slots"]')) loadSlots().then(() => render());
  });

  return {
    async show() {
      if (state.order && getCart().length) state.order = null; // ny varukorg efter förra köpet
      render({ focus: 'checkout-heading' });
      await checkUser();
      const user = getUser();
      if (user && !state.address) state.address = { street: user.street, postalCode: user.postalCode, city: user.city }; // KR-028: förifyllt, kan ändras
      if (getCart().length && !state.order) await loadSlots();
      render({ focus: 'checkout-heading' });
    },
    reset() { state.order = null; },
  };
}
