import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApiRouter } from './http/api.js';
import { handleError, notFound } from './http/errors.js';
import { getDefaultUploadsDir } from './uploads/storage.js';

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp(config = {}) {
  const app = express();
  app.disable('x-powered-by');

  const uploadsDirectory = config.uploadsDir ?? getDefaultUploadsDir();
  app.locals.uploadsDir = uploadsDirectory;

  app.use('/api/v1', express.json({ limit: '100kb' }), createApiRouter(config), notFound);
  app.use('/uploads', express.static(uploadsDirectory, { dotfiles: 'deny', index: false }));
  app.use(express.static(publicDirectory));
  app.use(notFound);
  app.use(handleError);

  return app;
}
