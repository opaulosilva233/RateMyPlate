import { Schema, model } from 'mongoose';
import { Category } from './category.js';
import { documentOptions, referenceTo } from './shared.js';

export const userRoles = Object.freeze(['user', 'admin']);

const preferencesSchema = new Schema({
  favoriteCuisine: referenceTo(Category),
  leastFavoriteCuisine: referenceTo(Category),
}, { _id: false });

const schema = new Schema({
  username: { type: String, trim: true, lowercase: true, required: true },
  name: { type: String, trim: true, required: true },
  email: {
    type: String,
    trim: true,
    lowercase: true,
    required: true,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  },
  passwordHash: { type: String, required: true, select: false },
  avatar: { type: String, trim: true, default: null },
  bio: { type: String, trim: true, default: '' },
  role: { type: String, enum: userRoles, required: true, default: 'user' },
  active: { type: Boolean, required: true, default: true },
  preferences: { type: preferencesSchema, required: true },
}, {
  ...documentOptions,
  collection: 'users',
  toJSON: {
    transform(_document, result) {
      delete result.passwordHash;
      return result;
    },
  },
});

schema.pre('validate', function () {
  const favorite = this.preferences?.favoriteCuisine;
  if (favorite?.equals(this.preferences.leastFavoriteCuisine)) {
    this.invalidate('preferences.leastFavoriteCuisine', 'Escolhe duas cozinhas diferentes.');
  }
});

schema.index({ email: 1 }, { unique: true });
schema.index({ username: 1 }, { unique: true });

export const User = model('User', schema);
