import { Router } from 'express';
import { createRequireAuth } from './auth.js';
import { register, login, me, logout } from './auth-controller.js';

export function createAuthRouter(jwtSecret) {
  const router = Router();
  const requireAuth = createRequireAuth(jwtSecret);

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/register', register);
  router.post('/login', (request, response) => login(request, response, jwtSecret));
  router.get('/me', requireAuth, me);
  router.post('/logout', requireAuth, logout);

  return router;
}
