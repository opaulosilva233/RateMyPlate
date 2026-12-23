import { Router } from 'express';
import { isDatabaseReady } from '../database.js';
import { Category } from '../models/category.js';
import { createAdminRouter } from './admin-routes.js';
import { createAuthRouter } from './auth-routes.js';
import { createUsersRouter } from './users-routes.js';
import { createReviewsRouter } from './reviews-routes.js';
import { HttpError } from './errors.js';

export function createApiRouter(jwtSecret) {
  const api = Router();

  api.get('/health', (_request, response) => {
    const ready = isDatabaseReady();
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: ready ? 'connected' : 'disconnected',
    });
  });

  api.get('/categories', async (_request, response) => {
    if (!isDatabaseReady()) {
      throw new HttpError(503, 'DATABASE_UNAVAILABLE', 'A base de dados está indisponível.');
    }
    response.json(await Category.find().sort({ name: 1 }));
  });
  if (jwtSecret) {
    api.use('/auth', createAuthRouter(jwtSecret));
    api.use('/users', createUsersRouter(jwtSecret));
    api.use('/admin', createAdminRouter(jwtSecret));
    api.use('/reviews', createReviewsRouter(jwtSecret));
  }

  return api;
}
