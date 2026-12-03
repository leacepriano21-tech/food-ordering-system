/**
 * Pure pricing logic. All amounts are integers in centavos (₱1.00 = 100).
 * Nothing here trusts prices sent by the browser: callers pass the menu items loaded from the database.
 */

export const DELIVERY_FEE_CENTS = 5_000; // ₱50.00
export const ORDER_TYPES = Object.freeze(['pickup', 'delivery']);

export class PricingError extends Error {
  /**
   * @param {'ITEM_NOT_FOUND' | 'ITEM_UNAVAILABLE'} code
   * @param {string} message
   * @param {number[]} menuItemIds the offending menu item ids
   */
  constructor(code, message, menuItemIds) {
    super(message);
    this.name = 'PricingError';
    this.code = code;
    this.menuItemIds = menuItemIds;
  }
}

export function deliveryFeeFor(orderType) {
  return orderType === 'delivery' ? DELIVERY_FEE_CENTS : 0;
}

/** Combines repeated lines for the same menu item, keeping the order in which items first appear. */
export function mergeLines(lines) {
  const quantities = new Map();
  for (const { menuItemId, quantity } of lines) {
    quantities.set(menuItemId, (quantities.get(menuItemId) ?? 0) + quantity);
  }
  return [...quantities].map(([menuItemId, quantity]) => ({ menuItemId, quantity }));
}

/**
 * Prices an order from trusted menu data.
 *
 * @param {Array<{ menuItemId: number, quantity: number }>} requestedLines validated cart lines
 * @param {Array<{ id: number, name: string, priceCents: number, isAvailable: boolean }>} menuItems items loaded from the DB
 * @param {'pickup' | 'delivery'} orderType
 * @returns {{ lines: Array<{ menuItemId: number, name: string, unitPriceCents: number, quantity: number, lineTotalCents: number }>,
 *             subtotalCents: number, deliveryFeeCents: number, totalCents: number }}
 * @throws {PricingError} when an item does not exist or is sold out
 */
export function priceOrder(requestedLines, menuItems, orderType) {
  const menuById = new Map(menuItems.map((item) => [item.id, item]));
  const missingIds = [];
  const unavailable = [];
  const lines = [];

  for (const { menuItemId, quantity } of mergeLines(requestedLines)) {
    const item = menuById.get(menuItemId);
    if (!item) {
      missingIds.push(menuItemId);
    } else if (!item.isAvailable) {
      unavailable.push(item);
    } else {
      lines.push({
        menuItemId,
        name: item.name,
        unitPriceCents: item.priceCents,
        quantity,
        lineTotalCents: item.priceCents * quantity,
      });
    }
  }

  if (missingIds.length > 0) {
    throw new PricingError('ITEM_NOT_FOUND', 'Some items in your cart are no longer on the menu.', missingIds);
  }
  if (unavailable.length > 0) {
    const names = unavailable.map((item) => item.name).join(', ');
    throw new PricingError(
      'ITEM_UNAVAILABLE',
      `Sorry, ${names} ${unavailable.length === 1 ? 'is' : 'are'} sold out. Please remove it from your cart.`,
      unavailable.map((item) => item.id),
    );
  }

  const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0);
  const deliveryFeeCents = deliveryFeeFor(orderType);

  return { lines, subtotalCents, deliveryFeeCents, totalCents: subtotalCents + deliveryFeeCents };
}
