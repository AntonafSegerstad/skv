// Bygglista och byggstatus (KR-003–KR-006, KR-014–KR-018, KR-051).
// D-12: RAM och lagring är listor (samma produkt får förekomma flera gånger).
import { CATEGORY_KEYS, categoryLabel, findProduct, productName, isMulti, isOptional } from './catalog.js';
import { RULES, runRule } from './rules.js';

export const MAX_PER_CATEGORY = 16;

export function emptySelection() {
  return Object.fromEntries(CATEGORY_KEYS.map((k) => [k, isMulti(k) ? [] : null]));
}

const validId = (v) => typeof v === 'string' && v !== '';

/** Rensar okända nycklar och ogiltiga värden (t.ex. från sessionStorage eller API-anrop). */
export function sanitizeSelection(sel) {
  const out = emptySelection();
  if (sel && typeof sel === 'object') {
    for (const k of CATEGORY_KEYS) {
      const v = sel[k];
      if (isMulti(k)) out[k] = (validId(v) ? [v] : Array.isArray(v) ? v.filter(validId) : []).slice(0, MAX_PER_CATEGORY);
      else if (validId(v)) out[k] = v;
    }
  }
  return out;
}

/** Enkel kategori: ersätter. Flerkategori: lägger till ytterligare en. */
export function selectPart(sel, category, id) {
  const s = sanitizeSelection(sel);
  if (isMulti(category)) return { ...s, [category]: [...s[category], id].slice(0, MAX_PER_CATEGORY) };
  return { ...s, [category]: id };
}

/** Enkel kategori: tömmer. Flerkategori: tar bort en förekomst av id (eller alla om id saknas). */
export function removePart(sel, category, id) {
  const s = sanitizeSelection(sel);
  if (!isMulti(category)) return { ...s, [category]: null };
  if (id === undefined) return { ...s, [category]: [] };
  const list = [...s[category]];
  const i = list.lastIndexOf(id);
  if (i >= 0) list.splice(i, 1);
  return { ...s, [category]: list };
}

export function countSelected(sel, category, id) {
  const v = sanitizeSelection(sel)[category];
  return Array.isArray(v) ? v.filter((x) => x === id).length : v === id ? 1 : 0;
}

/** Alla valda produkter som en platt lista (en post per exemplar). */
export function partList(parts) {
  return CATEGORY_KEYS.flatMap((k) => (Array.isArray(parts[k]) ? parts[k] : parts[k] ? [parts[k]] : []));
}

/**
 * Utvärderar ett bygge mot aktuell katalog.
 * status: conflict > unverifiable > incomplete > complete.
 * canAddToCart endast vid complete (alla kategorier valda, inga konflikter, inga obedömbara kontroller).
 */
export function evaluateBuild(selection, catalog) {
  const sel = sanitizeSelection(selection);
  const parts = {};
  const unknownIds = [];
  for (const k of CATEGORY_KEYS) {
    if (isMulti(k)) {
      parts[k] = [];
      for (const id of sel[k]) {
        const p = findProduct(catalog, k, id);
        if (p) parts[k].push(p);
        else if (catalog && !unknownIds.some((u) => u.category === k && u.id === id)) unknownIds.push({ category: k, id });
      }
    } else {
      parts[k] = sel[k] ? findProduct(catalog, k, sel[k]) : null;
      if (sel[k] && !parts[k] && catalog) unknownIds.push({ category: k, id: sel[k] });
    }
  }
  const checks = RULES.map((r) => runRule(r, parts));
  // D-14: valfria kategorier saknas bara när en regel kräver dem (t.ex. processor utan inbyggd grafik)
  const required = new Set(checks.map((c) => c.requires).filter(Boolean));
  const missing = CATEGORY_KEYS.filter((k) => (isMulti(k) ? parts[k].length === 0 : !parts[k]) && (!isOptional(k) || required.has(k)));
  const conflicts = checks.filter((c) => c.status === 'conflict');
  const unknowns = checks.filter((c) => c.status === 'unknown');

  const status = !catalog ? 'unavailable'
    : conflicts.length ? 'conflict'
      : unknowns.length ? 'unverifiable'
        : unknownIds.length || missing.length ? 'incomplete' : 'complete';

  const reasons = [];
  if (!catalog) reasons.push('Katalogen är inte hämtad, så bygget kan inte kontrolleras.');
  for (const u of unknownIds) reasons.push(`${categoryLabel(u.category)}: delen "${u.id}" finns inte längre i katalogen. Välj en ny del.`);
  const missingNotUnknown = missing.filter((k) => !unknownIds.some((u) => u.category === k));
  if (missingNotUnknown.length) reasons.push(`Saknas: ${missingNotUnknown.map(categoryLabel).join(', ')}.`);
  for (const c of checks) if (c.requires) reasons.push(c.message);
  for (const c of conflicts) reasons.push(`Konflikt (${c.label}): ${c.message}`);
  for (const c of unknowns) reasons.push(`Kan inte bedömas (${c.label}): ${c.message}`);

  const conflictPartIds = new Set(conflicts.flatMap((c) => c.parts));
  return {
    status, parts, missing, unknownIds, checks, conflictPartIds, reasons,
    canAddToCart: status === 'complete',
  };
}

