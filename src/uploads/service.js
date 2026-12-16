import { Restaurant, Review, User } from '../models/index.js';
import { HttpError } from '../http/errors.js';
import {
  deleteStoredImage,
  deleteStoredImages,
  getDefaultUploadsDir,
  saveImageBuffer,
} from './storage.js';

function formatImage(image) {
  return {
    _id: image._id.toString(),
    url: image.url,
  };
}

async function saveValidatedImages(validatedFiles, uploadsDir) {
  const saved = [];
  try {
    for (const file of validatedFiles) {
      const stored = await saveImageBuffer(file.buffer, file.extension, uploadsDir);
      saved.push(stored);
    }
    return saved;
  } catch (error) {
    await deleteStoredImages(saved.map((item) => item.url), uploadsDir);
    throw error;
  }
}

export async function addRestaurantImages(restaurantId, validatedFiles, uploadsDir = getDefaultUploadsDir()) {
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  const savedFiles = await saveValidatedImages(validatedFiles, uploadsDir);
  const previousCount = restaurant.images.length;

  try {
    for (const file of savedFiles) {
      restaurant.images.push({ url: file.url });
    }
    await restaurant.save();
  } catch (error) {
    await deleteStoredImages(savedFiles.map((item) => item.url), uploadsDir);
    throw error;
  }

  return {
    images: restaurant.images.slice(previousCount).map(formatImage),
  };
}

export async function deleteRestaurantImage(restaurantId, imageId, uploadsDir = getDefaultUploadsDir()) {
  const restaurant = await Restaurant.findById(restaurantId);
  if (!restaurant) {
    throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');
  }

  const image = restaurant.images.id(imageId);
  if (!image) {
    throw new HttpError(404, 'NOT_FOUND', 'Imagem não encontrada.');
  }

  const imageUrl = image.url;
  image.deleteOne();
  await restaurant.save();
  await deleteStoredImage(imageUrl, uploadsDir);
}

export async function addReviewImages(reviewId, authUserId, validatedFiles, uploadsDir = getDefaultUploadsDir()) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new HttpError(404, 'NOT_FOUND', 'Avaliação não encontrada.');
  }

  if (review.userId.toString() !== authUserId) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas o autor da avaliação pode adicionar imagens.');
  }

  const savedFiles = await saveValidatedImages(validatedFiles, uploadsDir);
  const previousCount = review.images.length;

  try {
    for (const file of savedFiles) {
      review.images.push({ url: file.url });
    }
    await review.save();
  } catch (error) {
    await deleteStoredImages(savedFiles.map((item) => item.url), uploadsDir);
    throw error;
  }

  return {
    images: review.images.slice(previousCount).map(formatImage),
  };
}

export async function deleteReviewImage(reviewId, imageId, auth, uploadsDir = getDefaultUploadsDir()) {
  const review = await Review.findById(reviewId);
  if (!review) {
    throw new HttpError(404, 'NOT_FOUND', 'Avaliação não encontrada.');
  }

  const isAuthor = review.userId.toString() === auth.userId;
  const isAdmin = auth.role === 'admin';
  if (!isAuthor && !isAdmin) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas o autor da avaliação ou um administrador podem remover esta imagem.');
  }

  const image = review.images.id(imageId);
  if (!image) {
    throw new HttpError(404, 'NOT_FOUND', 'Imagem não encontrada.');
  }

  const imageUrl = image.url;
  image.deleteOne();
  await review.save();
  await deleteStoredImage(imageUrl, uploadsDir);
}

export async function updateUserAvatar(userId, authUserId, validatedFile, uploadsDir = getDefaultUploadsDir()) {
  if (userId.toString() !== authUserId) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas podes atualizar o teu próprio avatar.');
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');
  }

  const previousAvatar = user.avatar;
  const saved = await saveImageBuffer(validatedFile.buffer, validatedFile.extension, uploadsDir);

  try {
    user.avatar = saved.url;
    await user.save();
  } catch (error) {
    await deleteStoredImage(saved.url, uploadsDir);
    throw error;
  }

  if (previousAvatar && previousAvatar !== saved.url) {
    await deleteStoredImage(previousAvatar, uploadsDir);
  }

  return {
    avatar: user.avatar,
  };
}

export async function deleteUserAvatar(userId, authUserId, uploadsDir = getDefaultUploadsDir()) {
  if (userId.toString() !== authUserId) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas podes eliminar o teu próprio avatar.');
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');
  }

  if (!user.avatar) {
    return;
  }

  const previousAvatar = user.avatar;
  user.avatar = null;
  await user.save();
  await deleteStoredImage(previousAvatar, uploadsDir);
}
