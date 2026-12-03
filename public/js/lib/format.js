/** Display helpers shared by the customer and staff pages. */

const pesoFormatter = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const timeFormatter = new Intl.DateTimeFormat('en-PH', { hour: 'numeric', minute: '2-digit' });
const dateTimeFormatter = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

/** 14500 → "₱145.00" (amounts from the API are whole centavos). */
export function formatPeso(cents) {
  return pesoFormatter.format(cents / 100);
}

export function formatTime(value) {
  return timeFormatter.format(new Date(value));
}

export function formatDateTime(value) {
  return dateTimeFormatter.format(new Date(value));
}

export function timeAgo(value, now = Date.now()) {
  const minutes = Math.floor((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return formatDateTime(value);
}

export const ORDER_TYPE_LABELS = Object.freeze({ pickup: 'Pick-up', delivery: 'Delivery' });

export const STATUS_LABELS = Object.freeze({
  pending: 'Pending',
  preparing: 'Preparing',
  ready: 'Ready',
  completed: 'Completed',
  cancelled: 'Cancelled',
});

const CATEGORY_ICONS = Object.freeze({
  'rice-meals': '🍛',
  noodles: '🍜',
  snacks: '🥟',
  drinks: '🥤',
});

export function categoryIcon(slug) {
  return CATEGORY_ICONS[slug] ?? '🍽️';
}
