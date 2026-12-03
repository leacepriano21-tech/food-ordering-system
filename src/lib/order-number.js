/**
 * Public order numbers look like ORD-0001. They are derived from the order's database id,
 * so they are unique without storing a second identifier.
 */

const PREFIX = 'ORD-';
const ORDER_NUMBER_PATTERN = /^ORD-(\d{4,12})$/;

export function formatOrderNumber(id) {
  return `${PREFIX}${String(id).padStart(4, '0')}`;
}

/** Returns the order id for a valid order number (case-insensitive), or null. */
export function parseOrderNumber(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  const match = ORDER_NUMBER_PATTERN.exec(normalized);
  if (!match) return null;

  const id = Number(match[1]);
  // Reject zero and non-canonical forms such as ORD-00001, so each order has exactly one number.
  if (!Number.isSafeInteger(id) || id < 1 || formatOrderNumber(id) !== normalized) return null;
  return id;
}
