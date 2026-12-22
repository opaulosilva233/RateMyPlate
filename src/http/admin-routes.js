import { Router } from 'express';
import { isObjectIdOrHexString } from 'mongoose';
import { listAccounts, updateRole, updateStatus } from './admin-controller.js';
import { createRequireAuth, requireAdmin } from './auth.js';
import { HttpError } from './errors.js';

export function createAdminRouter(jwtSecret) {
  const router = Router();
  router.use(createRequireAuth(jwtSecret), requireAdmin);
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

  router.get('/users', listAccounts);
  router.patch('/users/:id/status', updateStatus);
  router.patch('/users/:id/role', updateRole);
  return router;
}
