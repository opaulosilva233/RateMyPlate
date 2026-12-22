import { isObjectIdOrHexString } from 'mongoose';
import { Wishlist } from '../models/lists.js';
import { User } from '../models/user.js';
import { HttpError } from './errors.js';

async function findWishlist(userId) {
  const entries = await Wishlist.find({ userId })
    .sort({ createdAt: -1, _id: -1 })
    .populate({
      path: 'restaurantId',
      select: 'name',
      transform: (restaurant, id) => restaurant ?? { _id: id },
    })
    .lean();

  return entries.map(({ restaurantId, ...entry }) => ({
    ...entry,
    restaurantId: restaurantId?._id ?? null,
    restaurantName: restaurantId?.name ?? null,
  }));
}

export async function listWishlist(request, response) {
  response.json(await findWishlist(request.auth.userId));
}

export async function listUserWishlist(request, response) {
  const userId = request.params.id;
  if (!await User.exists({ _id: userId, active: true })) {
    throw new HttpError(404, 'NOT_FOUND', 'Utilizador não encontrado.');
  }
  response.json(await findWishlist(userId));
}

function validateDetails({ priority, notes }, fields = []) {
  if (priority !== undefined && !['low', 'medium', 'high'].includes(priority)) {
    fields.push('priority');
  }
  if (notes !== undefined && typeof notes !== 'string') {
    fields.push('notes');
  }
  if (fields.length) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Verifica os campos do pedido.', fields);
  }
}

async function findOwnedEntry(request) {
  const entry = await Wishlist.findById(request.params.id);
  if (!entry) throw new HttpError(404, 'NOT_FOUND', 'Entrada da wishlist não encontrada.');
  if (entry.userId.toString() !== request.auth.userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Só podes alterar a tua wishlist.');
  }
  return entry;
}

export async function addToWishlist(request, response) {
  const { restaurantId, priority, notes } = request.body ?? {};
  const fields = [];
  if (typeof restaurantId !== 'string' || !isObjectIdOrHexString(restaurantId)) {
    fields.push('restaurantId');
  }
  validateDetails({ priority, notes }, fields);

  const entry = await Wishlist.create({ userId: request.auth.userId, restaurantId, priority, notes });
  response.status(201).json(entry);
}

export async function updateWishlistEntry(request, response) {
  const entry = await findOwnedEntry(request);
  const { priority, notes } = request.body ?? {};
  if (priority === undefined && notes === undefined) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Indica a prioridade ou as notas.', ['priority', 'notes']);
  }
  validateDetails({ priority, notes });
  if (priority !== undefined) entry.priority = priority;
  if (notes !== undefined) entry.notes = notes;
  await entry.save();
  response.json(entry);
}

export async function removeWishlistEntry(request, response) {
  const entry = await findOwnedEntry(request);
  await entry.deleteOne();
  response.status(204).end();
}
