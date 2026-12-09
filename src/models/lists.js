import { Schema, model } from 'mongoose';
import { User } from './user.js';
import { Restaurant } from './restaurant.js';
import { documentOptions, referenceTo } from './shared.js';

const entry = {
  userId: { ...referenceTo(User), immutable: true },
  restaurantId: { ...referenceTo(Restaurant), immutable: true },
};

const favoritesSchema = new Schema(entry, {
  ...documentOptions,
  collection: 'favorites',
  timestamps: { updatedAt: false },
});
favoritesSchema.index({ userId: 1, restaurantId: 1 }, { unique: true });

const wishlistSchema = new Schema({
  ...entry,
  priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
  notes: { type: String, trim: true, default: '' },
}, { ...documentOptions, collection: 'wishlist' });
wishlistSchema.index({ userId: 1, restaurantId: 1 }, { unique: true });

export const Favorite = model('Favorite', favoritesSchema);
export const Wishlist = model('Wishlist', wishlistSchema);
