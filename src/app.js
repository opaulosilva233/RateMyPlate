import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApiRouter } from './http/api.js';
import { handleError, notFound } from './http/errors.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp(config = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use('/api/v1', express.json({ limit: '100kb' }), createApiRouter(config), notFound);
  app.use(express.static(publicDirectory));
  app.use(notFound);
  app.use(handleError);

  return app;
}
