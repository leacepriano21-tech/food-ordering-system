/** Sales summary (admin): order counts, revenue and best sellers for the chosen period. */
import { api } from '../lib/api.js';
import { byId, el } from '../lib/dom.js';
import { formatPeso } from '../lib/format.js';

export function createSalesSummary({ onUnauthorized }) {
  const periodSelect = byId('sales-period');
  const stats = byId('sales-stats');
  const bestSellersBody = byId('best-sellers-body');
  const errorBox = byId('sales-error');

  function stat(label, value, note) {
    return el(
      'div',
      { class: 'stat' },
      el('p', { class: 'stat__label' }, label),
      el('p', { class: 'stat__value' }, value),
      el('p', { class: 'stat__note' }, note),
    );
  }

  function render(summary) {
    stats.replaceChildren(
      stat('Orders', summary.orderCount, `${summary.activeCount} still in progress`),
      stat('Completed', summary.completedCount, `${summary.cancelledCount} cancelled`),
      stat('Revenue', formatPeso(summary.revenueCents), 'From completed orders'),
      stat('Average order', formatPeso(summary.averageOrderCents), 'Per completed order'),
    );

    const rows = summary.bestSellers.map((row, index) =>
      el(
        'tr',
        {},
        el('td', {}, index + 1),
        el('td', {}, row.name),
        el('td', { class: 'num' }, row.quantitySold),
        el('td', { class: 'num' }, formatPeso(row.revenueCents)),
      ),
    );
    bestSellersBody.replaceChildren(
      ...(rows.length > 0
        ? rows
        : [el('tr', {}, el('td', { colspan: 4, class: 'empty-cell' }, 'No completed orders in this period yet.'))]),
    );
  }

  async function load() {
    try {
      const { summary } = await api.get(`/api/admin/sales?period=${encodeURIComponent(periodSelect.value)}`);
      render(summary);
      errorBox.hidden = true;
    } catch (error) {
      if (error.status === 401) {
        onUnauthorized();
      } else {
        errorBox.textContent = error.message;
        errorBox.hidden = false;
      }
    }
  }

  periodSelect.addEventListener('change', load);
  return { load };
}
