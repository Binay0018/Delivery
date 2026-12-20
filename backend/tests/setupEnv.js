// Runs before any test module (and before src/config/env.js is imported).
// dotenv does NOT override existing process.env values, so these win over .env.
process.env.NODE_ENV = 'test';
process.env.PORT = '4000';
process.env.APP_NAME = 'BhejoDost';

// Tests drop and recreate data, so they only ever use an explicit *_test database.
process.env.MONGO_URI =
  process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/bhejodost_test';

process.env.JWT_ACCESS_SECRET =
  'test-only-access-secret-that-is-at-least-32-characters-long';
process.env.JWT_ACCESS_EXPIRES_IN = '15m';
process.env.JWT_ISSUER = 'bhejodost-api';
process.env.JWT_AUDIENCE = 'bhejodost-test-clients';
process.env.REFRESH_TOKEN_TTL_DAYS = '7';
process.env.BCRYPT_ROUNDS = '4'; // fast hashing in tests only

process.env.CORS_ORIGINS = 'http://localhost:5173,http://localhost:5174';
process.env.COOKIE_SECURE = 'false';
process.env.COOKIE_SAME_SITE = 'lax';

// Provider selections are deterministic in tests: always the no-credential
// mock/local providers unless a test builds its own provider set/config.
process.env.PAYMENT_PROVIDER = 'mock';
process.env.SMS_PROVIDER = 'mock';
process.env.ROUTING_PROVIDER = 'haversine';
process.env.GEOCODER_PROVIDER = 'local';
process.env.EMAIL_PROVIDER = 'mock';
process.env.STORAGE_PROVIDER = 'local';
process.env.PUSH_PROVIDER = 'mock';

// Redis is disabled by default so the test suite only needs MongoDB.
// Set TEST_REDIS_URL to exercise Redis manually; tests still use memory
// fallbacks unless a test explicitly calls initRedis().
process.env.REDIS_URL = process.env.TEST_REDIS_URL || '';
process.env.REDIS_REQUIRED = 'false';
process.env.REDIS_CONNECT_TIMEOUT_MS = '500';

// High limits so existing functional tests are not throttled; the limiter
// itself is tested directly with low limits in tests/rateLimit.test.js.
process.env.AUTH_RATE_LIMIT_WINDOW_SECONDS = '60';
process.env.AUTH_RATE_LIMIT_MAX = '100000';
process.env.LOCATION_RATE_LIMIT_WINDOW_SECONDS = '60';
process.env.LOCATION_RATE_LIMIT_MAX = '100000';
process.env.QUOTE_TTL_SECONDS = '900';
process.env.DISPATCH_RADIUS_KM = '15';
process.env.DISPATCH_OFFER_LIMIT = '1';
process.env.DISPATCH_OFFER_TIMEOUT_SECONDS = '20';
process.env.DISPATCH_SWEEP_INTERVAL_SECONDS = '60';
process.env.DISPATCH_PRESENCE_TTL_SECONDS = '90';
process.env.UPLOAD_DIR = 'uploads-test';

process.env.TRUST_PROXY = 'false';

// Make sure admin-seed values never leak into test behaviour.
delete process.env.ADMIN_NAME;
delete process.env.ADMIN_EMAIL;
delete process.env.ADMIN_PASSWORD;
