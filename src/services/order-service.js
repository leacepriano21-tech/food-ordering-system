import { withTransaction } from '../db/connection.js';
import { HttpError } from '../lib/http-error.js';
import { formatOrderNumber } from '../lib/order-number.js';
import { priceOrder } from '../lib/pricing.js';
import { ACTIVE_STATUSES, allowedNextStatuses, canTransition } from '../lib/status.js';
import { generateTrackingCode } from '../lib/tracking-code.js';
import { findMenuItemsByIds } from './menu-service.js';

function toOrderItem(row) {
  return {
    menuItemId: row.menu_item_id,
    name: row.item_name,
    unitPriceCents: row.unit_price_cents,
    quantity: row.quantity,
    lineTotalCents: row.line_total_cents,
  };
}

/**
 * Public view of an order, returned to anyone who has its tracking code.
 * It deliberately leaves out the name, phone number, address and notes.
 */
function toPublicOrder(row, items) {
  return {
    orderNumber: formatOrderNumber(row.id),
    trackingCode: row.tracking_code,
    status: row.status,
    orderType: row.order_type,
    items,
    subtotalCents: row.subtotal_cents,
    deliveryFeeCents: row.delivery_fee_cents,
    totalCents: row.total_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Staff view: adds customer details and the statuses the order may move to next. */
function toStaffOrder(row, items) {
  return {
    id: row.id,
    ...toPublicOrder(row, items),
    customerName: row.customer_name,
    contactNumber: row.contact_number,
    deliveryAddress: row.delivery_address,
    notes: row.notes,
    allowedNextStatuses: allowedNextStatuses(row.status),
  };
}

function getOrderRow(db, id) {
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
}

function getOrderItems(db, orderId) {
  return db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id').all(orderId).map(toOrderItem);
}

export function getPublicOrder(db, id) {
  const row = getOrderRow(db, id);
  return row ? toPublicOrder(row, getOrderItems(db, id)) : null;
}

/** Order tracking. `trackingCode` must already be normalized by parseTrackingCode(). */
export function getPublicOrderByTrackingCode(db, trackingCode) {
  const row = db.prepare('SELECT * FROM orders WHERE tracking_code = ?').get(trackingCode);
  return row ? toPublicOrder(row, getOrderItems(db, row.id)) : null;
}

function getStaffOrder(db, id) {
  const row = getOrderRow(db, id);
  return row ? toStaffOrder(row, getOrderItems(db, id)) : null;
}

/**
 * Places an order in one transaction.
 *
 * Prices and totals are recomputed here from the database. The only things taken from the customer
 * are menu item ids and quantities, so a tampered request cannot change what is charged.
 * If any item is unknown or sold out, priceOrder() throws a PricingError and nothing is written.
 * If the customer was shown a different total (prices changed since the menu loaded), it throws a 409 instead.
 * A retry with an idempotency key that was already used returns the existing order (`created: false`).
 *
 * @param {object} input validated data from validateOrderInput()
 * @returns {{ id: number, created: boolean }} the order's id, and whether this call created it
 */
export function placeOrder(db, input) {
  return withTransaction(db, () => {
    if (input.idempotencyKey) {
      const existing = db.prepare('SELECT id FROM orders WHERE idempotency_key = ?').get(input.idempotencyKey);
      if (existing) return { id: existing.id, created: false };
    }

    const menuItems = findMenuItemsByIds(db, input.items.map((line) => line.menuItemId));
    const priced = priceOrder(input.items, menuItems, input.orderType);

    if (Number.isInteger(input.expectedTotalCents) && input.expectedTotalCents !== priced.totalCents) {
      const message = 'Prices have changed since you opened the menu. Please check your cart and order again.';
      throw new HttpError(409, message, {
        code: 'PRICE_CHANGED',
        expectedTotalCents: input.expectedTotalCents,
        totalCents: priced.totalCents,
      });
    }

    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO orders
           (tracking_code, idempotency_key, customer_name, contact_number, order_type, delivery_address, notes,
            subtotal_cents, delivery_fee_cents, total_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        generateTrackingCode(),
        input.idempotencyKey ?? null,
        input.customerName,
        input.contactNumber,
        input.orderType,
        input.deliveryAddress,
        input.notes,
        priced.subtotalCents,
        priced.deliveryFeeCents,
        priced.totalCents,
      );
    const orderId = Number(lastInsertRowid);

    const insertItem = db.prepare(
      `INSERT INTO order_items (order_id, menu_item_id, item_name, unit_price_cents, quantity, line_total_cents)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const line of priced.lines) {
      insertItem.run(orderId, line.menuItemId, line.name, line.unitPriceCents, line.quantity, line.lineTotalCents);
    }

    return { id: orderId, created: true };
  });
}

/**
 * Orders for the staff board: every active order (pending / preparing / ready),
 * plus orders completed or cancelled at or after `sinceIso` (the sales summary counts the same ones).
 * json_each() turns the JSON list of active statuses into rows, so ACTIVE_STATUSES stays one bound parameter.
 */
export function listBoardOrders(db, { sinceIso }) {
  const params = { activeStatuses: JSON.stringify(ACTIVE_STATUSES), since: sinceIso };
  const isOnBoard = `status IN (SELECT value FROM json_each($activeStatuses))
                     OR completed_at >= $since OR cancelled_at >= $since`;

  const rows = db
    .prepare(
      `SELECT *
         FROM orders
        WHERE ${isOnBoard}
        ORDER BY created_at, id`,
    )
    .all(params);

  const itemRows = db
    .prepare(
      `SELECT *
         FROM order_items
        WHERE order_id IN (SELECT id FROM orders WHERE ${isOnBoard})
        ORDER BY id`,
    )
    .all(params);

  const itemsByOrder = new Map();
  for (const itemRow of itemRows) {
    if (!itemsByOrder.has(itemRow.order_id)) itemsByOrder.set(itemRow.order_id, []);
    itemsByOrder.get(itemRow.order_id).push(toOrderItem(itemRow));
  }

  return rows.map((row) => toStaffOrder(row, itemsByOrder.get(row.id) ?? []));
}

/**
 * Moves an order to `nextStatus` if the workflow allows it.
 * @throws {HttpError} 404 if the order does not exist, 409 if the transition is not allowed
 */
export function updateOrderStatus(db, id, nextStatus) {
  return withTransaction(db, () => {
    const row = getOrderRow(db, id);
    if (!row) throw new HttpError(404, 'Order not found.');

    if (!canTransition(row.status, nextStatus)) {
      throw new HttpError(409, `A ${row.status} order cannot be changed to ${nextStatus}.`, {
        currentStatus: row.status,
        requestedStatus: nextStatus,
        allowedNextStatuses: allowedNextStatuses(row.status),
      });
    }

    // Completed and cancelled are final, so these are set once, when the order reaches that status.
    db.prepare(
      `UPDATE orders
          SET status       = $status,
              updated_at   = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
              completed_at = CASE WHEN $status = 'completed' THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END,
              cancelled_at = CASE WHEN $status = 'cancelled' THEN strftime('%Y-%m-%dT%H:%M:%fZ', 'now') END
        WHERE id = $id`,
    ).run({ status: nextStatus, id });

    return getStaffOrder(db, id);
  });
}
