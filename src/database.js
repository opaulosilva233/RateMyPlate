import mongoose from 'mongoose';
import { models } from './models/index.js';

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all(models.map((model) => model.init()));
}

export function disconnectDatabase() {
  return mongoose.disconnect();
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1;
}
