import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  normalizePhMobile,
  validateCredentials,
  validateMenuItemInput,
  validateOrderInput,
  validateStaffAccount,
  validateStatusUpdate,
} from '../../src/lib/validation.js';

function order(overrides = {}) {
  return {
    customerName: 'Juan Dela Cruz',
    contactNumber: '0917 123 4567',
    orderType: 'pickup',
    notes: '',
    items: [{ menuItemId: 1, quantity: 2 }],
    ...overrides,
  };
}

describe('validateOrderInput', () => {
  test('accepts a valid pick-up order and normalizes it', () => {
    const result = validateOrderInput(order({ customerName: '  Juan   Dela Cruz ', notes: '  less ice  ' }));
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, {
      customerName: 'Juan Dela Cruz',
      contactNumber: '09171234567',
      orderType: 'pickup',
      deliveryAddress: null,
      notes: 'less ice',
      items: [{ menuItemId: 1, quantity: 2 }],
      expectedTotalCents: null,
      idempotencyKey: null,
    });
  });

  test('accepts an optional expected total and idempotency key, and rejects malformed ones', () => {
    const value = validateOrderInput(order({ expectedTotalCents: 31_000, idempotencyKey: 'a1b2c3d4e5f6a7b8' })).value;
    assert.equal(value.expectedTotalCents, 31_000);
    assert.equal(value.idempotencyKey, 'a1b2c3d4e5f6a7b8');

    for (const expectedTotalCents of [-1, 1.5, '31000', true]) {
      assert.ok(validateOrderInput(order({ expectedTotalCents })).errors.expectedTotalCents, String(expectedTotalCents));
    }
    for (const idempotencyKey of ['too-short', 'x'.repeat(65), 'has spaces in it ok', 42, {}]) {
      assert.ok(validateOrderInput(order({ idempotencyKey })).errors.idempotencyKey, String(idempotencyKey));
    }
  });

  test('requires a delivery address for delivery orders', () => {
    const result = validateOrderInput(order({ orderType: 'delivery', deliveryAddress: '  ' }));
    assert.equal(result.ok, false);
    assert.ok(result.errors.deliveryAddress);
  });

  test('keeps the address for delivery orders and drops it for pick-up', () => {
    const address = 'Blk 4 Lot 7, Purok 2, Butuan City';
    assert.equal(validateOrderInput(order({ orderType: 'delivery', deliveryAddress: address })).value.deliveryAddress, address);
    assert.equal(validateOrderInput(order({ orderType: 'pickup', deliveryAddress: address })).value.deliveryAddress, null);
  });

  test('rejects missing name, bad phone number and unknown order type together', () => {
    const result = validateOrderInput(order({ customerName: 'J', contactNumber: '12345', orderType: 'dine-in' }));
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.errors).sort(), ['contactNumber', 'customerName', 'orderType']);
  });

  test('rejects an empty cart and invalid lines', () => {
    const invalidItemLists = [
      [],
      undefined,
      'not an array',
      [{ menuItemId: 1, quantity: 0 }],
      [{ menuItemId: 1, quantity: 51 }],
      [{ menuItemId: 1, quantity: 1.5 }],
      [{ menuItemId: '1', quantity: 1 }],
      [{ menuItemId: -1, quantity: 1 }],
      [null],
      [{ menuItemId: 1, quantity: 30 }, { menuItemId: 1, quantity: 30 }], // 60 after merging
      Array.from({ length: 31 }, (_, index) => ({ menuItemId: index + 1, quantity: 1 })),
    ];
    for (const items of invalidItemLists) {
      const result = validateOrderInput(order({ items }));
      assert.equal(result.ok, false, `should reject items: ${JSON.stringify(items)}`);
      assert.ok(result.errors.items);
    }
  });

  test('drops any prices or names sent by the client', () => {
    const result = validateOrderInput(order({ items: [{ menuItemId: 1, quantity: 1, priceCents: 1, name: 'Free' }] }));
    assert.deepEqual(result.value.items, [{ menuItemId: 1, quantity: 1 }]);
  });

  test('limits notes to 200 characters and requires text', () => {
    assert.equal(validateOrderInput(order({ notes: 'x'.repeat(201) })).ok, false);
    assert.equal(validateOrderInput(order({ notes: 42 })).ok, false);
    assert.equal(validateOrderInput(order({ notes: null })).ok, true);
  });

  test('rejects bodies that are not objects', () => {
    for (const body of [undefined, null, 'text', 42, []]) {
      assert.equal(validateOrderInput(body).ok, false);
    }
  });
});

