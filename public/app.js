const CATEGORY_LABELS = { motherboard: 'Moderkort', processor: 'Processor', ram: 'RAM', graphicsCard: 'Grafikkort', ssd: 'SSD', powerSupply: 'Nätaggregat', case: 'Chassi' };
const state = { catalog: [], selected: {}, availability: {}, requestNumber: 0, availabilityRequestNumber: 0, sending: false };
const byId = (id) => document.getElementById(id);

function displayName(component) { return component.name || component.model || component.id; }
function selectedIds() { return Object.values(state.selected).map((component) => component.id); }

async function loadCatalog() {
  byId('catalog-message').textContent = 'Laddar katalogen …';
  byId('retry-button').hidden = true;
  try {
    const response = await fetch('/api/catalog');
    if (!response.ok) throw new Error();
    state.catalog = (await response.json()).components;
    byId('catalog-message').hidden = true; byId('builder').hidden = false;
    await updateAvailability(); renderChoices(); renderBuild(); await checkBuild();
  } catch {
    byId('catalog-message').textContent = 'Katalogen kan inte laddas. Försök igen.';
    byId('retry-button').hidden = false;
  }
}

function renderChoices() {
  byId('component-grid').replaceChildren(...Object.entries(CATEGORY_LABELS).map(([category, label]) => {
    const group = document.createElement('section'); group.className = 'component-group';
    group.innerHTML = `<h2>${label}</h2>`;
    const select = document.createElement('select'); select.id = `select-${category}`; select.setAttribute('aria-label', label);
    select.innerHTML = `<option value="">Välj ${label.toLowerCase()}</option>`;
    const availableGroup = Object.assign(document.createElement('optgroup'), { label: 'VALBARA KOMPONENTER' });
    const unavailableGroup = Object.assign(document.createElement('optgroup'), { label: 'PASSAR INTE MED DINA VAL' });
    state.catalog.filter((component) => component.category === category).forEach((component) => {
      const option = new Option(displayName(component), component.id);
      option.disabled = state.availability[component.id] === false && component.id !== state.selected[category]?.id;
      if (option.disabled) option.textContent += ' — passar inte';
      (option.disabled ? unavailableGroup : availableGroup).append(option);
    });
    select.append(availableGroup, unavailableGroup);
    select.value = state.selected[category]?.id || '';
    select.addEventListener('change', async () => {
      const item = state.catalog.find((component) => component.id === select.value);
      if (item) state.selected[category] = item; else delete state.selected[category];
      renderBuild(); await updateAvailability(); renderChoices(); checkBuild();
    });
    group.append(select); return group;
  }));
}

async function updateAvailability() {
  const requestNumber = ++state.availabilityRequestNumber;
  const response = await fetch('/api/availability', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selectedComponentIds: selectedIds() }) });
  if (!response.ok) throw new Error('Kompatibiliteten kunde inte kontrolleras.');
  const result = await response.json();
  if (requestNumber === state.availabilityRequestNumber) state.availability = result.availability;
}

function renderBuild() {
  const list = byId('build-list'); list.replaceChildren();
  Object.entries(CATEGORY_LABELS).forEach(([category, label]) => { const line = document.createElement('li'); line.textContent = `${label}: ${state.selected[category] ? displayName(state.selected[category]) : 'saknas'}`; list.append(line); });
}

async function checkBuild() {
  const requestNumber = ++state.requestNumber;
  try {
    const response = await fetch('/api/compatibility', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selectedComponentIds: selectedIds() }) });
    const result = await response.json(); if (requestNumber !== state.requestNumber || !response.ok) return;
    byId('compatibility-status').textContent = result.status;
    byId('compatibility-status').className = `status ${result.status.toLowerCase()}`;
    const errors = [...result.errors, ...result.missingCategories.map((category) => `${CATEGORY_LABELS[category]} saknas.`)];
    byId('compatibility-errors').replaceChildren(...errors.map((error) => Object.assign(document.createElement('li'), { textContent: error })));
    byId('cart-button').disabled = result.status !== 'Kompatibelt' || state.sending;
  } catch {
    if (requestNumber !== state.requestNumber) return;
    byId('compatibility-status').textContent = 'Kontrollen kunde inte utföras.';
    byId('compatibility-status').className = 'status';
    byId('compatibility-errors').replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Kontrollen kunde inte utföras. Försök igen.' }));
    byId('cart-button').disabled = true;
  }
}

async function addToCart() {
  if (state.sending) return;
  state.sending = true; await checkBuild();
  try {
    const response = await fetch('/api/cart', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ selectedComponentIds: selectedIds() }) });
    const data = await response.json(); if (!response.ok) throw new Error(data.error);
    await renderCart(); byId('compatibility-errors').replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Bygget har lagts i varukorgen.' }));
  } catch (error) { byId('compatibility-errors').replaceChildren(Object.assign(document.createElement('li'), { textContent: error.message })); }
  state.sending = false; await checkBuild();
}

async function renderCart() {
  const response = await fetch('/api/cart'); const { items } = await response.json();
  byId('cart-items').replaceChildren(...(items.length ? items.map((item) => {
    const row = document.createElement('div'); row.className = 'cart-item';
    row.append(Object.assign(document.createElement('p'), { textContent: item.components.map(displayName).join(' • ') }));
    const removeButton = Object.assign(document.createElement('button'), { textContent: 'Ta bort', className: 'remove-button' });
    removeButton.addEventListener('click', async () => { await fetch(`/api/cart/${encodeURIComponent(item.id)}`, { method: 'DELETE' }); renderCart(); });
    row.append(removeButton); return row;
  }) : [Object.assign(document.createElement('p'), { textContent: 'Varukorgen är tom.' })]));
}
byId('retry-button').addEventListener('click', loadCatalog);
byId('cart-button').addEventListener('click', addToCart);
loadCatalog(); renderCart();
