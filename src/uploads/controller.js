import { isObjectIdOrHexString } from 'mongoose';
import { Restaurant, Review, User } from '../models/index.js';
import { HttpError } from '../http/errors.js';
import {
  deleteStoredImage,
  deleteStoredImages,
  getDefaultUploadsDir,
  saveImage,
  validateImageFile,
} from './storage.js';

function checkId(id, nome) {
  if (!isObjectIdOrHexString(id)) {
    throw new HttpError(400, 'INVALID_REQUEST', `Identificador de ${nome} inválido.`);
  }
}

function getUploadsDir(req) {
  return req.app?.locals?.uploadsDir ?? getDefaultUploadsDir();
}

// Guarda várias imagens validadas; se alguma falhar, apaga as que já tinham sido gravadas
async function saveAllImages(files, uploadsDir) {
  const urls = [];
  try {
    for (const file of files) {
      urls.push(await saveImage(file.buffer, file.ext, uploadsDir));
    }
    return urls;
  } catch (error) {
    await deleteStoredImages(urls, uploadsDir);
    throw error;
  }
}

// POST /api/v1/restaurants/:id/images (apenas admin)
export async function addRestaurantImages(req, res) {
  const { id } = req.params;
  checkId(id, 'restaurante');

  if (!req.files || req.files.length === 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Envia pelo menos uma imagem no campo "images".');
  }
  const validated = req.files.map(validateImageFile);

  const restaurant = await Restaurant.findById(id);
  if (!restaurant) throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');

  const uploadsDir = getUploadsDir(req);
  const urls = await saveAllImages(validated, uploadsDir);
  const startIndex = restaurant.images.length;

  try {
    for (const url of urls) restaurant.images.push({ url });
    await restaurant.save();
  } catch (error) {
    await deleteStoredImages(urls, uploadsDir);
    throw error;
  }

  res.status(201).json({ images: restaurant.images.slice(startIndex) });
}

// DELETE /api/v1/restaurants/:id/images/:imageId (apenas admin)
export async function deleteRestaurantImage(req, res) {
  const { id, imageId } = req.params;
  checkId(id, 'restaurante');
  checkId(imageId, 'imagem');

  const restaurant = await Restaurant.findById(id);
  if (!restaurant) throw new HttpError(404, 'NOT_FOUND', 'Restaurante não encontrado.');

  const image = restaurant.images.id(imageId);
  if (!image) throw new HttpError(404, 'NOT_FOUND', 'Imagem não encontrada.');

  const url = image.url;
  image.deleteOne();
  await restaurant.save();
  await deleteStoredImage(url, getUploadsDir(req));

  res.sendStatus(204);
}

// POST /api/v1/reviews/:id/images (apenas autor da avaliação)
export async function addReviewImages(req, res) {
  const { id } = req.params;
  checkId(id, 'avaliação');

  if (!req.files || req.files.length === 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Envia pelo menos uma imagem no campo "images".');
  }
  const validated = req.files.map(validateImageFile);

  const review = await Review.findById(id);
  if (!review) throw new HttpError(404, 'NOT_FOUND', 'Avaliação não encontrada.');

  if (review.userId.toString() !== req.auth.userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas o autor da avaliação pode adicionar imagens.');
  }

  const uploadsDir = getUploadsDir(req);
  const urls = await saveAllImages(validated, uploadsDir);
  const startIndex = review.images.length;

  try {
    for (const url of urls) review.images.push({ url });
    await review.save();
  } catch (error) {
    await deleteStoredImages(urls, uploadsDir);
    throw error;
  }

  res.status(201).json({ images: review.images.slice(startIndex) });
}

// DELETE /api/v1/reviews/:id/images/:imageId (autor da avaliação ou admin)
export async function deleteReviewImage(req, res) {
  const { id, imageId } = req.params;
  checkId(id, 'avaliação');
  checkId(imageId, 'imagem');

  const review = await Review.findById(id);
  if (!review) throw new HttpError(404, 'NOT_FOUND', 'Avaliação não encontrada.');

  const isAuthor = review.userId.toString() === req.auth.userId;
  const isAdmin = req.auth.role === 'admin';
  if (!isAuthor && !isAdmin) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas o autor ou um administrador podem remover esta imagem.');
  }

  const image = review.images.id(imageId);
  if (!image) throw new HttpError(404, 'NOT_FOUND', 'Imagem não encontrada.');

  const url = image.url;
  image.deleteOne();
  await review.save();
  await deleteStoredImage(url, getUploadsDir(req));

  res.sendStatus(204);
}

// POST /api/v1/users/:id/avatar (apenas o próprio utilizador)
export async function updateUserAvatar(req, res) {
  const { id } = req.params;
  checkId(id, 'utilizador');

  if (id !== req.auth.userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas podes atualizar o teu próprio avatar.');
  }
  if (!req.file) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Envia uma imagem no campo "avatar".');
  }
  const validated = validateImageFile(req.file);

  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');

  const uploadsDir = getUploadsDir(req);
  const oldAvatar = user.avatar;
  const newUrl = await saveImage(validated.buffer, validated.ext, uploadsDir);

  try {
    user.avatar = newUrl;
    await user.save();
  } catch (error) {
    await deleteStoredImage(newUrl, uploadsDir);
    throw error;
  }

  // Limpa o ficheiro do avatar antigo depois de gravar o novo
  if (oldAvatar && oldAvatar !== newUrl) {
    await deleteStoredImage(oldAvatar, uploadsDir);
  }

  res.status(200).json({ avatar: user.avatar });
}

// DELETE /api/v1/users/:id/avatar (apenas o próprio utilizador; idempotente se já for null)
export async function deleteUserAvatar(req, res) {
  const { id } = req.params;
  checkId(id, 'utilizador');

  if (id !== req.auth.userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Apenas podes eliminar o teu próprio avatar.');
  }

  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');

  // Se já não tiver avatar, responde 204 sem erro
  if (!user.avatar) return res.sendStatus(204);

  const oldAvatar = user.avatar;
  user.avatar = null;
  await user.save();
  await deleteStoredImage(oldAvatar, getUploadsDir(req));

  res.sendStatus(204);
}
