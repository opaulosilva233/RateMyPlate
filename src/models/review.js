import { Schema, model } from 'mongoose';
import { User } from './user.js';
import { Restaurant } from './restaurant.js';
import { documentOptions, imageSchema, referenceTo } from './shared.js';

const score = { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger };
const ratingsSchema = new Schema({
  food: score,
  service: score,
  atmosphere: score,
  valueForMoney: score,
  overall: score,
}, { _id: false });

const schema = new Schema({
  restaurantId: { ...referenceTo(Restaurant), immutable: true },
  userId: { ...referenceTo(User), immutable: true },
  visitDate: { type: Date, required: true },
  mealType: { type: String, trim: true },
  ratings: { type: ratingsSchema, required: true },
  pricePerPerson: {
    type: Schema.Types.Decimal128,
    validate: {
      validator: (value) => {
        if (value == null) return true;
        const price = Number(value.toString());
        return Number.isFinite(price) && price >= 0;
      },
      message: 'Indica um preço finito e não negativo.',
    },
  },
  dishes: [{ type: String, trim: true }],
  comment: { type: String, trim: true, default: '' },
  wouldReturn: Boolean,
  images: [imageSchema],
}, {
  ...documentOptions,
  collection: 'reviews',
  toJSON: {
    transform(_document, result) {
      if (result.pricePerPerson != null) result.pricePerPerson = result.pricePerPerson.toString();
      return result;
    },
  },
});

schema.index({ restaurantId: 1, visitDate: -1 });
schema.index({ userId: 1, visitDate: -1 });

export const Review = model('Review', schema);
