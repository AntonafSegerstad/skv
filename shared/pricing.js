// D-06: kundpris = inköpspris × 1,10 (påslag) × 1,25 (moms).
// D-11: avrundas till närmaste belopp som slutar på 99 kr (lika avstånd → uppåt), lägst 99 kr.

/** Pris i hela kronor inkl. moms, slutar alltid på 99, eller null om inköpspris saknas/är ogiltigt. */
export function customerPriceKr(product) {
  const ore = product?.purchase_price_ore;
  if (!Number.isInteger(ore) || ore < 0) return null;
  // Exakt pris i kr = ore × 1,1 × 1,25 / 100 = ore × 55 / 4000.
  // Närmaste X99: round((kr + 1) / 100) × 100 − 1  ⇒  round((ore × 55 + 4000) / 400000) × 100 − 1
  const hundreds = Math.round((ore * 55 + 4000) / 400000);
  return Math.max(1, hundreds) * 100 - 1;
}

export function buildTotal(products) {
  let totalKr = 0;
  const missingPrice = [];
  for (const p of products) {
    if (!p) continue;
    const kr = customerPriceKr(p);
    if (kr === null) missingPrice.push(p.id);
    else totalKr += kr;
  }
  return { totalKr, missingPrice };
}

const fmt = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 0 });
export function formatKr(kr) {
  return `${fmt.format(kr)} kr`;
}
