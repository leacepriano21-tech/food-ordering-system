import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { getSalesSummary, SALES_PERIODS } from '../services/sales-service.js';

/** Sales summary, admin only. Mounted under /api/admin behind requireAuth. */
export function createAdminSalesRouter({ db, auth, clock, timeZone }) {
  const router = Router();

  // GET /api/admin/sales?period=today|week|all
  router.get('/sales', auth.requireRole('admin'), (req, res) => {
    const period = req.query.period ?? 'today';
    if (!SALES_PERIODS.includes(period)) {
      throw new HttpError(422, `period must be one of: ${SALES_PERIODS.join(', ')}.`);
    }
    res.json({ summary: getSalesSummary(db, period, clock(), timeZone) });
  });

  return router;
}
