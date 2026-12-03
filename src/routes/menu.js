import { Router } from 'express';
import { getMenu } from '../services/menu-service.js';

/** Public menu: GET /api/menu → { categories, items } */
export function createMenuRouter({ db }) {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(getMenu(db));
  });

  return router;
}
