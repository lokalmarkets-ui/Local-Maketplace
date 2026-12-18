import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDatabase() {
  mongoose.set('sanitizeFilter', true);
  await mongoose.connect(env.MONGODB_URI, {
    autoIndex: env.NODE_ENV !== 'production',
    serverSelectionTimeoutMS: 10000,
  });
  if (env.NODE_ENV === 'production') {
    await Promise.all(Object.values(mongoose.models).map((Model) => Model.createIndexes()));
  }
}
