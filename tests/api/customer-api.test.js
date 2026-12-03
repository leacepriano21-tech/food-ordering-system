import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { parseOrderNumber } from '../../src/lib/order-number.js';
import { countOrders, menuItemId, startTestServer } from '../helpers/test-server.js';

let app;

before(async () => {
  app = await startTestServer();
});

after(async () => {
  await app.close();
});

/** A valid order: 2 × Tapsilog (₱155) + 1 × Iced Kapeng Barako (₱85) = ₱395.00 */
function validOrder(overrides = {}) {
  return {
    customerName: 'Test Customer',
    contactNumber: '0917 123 4567',
    orderType: 'pickup',
    notes: 'Less ice, please',
    items: [
      { menuItemId: menuItemId(app.db, 'Tapsilog'), quantity: 2 },
      { menuItemId: menuItemId(app.db, 'Iced Kapeng Barako'), quantity: 1 },
    ],
    ...overrides,
  };
}

function placeOrder(body) {
  return app.request('POST', '/api/orders', { body });
}

describe('GET /api/menu', () => {
  test('returns the seeded categories and menu items', async () => {
    const response = await app.request('GET', '/api/menu');

    assert.equal(response.status, 200);
    assert.deepEqual(
      response.body.categories.map((category) => category.name),
      ['Rice Meals', 'Noodles', 'Snacks', 'Drinks'],
    );
    assert.equal(response.body.items.length, 16);
    const palabok = response.body.items.find((item) => item.name === 'Pancit Palabok');
    assert.equal(palabok.isAvailable, false);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  });
});

describe('POST /api/orders', () => {
  test('places a pick-up order and returns the order number and server-computed total', async () => {
    const response = await placeOrder(validOrder());

    assert.equal(response.status, 201);
    const { order } = response.body;
    assert.match(order.orderNumber, /^ORD-\d{4}$/);
    assert.equal(response.headers.get('location'), `/api/orders/${order.orderNumber}`);
    assert.equal(order.status, 'pending');
    assert.equal(order.orderType, 'pickup');
    assert.equal(order.subtotalCents, 39_500);
    assert.equal(order.deliveryFeeCents, 0);
    assert.equal(order.totalCents, 39_500);
    assert.deepEqual(
      order.items.map(({ name, quantity, lineTotalCents }) => ({ name, quantity, lineTotalCents })),
      [
        { name: 'Tapsilog', quantity: 2, lineTotalCents: 31_000 },
        { name: 'Iced Kapeng Barako', quantity: 1, lineTotalCents: 8_500 },
      ],
    );
  });

  test('adds the ₱50 delivery fee to delivery orders', async () => {
    const response = await placeOrder(
      validOrder({ orderType: 'delivery', deliveryAddress: '15 Example Street, Barangay Sample, Butuan City' }),
    );

    assert.equal(response.status, 201);
    assert.equal(response.body.order.deliveryFeeCents, 5_000);
    assert.equal(response.body.order.totalCents, 44_500);
  });

  test('recomputes prices on the server and ignores tampered client prices', async () => {
    const tampered = validOrder({ subtotalCents: 1, deliveryFeeCents: 0, totalCents: 1, total: 0.01 });
    tampered.items = tampered.items.map((item) => ({
      ...item,
      name: 'Free food',
      priceCents: 1,
      unitPriceCents: 1,
      lineTotalCents: 1,
    }));

    const response = await placeOrder(tampered);

    assert.equal(response.status, 201);
    const { order } = response.body;
    assert.equal(order.totalCents, 39_500);
    assert.equal(order.items[0].name, 'Tapsilog');
    assert.equal(order.items[0].unitPriceCents, 15_500);

    // The stored order matches the database prices too.
    const stored = app.db
      .prepare('SELECT total_cents FROM orders WHERE id = ?')
      .get(parseOrderNumber(order.orderNumber));
    assert.equal(stored.total_cents, 39_500);
  });

  test('rejects a sold-out item with 409 and saves nothing', async () => {
    const palabokId = menuItemId(app.db, 'Pancit Palabok');
    const ordersBefore = countOrders(app.db);

    const response = await placeOrder(
      validOrder({
        items: [
          { menuItemId: menuItemId(app.db, 'Tapsilog'), quantity: 1 },
          { menuItemId: palabokId, quantity: 1 },
        ],
      }),
    );

    assert.equal(response.status, 409);
    assert.match(response.body.error, /sold out/);
    assert.equal(response.body.details.code, 'ITEM_UNAVAILABLE');
    assert.deepEqual(response.body.details.menuItemIds, [palabokId]);
    assert.equal(countOrders(app.db), ordersBefore, 'the transaction must not leave a partial order');
  });

  test('rejects menu items that do not exist with 422', async () => {
    const response = await placeOrder(validOrder({ items: [{ menuItemId: 99_999, quantity: 1 }] }));

    assert.equal(response.status, 422);
    assert.equal(response.body.details.code, 'ITEM_NOT_FOUND');
  });

  test('validates the checkout form on the server', async () => {
    const response = await placeOrder({
      customerName: ' ',
      contactNumber: '12345',
      orderType: 'delivery',
      deliveryAddress: '',
      items: [],
    });

    assert.equal(response.status, 422);
    assert.deepEqual(Object.keys(response.body.details.fields).sort(), [
      'contactNumber',
      'customerName',
      'deliveryAddress',
      'items',
    ]);
  });

  test('returns 400 for a malformed JSON body', async () => {
    const response = await app.request('POST', '/api/orders', { body: '{"customerName": ' });

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'The request body is not valid JSON.');
  });
});

describe('GET /api/orders/:orderNumber (order tracking)', () => {
  test('returns the status of an order without personal details', async () => {
    const placed = await placeOrder(
      validOrder({ orderType: 'delivery', deliveryAddress: '15 Example Street, Barangay Sample, Butuan City' }),
    );
    const { orderNumber } = placed.body.order;

    const response = await app.request('GET', `/api/orders/${orderNumber}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.order.orderNumber, orderNumber);
    assert.equal(response.body.order.status, 'pending');
    assert.equal(response.body.order.totalCents, 44_500);
    for (const privateField of ['customerName', 'contactNumber', 'deliveryAddress', 'notes', 'id']) {
      assert.equal(privateField in response.body.order, false, `${privateField} must not be public`);
    }
  });

  test('accepts lower-case order numbers', async () => {
    const placed = await placeOrder(validOrder());
    const response = await app.request('GET', `/api/orders/${placed.body.order.orderNumber.toLowerCase()}`);
    assert.equal(response.status, 200);
  });

  test('returns 404 for unknown or malformed order numbers', async () => {
    for (const orderNumber of ['ORD-9999', 'ORD-0000', 'ORD-00001', 'hello']) {
      const response = await app.request('GET', `/api/orders/${orderNumber}`);
      assert.equal(response.status, 404, orderNumber);
      assert.equal(typeof response.body.error, 'string');
    }
  });
});

describe('pages and fallbacks', () => {
  test('serves the customer site with security headers', async () => {
    const response = await app.request('GET', '/');

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.match(response.text, /Kusina Café/);
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  });

  test('serves the track and staff pages', async () => {
    assert.equal((await app.request('GET', '/track')).status, 200);
    assert.equal((await app.request('GET', '/admin/')).status, 200);
  });

  test('unknown API routes return a JSON 404', async () => {
    const response = await app.request('GET', '/api/does-not-exist');
    assert.equal(response.status, 404);
    assert.equal(response.body.error, 'API route not found.');
  });
});