/**
 * Kontroller som påverkas om produkten väljs (läggs till i flerkategorier).
 * En konflikt räknas bara om produkten själv pekas ut (c.parts) – en redan befintlig
 * konflikt mellan andra delar gör inte en oskyldig produkt ovalbar.
 */
export function previewPart(selection, catalog, category, product) {
  const sel = isMulti(category) ? selectPart(selection, category, product.id) : { ...sanitizeSelection(selection), [category]: product.id };
  const ev = evaluateBuild(sel, catalog);
  const relevant = ev.checks.filter((c) => c.categories.includes(category));
  return {
    conflicts: relevant.filter((c) => c.status === 'conflict' && c.parts.includes(product.id)),
    unknowns: relevant.filter((c) => c.status === 'unknown'),
    checked: relevant.filter((c) => c.status !== 'pending').length,
  };
}

/**
 * D-09: väljer en del bara om den inte ger konflikt med övriga val.
 * "Kan inte bedömas" blockerar inte valet (men stoppar varukorgen enligt KR-018).
 */
export function trySelectPart(selection, catalog, category, id) {
  const sel = sanitizeSelection(selection);
  const product = findProduct(catalog, category, id);
  if (!product) return { ok: false, selection: sel, conflicts: [], error: 'Delen finns inte i katalogen.' };
  if (isMulti(category) && sel[category].length >= MAX_PER_CATEGORY) {
    return { ok: false, selection: sel, conflicts: [], error: `Högst ${MAX_PER_CATEGORY} delar per kategori.` };
  }
  const { conflicts } = previewPart(sel, catalog, category, product);
  if (conflicts.length) return { ok: false, selection: sel, conflicts };
  return { ok: true, selection: selectPart(sel, category, id), conflicts: [] };
}

/**
 * D-25: sorterar produkter så att de som inte kan väljas (konflikt med nuvarande val, D-09) hamnar sist.
 * Stabil – i övrigt behålls katalogens ordning. Returnerar [{ product, preview, blocked }].
 */
export function sortByCompatibility(products, selection, catalog, category) {
  const sel = sanitizeSelection(selection);
  const rows = products.map((product, index) => {
    const preview = previewPart(sel, catalog, category, product);
    const inBuild = countSelected(sel, category, product.id) > 0;
    const conflict = preview.conflicts.length > 0;
    // Delar som redan finns i bygget är aldrig "inkompatibla" – för flerkategorier betyder konflikt bara att fler inte får plats
    return { product, preview, blocked: !inBuild && conflict, full: inBuild && isMulti(category) && conflict, index };
  });
  return rows.sort((x, y) => Number(x.blocked) - Number(y.blocked) || x.index - y.index).map(({ index, ...r }) => r);
}

/** Serialiserbar sammanfattning (för API och varukorg). */
export function summarize(ev) {
  const brief = (p) => ({ id: p.id, name: productName(p) });
  return {
    status: ev.status,
    canAddToCart: ev.canAddToCart,
    missing: ev.missing,
    unknownIds: ev.unknownIds,
    reasons: ev.reasons,
    checks: ev.checks,
    parts: Object.fromEntries(Object.entries(ev.parts).map(([k, p]) => [k, Array.isArray(p) ? p.map(brief) : p ? brief(p) : null])),
  };
}
