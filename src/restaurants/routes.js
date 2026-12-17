import { Router } from 'express';
import { createRequireAuth, requireAdmin as defaultRequireAdmin } from '../http/auth.js';
import {
  createRestaurant,
  deleteRestaurant,
  getRestaurant,
  listRestaurantReviews,
  listRestaurants,
  updateRestaurant,
} from './controller.js';

export function createRestaurantsRouter({
  requireAuth,
  requireAdmin = defaultRequireAdmin,
  jwtSecret,
} = {}) {
  const auth = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!auth) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router de restaurantes.');
  }

  const router = Router();
  router.use(auth);

  // Consulta (qualquer membro ativo)
  router.get('/', listRestaurants);
  router.get('/:id', getRestaurant);
  router.get('/:id/reviews', listRestaurantReviews);

  // Gestão (apenas administrador)
  router.post('/', requireAdmin, createRestaurant);
  router.put('/:id', requireAdmin, updateRestaurant);
  router.delete('/:id', requireAdmin, deleteRestaurant);

  return router;
}
