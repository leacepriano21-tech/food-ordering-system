/** Remembers the last few orders placed on this device, so customers can find them again on the Track page. */

// v1 stored only order numbers, which can no longer be used to track an order, so it is not read any more.
const STORAGE_KEY = 'kusina-cafe:recent-orders:v2';
const MAX_RECENT = 5;
const ORDER_NUMBER = /^ORD-\d{4,}$/;
const TRACKING_CODE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

function isRecentOrder(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    ORDER_NUMBER.test(value.orderNumber) &&
    TRACKING_CODE.test(value.trackingCode)
  );
}

/** @returns {Array<{ orderNumber: string, trackingCode: string }>} newest first */
export function getRecentOrders() {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed)
      ? parsed
          .filter(isRecentOrder)
          .slice(0, MAX_RECENT)
          .map(({ orderNumber, trackingCode }) => ({ orderNumber, trackingCode }))
      : [];
  } catch {
    return [];
  }
}

export function rememberOrder({ orderNumber, trackingCode }) {
  const others = getRecentOrders().filter((recent) => recent.trackingCode !== trackingCode);
  const next = [{ orderNumber, trackingCode }, ...others].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Not critical: the confirmation screen still shows the tracking code.
  }
}
