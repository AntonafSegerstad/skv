let cart = [];
let nextCartItemId = 0;
export function addBuildToCart(components) {
  const item = { id: `bygge-${Date.now()}-${++nextCartItemId}`, components: structuredClone(components) };
  cart.push(item);
  return item;
}
export function getCart() { return structuredClone(cart); }
export function removeBuildFromCart(id) {
  const previousLength = cart.length;
  cart = cart.filter((item) => item.id !== id);
  return cart.length !== previousLength;
}
export function resetCart() { cart = []; }
