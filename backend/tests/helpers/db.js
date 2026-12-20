import mongoose from 'mongoose';
import { connectDb, disconnectDb } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { clearCache } from '../../src/services/cache.service.js';
import { clearRateLimits } from '../../src/services/rateLimit.service.js';

function assertSafeTestDatabase() {
  if (env.NODE_ENV !== 'test') {
    throw new Error('Refusing to reset the database outside NODE_ENV=test');
  }

  if (!/_test$/.test(mongoose.connection.name)) {
    throw new Error(
      `Refusing to reset database "${mongoose.connection.name}": test database name must end with "_test"`,
    );
  }
}

export async function connectTestDb() {
  if (env.NODE_ENV !== 'test') {
    throw new Error('Tests must run with NODE_ENV=test');
  }

  await connectDb(env.MONGO_URI);
  assertSafeTestDatabase();

  // Start every test file from a clean database...
  await mongoose.connection.dropDatabase();

  // ...then rebuild indexes (unique email, unique tokenHash, TTL, etc.).
  await Promise.all(
    Object.values(mongoose.models).map((model) => model.syncIndexes()),
  );
}

export async function clearTestDb() {
  assertSafeTestDatabase();

  const { collections } = mongoose.connection;
  await Promise.all([
    ...Object.values(collections).map((collection) => collection.deleteMany({})),
    clearCache(),
    clearRateLimits(),
  ]);
}

export async function disconnectTestDb() {
  assertSafeTestDatabase();
  await mongoose.connection.dropDatabase();
  await disconnectDb();
}
