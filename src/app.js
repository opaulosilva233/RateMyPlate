import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApiRouter } from './http/api.js';
import { handleError, notFound } from './http/errors.js';

import { registerPages } from './pages.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp({ jwtSecret } = {}) {
  const app = express();
  app.disable('x-powered-by');

  app.use('/api/v1', express.json({ limit: '100kb' }), createApiRouter(jwtSecret), notFound);
  registerPages(app);
  app.use(express.static(publicDirectory, { index: false }));
  app.use(notFound);
  app.use(handleError);

  return app;
}