describe('normalizePhMobile', () => {
  test('accepts common Philippine mobile formats', () => {
    assert.equal(normalizePhMobile('09171234567'), '09171234567');
    assert.equal(normalizePhMobile('0917 123 4567'), '09171234567');
    assert.equal(normalizePhMobile('0917-123-4567'), '09171234567');
    assert.equal(normalizePhMobile('+63 917 123 4567'), '09171234567');
    assert.equal(normalizePhMobile('639171234567'), '09171234567');
  });

  test('rejects anything else', () => {
    for (const value of ['', '12345', '0817 123 4567', '0917123456', '091712345678', 'call me', null, 9171234567]) {
      assert.equal(normalizePhMobile(value), null, `should reject ${value}`);
    }
  });
});

describe('validateMenuItemInput', () => {
  const item = { name: 'Halo-Halo', categoryId: 3, description: 'Shaved ice dessert.', priceCents: 12_000 };

  test('accepts a complete item and defaults to available', () => {
    const result = validateMenuItemInput(item);
    assert.equal(result.ok, true);
    assert.deepEqual(result.value, { ...item, isAvailable: true });
  });

  test('requires every field when creating', () => {
    const result = validateMenuItemInput({});
    assert.equal(result.ok, false);
    assert.deepEqual(Object.keys(result.errors).sort(), ['categoryId', 'name', 'priceCents']);
  });

  test('checks the price range and that it is whole centavos', () => {
    for (const priceCents of [0, 99, 1_000_001, 120.5, '12000', null]) {
      assert.equal(validateMenuItemInput({ ...item, priceCents }).ok, false, `should reject ${priceCents}`);
    }
  });

  test('partial updates only include the fields that were sent', () => {
    assert.deepEqual(validateMenuItemInput({ isAvailable: false }, { partial: true }).value, { isAvailable: false });
    assert.deepEqual(validateMenuItemInput({ priceCents: 15_000 }, { partial: true }).value, { priceCents: 15_000 });
  });

  test('partial updates still need at least one valid field', () => {
    assert.equal(validateMenuItemInput({}, { partial: true }).ok, false);
    assert.equal(validateMenuItemInput({ isAvailable: 'no' }, { partial: true }).ok, false);
  });
});

describe('validateStatusUpdate', () => {
  test('accepts known statuses only', () => {
    assert.deepEqual(validateStatusUpdate({ status: 'ready' }), { ok: true, value: { status: 'ready' } });
    assert.equal(validateStatusUpdate({ status: 'shipped' }).ok, false);
    assert.equal(validateStatusUpdate(undefined).ok, false);
  });
});

describe('validateCredentials', () => {
  test('lower-cases the username and requires both fields', () => {
    assert.deepEqual(validateCredentials({ username: ' Admin ', password: 'secret' }).value, {
      username: 'admin',
      password: 'secret',
    });
    assert.equal(validateCredentials({ username: 'admin' }).ok, false);
    assert.equal(validateCredentials({ password: 'x' }).ok, false);
    assert.equal(validateCredentials(null).ok, false);
  });
});

describe('validateStaffAccount', () => {
  test('lower-cases the username and accepts an optional role', () => {
    assert.deepEqual(validateStaffAccount({ username: ' Owner ', password: 'long enough', role: 'admin' }).value, {
      username: 'owner',
      password: 'long enough',
      role: 'admin',
    });
    assert.equal(validateStaffAccount({ username: 'maria', password: 'long enough' }).ok, true);
  });

  test('rejects short passwords, odd usernames and unknown roles', () => {
    assert.ok(validateStaffAccount({ username: 'maria', password: 'short' }).errors.password);
    assert.ok(validateStaffAccount({ username: 'maria santos', password: 'long enough' }).errors.username);
    assert.ok(validateStaffAccount({ username: '', password: 'long enough' }).errors.username);
    assert.ok(validateStaffAccount({ username: 'maria', password: 'long enough', role: 'owner' }).errors.role);
  });
});
