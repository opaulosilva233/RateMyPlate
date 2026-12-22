import { Router } from 'express';
import { createRequireAuth } from './auth.js';
import { addToWishlist, listWishlist } from './wishlist-controller.js';

export function createWishlistRouter(jwtSecret) {
  const router = Router();
  router.use(createRequireAuth(jwtSecret));
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.get('/', listWishlist);
  router.post('/', addToWishlist);
  return router;
}
