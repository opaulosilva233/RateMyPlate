import { Router } from 'express';
import { createRequireAuth, requireAdmin as defaultRequireAdmin } from '../http/auth.js';
import { createUploadsControllers } from './controller.js';
import { createAvatarUploadMiddleware, createImagesUploadMiddleware } from './validation.js';

export function createUploadsRouter({
  requireAuth,
  requireAdmin = defaultRequireAdmin,
  jwtSecret,
  uploadsDir,
  maxFiles,
  maxFileSizeBytes,
} = {}) {
  const authMiddleware = requireAuth ?? (jwtSecret ? createRequireAuth(jwtSecret) : null);
  if (!authMiddleware) {
    throw new Error('Fornece "requireAuth" ou "jwtSecret" para criar o router de uploads.');
  }

  const controllers = createUploadsControllers({ uploadsDir });
  const uploadImages = createImagesUploadMiddleware({ maxFiles, maxFileSizeBytes });
  const uploadAvatar = createAvatarUploadMiddleware({ maxFileSizeBytes });

  const router = Router();

  router.post(
    '/restaurants/:id/images',
    authMiddleware,
    requireAdmin,
    uploadImages,
    controllers.addRestaurantImagesController,
  );
  router.delete(
    '/restaurants/:id/images/:imageId',
    authMiddleware,
    requireAdmin,
    controllers.deleteRestaurantImageController,
  );

  router.post(
    '/reviews/:id/images',
    authMiddleware,
    uploadImages,
    controllers.addReviewImagesController,
  );
  router.delete(
    '/reviews/:id/images/:imageId',
    authMiddleware,
    controllers.deleteReviewImageController,
  );

  router.post(
    '/users/:id/avatar',
    authMiddleware,
    uploadAvatar,
    controllers.updateUserAvatarController,
  );
  router.delete(
    '/users/:id/avatar',
    authMiddleware,
    controllers.deleteUserAvatarController,
  );

  return router;
}
