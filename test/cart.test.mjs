import test from 'node:test';
import assert from 'node:assert/strict';
import { addBuildToCart, getCart, removeBuildFromCart, resetCart } from '../src/cart.mjs';

test('tar bort endast valt bygge ur varukorgen', () => {
  resetCart();
  const first = addBuildToCart([{ id: 'cpu-1' }]);
  addBuildToCart([{ id: 'cpu-2' }]);
  assert.equal(removeBuildFromCart(first.id), true);
  assert.deepEqual(getCart().map((item) => item.components[0].id), ['cpu-2']);
});
