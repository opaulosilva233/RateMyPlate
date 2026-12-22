import { isObjectIdOrHexString } from 'mongoose';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { User } from '../models/user.js';
import { Review } from '../models/review.js';
import { Restaurant } from '../models/restaurant.js';
import { HttpError } from './errors.js';

const profileFields = 'name username bio avatar preferences';
let pendingDeactivation = Promise.resolve();

function isOwner(request) {
  return request.auth.userId === request.params.id.toLowerCase();
}

function requireOwner(request) {
  if (!isOwner(request)) {
    throw new HttpError(403, 'FORBIDDEN', 'Só podes alterar a tua conta.');
  }
}

function userNotFound() {
  return new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');
}

export async function listUsers(_request, response) {
  const users = await User.find({ active: true }).select(profileFields).sort({ username: 1 });
  response.json(users);
}

export async function getUser(request, response) {
  const fields = isOwner(request) ? `${profileFields} email` : profileFields;
  const user = await User.findOne({ _id: request.params.id, active: true }).select(fields);
  if (!user) throw userNotFound();
  response.json(user);
}

async function checkHistoryUser(userId) {
  const user = await User.exists({ _id: userId });
  if (!user) throw userNotFound();
}

export async function listUserReviews(request, response) {
  const userId = request.params.id;
  await checkHistoryUser(userId);
  const reviews = await Review.find({ userId }).sort({ visitDate: -1, _id: -1 });
  response.json(reviews);
}

export async function listUserVisits(request, response) {
  const userId = request.params.id;
  await checkHistoryUser(userId);
  const reviews = await Review.find({ userId })
    .select('restaurantId visitDate ratings.overall')
    .sort({ visitDate: -1, _id: -1 })
    .populate('restaurantId', 'name');

  const visits = reviews.map((review) => ({
    _id: review._id,
    restaurant: review.restaurantId,
    visitDate: review.visitDate,
    rating: review.ratings.overall,
  }));
  response.json(visits);
}

export async function listUserRestaurants(request, response) {
  const userId = request.params.id;
  await checkHistoryUser(userId);
  const restaurants = await Restaurant.find({ createdBy: userId }).sort({ name: 1, _id: 1 });
  response.json(restaurants);
}

export async function updateProfile(request, response) {
  requireOwner(request);
  const { name, username, bio, preferences } = request.body ?? {};
  const favoriteCuisine = preferences?.favoriteCuisine;
  const leastFavoriteCuisine = preferences?.leastFavoriteCuisine;
  const fields = [];
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) fields.push('name');
  if (username !== undefined && (typeof username !== 'string' || !username.trim())) fields.push('username');
  if (bio !== undefined && typeof bio !== 'string') fields.push('bio');
  if (preferences !== undefined) {
    if (!isObjectIdOrHexString(favoriteCuisine)) fields.push('preferences.favoriteCuisine');
    if (!isObjectIdOrHexString(leastFavoriteCuisine)) fields.push('preferences.leastFavoriteCuisine');
  }
  if (fields.length) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Verifica os campos do pedido.', fields);
  }

  const user = await User.findOne({ _id: request.params.id, active: true });
  if (!user) throw userNotFound();
  if (name !== undefined) user.name = name;
  if (username !== undefined) user.username = username;
  if (bio !== undefined) user.bio = bio;
  if (preferences !== undefined) {
    user.preferences = { favoriteCuisine, leastFavoriteCuisine };
  }
  // Não aplicar edições se a conta tiver sido desativada entretanto.
  user.$where = { active: true };
  try {
    await user.save();
  } catch (error) {
    if (error.name === 'DocumentNotFoundError') throw userNotFound();
    throw error;
  }
  response.json(user);
}

export async function changePassword(request, response) {
  requireOwner(request);
  const { currentPassword, newPassword } = request.body ?? {};
  const fields = [];
  if (typeof currentPassword !== 'string' || !currentPassword) fields.push('currentPassword');
  if (typeof newPassword !== 'string' || newPassword.length < 12 || Buffer.byteLength(newPassword) > 1024) {
    fields.push('newPassword');
  }
  if (fields.length) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Verifica os campos da palavra-passe.', fields);
  }

  const user = await User.findOne({ _id: request.params.id, active: true }).select('+passwordHash');
  if (!user) throw userNotFound();
  const passwordMatches = await verifyPassword(currentPassword, user.passwordHash);
  if (!passwordMatches) {
    throw new HttpError(403, 'INVALID_PASSWORD', 'A palavra-passe atual está incorreta.');
  }
  const passwordHash = await hashPassword(newPassword);
  const result = await User.updateOne(
    { _id: user._id, active: true, passwordHash: user.passwordHash },
    { passwordHash },
  );
  if (!result.matchedCount) {
    throw new HttpError(409, 'CONFLICT', 'A conta foi alterada. Tenta novamente.');
  }
  response.status(204).end();
}

async function setUserInactive(userId, adminId) {
  if (adminId) {
    const admin = await User.exists({ _id: adminId, active: true, role: 'admin' });
    if (!admin) throw new HttpError(403, 'FORBIDDEN', 'Não podes desativar esta conta.');
  }

  const user = await User.findById(userId);
  if (!user) throw userNotFound();
  if (!user.active) return;

  if (user.role === 'admin') {
    const otherAdmin = await User.exists({ _id: { $ne: user._id }, active: true, role: 'admin' });
    if (!otherAdmin) {
      throw new HttpError(409, 'LAST_ADMIN', 'Não podes desativar o último administrador ativo.');
    }
  }
  await User.updateOne({ _id: user._id }, { active: false });
}

export async function deactivateUser(request, response) {
  const ownAccount = isOwner(request);
  if (!ownAccount && request.auth.role !== 'admin') {
    throw new HttpError(403, 'FORBIDDEN', 'Não podes desativar esta conta.');
  }

  const adminId = ownAccount ? null : request.auth.userId;
  // Processa uma desativação de cada vez para proteger o último admin.
  const operation = pendingDeactivation.then(() => setUserInactive(request.params.id, adminId));
  pendingDeactivation = operation.catch(() => {});
  await operation;
  response.status(204).end();
}
