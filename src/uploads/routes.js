import { Router } from 'express';
import { createRequireAuth, requireAdmin as defaultRequireAdmin } from '../http/auth.js';
import {
  addRestaurantImages,
  addReviewImages,
  deleteRestaurantImage,
  deleteReviewImage,
  deleteUserAvatar,
  updateUserAvatar,
} from './controller.js';
import { createUploadMiddleware } from './storage.js';

export function createUploadsRouter({
  requireAuth,
  requireAdmin = defaultRequireAdmin,
  jwtSecret,
  maxFiles,
  maxFileSizeBytes,
} = {}) {
  const auth = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!auth) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router de uploads.');
  }

  const uploadImages = createUploadMiddleware({ field: 'images', multiple: true, maxFiles, maxFileSizeBytes });
  const uploadAvatar = createUploadMiddleware({ field: 'avatar', multiple: false, maxFileSizeBytes });

  const router = Router();

  // Imagens de restaurantes (apenas admin)
  router.post('/restaurants/:id/images', auth, requireAdmin, uploadImages, addRestaurantImages);
  router.delete('/restaurants/:id/images/:imageId', auth, requireAdmin, deleteRestaurantImage);

  // Imagens de avaliações (adicionar: autor; remover: autor ou admin)
  router.post('/reviews/:id/images', auth, uploadImages, addReviewImages);
  router.delete('/reviews/:id/images/:imageId', auth, deleteReviewImage);

  // Avatar do utilizador (apenas o próprio)
  router.post('/users/:id/avatar', auth, uploadAvatar, updateUserAvatar);
  router.delete('/users/:id/avatar', auth, deleteUserAvatar);

  return router;
}
