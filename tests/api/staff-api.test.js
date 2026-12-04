import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { parseOrderNumber } from '../../src/lib/order-number.js';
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

/** Places a pick-up order as a customer and returns it ({ orderNumber, trackingCode, ... }). */
async function placeOrder(items = [{ menuItemId: menuItemId(app.db, 'Pancit Canton'), quantity: 1 }]) {
  const response = await app.request('POST', '/api/orders', {
    body: { customerName: 'Board Test', contactNumber: '09171234567', orderType: 'pickup', items },
  });
  assert.equal(response.status, 201);
  return response.body.order;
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
    const { orderNumber, trackingCode } = await placeOrder();

    for (const status of ['preparing', 'ready', 'completed']) {
      const response = await setStatus(orderNumber, status);
      assert.equal(response.status, 200, `→ ${status}`);
      assert.equal(response.body.order.status, status);
    }

    const tracked = await app.request('GET', `/api/orders/${trackingCode}`);
    assert.equal(tracked.body.order.status, 'completed');
  });

  test('an invalid transition returns 409 and leaves the order unchanged', async () => {
    const { orderNumber, trackingCode } = await placeOrder();

    const response = await setStatus(orderNumber, 'completed');

    assert.equal(response.status, 409);
    assert.equal(response.body.details.currentStatus, 'pending');
    assert.deepEqual(response.body.details.allowedNextStatuses, ['preparing', 'cancelled']);
    const tracked = await app.request('GET', `/api/orders/${trackingCode}`);
    assert.equal(tracked.body.order.status, 'pending');
  });

  test('pending or preparing orders can be cancelled, but a ready order cannot', async () => {
    const pendingOrder = (await placeOrder()).orderNumber;
    assert.equal((await setStatus(pendingOrder, 'cancelled')).status, 200);
    assert.equal((await setStatus(pendingOrder, 'preparing')).status, 409, 'cancelled is final');

    const readyOrder = (await placeOrder()).orderNumber;
    await setStatus(readyOrder, 'preparing');
    await setStatus(readyOrder, 'ready');
    assert.equal((await setStatus(readyOrder, 'cancelled')).status, 409);
  });

  test('unknown statuses return 422 and unknown orders return 404', async () => {
    const { orderNumber } = await placeOrder();
    assert.equal((await setStatus(orderNumber, 'shipped')).status, 422);
    assert.equal((await setStatus('ORD-9999', 'preparing')).status, 404);
  });

  test('the board lists active orders with customer details and allowed next steps', async () => {
    const { orderNumber } = await placeOrder();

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
    const readMenu = () => app.db.prepare('SELECT * FROM menu_items ORDER BY id').all();
    const menuBefore = readMenu();

    const edit = await app.request('PATCH', `/api/admin/menu-items/${id}`, { body: { priceCents: 100 }, cookie: cashierCookie });
    const add = await app.request('POST', '/api/admin/menu-items', {
      body: { name: 'Cashier Special', categoryId: 1, priceCents: 100 },
      cookie: cashierCookie,
    });

    assert.equal(edit.status, 403);
    assert.equal(add.status, 403);
    // Every menu row is exactly as before: the price was not edited and no item was added.
    assert.deepEqual(readMenu(), menuBefore);
    assert.equal(app.db.prepare("SELECT COUNT(*) AS count FROM menu_items WHERE name = 'Cashier Special'").get().count, 0);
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
  // A separate, empty database keeps these numbers exact. A fixed clock makes "today" independent of when the
  // tests run: with the real clock, a run that crossed midnight could put the orders on "yesterday".
  const NOW = new Date('2026-03-10T04:00:00.000Z'); // 12:00 noon on 10 March in Manila
  let salesApp;
  let admin;
  let cashier;

  before(async () => {
    salesApp = await startTestServer({ clock: () => NOW });
    admin = await salesApp.login('admin', 'admin123');
    cashier = await salesApp.login('cashier', 'cashier123');
  });

  after(async () => {
    await salesApp.close();
  });

  const id = (name) => menuItemId(salesApp.db, name);

  async function order(items) {
    const response = await salesApp.request('POST', '/api/orders', {
      body: { customerName: 'Sales Test', contactNumber: '09171234567', orderType: 'pickup', items },
    });
    return response.body.order.orderNumber;
  }

  async function moveTo(orderNumber, statuses) {
    for (const status of statuses) {
      const response = await salesApp.request('PATCH', `/api/admin/orders/${orderNumber}/status`, {
        body: { status },
        cookie: cashier,
      });
      assert.equal(response.status, 200);
    }
  }

  /** Rewrites an order's timestamps, as if it had been placed at `placedAt` and completed or cancelled at `closedAt`. */
  function setTimes(orderNumber, { placedAt, closedAt = placedAt }) {
    salesApp.db
      .prepare(
        `UPDATE orders
            SET created_at = $placedAt, updated_at = $closedAt,
                completed_at = CASE WHEN completed_at IS NOT NULL THEN $closedAt END,
                cancelled_at = CASE WHEN cancelled_at IS NOT NULL THEN $closedAt END
          WHERE id = $id`,
      )
      .run({ placedAt, closedAt, id: parseOrderNumber(orderNumber) });
  }

  test("counts today's orders, revenue from completed orders only, and best sellers", async () => {
    // Completed: 3 × Mango Shake (₱285) and 1 × Tapsilog + 1 × Mango Shake (₱250) → revenue ₱535
    const first = await order([{ menuItemId: id('Mango Shake'), quantity: 3 }]);
    const second = await order([{ menuItemId: id('Tapsilog'), quantity: 1 }, { menuItemId: id('Mango Shake'), quantity: 1 }]);
    await moveTo(first, ['preparing', 'ready', 'completed']);
    await moveTo(second, ['preparing', 'ready', 'completed']);
    // Still pending: counted as an order, but not as revenue.
    const pending = await order([{ menuItemId: id('Lomi'), quantity: 5 }]);
    // Cancelled: not revenue either.
    const cancelled = await order([{ menuItemId: id('Ensaymada'), quantity: 2 }]);
    await moveTo(cancelled, ['cancelled']);
    // All placed at 09:00 and closed at 10:00 on 10 March, Manila time.
    for (const orderNumber of [first, second, pending, cancelled]) {
      setTimes(orderNumber, { placedAt: '2026-03-10T01:00:00.000Z', closedAt: '2026-03-10T02:00:00.000Z' });
    }

    const response = await salesApp.request('GET', '/api/admin/sales?period=today', { cookie: admin });

    assert.equal(response.status, 200);
    const { summary } = response.body;
    assert.equal(summary.since, '2026-03-09T16:00:00.000Z', 'today starts at midnight in Manila (UTC+8)');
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

  test('"today" follows the Manila day, and sales match the board\'s "Completed today" column', async () => {
    // Placed at 23:30 on 9 March and completed at 00:30 on 10 March (Manila): completed today. (Counting by the
    // day it was placed, or by the UTC day, which is still 9 March at 16:30 UTC, would leave it out of today.)
    const lateNight = await order([{ menuItemId: id('Pancit Bihon'), quantity: 2 }]);
    await moveTo(lateNight, ['preparing', 'ready', 'completed']);
    setTimes(lateNight, { placedAt: '2026-03-09T15:30:00.000Z', closedAt: '2026-03-09T16:30:00.000Z' });
    // Completed at 23:00 on 9 March (Manila): yesterday, so neither the board nor today's sales include it.
    const yesterday = await order([{ menuItemId: id('Turon (2 pcs)'), quantity: 1 }]);
    await moveTo(yesterday, ['preparing', 'ready', 'completed']);
    setTimes(yesterday, { placedAt: '2026-03-09T14:00:00.000Z', closedAt: '2026-03-09T15:00:00.000Z' });

    const board = await salesApp.request('GET', '/api/admin/orders', { cookie: cashier });
    const sales = await salesApp.request('GET', '/api/admin/sales?period=today', { cookie: admin });

    const completedToday = board.body.orders.filter((candidate) => candidate.status === 'completed');
    const shown = completedToday.map((candidate) => candidate.orderNumber);
    assert.ok(shown.includes(lateNight), 'completed after midnight in Manila, so it is on today\'s board');
    assert.ok(!shown.includes(yesterday), 'completed before midnight in Manila, so it is not');
    assert.equal(sales.body.summary.completedCount, completedToday.length);
    assert.equal(
      sales.body.summary.revenueCents,
      completedToday.reduce((sum, candidate) => sum + candidate.totalCents, 0),
    );

    // Yesterday's order still counts for the week.
    const week = await salesApp.request('GET', '/api/admin/sales?period=week', { cookie: admin });
    assert.equal(week.body.summary.completedCount, completedToday.length + 1);
  });

  test('rejects an unknown period with 422', async () => {
    const response = await salesApp.request('GET', '/api/admin/sales?period=decade', { cookie: admin });
    assert.equal(response.status, 422);
  });
});
