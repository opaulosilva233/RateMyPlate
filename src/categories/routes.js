import { Router } from 'express';
import { createRequireAuth, requireAdmin as defaultRequireAdmin } from '../http/auth.js';
import {
  createCategoryController,
  deleteCategoryController,
  getCategoryController,
  listCategoriesController,
  updateCategoryController,
} from './controller.js';

export function createCategoriesRouter({
  requireAuth,
  requireAdmin = defaultRequireAdmin,
  jwtSecret,
} = {}) {
  const authMiddleware = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!authMiddleware) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router de categorias.');
  }

  const router = Router();

  router.get('/', listCategoriesController);
  router.get('/:id', authMiddleware, getCategoryController);
  router.post('/', authMiddleware, requireAdmin, createCategoryController);
  router.put('/:id', authMiddleware, requireAdmin, updateCategoryController);
  router.delete('/:id', authMiddleware, requireAdmin, deleteCategoryController);

  return router;
}
