import { Router } from 'express';
import { createRequireAuth } from '../http/auth.js';
import { listMapRestaurants, listNearbyRestaurants } from './controller.js';

export function createMapRouter({ requireAuth, jwtSecret } = {}) {
  const auth = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!auth) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router do mapa.');
  }

  const router = Router();
  router.use(auth);

  router.get('/restaurants', listMapRestaurants);
  router.get('/nearby', listNearbyRestaurants);

  return router;
}
