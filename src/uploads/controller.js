import {
  addRestaurantImages,
  addReviewImages,
  deleteRestaurantImage,
  deleteReviewImage,
  deleteUserAvatar,
  updateUserAvatar,
} from './service.js';
import {
  parseObjectIdParam,
  validateUploadedAvatar,
  validateUploadedImages,
} from './validation.js';

export function createUploadsControllers({ uploadsDir } = {}) {
  return {
    async addRestaurantImagesController(request, response) {
      const restaurantId = parseObjectIdParam(request.params.id, 'restaurante');
      const files = validateUploadedImages(request.files);
      const result = await addRestaurantImages(restaurantId, files, uploadsDir);
      response.status(201).json(result);
    },

    async deleteRestaurantImageController(request, response) {
      const restaurantId = parseObjectIdParam(request.params.id, 'restaurante');
      const imageId = parseObjectIdParam(request.params.imageId, 'imagem');
      await deleteRestaurantImage(restaurantId, imageId, uploadsDir);
      response.sendStatus(204);
    },

    async addReviewImagesController(request, response) {
      const reviewId = parseObjectIdParam(request.params.id, 'avaliação');
      const files = validateUploadedImages(request.files);
      const result = await addReviewImages(reviewId, request.auth.userId, files, uploadsDir);
      response.status(201).json(result);
    },

    async deleteReviewImageController(request, response) {
      const reviewId = parseObjectIdParam(request.params.id, 'avaliação');
      const imageId = parseObjectIdParam(request.params.imageId, 'imagem');
      await deleteReviewImage(reviewId, imageId, request.auth, uploadsDir);
      response.sendStatus(204);
    },

    async updateUserAvatarController(request, response) {
      const userId = parseObjectIdParam(request.params.id, 'utilizador');
      const file = validateUploadedAvatar(request.file);
      const result = await updateUserAvatar(userId, request.auth.userId, file, uploadsDir);
      response.status(200).json(result);
    },

    async deleteUserAvatarController(request, response) {
      const userId = parseObjectIdParam(request.params.id, 'utilizador');
      await deleteUserAvatar(userId, request.auth.userId, uploadsDir);
      response.sendStatus(204);
    },
  };
}
