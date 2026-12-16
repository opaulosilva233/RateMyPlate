import { Router } from 'express';
import { createRequireAuth, requireAdmin as defaultRequireAdmin } from '../http/auth.js';
import {
  createRestaurantController,
  deleteRestaurantController,
  getRestaurantController,
  listRestaurantReviewsController,
  listRestaurantsController,
  updateRestaurantController,
} from './controller.js';

export function createRestaurantsRouter({
  requireAuth,
  requireAdmin = defaultRequireAdmin,
  jwtSecret,
} = {}) {
  const authMiddleware = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!authMiddleware) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router de restaurantes.');
  }

  const router = Router();
  router.use(authMiddleware);

  router.get('/', listRestaurantsController);
  router.get('/:id', getRestaurantController);
  router.post('/', requireAdmin, createRestaurantController);
  router.put('/:id', requireAdmin, updateRestaurantController);
  router.delete('/:id', requireAdmin, deleteRestaurantController);
  router.get('/:id/reviews', listRestaurantReviewsController);

  return router;
}
