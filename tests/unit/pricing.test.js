import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DELIVERY_FEE_CENTS, deliveryFeeFor, mergeLines, priceOrder, PricingError } from '../../src/lib/pricing.js';

const MENU = [
  { id: 1, name: 'Tapsilog', priceCents: 15_500, isAvailable: true },
  { id: 2, name: 'Iced Kapeng Barako', priceCents: 8_500, isAvailable: true },
  { id: 3, name: 'Pancit Palabok', priceCents: 12_500, isAvailable: false },
  { id: 4, name: 'Odd price', priceCents: 3_333, isAvailable: true },
];

describe('priceOrder', () => {
  test('computes line totals, subtotal and total for pick-up (no delivery fee)', () => {
    const result = priceOrder(
      [
        { menuItemId: 1, quantity: 2 },
        { menuItemId: 2, quantity: 1 },
      ],
      MENU,
      'pickup',
    );

    assert.deepEqual(result.lines, [
      { menuItemId: 1, name: 'Tapsilog', unitPriceCents: 15_500, quantity: 2, lineTotalCents: 31_000 },
      { menuItemId: 2, name: 'Iced Kapeng Barako', unitPriceCents: 8_500, quantity: 1, lineTotalCents: 8_500 },
    ]);
    assert.equal(result.subtotalCents, 39_500);
    assert.equal(result.deliveryFeeCents, 0);
    assert.equal(result.totalCents, 39_500);
  });

  test('adds the ₱50 delivery fee for delivery orders', () => {
    const result = priceOrder([{ menuItemId: 2, quantity: 3 }], MENU, 'delivery');
    assert.equal(result.subtotalCents, 25_500);
    assert.equal(result.deliveryFeeCents, 5_000);
    assert.equal(result.totalCents, 30_500);
  });

  test('uses integer centavos, so there is no floating-point drift', () => {
    const result = priceOrder([{ menuItemId: 4, quantity: 3 }], MENU, 'pickup');
    assert.equal(result.totalCents, 9_999); // 3 × ₱33.33 = ₱99.99 exactly
    assert.ok(Number.isInteger(result.totalCents));
  });

  test('merges repeated lines for the same item', () => {
    const result = priceOrder(
      [
        { menuItemId: 1, quantity: 1 },
        { menuItemId: 1, quantity: 2 },
      ],
      MENU,
      'pickup',
    );
    assert.equal(result.lines.length, 1);
    assert.equal(result.lines[0].quantity, 3);
    assert.equal(result.subtotalCents, 46_500);
  });

  test('throws ITEM_UNAVAILABLE for sold-out items', () => {
    assert.throws(
      () => priceOrder([{ menuItemId: 1, quantity: 1 }, { menuItemId: 3, quantity: 1 }], MENU, 'pickup'),
      (error) => {
        assert.ok(error instanceof PricingError);
        assert.equal(error.code, 'ITEM_UNAVAILABLE');
        assert.deepEqual(error.menuItemIds, [3]);
        assert.match(error.message, /Pancit Palabok is sold out/);
        return true;
      },
    );
  });

  test('throws ITEM_NOT_FOUND for ids that are not on the menu', () => {
    assert.throws(
      () => priceOrder([{ menuItemId: 99, quantity: 1 }], MENU, 'pickup'),
      (error) => error instanceof PricingError && error.code === 'ITEM_NOT_FOUND' && error.menuItemIds[0] === 99,
    );
  });

  test('only uses prices from the menu data it is given', () => {
    // Even if a caller passes extra fields, priceOrder only reads menuItemId and quantity.
    const result = priceOrder([{ menuItemId: 1, quantity: 1, priceCents: 1, lineTotalCents: 1 }], MENU, 'pickup');
    assert.equal(result.totalCents, 15_500);
  });
});

describe('deliveryFeeFor', () => {
  test('is ₱50 for delivery and free for pick-up', () => {
    assert.equal(DELIVERY_FEE_CENTS, 5_000);
    assert.equal(deliveryFeeFor('delivery'), 5_000);
    assert.equal(deliveryFeeFor('pickup'), 0);
  });
});

describe('mergeLines', () => {
  test('keeps first-seen order and sums quantities', () => {
    assert.deepEqual(
      mergeLines([
        { menuItemId: 2, quantity: 1 },
        { menuItemId: 1, quantity: 1 },
        { menuItemId: 2, quantity: 4 },
      ]),
      [
        { menuItemId: 2, quantity: 5 },
        { menuItemId: 1, quantity: 1 },
      ],
    );
  });
});
