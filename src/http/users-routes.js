import { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { createRequireAuth } from './auth.js';
import { HttpError } from './errors.js';
import { listUsers, getUser, updateProfile, changePassword, deactivateUser } from './users-controller.js';
import { listUserReviews, listUserVisits, listUserRestaurants } from './users-controller.js';
import { listUserWishlist } from './wishlist-controller.js';

export function createUsersRouter(jwtSecret) {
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
  router.get('/', listUsers);
  router.get('/:id', getUser);
  router.get('/:id/reviews', listUserReviews);
  router.get('/:id/visits', listUserVisits);
  router.get('/:id/restaurants', listUserRestaurants);
  router.get('/:id/wishlist', listUserWishlist);
  router.put('/:id', updateProfile);
  router.patch('/:id/password', changePassword);
  router.delete('/:id', deactivateUser);
  return router;
}
