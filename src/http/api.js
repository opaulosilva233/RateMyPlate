import { Router } from 'express';
import { isDatabaseReady } from '../database.js';
import { createUploadsRouter } from '../uploads/routes.js';
import { createRequireAuth } from './auth.js';
import { HttpError } from './errors.js';

export function createApiRouter({ jwtSecret, requireAuth, uploadsDir, maxFiles, maxFileSizeBytes } = {}) {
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

  api.use(createUploadsRouter({
    requireAuth: authMiddleware,
    uploadsDir,
    maxFiles,
    maxFileSizeBytes,
  }));

  return api;
}
