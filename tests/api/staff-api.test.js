import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { menuItemId, startTestServer } from '../helpers/test-server.js';

let app;
let adminCookie;
let cashierCookie;

before(async () => {
  app = await startTestServer();
  adminCookie = await app.login('admin', 'admin123');
  cashierCookie = await app.login('cashier', 'cashier123');
});

after(async () => {
  await app.close();
});

/** Places a pick-up order as a customer and returns its order number. */
async function placeOrder(items = [{ menuItemId: menuItemId(app.db, 'Pancit Canton'), quantity: 1 }]) {
  const response = await app.request('POST', '/api/orders', {
    body: { customerName: 'Board Test', contactNumber: '09171234567', orderType: 'pickup', items },
  });
  assert.equal(response.status, 201);
  return response.body.order.orderNumber;
}

function setStatus(orderNumber, status, cookie = cashierCookie) {
  return app.request('PATCH', `/api/admin/orders/${orderNumber}/status`, { body: { status }, cookie });
}

describe('staff authentication', () => {
  test('admin endpoints return 401 without a session', async () => {
    const endpoints = [
      ['GET', '/api/admin/orders'],
      ['PATCH', '/api/admin/orders/ORD-0001/status', { status: 'preparing' }],
      ['POST', '/api/admin/menu-items', { name: 'Sneaky' }],
      ['PATCH', '/api/admin/menu-items/1', { priceCents: 100 }],
      ['GET', '/api/admin/sales'],
      ['GET', '/api/auth/me'],
    ];
    for (const [method, path, body] of endpoints) {
      const response = await app.request(method, path, { body });
      assert.equal(response.status, 401, `${method} ${path}`);
      assert.equal(response.body.error, 'Please log in to continue.');
    }
  });

  test('logs in with valid credentials and sets an httpOnly, SameSite=Strict cookie', async () => {
    const response = await app.request('POST', '/api/auth/login', { body: { username: 'Admin', password: 'admin123' } });

    assert.equal(response.status, 200);
    assert.deepEqual(
      { username: response.body.user.username, role: response.body.user.role },
      { username: 'admin', role: 'admin' },
    );
    const cookie = response.headers.getSetCookie().find((value) => value.startsWith('fos_session='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.equal(response.body.user.passwordHash, undefined);
  });

  test('returns the logged-in user from /api/auth/me', async () => {
    const response = await app.request('GET', '/api/auth/me', { cookie: cashierCookie });
    assert.equal(response.status, 200);
    assert.equal(response.body.user.username, 'cashier');
    assert.equal(response.body.user.role, 'cashier');
  });

  test('rejects a wrong password or unknown user with the same 401 message', async () => {
    const wrongPassword = await app.request('POST', '/api/auth/login', { body: { username: 'admin', password: 'nope' } });
    const unknownUser = await app.request('POST', '/api/auth/login', { body: { username: 'ghost', password: 'nope' } });

    assert.equal(wrongPassword.status, 401);
    assert.equal(unknownUser.status, 401);
    assert.equal(wrongPassword.body.error, unknownUser.body.error);
    assert.equal(wrongPassword.headers.getSetCookie().length, 0);
  });

  test('rejects missing credentials with 422', async () => {
    const response = await app.request('POST', '/api/auth/login', { body: { username: 'admin' } });
    assert.equal(response.status, 422);
    assert.ok(response.body.details.fields.password);
  });

  test('rejects a forged cookie (cashier token edited to claim admin)', async () => {
    const [name, token] = cashierCookie.split('=');
    const [body, signature] = token.split('.');
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    const forgedBody = Buffer.from(JSON.stringify({ ...payload, sub: 1, role: 'admin' })).toString('base64url');

    const response = await app.request('GET', '/api/admin/sales', { cookie: `${name}=${forgedBody}.${signature}` });
    assert.equal(response.status, 401);
  });

  test('logout clears the session cookie', async () => {
    const response = await app.request('POST', '/api/auth/logout', { cookie: adminCookie });
    assert.equal(response.status, 204);
    const cleared = response.headers.getSetCookie().find((value) => value.startsWith('fos_session='));
    assert.match(cleared, /Expires=Thu, 01 Jan 1970/);
  });
});

describe('order status workflow', () => {
  test('cashier moves an order pending → preparing → ready → completed', async () => {
    const orderNumber = await placeOrder();

    for (const status of ['preparing', 'ready', 'completed']) {
      const response = await setStatus(orderNumber, status);
      assert.equal(response.status, 200, `→ ${status}`);
      assert.equal(response.body.order.status, status);
    }

    const tracked = await app.request('GET', `/api/orders/${orderNumber}`);
    assert.equal(tracked.body.order.status, 'completed');
  });

  test('an invalid transition returns 409 and leaves the order unchanged', async () => {
    const orderNumber = await placeOrder();

    const response = await setStatus(orderNumber, 'completed');

    assert.equal(response.status, 409);
    assert.equal(response.body.details.currentStatus, 'pending');
    assert.deepEqual(response.body.details.allowedNextStatuses, ['preparing', 'cancelled']);
    const tracked = await app.request('GET', `/api/orders/${orderNumber}`);
    assert.equal(tracked.body.order.status, 'pending');
  });

  test('pending or preparing orders can be cancelled, but a ready order cannot', async () => {
    const pendingOrder = await placeOrder();
    assert.equal((await setStatus(pendingOrder, 'cancelled')).status, 200);
    assert.equal((await setStatus(pendingOrder, 'preparing')).status, 409, 'cancelled is final');

    const readyOrder = await placeOrder();
    await setStatus(readyOrder, 'preparing');
    await setStatus(readyOrder, 'ready');
    assert.equal((await setStatus(readyOrder, 'cancelled')).status, 409);
  });

  test('unknown statuses return 422 and unknown orders return 404', async () => {
    const orderNumber = await placeOrder();
    assert.equal((await setStatus(orderNumber, 'shipped')).status, 422);
    assert.equal((await setStatus('ORD-9999', 'preparing')).status, 404);
  });

  test('the board lists active orders with customer details and allowed next steps', async () => {
    const orderNumber = await placeOrder();

    const response = await app.request('GET', '/api/admin/orders', { cookie: cashierCookie });

    assert.equal(response.status, 200);
    const order = response.body.orders.find((candidate) => candidate.orderNumber === orderNumber);
    assert.equal(order.customerName, 'Board Test');
    assert.equal(order.contactNumber, '09171234567');
    assert.deepEqual(order.allowedNextStatuses, ['preparing', 'cancelled']);
  });
});

describe('role-based access to menu management', () => {
  test('a cashier cannot edit or add menu items (403) and nothing changes', async () => {
    const id = menuItemId(app.db, 'Tapsilog');

    const edit = await app.request('PATCH', `/api/admin/menu-items/${id}`, { body: { priceCents: 100 }, cookie: cashierCookie });
    const add = await app.request('POST', '/api/admin/menu-items', {
      body: { name: 'Cashier Special', categoryId: 1, priceCents: 100 },
      cookie: cashierCookie,
    });

    assert.equal(edit.status, 403);
    assert.equal(add.status, 403);
    const stored = app.db.prepare('SELECT price_cents FROM menu_items WHERE id = ?').get(id);
    assert.equal(stored.price_cents, 15_500);
  });

  test('a cashier cannot view the sales summary (403)', async () => {
    const response = await app.request('GET', '/api/admin/sales', { cookie: cashierCookie });
    assert.equal(response.status, 403);
  });

  test('an admin can add an item, change its price and mark it sold out', async () => {
    const admin = await app.login('admin', 'admin123');
    const snacksId = app.db.prepare("SELECT id FROM categories WHERE slug = 'snacks'").get().id;

    const created = await app.request('POST', '/api/admin/menu-items', {
      body: { name: 'Banana Cue', categoryId: snacksId, description: 'Caramelized saba on a stick.', priceCents: 4_000 },
      cookie: admin,
    });
    assert.equal(created.status, 201);
    const { id } = created.body.item;
    assert.equal(created.body.item.isAvailable, true);

    const repriced = await app.request('PATCH', `/api/admin/menu-items/${id}`, { body: { priceCents: 4_500 }, cookie: admin });
    assert.equal(repriced.status, 200);
    assert.equal(repriced.body.item.priceCents, 4_500);
    assert.equal(repriced.body.item.name, 'Banana Cue');

    const soldOut = await app.request('PATCH', `/api/admin/menu-items/${id}`, { body: { isAvailable: false }, cookie: admin });
    assert.equal(soldOut.body.item.isAvailable, false);

    // Customers now see it as sold out and cannot order it.
    const menu = await app.request('GET', '/api/menu');
    assert.equal(menu.body.items.find((item) => item.id === id).isAvailable, false);
    const order = await app.request('POST', '/api/orders', {
      body: { customerName: 'Late Customer', contactNumber: '09171234567', orderType: 'pickup', items: [{ menuItemId: id, quantity: 1 }] },
    });
    assert.equal(order.status, 409);
  });

  test('menu changes are validated (422) and duplicate names rejected (409)', async () => {
    const admin = await app.login('admin', 'admin123');
    const invalid = await app.request('POST', '/api/admin/menu-items', {
      body: { name: 'X', categoryId: 999, priceCents: -5 },
      cookie: admin,
    });
    assert.equal(invalid.status, 422);
    assert.ok(invalid.body.details.fields.name);
    assert.ok(invalid.body.details.fields.priceCents);

    const riceMealsId = app.db.prepare("SELECT id FROM categories WHERE slug = 'rice-meals'").get().id;
    const duplicate = await app.request('POST', '/api/admin/menu-items', {
      body: { name: 'tapsilog', categoryId: riceMealsId, priceCents: 15_000 },
      cookie: admin,
    });
    assert.equal(duplicate.status, 409);

    const missing = await app.request('PATCH', '/api/admin/menu-items/99999', { body: { priceCents: 1_000 }, cookie: admin });
    assert.equal(missing.status, 404);
  });
});

describe('sales summary', () => {
  // A separate, empty database keeps these numbers exact.
  let salesApp;
  let admin;

  before(async () => {
    salesApp = await startTestServer();
    admin = await salesApp.login('admin', 'admin123');
  });

  after(async () => {
    await salesApp.close();
  });

  test("counts today's orders, revenue from completed orders only, and best sellers", async () => {
    const cashier = await salesApp.login('cashier', 'cashier123');
    const order = async (items) => {
      const response = await salesApp.request('POST', '/api/orders', {
        body: { customerName: 'Sales Test', contactNumber: '09171234567', orderType: 'pickup', items },
      });
      return response.body.order.orderNumber;
    };
    const complete = async (orderNumber) => {
      for (const status of ['preparing', 'ready', 'completed']) {
        await salesApp.request('PATCH', `/api/admin/orders/${orderNumber}/status`, { body: { status }, cookie: cashier });
      }
    };
    const id = (name) => menuItemId(salesApp.db, name);

    // Completed: 3 × Mango Shake (₱285) and 1 × Tapsilog + 1 × Mango Shake (₱250) → revenue ₱535
    await complete(await order([{ menuItemId: id('Mango Shake'), quantity: 3 }]));
    await complete(await order([{ menuItemId: id('Tapsilog'), quantity: 1 }, { menuItemId: id('Mango Shake'), quantity: 1 }]));
    // Still pending: counted as an order, but not as revenue.
    await order([{ menuItemId: id('Lomi'), quantity: 5 }]);
    // Cancelled: not revenue either.
    const cancelled = await order([{ menuItemId: id('Ensaymada'), quantity: 2 }]);
    await salesApp.request('PATCH', `/api/admin/orders/${cancelled}/status`, { body: { status: 'cancelled' }, cookie: cashier });

    const response = await salesApp.request('GET', '/api/admin/sales?period=today', { cookie: admin });

    assert.equal(response.status, 200);
    const { summary } = response.body;
    assert.equal(summary.orderCount, 4);
    assert.equal(summary.completedCount, 2);
    assert.equal(summary.activeCount, 1);
    assert.equal(summary.cancelledCount, 1);
    assert.equal(summary.revenueCents, 53_500);
    assert.equal(summary.averageOrderCents, 26_750);
    assert.deepEqual(
      summary.bestSellers.map(({ name, quantitySold, revenueCents }) => ({ name, quantitySold, revenueCents })),
      [
        { name: 'Mango Shake', quantitySold: 4, revenueCents: 38_000 },
        { name: 'Tapsilog', quantitySold: 1, revenueCents: 15_500 },
      ],
    );
  });

  test('rejects an unknown period with 422', async () => {
    const response = await salesApp.request('GET', '/api/admin/sales?period=decade', { cookie: admin });
    assert.equal(response.status, 422);
  });
});
