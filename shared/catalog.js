// Katalogkontrakt: kategorier, validering av API-svar och visningshjälp.
// Delas av server och webbläsare. Inga hårdkodade produkter eller ID:n.

export const CATEGORIES = [
  { key: 'cpu', label: 'Processor', plural: 'Processorer' },
  { key: 'gpu', label: 'Grafikkort', plural: 'Grafikkort', optional: true },
  { key: 'motherboard', label: 'Moderkort', plural: 'Moderkort' },
  { key: 'ram', label: 'Minne (RAM)', plural: 'Minnen', multi: true },
  { key: 'storage', label: 'Lagring', plural: 'Lagring', multi: true },
  { key: 'psu', label: 'Nätaggregat', plural: 'Nätaggregat' },
  { key: 'case', label: 'Chassi', plural: 'Chassin' },
];

export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key);

/** D-12: kategorier där flera delar (även samma produkt flera gånger) får väljas. */
export const isMulti = (key) => Boolean(CATEGORIES.find((c) => c.key === key)?.multi);

/** D-14: valfria kategorier (grafikkort krävs bara om processorn saknar inbyggd grafik). */
export const isOptional = (key) => Boolean(CATEGORIES.find((c) => c.key === key)?.optional);

export function categoryLabel(key) {
  return CATEGORIES.find((c) => c.key === key)?.label ?? key;
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Gör om källfilens format (kategorier på toppnivå + _meta) till API-format. */
export function fromSourceFile(raw) {
  if (!isPlainObject(raw)) return raw;
  if (isPlainObject(raw.categories)) return raw;
  const categories = {};
  for (const key of CATEGORY_KEYS) if (key in raw) categories[key] = raw[key];
  const meta = {};
  if (isPlainObject(raw._meta)) {
    const m = raw._meta;
    for (const k of ['version', 'published', 'publisher', 'license', 'license_url', 'attribution_required', 'compatibility_rules', 'vibe_lab']) {
      if (k in m) meta[k] = m[k];
    }
  }
  if (isPlainObject(raw.performance_tiers)) meta.performance_tiers = raw.performance_tiers;
  return { meta, categories };
}

/**
 * Validerar ett katalogsvar. Returnerar { ok:true, catalog, isEmpty, warnings } eller { ok:false, error }.
 * Ogiltig struktur eller dubblett-ID ⇒ fel (aldrig delvis godkänd katalog).
 * Enskilda poster utan giltigt id hoppas över med varning.
 */
export function parseCatalog(data) {
  if (!isPlainObject(data) || !isPlainObject(data.categories)) {
    return { ok: false, error: 'Katalogsvaret har fel format (kategorier saknas).' };
  }
  const categories = {};
  const warnings = [];
  const seen = new Set();
  for (const key of CATEGORY_KEYS) {
    const list = data.categories[key];
    if (!Array.isArray(list)) {
      return { ok: false, error: `Katalogsvaret saknar kategorin "${categoryLabel(key)}".` };
    }
    categories[key] = [];
    list.forEach((p, i) => {
      if (!isPlainObject(p) || typeof p.id !== 'string' || p.id.trim() === '') {
        warnings.push(`${categoryLabel(key)}: post ${i + 1} saknar giltigt id och visas inte.`);
        return;
      }
      if (seen.has(p.id)) return; // markeras nedan
      seen.add(p.id);
      categories[key].push(p);
    });
    const ids = list.filter((p) => isPlainObject(p) && typeof p.id === 'string').map((p) => p.id);
    if (new Set(ids).size !== ids.length) {
      return { ok: false, error: `Katalogen innehåller dubblerade produkt-ID:n i "${categoryLabel(key)}".` };
    }
  }
  // Dubbletter mellan kategorier
  const all = CATEGORY_KEYS.flatMap((k) => data.categories[k].filter((p) => isPlainObject(p) && typeof p.id === 'string').map((p) => p.id));
  if (new Set(all).size !== all.length) {
    return { ok: false, error: 'Katalogen innehåller dubblerade produkt-ID:n.' };
  }
  const isEmpty = CATEGORY_KEYS.every((k) => categories[k].length === 0);
  return { ok: true, catalog: { meta: isPlainObject(data.meta) ? data.meta : {}, categories }, isEmpty, warnings };
}

export function findProduct(catalog, category, id) {
  if (!catalog || typeof id !== 'string') return null;
  return catalog.categories?.[category]?.find((p) => p.id === id) ?? null;
}

export function productName(p) {
  const parts = [p?.vendor, p?.model].filter((v) => typeof v === 'string' && v.trim() !== '');
  return parts.length ? parts.join(' ') : `Namn saknas (${p?.id ?? 'okänt id'})`;
}
