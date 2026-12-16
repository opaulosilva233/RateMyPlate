import { Router } from 'express';
import { createRequireAuth } from '../http/auth.js';
import {
  listMapRestaurantsController,
  listNearbyRestaurantsController,
} from './controller.js';

export function createMapRouter({ requireAuth, jwtSecret } = {}) {
  const authMiddleware = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!authMiddleware) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router do mapa.');
  }

  const router = Router();
  router.use(authMiddleware);

  router.get('/restaurants', listMapRestaurantsController);
  router.get('/nearby', listNearbyRestaurantsController);

  return router;
}
