import { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { createRequireAuth } from './auth.js';
import { HttpError } from './errors.js';
import {
  createReview,
  listReviews,
  getReview,
  updateReview,
  deleteReview,
} from './reviews-controller.js';

export function createReviewsRouter(jwtSecret) {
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

  router.post('/', createReview);
  router.get('/', listReviews);
  router.get('/:id', getReview);
  router.put('/:id', updateReview);
  router.delete('/:id', deleteReview);

  return router;
}
