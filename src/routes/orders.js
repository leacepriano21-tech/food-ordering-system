import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { PricingError } from '../lib/pricing.js';
import { parseTrackingCode } from '../lib/tracking-code.js';
import { validateOrderInput } from '../lib/validation.js';
import { getPublicOrder, getPublicOrderByTrackingCode, placeOrder } from '../services/order-service.js';

/** Customer order endpoints: place an order and track it by its tracking code. */
export function createOrdersRouter({ db }) {
  const router = Router();

  // POST /api/orders — place an order. Totals in the response are computed by the server.
  // 201 for a new order; 200 with the same order when a retry repeats an idempotency key.
  router.post('/', (req, res) => {
    const result = validateOrderInput(req.body);
    if (!result.ok) {
      throw new HttpError(422, 'Please check the highlighted fields.', { fields: result.errors });
    }

    let placed;
    try {
      placed = placeOrder(db, result.value);
    } catch (error) {
      if (error instanceof PricingError) {
        const status = error.code === 'ITEM_UNAVAILABLE' ? 409 : 422;
        throw new HttpError(status, error.message, { code: error.code, menuItemIds: error.menuItemIds });
      }
      throw error;
    }

    const order = getPublicOrder(db, placed.id);
    res
      .status(placed.created ? 201 : 200)
      .location(`/api/orders/${order.trackingCode}`)
      .json({ order });
  });

  // GET /api/orders/:trackingCode — order tracking (public view, no personal details).
  // Only the random tracking code works here; the guessable order number (ORD-0001) does not.
  router.get('/:trackingCode', (req, res) => {
    const trackingCode = parseTrackingCode(req.params.trackingCode);
    const order = trackingCode ? getPublicOrderByTrackingCode(db, trackingCode) : null;
    if (!order) {
      throw new HttpError(404, 'We could not find an order with that tracking code. Please check it and try again.');
    }
    res.json({ order });
  });

  return router;
}
