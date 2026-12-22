import { isObjectIdOrHexString } from 'mongoose';
import { Wishlist } from '../models/lists.js';
import { HttpError } from './errors.js';

export async function listWishlist(request, response) {
  const entries = await Wishlist.find({ userId: request.auth.userId }).sort({ createdAt: -1 });
  response.json(entries);
}

export async function addToWishlist(request, response) {
  const { restaurantId, priority, notes } = request.body ?? {};
  const fields = [];

  if (typeof restaurantId !== 'string' || !isObjectIdOrHexString(restaurantId)) {
    fields.push('restaurantId');
  }
  if (priority !== undefined && !['low', 'medium', 'high'].includes(priority)) {
    fields.push('priority');
  }
  if (notes !== undefined && typeof notes !== 'string') {
    fields.push('notes');
  }
  if (fields.length) {
    throw new HttpError(422, 'VALIDATION_ERROR', 'Verifica os campos do pedido.', fields);
  }

  const entry = await Wishlist.create({ userId: request.auth.userId, restaurantId, priority, notes });
  response.status(201).json(entry);
}
