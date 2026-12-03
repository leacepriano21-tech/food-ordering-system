import { withTransaction } from '../db/connection.js';
import { HttpError } from '../lib/http-error.js';
import { formatOrderNumber } from '../lib/order-number.js';
import { priceOrder } from '../lib/pricing.js';
import { allowedNextStatuses, canTransition } from '../lib/status.js';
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
 * Public view of an order, returned to anyone who knows the order number.
 * Order numbers are easy to guess, so this deliberately leaves out the name, phone number, address and notes.
 */
function toPublicOrder(row, items) {
  return {
    orderNumber: formatOrderNumber(row.id),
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

export function getStaffOrder(db, id) {
  const row = getOrderRow(db, id);
  return row ? toStaffOrder(row, getOrderItems(db, id)) : null;
}

/**
 * Places an order in one transaction and returns its id.
 *
 * Prices and totals are recomputed here from the database. The only things taken from the customer
 * are menu item ids and quantities, so a tampered request cannot change what is charged.
 * If any item is unknown or sold out, priceOrder() throws a PricingError and nothing is written.
 *
 * @param {object} input validated data from validateOrderInput()
 * @returns {number} the new order's id
 */
export function placeOrder(db, input) {
  return withTransaction(db, () => {
    const menuItems = findMenuItemsByIds(db, input.items.map((line) => line.menuItemId));
    const priced = priceOrder(input.items, menuItems, input.orderType);

    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO orders
           (customer_name, contact_number, order_type, delivery_address, notes,
            subtotal_cents, delivery_fee_cents, total_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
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

    return orderId;
  });
}

/**
 * Orders for the staff board: every active order (pending / preparing / ready),
 * plus completed or cancelled orders that were last updated at or after `sinceIso`.
 */
export function listBoardOrders(db, { sinceIso }) {
  const rows = db
    .prepare(
      `SELECT *
         FROM orders
        WHERE status IN ('pending', 'preparing', 'ready') OR updated_at >= ?
        ORDER BY created_at, id`,
    )
    .all(sinceIso);

  const itemRows = db
    .prepare(
      `SELECT oi.*
         FROM order_items AS oi
         JOIN orders AS o ON o.id = oi.order_id
        WHERE o.status IN ('pending', 'preparing', 'ready') OR o.updated_at >= ?
        ORDER BY oi.id`,
    )
    .all(sinceIso);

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

    db.prepare(
      `UPDATE orders
          SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ?`,
    ).run(nextStatus, id);

    return getStaffOrder(db, id);
  });
}
