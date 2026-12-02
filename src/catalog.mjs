const CATALOG_URL = 'https://skv-pc-builder-api.onrender.com/api/catalog';
const CATEGORY_ALIASES = {
  cpu: 'processor', processor: 'processor', motherboard: 'motherboard', moderkort: 'motherboard',
  ram: 'ram', memory: 'ram', gpu: 'graphicsCard', graphicscard: 'graphicsCard', graphics_card: 'graphicsCard', grafikkort: 'graphicsCard',
  ssd: 'ssd', storage: 'ssd', psu: 'powerSupply', powersupply: 'powerSupply', power_supply: 'powerSupply', nätaggregat: 'powerSupply',
  case: 'case', chassis: 'case', chassi: 'case'
};

function canonicalCategory(value) {
  return CATEGORY_ALIASES[String(value || '').toLowerCase().replace(/[ -]/g, '')] || value;
}

function componentList(payload) {
  if (Array.isArray(payload)) return payload;
  for (const key of ['components', 'items', 'data', 'products']) if (Array.isArray(payload?.[key])) return payload[key];
  if (payload?.categories && typeof payload.categories === 'object') {
    return Object.entries(payload.categories).flatMap(([category, items]) =>
      Array.isArray(items) ? items.map((item) => ({ ...item, category: item.category || category })) : []);
  }
  if (payload && typeof payload === 'object') {
    const entries = Object.entries(payload).filter(([category, items]) =>
      Array.isArray(items) && CATEGORY_ALIASES[category]);
    if (entries.length) return entries.flatMap(([category, items]) =>
      items.map((item) => ({ ...item, category: item.category || category })));
  }
  throw new Error('Katalogen har ett okänt format.');
}

export function normalizeCatalog(payload) {
  return componentList(payload).map((item) => ({ ...item, id: String(item.id ?? item.componentId), category: canonicalCategory(item.category ?? item.type) }));
}

export async function getCatalog(fetchFn = fetch) {
  const response = await fetchFn(CATALOG_URL, { headers: { accept: 'application/json' } });
  if (!response.ok) throw new Error('Katalogen kunde inte laddas.');
  return normalizeCatalog(await response.json());
}
