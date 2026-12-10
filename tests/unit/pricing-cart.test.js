import { test } from 'node:test';
import assert from 'node:assert/strict';
import { customerPriceKr, buildTotal, formatKr } from '../../shared/pricing.js';
import { addBuildToCart, removeFromCart } from '../../shared/cart.js';
import { evaluateBuild } from '../../shared/build.js';
import * as f from './fixtures.js';

test('D-06: kundpris = inköp × 1,10 × 1,25, avrundat till närmaste belopp som slutar på 99 (D-11)', () => {
  assert.equal(customerPriceKr({ purchase_price_ore: 239000 }), 3299); // 3286,25 → 3299
  assert.equal(customerPriceKr({ purchase_price_ore: 235637 }), 3199); // 3240,01 → 3199 (närmare än 3299)
  assert.equal(customerPriceKr({ purchase_price_ore: 236291 }), 3299); // 3249,001 → 3299 (precis över mitten)
  assert.equal(customerPriceKr({ purchase_price_ore: 100000 }), 1399); // 1375 → 1399
  assert.equal(customerPriceKr({ purchase_price_ore: 100 }), 99, 'lägsta pris 99 kr');
  for (const ore of [1, 4711, 123456, 9999999]) assert.equal(customerPriceKr({ purchase_price_ore: ore }) % 100, 99);
  assert.equal(customerPriceKr({}), null);
  assert.equal(customerPriceKr({ purchase_price_ore: '1000' }), null);
  assert.equal(customerPriceKr({ purchase_price_ore: -5 }), null);
});

test('D-06: totalpris är summan av delarnas priser och anger delar utan pris', () => {
  const t = buildTotal([{ id: 'a', purchase_price_ore: 100000 }, { id: 'b', purchase_price_ore: 239000 }, { id: 'c' }, null]);
  assert.equal(t.totalKr, 1399 + 3299);
  assert.deepEqual(t.missingPrice, ['c']);
  assert.match(formatKr(12345), /^12\s345 kr$/);
});

test('KR-016: godkänt bygge läggs i varukorgen med samma komponenter', () => {
  const ev = evaluateBuild({ ...f.okSelection }, f.makeCatalog());
  const res = addBuildToCart([], ev, () => 'b1');
  assert.equal(res.ok, true);
  assert.equal(res.cart.length, 1);
  assert.deepEqual(res.cart[0].parts.map((p) => p.id).sort(), Object.values(f.okSelection).sort());
  assert.equal(removeFromCart(res.cart, 'b1').length, 0);
});

test('KR-017/KR-018: ofullständigt, inkompatibelt eller ej bedömbart bygge läggs inte till', () => {
  const cat = f.makeCatalog();
  for (const sel of [{ cpu: f.cpuAM5.id }, { ...f.okSelection, ram: f.ramDDR4.id }, { ...f.okSelection, storage: f.sata.id }]) {
    const res = addBuildToCart([], evaluateBuild(sel, cat));
    assert.equal(res.ok, false);
    assert.equal(res.cart.length, 0);
    assert.ok(res.reasons.length > 0);
  }
});

test('D-18: varukorgsposten sparar urvalet så att servern kan kontrollera köpet', () => {
  const ev = evaluateBuild({ ...f.okSelection }, f.makeCatalog());
  const item = addBuildToCart([], ev, () => 'b1').item;
  assert.equal(item.selection.cpu, f.okSelection.cpu);
  assert.deepEqual(item.selection.ram, [f.okSelection.ram]);
  assert.equal(evaluateBuild(item.selection, f.makeCatalog()).canAddToCart, true);
});
