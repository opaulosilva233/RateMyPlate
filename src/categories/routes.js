import { Router } from 'express';
import { createRequireAuth, requireAdmin as defaultRequireAdmin } from '../http/auth.js';
import {
  createCategory,
  deleteCategory,
  getCategory,
  listCategories,
  updateCategory,
} from './controller.js';

export function createCategoriesRouter({
  requireAuth,
  requireAdmin = defaultRequireAdmin,
  jwtSecret,
} = {}) {
  const auth = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!auth) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router de categorias.');
  }

  const router = Router();

  // Público (necessário antes do registo)
  router.get('/', listCategories);

  // Autenticado
  router.get('/:id', auth, getCategory);

  // Apenas administrador
  router.post('/', auth, requireAdmin, createCategory);
  router.put('/:id', auth, requireAdmin, updateCategory);
  router.delete('/:id', auth, requireAdmin, deleteCategory);

  return router;
}
