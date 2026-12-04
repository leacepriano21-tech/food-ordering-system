import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { parseOrderNumber } from '../lib/order-number.js';
import { validateStatusUpdate } from '../lib/validation.js';
import { periodStartIso } from '../services/sales-service.js';
import { listBoardOrders, updateOrderStatus } from '../services/order-service.js';

/** Orders board for all staff roles (admin and cashier). Mounted under /api/admin behind requireAuth. */
export function createStaffOrdersRouter({ db, auth, clock, timeZone }) {
  const router = Router();
  const staffOnly = auth.requireRole('admin', 'cashier');

  // GET /api/admin/orders → active orders plus the ones completed or cancelled today (in the business time zone)
  router.get('/orders', staffOnly, (req, res) => {
    const orders = listBoardOrders(db, { sinceIso: periodStartIso('today', clock(), timeZone) });
    res.json({ orders });
  });

  // PATCH /api/admin/orders/:orderNumber/status { status } → 200, or 409 if the workflow does not allow it
  router.patch('/orders/:orderNumber/status', staffOnly, (req, res) => {
    const id = parseOrderNumber(req.params.orderNumber);
    if (!id) throw new HttpError(404, 'Order not found.');

    const result = validateStatusUpdate(req.body);
    if (!result.ok) {
      throw new HttpError(422, 'Invalid status.', { fields: result.errors });
    }

    const order = updateOrderStatus(db, id, result.value.status);
    res.json({ order });
  });

  return router;
}
