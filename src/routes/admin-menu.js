import { Router } from 'express';
import { HttpError } from '../lib/http-error.js';
import { validateMenuItemInput } from '../lib/validation.js';
import { createMenuItem, updateMenuItem } from '../services/menu-service.js';

/** Menu management, admin only. Mounted under /api/admin behind requireAuth. */
export function createAdminMenuRouter({ db, auth }) {
  const router = Router();
  const adminOnly = auth.requireRole('admin');

  // POST /api/admin/menu-items { categoryId, name, description, priceCents, isAvailable } → 201
  router.post('/menu-items', adminOnly, (req, res) => {
    const result = validateMenuItemInput(req.body);
    if (!result.ok) {
      throw new HttpError(422, 'Please check the highlighted fields.', { fields: result.errors });
    }
    const item = createMenuItem(db, result.value);
    res.status(201).json({ item });
  });

  // PATCH /api/admin/menu-items/:id { any subset of the fields above } → 200
  router.patch('/menu-items/:id', adminOnly, (req, res) => {
    const id = /^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : 0;
    if (id < 1) throw new HttpError(404, 'Menu item not found.');

    const result = validateMenuItemInput(req.body, { partial: true });
    if (!result.ok) {
      throw new HttpError(422, 'Please check the highlighted fields.', { fields: result.errors });
    }
    const item = updateMenuItem(db, id, result.value);
    res.json({ item });
  });

  return router;
}
