// Runs before any test module (and before src/config/env.js is imported).
// dotenv does NOT override existing process.env values, so these win over .env.
process.env.NODE_ENV = 'test';
process.env.PORT = '4000';

// Tests drop and recreate data, so they only ever use an explicit *_test database.
process.env.MONGO_URI =
  process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/livetrack_test';

process.env.JWT_ACCESS_SECRET =
  'test-only-access-secret-that-is-at-least-32-characters-long';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_ISSUER = 'livetrack-api';
process.env.JWT_AUDIENCE = 'livetrack-test-clients';
process.env.REFRESH_TOKEN_TTL_DAYS = '7';
process.env.BCRYPT_ROUNDS = '4'; // fast hashing in tests only

process.env.CORS_ORIGINS = 'http://localhost:5173,http://localhost:5174';
process.env.COOKIE_SECURE = 'false';
process.env.COOKIE_SAME_SITE = 'lax';

// Make sure admin-seed values never leak into test behaviour.
delete process.env.ADMIN_NAME;
delete process.env.ADMIN_EMAIL;
delete process.env.ADMIN_PASSWORD;
