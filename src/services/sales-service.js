/**
 * Sales summary for the admin dashboard. All aggregation happens in SQL (COUNT / SUM / GROUP BY).
 * Revenue only counts completed orders; pending or cancelled orders have not been paid for yet.
 */
import { ACTIVE_STATUSES } from '../lib/status.js';
import { startOfLocalDay } from '../lib/time-zone.js';

export const SALES_PERIODS = Object.freeze(['today', 'week', 'all']);
const BEST_SELLER_LIMIT = 5;

/**
 * Start of a reporting period as a UTC ISO string. "today" starts at midnight in the business time zone
 * (e.g. Asia/Manila), whatever time zone the server runs in. Stored timestamps are UTC ISO strings too,
 * so they can be compared directly.
 */
export function periodStartIso(period, now, timeZone) {
  if (period === 'all') return '0000-01-01T00:00:00.000Z';
  const daysBefore = period === 'week' ? 6 : 0; // a week is today plus the previous 6 days
  return startOfLocalDay(now, timeZone, daysBefore).toISOString();
}

/**
 * Orders placed in the period (and how many of them are still active), plus orders completed or cancelled in the
 * period. Revenue and best sellers count orders by the time they were completed, so "completed today" here matches
 * the "Completed today" column on the orders board.
 */
export function getSalesSummary(db, period, now, timeZone) {
  const sinceIso = periodStartIso(period, now, timeZone);

  const totals = db
    .prepare(
      `SELECT COALESCE(SUM(created_at >= $since), 0)                                     AS orderCount,
              COALESCE(SUM(created_at >= $since
                           AND status IN (SELECT value FROM json_each($activeStatuses))), 0) AS activeCount,
              COALESCE(SUM(completed_at >= $since), 0)                                   AS completedCount,
              COALESCE(SUM(cancelled_at >= $since), 0)                                   AS cancelledCount,
              COALESCE(SUM(CASE WHEN completed_at >= $since THEN total_cents END), 0)    AS revenueCents
         FROM orders
        WHERE created_at >= $since OR completed_at >= $since OR cancelled_at >= $since`,
    )
    .get({ since: sinceIso, activeStatuses: JSON.stringify(ACTIVE_STATUSES) });

  const bestSellers = db
    .prepare(
      `SELECT mi.id                   AS menuItemId,
              mi.name                 AS name,
              SUM(oi.quantity)        AS quantitySold,
              SUM(oi.line_total_cents) AS revenueCents
         FROM order_items AS oi
         JOIN orders      AS o  ON o.id  = oi.order_id
         JOIN menu_items  AS mi ON mi.id = oi.menu_item_id
        WHERE o.status = 'completed' AND o.completed_at >= ?
        GROUP BY mi.id, mi.name
        ORDER BY quantitySold DESC, revenueCents DESC, mi.name
        LIMIT ?`,
    )
    .all(sinceIso, BEST_SELLER_LIMIT);

  return {
    period,
    since: period === 'all' ? null : sinceIso,
    orderCount: totals.orderCount,
    activeCount: totals.activeCount,
    completedCount: totals.completedCount,
    cancelledCount: totals.cancelledCount,
    revenueCents: totals.revenueCents,
    averageOrderCents: totals.completedCount > 0 ? Math.round(totals.revenueCents / totals.completedCount) : 0,
    bestSellers: bestSellers.map((row) => ({ ...row })),
  };
}
