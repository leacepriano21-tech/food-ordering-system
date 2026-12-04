import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { createCartStore, MAX_QUANTITY } from '../../public/js/cart-store.js';

// The cart is browser code. It only needs localStorage and a `storage` event listener, so a small fake will do.
// (Each test file runs in its own process, so this global does not leak into other tests.)
beforeEach(() => {
  const storage = new Map();
  globalThis.window = {
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
    addEventListener() {},
  };
});

describe('cart store', () => {
  test('add() returns true and increases the quantity', () => {
    const cart = createCartStore();
    assert.equal(cart.add(7), true);
    assert.equal(cart.add(7), true);
    assert.deepEqual(cart.getLines(), [{ menuItemId: 7, quantity: 2 }]);
  });

  test(`add() returns false and changes nothing once an item is at the maximum of ${MAX_QUANTITY}`, () => {
    const cart = createCartStore();
    cart.add(7, MAX_QUANTITY);
    let notifications = 0;
    cart.subscribe(() => notifications++);

    assert.equal(cart.add(7), false); // the menu page shows "maximum reached" instead of "Added to cart"
    assert.deepEqual(cart.getLines(), [{ menuItemId: 7, quantity: MAX_QUANTITY }]);
    assert.equal(notifications, 0);
  });

  test('keeps the cart in localStorage', () => {
    createCartStore().add(3, 2);
    assert.deepEqual(createCartStore().getLines(), [{ menuItemId: 3, quantity: 2 }]);
  });
});
