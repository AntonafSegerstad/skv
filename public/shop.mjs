import { categories } from './catalog.mjs';

const byId = id => document.getElementById(id);
const make = (tag, text) => {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  return element;
};

const formatDate = date => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'Europe/Stockholm' })
  .format(new Date(date + 'T12:00:00Z'));
const interval = slot => slot.start + '–' + slot.end;
const addressFields = ['name', 'street', 'postcode', 'city'];

async function request(path, method = 'GET', body) {
  const response = await fetch('/api/shop/' + path, {
    method, cache: 'no-store', signal: AbortSignal.timeout(10000),
    ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}

function componentList(item) {
  const list = make('ul');
  for (const [category, label] of Object.entries(categories)) {
    const names = item.parts[category].join(', ');
    const prefix = category === 'ram' ? item.build.ramQuantity + ' × ' : '';
    list.append(make('li', label + ': ' + prefix + names));
  }
  if (!item.verified) list.append(make('li', 'Kompatibiliteten kan inte verifieras helt.'));
  return list;
}

export function createShopView(editBuild) {
  const form = byId('delivery-form');
  const slot = byId('delivery-slot');
  const accountForm = byId('account-form');
  let state;
  let preview;
  let busy = false;

  function discardReview() {
    preview = undefined;
    byId('review').hidden = true;
    byId('review-summary').replaceChildren();
  }

  async function perform(statusId, operation) {
    if (busy) return;
    busy = true;
    const status = byId(statusId);
    status.textContent = '';
    try {
      await operation();
    } catch (error) {
      status.textContent = error.status ? error.message : 'Ändringen kunde inte sparas. Försök igen.';
    } finally {
      busy = false;
    }
  }

  function render(next) {
    const previousEmail = state?.account?.email;
    state = next;
    const email = state.account?.email;
    if (email !== previousEmail) {
      form.reset();
      byId('delivery-status').textContent = '';
      byId('booking-result').textContent = '';
      for (const field of addressFields) form.elements.namedItem(field).value = state.address?.[field] ?? '';
    }
    accountForm.hidden = Boolean(email);
    byId('account-session').hidden = !email;
    byId('account-name').textContent = email ? 'Inloggad som ' + email : '';
    byId('delivery-sign-in').hidden = Boolean(email);
    form.hidden = !email;
    byId('cart-empty').textContent = state.cart.length ? '' : 'Varukorgen är tom.';
    byId('cart-items').replaceChildren(...state.cart.map(renderCartItem));
    byId('cart-delivery').hidden = !state.cart.length;
    const count = byId('cart-count');
    count.textContent = String(state.cart.length);
    count.hidden = !state.cart.length;
    const quantity = state.cart.length;
    count.parentElement.setAttribute('aria-label', quantity ? 'Varukorg, ' + quantity + (quantity === 1 ? ' bygge' : ' byggen') : 'Varukorg');
    const previousSlot = slot.value;
    slot.replaceChildren(new Option('Välj leveranstid', ''),
      ...state.delivery.slots.map(entry => new Option(interval(entry), entry.start)));
    if (state.delivery.slots.some(entry => entry.start === previousSlot)) slot.value = previousSlot;
    slot.disabled = !state.delivery.slots.length;
    byId('review-booking').disabled = !state.delivery.slots.length || !state.cart.length;
    byId('delivery-date').textContent = formatDate(state.delivery.date) + ' · Svensk tid';
    byId('delivery-slot-help').textContent = !state.delivery.slots.length ? 'Det finns inga lediga tider för julafton.' :
      !state.cart.length ? 'Lägg ett bygge i varukorgen för att boka en tid.' : 'Tiden bokas när du bekräftar.';
    discardReview();
  }

  function action(label, handler) {
    const button = make('button', label);
    button.type = 'button';
    button.addEventListener('click', handler);
    return button;
  }

  function renderCartItem(item, index) {
    const number = index + 1;
    const row = make('li');
    const actions = make('div');
    actions.className = 'shop-actions';
    const edit = action('Ändra bygge ' + number, () => {
      byId('cart-status').textContent = editBuild(item) ? '' : 'Hämta katalogen innan du redigerar bygget.';
    });
    const remove = action('Ta bort bygge ' + number, () => perform('cart-status', async () => {
      render(await request('cart/' + item.id, 'DELETE'));
      byId('cart-status').textContent = 'Bygget togs bort.';
      byId('cart-heading').focus();
    }));
    actions.append(edit, remove);
    row.append(make('h3', 'Bygge ' + number), componentList(item), actions);
    return row;
  }

  accountForm.addEventListener('submit', event => {
    event.preventDefault();
    const route = event.submitter?.value ?? 'login';
    perform('account-status', async () => {
      const { email, password } = Object.fromEntries(new FormData(accountForm));
      try {
        render(await request(route, 'POST', { email, password }));
        byId('account-status').textContent = route === 'register' ? 'Kontot skapades.' : 'Du är inloggad.';
        byId('logout').focus();
      } finally {
        accountForm.elements.password.value = '';
      }
    });
  });

  byId('logout').addEventListener('click', () => perform('account-status', async () => {
    render(await request('logout', 'POST'));
    byId('account-status').textContent = 'Du är utloggad.';
    byId('account-email').focus();
  }));

  form.addEventListener('input', discardReview);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = addressFields.map(field => form.elements.namedItem(field));
    if (!fields.every(field => field.reportValidity())) return;
    const address = Object.fromEntries(fields.map(field => [field.name, field.value]));
    if (event.submitter?.value === 'save-address') {
      perform('delivery-status', async () => {
        render(await request('address', 'PUT', address));
        byId('delivery-status').textContent = 'Adressen sparades.';
      });
      return;
    }
    const chosen = state?.delivery.slots.find(entry => entry.start === slot.value);
    if (busy || !chosen || !state.cart.length) return;
    preview = { attempt: crypto.randomUUID(), slot: chosen.start, address, revision: state.revision };
    const summary = byId('review-summary');
    summary.replaceChildren(
      make('p', formatDate(state.delivery.date) + ' kl. ' + interval(chosen)),
      make('p', address.name + ', ' + address.street + ', ' + address.postcode + ' ' + address.city),
      ...state.cart.map((item, index) => {
        const build = make('section');
        build.append(make('h4', 'Bygge ' + (index + 1)), componentList(item));
        return build;
      }),
    );
    byId('delivery-status').textContent = '';
    byId('review').hidden = false;
    byId('review-heading').focus();
  });

  byId('edit-booking').addEventListener('click', () => {
    discardReview();
    byId('address-name').focus();
  });

  byId('confirm-booking').addEventListener('click', () => perform('delivery-status', async () => {
    if (!preview) return;
    try {
      const { booking, state: next } = await request('bookings', 'POST', preview);
      render(next);
      const result = byId('booking-result');
      result.textContent = 'Leveransbokning sparad. Bokningsnummer ' +
        booking.number + '. ' + formatDate(booking.date) + ' kl. ' + interval(booking) + '.';
      result.focus();
    } catch (error) {
      if (error.status === 409) {
        try {
          render(await request('state'));
          (slot.disabled ? byId('address-name') : slot).focus();
        } catch {
          discardReview();
          byId('address-name').focus();
        }
      }
      throw error;
    }
  }));

  const ready = request('state').then(render).catch(() => {
    byId('cart-empty').textContent = 'Kunde inte hämta varukorgen. Försök igen genom att ladda om sidan.';
  });
  return {
    async save(id, build, editing) {
      await ready;
      if (busy) throw new Error('En annan ändring pågår. Försök igen.');
      busy = true;
      try {
        render(await request('cart', 'PUT', { id, build, editing }));
      } finally {
        busy = false;
      }
    },
  };
}
