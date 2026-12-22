import { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { createRequireAuth } from './auth.js';
import { HttpError } from './errors.js';
import { addToWishlist, listWishlist, updateWishlistEntry, removeWishlistEntry } from './wishlist-controller.js';

export function createWishlistRouter(jwtSecret) {
  const router = Router();
  router.use(createRequireAuth(jwtSecret));
  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.param('id', (_request, _response, next, id) => {
    if (!isObjectIdOrHexString(id)) {
      return next(new HttpError(400, 'INVALID_REQUEST', 'Identificador inválido.'));
    }
    next();
  });
  router.get('/', listWishlist);
  router.post('/', addToWishlist);
  router.put('/:id', updateWishlistEntry);
  router.delete('/:id', removeWishlistEntry);
  return router;
}
