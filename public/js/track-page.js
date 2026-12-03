/** Order tracking page: look up an order by number and keep its status up to date. */
import { api } from './lib/api.js';
import { byId, el } from './lib/dom.js';
import { formatDateTime, formatPeso, formatTime, ORDER_TYPE_LABELS } from './lib/format.js';
import { getRecentOrders } from './lib/recent-orders.js';

const REFRESH_MS = 15_000;
const ORDER_NUMBER = /^ORD-\d{4,}$/;

const form = byId('track-form');
const input = byId('order-number');
const errorMessage = byId('track-error');
const result = byId('order-result');

let refreshTimer = null;
let latestLookup = 0; // ignores slow responses for an order number the user has since replaced

function stepsFor(orderType) {
  return [
    { status: 'pending', label: 'Order received' },
    { status: 'preparing', label: 'Being prepared' },
    { status: 'ready', label: orderType === 'delivery' ? 'Out for delivery' : 'Ready for pick-up' },
    { status: 'completed', label: orderType === 'delivery' ? 'Delivered' : 'Picked up' },
  ];
}

function renderProgress(order) {
  if (order.status === 'cancelled') {
    return el('p', { class: 'alert alert--error' }, 'This order was cancelled. Please contact the café if you have questions.');
  }

  const steps = stepsFor(order.orderType);
  const currentIndex = steps.findIndex((step) => step.status === order.status);
  return el(
    'ol',
    { class: 'progress' },
    steps.map((step, index) => {
      const state = index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'upcoming';
      return el(
        'li',
        { class: `progress__step progress__step--${state}`, 'aria-current': state === 'current' ? 'step' : null },
        el('span', { class: 'progress__dot', 'aria-hidden': 'true' }, state === 'done' ? '✓' : index + 1),
        el('span', { class: 'progress__label' }, step.label),
      );
    }),
  );
}

function renderOrder(order) {
  const isFinished = order.status === 'completed' || order.status === 'cancelled';
  result.replaceChildren(
    el(
      'header',
      { class: 'order-result__header' },
      el('div', {}, el('h2', { class: 'order-result__number' }, order.orderNumber), el('p', { class: 'muted' }, `Placed ${formatDateTime(order.createdAt)}`)),
      el('span', { class: `badge badge--${order.orderType}` }, ORDER_TYPE_LABELS[order.orderType]),
    ),
    renderProgress(order),
    el(
      'table',
      { class: 'items-table' },
      el('caption', { class: 'visually-hidden' }, 'Items in this order'),
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Item'), el('th', { scope: 'col', class: 'num' }, 'Qty'), el('th', { scope: 'col', class: 'num' }, 'Amount'))),
      el(
        'tbody',
        {},
        order.items.map((item) =>
          el('tr', {}, el('td', {}, item.name), el('td', { class: 'num' }, item.quantity), el('td', { class: 'num' }, formatPeso(item.lineTotalCents))),
        ),
      ),
    ),
    el(
      'dl',
      { class: 'totals' },
      el('div', { class: 'totals__row' }, el('dt', {}, 'Subtotal'), el('dd', {}, formatPeso(order.subtotalCents))),
      el('div', { class: 'totals__row' }, el('dt', {}, 'Delivery fee'), el('dd', {}, formatPeso(order.deliveryFeeCents))),
      el('div', { class: 'totals__row totals__row--grand' }, el('dt', {}, 'Total'), el('dd', {}, formatPeso(order.totalCents))),
    ),
    el(
      'p',
      { class: 'hint' },
      isFinished
        ? `Last updated ${formatTime(order.updatedAt)}.`
        : `Checked at ${formatTime(new Date())}. This page refreshes automatically.`,
    ),
  );
  result.hidden = false;
}

async function lookUp(orderNumber, { quiet = false } = {}) {
  clearTimeout(refreshTimer);
  const lookupId = ++latestLookup;
  try {
    const { order } = await api.get(`/api/orders/${encodeURIComponent(orderNumber)}`);
    if (lookupId !== latestLookup) return;
    errorMessage.textContent = '';
    renderOrder(order);
    if (order.status !== 'completed' && order.status !== 'cancelled') {
      refreshTimer = setTimeout(() => lookUp(orderNumber, { quiet: true }), REFRESH_MS);
    }
  } catch (error) {
    if (lookupId !== latestLookup) return;
    if (quiet && error.status !== 404) {
      // Temporary network problem during auto-refresh: keep showing the last result and try again later.
      refreshTimer = setTimeout(() => lookUp(orderNumber, { quiet: true }), REFRESH_MS);
      return;
    }
    errorMessage.textContent = error.message;
    result.hidden = true;
  }
}

function submit(orderNumber) {
  const normalized = orderNumber.trim().toUpperCase();
  input.value = normalized;
  if (!ORDER_NUMBER.test(normalized)) {
    errorMessage.textContent = 'Order numbers look like ORD-0001.';
    result.hidden = true;
    input.focus();
    return;
  }
  history.replaceState(null, '', `/track?number=${encodeURIComponent(normalized)}`);
  lookUp(normalized);
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  submit(input.value);
});

function renderRecentOrders() {
  const recent = getRecentOrders();
  if (recent.length === 0) return;
  byId('recent-orders').replaceChildren(
    el(
      'p',
      { class: 'recent-orders' },
      'Recent orders on this device: ',
      recent.map((number) =>
        el('button', { type: 'button', class: 'chip chip--small', onclick: () => submit(number) }, number),
      ),
    ),
  );
}

renderRecentOrders();
const fromUrl = new URLSearchParams(window.location.search).get('number');
if (fromUrl) submit(fromUrl);
