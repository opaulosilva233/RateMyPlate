import { Schema, model } from 'mongoose';
import { documentOptions } from './shared.js';

const schema = new Schema({
  name: { type: String, trim: true, required: true },
  slug: {
    type: String,
    trim: true,
    lowercase: true,
    required: true,
    match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
  },
  description: { type: String, trim: true, default: '' },
  icon: { type: String, trim: true, default: null },
}, { ...documentOptions, collection: 'categories' });

schema.index({ slug: 1 }, { unique: true });

export const Category = model('Category', schema);
