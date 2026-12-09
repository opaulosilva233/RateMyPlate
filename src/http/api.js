import { Router } from 'express';
import { isDatabaseReady } from '../database.js';

export function createApiRouter() {
  const api = Router();

  api.get('/health', (_request, response) => {
    const ready = isDatabaseReady();
    response.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
      status: ready ? 'ok' : 'unavailable',
      database: ready ? 'connected' : 'disconnected',
    });
  });

  return api;
}
