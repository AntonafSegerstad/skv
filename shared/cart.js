// Varukorg i sessionen (KR-016, KR-017). Ingen kassa/order (D-07).
// D-12: flera exemplar av samma produkt grupperas med antal.
import { CATEGORY_KEYS, categoryLabel, productName, isMulti } from './catalog.js';
import { customerPriceKr, buildTotal } from './pricing.js';
import { partList } from './build.js';

const defaultId = () => `bygge-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Grupperar valda produkter per kategori och produkt: [{ category, id, name, qty, unitPriceKr, priceKr }]. */
export function groupParts(parts) {
  const rows = [];
  for (const k of CATEGORY_KEYS) {
    const list = Array.isArray(parts[k]) ? parts[k] : parts[k] ? [parts[k]] : [];
    for (const p of list) {
      const row = rows.find((r) => r.category === k && r.id === p.id);
      if (row) { row.qty += 1; continue; }
      rows.push({ category: k, categoryLabel: categoryLabel(k), id: p.id, name: productName(p), qty: 1, unitPriceKr: customerPriceKr(p) });
    }
  }
  for (const r of rows) r.priceKr = r.unitPriceKr === null ? null : r.unitPriceKr * r.qty;
  return rows;
}

/** Lägger till ett utvärderat bygge. Endast komplett och kompatibelt bygge accepteras. */
export function addBuildToCart(cart, evaluation, makeId = defaultId, name = null) {
  const current = Array.isArray(cart) ? cart : [];
  if (!evaluation?.canAddToCart) {
    return { ok: false, cart: current, reasons: evaluation?.reasons?.length ? evaluation.reasons : ['Bygget är inte godkänt.'] };
  }
  const { totalKr, missingPrice } = buildTotal(partList(evaluation.parts));
  // Urvalet sparas så att servern kan kontrollera bygget igen vid köp (D-18, KR-052)
  const selection = Object.fromEntries(CATEGORY_KEYS.map((k) => [k, isMulti(k) ? evaluation.parts[k].map((p) => p.id) : evaluation.parts[k]?.id ?? null]));
  const item = { id: makeId(), name, selection, parts: groupParts(evaluation.parts), totalKr, missingPrice, addedAt: new Date().toISOString() };
  return { ok: true, cart: [...current, item], item };
}

export function removeFromCart(cart, id) {
  return (Array.isArray(cart) ? cart : []).filter((b) => b.id !== id);
}
