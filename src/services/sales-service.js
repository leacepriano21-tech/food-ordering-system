/**
 * Sales summary for the admin dashboard. All aggregation happens in SQL (COUNT / SUM / GROUP BY).
 * Revenue only counts completed orders; pending or cancelled orders have not been paid for yet.
 */

export const SALES_PERIODS = Object.freeze(['today', 'week', 'all']);
const BEST_SELLER_LIMIT = 5;

/**
 * Start of a reporting period as a UTC ISO string, using the server's local time zone for "today".
 * Stored timestamps are UTC ISO strings too, so they can be compared directly.
 */
export function periodStartIso(period, now = new Date()) {
  if (period === 'all') return '0000-01-01T00:00:00.000Z';
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === 'week') start.setDate(start.getDate() - 6); // today plus the previous 6 days
  return start.toISOString();
}

export function getSalesSummary(db, period = 'today', now = new Date()) {
  const sinceIso = periodStartIso(period, now);

  const totals = db
    .prepare(
      `SELECT COUNT(*)                                                         AS orderCount,
              COALESCE(SUM(status IN ('pending', 'preparing', 'ready')), 0)    AS activeCount,
              COALESCE(SUM(status = 'completed'), 0)                           AS completedCount,
              COALESCE(SUM(status = 'cancelled'), 0)                           AS cancelledCount,
              COALESCE(SUM(CASE WHEN status = 'completed' THEN total_cents END), 0) AS revenueCents
         FROM orders
        WHERE created_at >= ?`,
    )
    .get(sinceIso);

  const bestSellers = db
    .prepare(
      `SELECT mi.id                   AS menuItemId,
              mi.name                 AS name,
              SUM(oi.quantity)        AS quantitySold,
              SUM(oi.line_total_cents) AS revenueCents
         FROM order_items AS oi
         JOIN orders      AS o  ON o.id  = oi.order_id
         JOIN menu_items  AS mi ON mi.id = oi.menu_item_id
        WHERE o.status = 'completed' AND o.created_at >= ?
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
