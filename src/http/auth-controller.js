import { isObjectIdOrHexString } from 'mongoose';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { createAccessToken } from '../auth/tokens.js';
import { User } from '../models/user.js';
import { HttpError } from './errors.js';

export async function register(request, response) {
  const { name, username, email, password, preferences = {} } = request.body ?? {};
  const favoriteCuisine = preferences?.favoriteCuisine;
  const leastFavoriteCuisine = preferences?.leastFavoriteCuisine;
  const invalidFields = [];

  if (typeof name !== 'string' || !name.trim()) invalidFields.push('name');
  if (typeof username !== 'string' || !username.trim()) invalidFields.push('username');
  if (typeof email !== 'string' || !email.trim()) invalidFields.push('email');
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024) {
    invalidFields.push('password');
  }
  if (!isObjectIdOrHexString(favoriteCuisine)) {
    invalidFields.push('preferences.favoriteCuisine');
  }
  if (!isObjectIdOrHexString(leastFavoriteCuisine)) {
    invalidFields.push('preferences.leastFavoriteCuisine');
  }
  if (invalidFields.length > 0) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Verifica os campos do pedido.', invalidFields);
  }

  const passwordHash = await hashPassword(password);

  const user = await User.create({
    name,
    username,
    email,
    passwordHash,
    role: 'user',
    preferences: { favoriteCuisine, leastFavoriteCuisine },
  });
  response.status(201).json(user);
}

export async function login(request, response, jwtSecret) {
  const { email, password } = request.body ?? {};
  const invalidCredentials = new HttpError(401, 'INVALID_CREDENTIALS', 'Email ou palavra-passe inválidos.');
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    throw invalidCredentials;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail, active: true }).select('+passwordHash');
  if (!user) throw invalidCredentials;

  const passwordMatches = await verifyPassword(password, user.passwordHash);
  if (!passwordMatches) throw invalidCredentials;

  const token = createAccessToken(user._id, jwtSecret);
  response.json({ token });
}

export async function me(request, response) {
  const user = await User.findOne({ _id: request.auth.userId, active: true });
  if (!user) throw new HttpError(401, 'UNAUTHENTICATED', 'Sessão inválida ou expirada.');
  response.json(user);
}

export function logout(_request, response) {
  response.status(204).end();
}
