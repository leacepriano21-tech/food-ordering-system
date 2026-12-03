import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { parseOrderNumber } from '../lib/order-number.js';
import { PricingError } from '../lib/pricing.js';
import { validateOrderInput } from '../lib/validation.js';
import { getPublicOrder, placeOrder } from '../services/order-service.js';

/** Customer order endpoints: place an order and track it by order number. */
export function createOrdersRouter({ db }) {
  const router = Router();

  // POST /api/orders — place an order. Totals in the response are computed by the server.
  router.post('/', (req, res) => {
    const result = validateOrderInput(req.body);
    if (!result.ok) {
      throw new HttpError(422, 'Please check the highlighted fields.', { fields: result.errors });
    }

    let orderId;
    try {
      orderId = placeOrder(db, result.value);
    } catch (error) {
      if (error instanceof PricingError) {
        const status = error.code === 'ITEM_UNAVAILABLE' ? 409 : 422;
        throw new HttpError(status, error.message, { code: error.code, menuItemIds: error.menuItemIds });
      }
      throw error;
    }

    const order = getPublicOrder(db, orderId);
    res.status(201).location(`/api/orders/${order.orderNumber}`).json({ order });
  });

  // GET /api/orders/:orderNumber — order tracking (public view, no personal details).
  router.get('/:orderNumber', (req, res) => {
    const id = parseOrderNumber(req.params.orderNumber);
    const order = id ? getPublicOrder(db, id) : null;
    if (!order) {
      throw new HttpError(404, 'We could not find an order with that number. Please check it and try again.');
    }
    res.json({ order });
  });

  return router;
}
