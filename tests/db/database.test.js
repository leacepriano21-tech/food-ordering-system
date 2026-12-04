import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { openDatabase } from '../../src/db/connection.js';
import { initializeDatabase, seedOptionsFor } from '../../src/db/seed.js';
import { validateOrderInput } from '../../src/lib/validation.js';
import { getPublicOrderByTrackingCode, listBoardOrders, placeOrder } from '../../src/services/order-service.js';
import { getSalesSummary } from '../../src/services/sales-service.js';

// The schema of the first release, before tracking codes, idempotency keys and completed_at / cancelled_at.
const FIRST_RELEASE_SCHEMA = readFileSync(new URL('../fixtures/schema-v1.sql', import.meta.url), 'utf8');
const TRACKING_CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

const directory = mkdtempSync(path.join(tmpdir(), 'food-ordering-db-test-'));
after(() => rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const count = (db, table) => db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count;

/** Creates data/app.db the way the first release did, with one pending, one completed and one cancelled order. */
function createFirstReleaseDatabase(file) {
  const db = openDatabase(file);
  db.exec(FIRST_RELEASE_SCHEMA);
  db.exec(`
    INSERT INTO categories (id, name, slug) VALUES (1, 'Snacks', 'snacks');
    INSERT INTO menu_items (id, category_id, name, price_cents) VALUES (1, 1, 'Turon (2 pcs)', 5000);
    INSERT INTO orders (id, customer_name, contact_number, order_type, status, subtotal_cents, total_cents,
                        created_at, updated_at)
    VALUES (1, 'Old Pending',   '09170000001', 'pickup', 'pending',   5000, 5000,
            '2026-03-01T01:00:00.000Z', '2026-03-01T01:00:00.000Z'),
           (2, 'Old Completed', '09170000002', 'pickup', 'completed', 5000, 5000,
            '2026-03-01T02:00:00.000Z', '2026-03-01T02:30:00.000Z'),
           (3, 'Old Cancelled', '09170000003', 'pickup', 'cancelled', 5000, 5000,
            '2026-03-01T03:00:00.000Z', '2026-03-01T03:10:00.000Z');
    INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price_cents, quantity, line_total_cents)
    VALUES (1, 1, 'Turon (2 pcs)', 5000, 1, 5000), (2, 1, 'Turon (2 pcs)', 5000, 1, 5000),
           (3, 1, 'Turon (2 pcs)', 5000, 1, 5000);
  `);
  db.close();
}

describe('upgrading a database from the first release', () => {
  const file = path.join(directory, 'first-release.db');
  createFirstReleaseDatabase(file);
  let db;

  test('npm start adds the new columns, keeps the data and gives every old order a tracking code', async () => {
    db = openDatabase(file);

    const seeded = await initializeDatabase(db); // what `npm start` runs

    assert.equal(seeded, false, 'existing data is kept, not replaced by demo data');
    const columns = db.prepare('PRAGMA table_info(orders)').all().map((column) => column.name);
    for (const name of ['tracking_code', 'idempotency_key', 'completed_at', 'cancelled_at']) {
      assert.ok(columns.includes(name), name);
    }

    const orders = db.prepare('SELECT * FROM orders ORDER BY id').all();
    assert.deepEqual(
      orders.map((order) => order.customer_name),
      ['Old Pending', 'Old Completed', 'Old Cancelled'],
    );
    for (const order of orders) assert.match(order.tracking_code, TRACKING_CODE);
    assert.equal(new Set(orders.map((order) => order.tracking_code)).size, 3);
    assert.equal(getPublicOrderByTrackingCode(db, orders[0].tracking_code).orderNumber, 'ORD-0001');

    // Final statuses get their completion / cancellation time from the old updated_at.
    assert.deepEqual(
      orders.map((order) => [order.completed_at, order.cancelled_at]),
      [
        [null, null],
        ['2026-03-01T02:30:00.000Z', null],
        [null, '2026-03-01T03:10:00.000Z'],
      ],
    );
  });

  test('the upgraded database works with the new code, and upgrading again changes nothing', async () => {
    const codesBefore = db.prepare('SELECT tracking_code FROM orders ORDER BY id').all();
    await initializeDatabase(db);
    assert.deepEqual(db.prepare('SELECT tracking_code FROM orders ORDER BY id').all(), codesBefore);

    const input = validateOrderInput({
      customerName: 'New Customer',
      contactNumber: '09171234567',
      orderType: 'pickup',
      items: [{ menuItemId: 1, quantity: 2 }],
      idempotencyKey: 'upgrade-test-0123456789',
    });
    assert.equal(placeOrder(db, input.value).created, true);
    assert.equal(placeOrder(db, input.value).created, false);

    const now = new Date('2026-03-01T04:00:00.000Z'); // 12:00 noon on 1 March in Manila
    const board = listBoardOrders(db, { sinceIso: '2026-02-28T16:00:00.000Z' });
    assert.deepEqual(
      board.map((order) => order.customerName),
      ['Old Pending', 'Old Completed', 'Old Cancelled', 'New Customer'],
    );
    const summary = getSalesSummary(db, 'today', now, 'Asia/Manila');
    assert.equal(summary.completedCount, 1);
    assert.equal(summary.revenueCents, 5000);
    db.close();
  });
});

describe('seeding', () => {
  test('production gets the menu, but no demo accounts (published passwords) and no sample orders', async () => {
    const db = openDatabase(':memory:');
    await initializeDatabase(db, seedOptionsFor(true));

    assert.equal(count(db, 'categories'), 4);
    assert.equal(count(db, 'menu_items'), 16);
    assert.equal(count(db, 'users'), 0);
    assert.equal(count(db, 'orders'), 0);
    db.close();
  });

  test('development gets the demo accounts and sample orders, with completion times on finished ones', async () => {
    const db = openDatabase(':memory:');
    await initializeDatabase(db, seedOptionsFor(false));

    assert.deepEqual(
      db.prepare('SELECT username FROM users ORDER BY username').all().map((user) => user.username),
      ['admin', 'cashier'],
    );
    assert.equal(count(db, 'orders'), 6);
    const finished = db.prepare(`SELECT * FROM orders WHERE status IN ('completed', 'cancelled')`).all();
    for (const order of finished) {
      const closedAt = order.status === 'completed' ? order.completed_at : order.cancelled_at;
      assert.equal(closedAt, order.updated_at, `${order.status} order ${order.id}`);
    }
    db.close();
  });
});
