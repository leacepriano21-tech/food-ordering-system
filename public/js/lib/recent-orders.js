/** Remembers the last few order numbers placed on this device, so customers can find them on the Track page. */

const STORAGE_KEY = 'kusina-cafe:recent-orders:v1';
const MAX_RECENT = 5;
const ORDER_NUMBER = /^ORD-\d{4,}$/;

export function getRecentOrders() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((value) => ORDER_NUMBER.test(value)).slice(0, MAX_RECENT) : [];
  } catch {
    return [];
  }
}

export function rememberOrder(orderNumber) {
  const next = [orderNumber, ...getRecentOrders().filter((value) => value !== orderNumber)].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Not critical: the confirmation screen still shows the number.
  }
}
