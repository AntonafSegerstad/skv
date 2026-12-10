// Datakällor för API:t. Alla filer läses om när de ändras – uppdateringar syns utan omstart (FR-08).
//  - Katalog: seedas från data/Katalog.txt (som aldrig ändras) till CATALOG_FILE.
//  - Komplettering (D-14): data/catalog-supplement.json lägger till fält som saknas i katalogen.
//    Fält som redan finns i datakällan har alltid företräde.
//  - Färdiga byggen (D-13): data/presets.json.
import { existsSync, copyFileSync, readFileSync, statSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromSourceFile, parseCatalog, CATEGORY_KEYS } from '../shared/catalog.js';
import { parsePresets } from '../shared/presets.js';
import { validateDeliveryConfig } from '../shared/delivery.js';

const toPath = (p) => (p instanceof URL ? fileURLToPath(p) : p);

/** Läser och tolkar en JSON-fil, cachat på mtime+storlek. parse(json) → resultat. */
function watchedJson(path, parse, { onMissing } = {}) {
  let cache = null;
  return () => {
    if (!existsSync(path)) {
      if (onMissing) return onMissing();
      cache = null;
      return { ok: false, missing: true, error: 'Filen saknas.' };
    }
    const st = statSync(path);
    const key = `${st.mtimeMs}:${st.size}`;
    if (cache?.key === key) return cache.result;
    let result;
    try { result = parse(JSON.parse(readFileSync(path, 'utf8'))); } catch { result = { ok: false, error: 'Datakällan innehåller ogiltig JSON.' }; }
    cache = { key, result };
    return result;
  };
}

/** Lägger till fält från kompletteringen som saknas på produkterna. Ändrar inte indata. */
export function applySupplement(catalog, supplement) {
  if (!supplement || typeof supplement !== 'object') return catalog;
  const categories = {};
  for (const k of CATEGORY_KEYS) {
    const extra = supplement[k] && typeof supplement[k] === 'object' ? supplement[k] : {};
    categories[k] = catalog.categories[k].map((p) => {
      const add = extra[p.id];
      if (!add || typeof add !== 'object') return p;
      const merged = { ...p };
      for (const [field, value] of Object.entries(add)) if (!(field in merged)) merged[field] = value;
      return merged;
    });
  }
  return { ...catalog, categories };
}

export function createCatalogStore({ catalogFile, seedFile, supplementFile, presetsFile, deliveryFile }) {
  const storePath = toPath(catalogFile);
  const seedPath = toPath(seedFile);

  const readCatalog = watchedJson(storePath, (raw) => parseCatalog(fromSourceFile(raw)), {
    onMissing: () => {
      mkdirSync(dirname(storePath), { recursive: true });
      copyFileSync(seedPath, storePath);
      return readCatalog();
    },
  });
  const readSupplement = supplementFile ? watchedJson(toPath(supplementFile), (raw) => ({ ok: true, data: raw })) : () => ({ ok: true, data: null });
  const readPresets = presetsFile ? watchedJson(toPath(presetsFile), parsePresets) : () => ({ ok: true, presets: [] });

  /** Returnerar { ok:true, catalog } eller { ok:false, error }. */
  function get() {
    try {
      const r = readCatalog();
      if (!r.ok) { console.error('[katalog] ogiltig datakälla:', r.error); return { ok: false, error: `Katalogens datakälla: ${r.error}` }; }
      const sup = readSupplement();
      if (!sup.ok && !sup.missing) console.error('[katalog] kompletteringen ignoreras:', sup.error);
      return { ...r, catalog: applySupplement(r.catalog, sup.ok ? sup.data : null) };
    } catch (err) {
      console.error('[katalog] kunde inte läsa datakällan:', err.code ?? 'okänt fel');
      return { ok: false, error: 'Katalogens datakälla kunde inte läsas.' };
    }
  }

  const readDelivery = deliveryFile
    ? watchedJson(toPath(deliveryFile), (raw) => { const errors = validateDeliveryConfig(raw); return errors.length ? { ok: false, error: errors.join(' ') } : { ok: true, config: raw }; })
    : () => ({ ok: false, error: 'Leveransinställningar saknas.' });

  /** Steg 3: leveransregler (D-20–D-24). */
  function getDelivery() {
    try {
      const r = readDelivery();
      if (!r.ok) console.error('[leverans] ogiltiga inställningar:', r.error);
      return r;
    } catch (err) {
      console.error('[leverans] kunde inte läsa:', err.code ?? 'okänt fel');
      return { ok: false, error: 'Leveransinställningarna kunde inte läsas.' };
    }
  }

  function getPresets() {
    try {
      const r = readPresets();
      if (r.missing) return { ok: true, presets: [] };
      return r;
    } catch (err) {
      console.error('[presets] kunde inte läsa:', err.code ?? 'okänt fel');
      return { ok: false, error: 'Färdiga byggen kunde inte läsas.' };
    }
  }

  return { get, getPresets, getDelivery, path: storePath };
}
