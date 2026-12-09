import { Schema, model } from 'mongoose';
import { Category } from './category.js';
import { User } from './user.js';
import { documentOptions, imageSchema, referenceTo } from './shared.js';

const pointSchema = new Schema({
  type: { type: String, enum: ['Point'], required: true, default: 'Point' },
  coordinates: {
    type: [Number],
    required: true,
    default: undefined,
    validate: {
      validator(coordinates) {
        const [longitude, latitude] = coordinates;
        return coordinates.length === 2
          && coordinates.every(Number.isFinite)
          && Math.abs(longitude) <= 180
          && Math.abs(latitude) <= 90;
      },
      message: 'Indica coordenadas válidas na ordem longitude, latitude.',
    },
  },
}, { _id: false });

const schema = new Schema({
  name: { type: String, trim: true, required: true },
  normalizedName: { type: String, required: true, select: false },
  description: { type: String, trim: true, default: '' },
  address: { type: String, trim: true, required: true },
  normalizedAddress: { type: String, required: true, select: false },
  postalCode: { type: String, trim: true },
  city: { type: String, trim: true, required: true },
  country: { type: String, trim: true, required: true },
  location: { type: pointSchema, required: true },
  categories: {
    type: [referenceTo(Category)],
    required: true,
    castNonArrays: false,
    validate: {
      validator: (ids) => ids.length > 0 && new Set(ids.map(String)).size === ids.length,
      message: 'Indica pelo menos uma categoria e evita repetições.',
    },
  },
  priceRange: { type: Number, min: 1, max: 4, validate: Number.isInteger },
  phone: { type: String, trim: true, default: null },
  website: { type: String, trim: true, default: null },
  images: [imageSchema],
  createdBy: { ...referenceTo(User, { role: 'admin', active: true }), immutable: true },
}, { ...documentOptions, collection: 'restaurants' });

function normalized(value) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/\s*([,.;])\s*/g, '$1').replace(/\s+/gu, ' ').trim();
}

schema.pre('validate', function () {
  if (this.isModified('name')) this.normalizedName = normalized(this.name ?? '');
  if (this.isModified('address')) this.normalizedAddress = normalized(this.address ?? '');
});

schema.index({ location: '2dsphere' });
schema.index({ name: 1, city: 1 });
schema.index({ categories: 1 });
schema.index({ normalizedName: 1, normalizedAddress: 1 }, { unique: true });

export const Restaurant = model('Restaurant', schema);
