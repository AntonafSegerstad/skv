import { REQUIRED_CATEGORIES, evaluateBuild } from '/src/compatibility.mjs';

const labels = {
  cpu: 'Processor', gpu: 'Grafikkort', motherboard: 'Moderkort', ram: 'RAM',
  storage: 'Lagring', psu: 'Nätaggregat', case: 'Chassi'
};
const state = { catalog: null, build: {} };
const catalogue = document.querySelector('#catalogue');
const catalogueMessage = document.querySelector('#catalogue-message');
const selectedParts = document.querySelector('#selected-parts');
const checks = document.querySelector('#checks');
const overallStatus = document.querySelector('#overall-status');
const checkout = document.querySelector('#checkout');
const checkoutMessage = document.querySelector('#checkout-message');

function productName(product) {
  return `${product.vendor ?? 'Okänd tillverkare'} ${product.model ?? product.id}`;
}

function productDetails(product) {
  return Object.entries(product)
    .filter(([key, value]) => !['id', 'vendor', 'model', 'notes', 'source', 'purchase_price_ore', 'last_verified'].includes(key) && value !== undefined)
    .map(([key, value]) => `${key.replaceAll('_', ' ')}: ${Array.isArray(value) ? value.join(', ') : value}`)
    .join(' · ');
}

function renderCatalogue() {
  catalogue.replaceChildren();
  for (const category of REQUIRED_CATEGORIES) {
    const products = state.catalog[category];
    const section = document.createElement('section');
    section.className = 'component-card';
    const title = document.createElement('h3');
    title.textContent = labels[category];
    const select = document.createElement('select');
    select.id = `select-${category}`;
    select.setAttribute('aria-label', `Välj ${labels[category]}`);
    select.append(new Option(`Välj ${labels[category].toLowerCase()}`, ''));
    for (const product of products) select.append(new Option(productName(product), product.id));
    select.value = state.build[category]?.id ?? '';
    const details = document.createElement('p');
    details.className = 'product-details';
    const updateDetails = () => {
      const product = products.find((item) => item.id === select.value);
      details.textContent = product ? productDetails(product) : 'Ingen komponent vald.';
      if (product) state.build[category] = product;
      else delete state.build[category];
      renderBuild();
    };
    select.addEventListener('change', updateDetails);
    section.append(title, select, details);
    catalogue.append(section);
    updateDetails();
  }
}

function renderBuild() {
  const result = evaluateBuild(state.build);
  selectedParts.replaceChildren();
  for (const category of REQUIRED_CATEGORIES) {
    const item = document.createElement('li');
    const product = state.build[category];
    item.textContent = product ? `${labels[category]}: ${productName(product)}` : `${labels[category]}: saknas`;
    item.className = product ? 'selected' : 'missing';
    selectedParts.append(item);
  }
  const messages = {
    incomplete: `Ofullständigt bygge. Saknas: ${result.missing.map((item) => labels[item]).join(', ')}.`,
    blocked: 'Bygget kan inte slutföras. Åtgärda konflikter eller ej verifierade kontroller.',
    compatible: 'Bygget är komplett och kompatibelt.'
  };
  overallStatus.textContent = messages[result.overall];
  overallStatus.className = `overall-status ${result.overall}`;
  checks.replaceChildren();
  for (const item of result.checks) {
    const row = document.createElement('li');
    row.className = `check ${item.status}`;
    row.textContent = `${item.rule}: ${item.message}`;
    checks.append(row);
  }
  checkout.disabled = !result.canCheckout;
}

async function loadCatalog() {
  catalogueMessage.textContent = 'Hämtar katalogen...';
  catalogue.replaceChildren();
  try {
    const response = await fetch('/api/catalog', { cache: 'no-store' });
    if (!response.ok) throw new Error('Katalogen kan inte hämtas.');
    const data = await response.json();
    if (!REQUIRED_CATEGORIES.every((category) => Array.isArray(data[category]))) throw new Error('Katalogdata är ogiltig.');
    state.catalog = data;
    for (const category of REQUIRED_CATEGORIES) {
      if (state.build[category] && !data[category].some((product) => product.id === state.build[category].id)) delete state.build[category];
    }
    catalogueMessage.textContent = 'Katalogen är klar. Välj en komponent i varje lista.';
    renderCatalogue();
  } catch (error) {
    catalogueMessage.textContent = `${error.message} Försök igen.`;
    renderBuild();
  }
}

document.querySelector('#reload-catalog').addEventListener('click', loadCatalog);
checkout.addEventListener('click', () => {
  checkoutMessage.textContent = 'Bygget är bekräftat. Ingen order eller varukorg skapades.';
});
renderBuild();
loadCatalog();
