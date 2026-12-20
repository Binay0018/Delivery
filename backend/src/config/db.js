import mongoose from 'mongoose';

/**
 * Connect Mongoose to MongoDB.
 * We call this once at process startup and reuse the global connection pool.
 */
export async function connectDb(uri) {
  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  return mongoose.connection;
}

export async function disconnectDb() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
