import { Router } from 'express';
import { createCategoriesRouter } from '../categories/routes.js';
import { isDatabaseReady } from '../database.js';
import { createRequireAuth } from './auth.js';
import { HttpError } from './errors.js';

export function createApiRouter({ jwtSecret, requireAuth } = {}) {
  const api = Router();

  api.get('/health', (_request, response) => {
    const ready = isDatabaseReady();
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: ready ? 'connected' : 'disconnected',
    });
  });

  const authMiddleware = requireAuth
    ?? (jwtSecret ? createRequireAuth(jwtSecret) : (_request, _response, next) => {
      next(new HttpError(500, 'INTERNAL_ERROR', 'Autenticação não configurada.'));
    });

  api.use('/categories', createCategoriesRouter({ requireAuth: authMiddleware }));

  return api;
}
