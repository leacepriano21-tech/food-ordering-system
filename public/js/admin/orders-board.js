/**
 * Orders board: one column per status, refreshed every 10 seconds while the tab is visible.
 * The buttons on each card come from `allowedNextStatuses`, which the server computes,
 * so the browser never decides which status changes are valid.
 */
import { api } from '../lib/api.js';
import { byId, el } from '../lib/dom.js';
import { formatPeso, formatTime, ORDER_TYPE_LABELS, STATUS_LABELS, timeAgo } from '../lib/format.js';
import { showToast } from '../lib/toast.js';

const REFRESH_MS = 10_000;

const COLUMNS = [
  { status: 'pending', title: 'Pending' },
  { status: 'preparing', title: 'Preparing' },
  { status: 'ready', title: 'Ready' },
  { status: 'completed', title: 'Completed today' },
  { status: 'cancelled', title: 'Cancelled today' },
];

const ACTION_LABELS = {
  preparing: 'Start preparing',
  ready: 'Mark ready',
  completed: 'Complete',
  cancelled: 'Cancel',
};

export function createOrdersBoard({ onUnauthorized }) {
  const board = byId('orders-board');
  const updated = byId('board-updated');
  const errorBox = byId('board-error');
  let timer = null;
  let loading = false;
  let refreshQueued = false;

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  function handleError(error) {
    if (error.status === 401) {
      stop();
      onUnauthorized();
    } else {
      showError(error.message);
    }
  }

  async function changeStatus(order, status, button) {
    if (status === 'cancelled' && !window.confirm(`Cancel order ${order.orderNumber}? This cannot be undone.`)) return;

    button.disabled = true;
    try {
      await api.patch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/status`, { status });
      showToast(`${order.orderNumber} is now ${STATUS_LABELS[status].toLowerCase()}.`);
    } catch (error) {
      if (error.status === 401) return handleError(error);
      // e.g. 409 when another staff member already moved this order: explain, then show the latest board.
      showToast(error.message, { duration: 5000 });
    }
    await refresh();
  }

  function renderCard(order) {
    return el(
      'article',
      { class: `order-card order-card--${order.status}` },
      el(
        'header',
        { class: 'order-card__header' },
        el('strong', { class: 'order-card__number' }, order.orderNumber),
        el('span', { class: `badge badge--${order.orderType}` }, ORDER_TYPE_LABELS[order.orderType]),
      ),
      el('p', { class: 'order-card__meta' }, `${formatTime(order.createdAt)} · ${timeAgo(order.createdAt)}`),
      el(
        'p',
        { class: 'order-card__customer' },
        el('span', {}, order.customerName),
        el('a', { href: `tel:${order.contactNumber}` }, order.contactNumber),
      ),
      order.deliveryAddress && el('p', { class: 'order-card__address' }, order.deliveryAddress),
      el(
        'ul',
        { class: 'order-card__items' },
        order.items.map((item) => el('li', {}, el('span', { class: 'qty' }, `${item.quantity}×`), ` ${item.name}`)),
      ),
      order.notes && el('p', { class: 'order-card__notes' }, el('strong', {}, 'Note: '), order.notes),
      el('p', { class: 'order-card__total' }, el('span', {}, 'Total'), el('strong', {}, formatPeso(order.totalCents))),
      order.allowedNextStatuses.length > 0 &&
        el(
          'div',
          { class: 'order-card__actions' },
          order.allowedNextStatuses.map((status) =>
            el(
              'button',
              {
                type: 'button',
                class: `button button--small ${status === 'cancelled' ? 'button--danger-ghost' : 'button--primary'}`,
                onclick: (event) => changeStatus(order, status, event.currentTarget),
              },
              ACTION_LABELS[status],
            ),
          ),
        ),
    );
  }

  function render(orders) {
    board.replaceChildren(
      ...COLUMNS.map(({ status, title }) => {
        const columnOrders = orders.filter((order) => order.status === status);
        const headingId = `column-${status}`;
        return el(
          'section',
          { class: `board-column board-column--${status}`, 'aria-labelledby': headingId },
          el(
            'header',
            { class: 'board-column__header' },
            el('h2', { id: headingId }, title),
            el('span', { class: 'board-column__count' }, columnOrders.length),
          ),
          columnOrders.length > 0
            ? columnOrders.map(renderCard)
            : el('p', { class: 'board-column__empty' }, 'No orders'),
        );
      }),
    );
  }

  async function refresh() {
    if (loading) {
      refreshQueued = true; // a refresh is already running; run once more when it finishes
      return;
    }
    loading = true;
    try {
      const { orders } = await api.get('/api/admin/orders');
      render(orders);
      showError('');
      updated.textContent = `Updated ${formatTime(new Date())} · refreshes every ${REFRESH_MS / 1000} seconds`;
    } catch (error) {
      handleError(error);
    } finally {
      loading = false;
      if (refreshQueued) {
        refreshQueued = false;
        refresh();
      }
    }
  }

  function start() {
    refresh();
    timer ??= setInterval(() => {
      if (!document.hidden) refresh();
    }, REFRESH_MS);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
  }

  byId('board-refresh').addEventListener('click', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && timer) refresh();
  });

  return { start, stop, refresh };
}
