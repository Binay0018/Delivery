import dotenv from 'dotenv';
import { z } from 'zod';

// Loads variables from .env into process.env without overriding variables
// that already exist (important for tests, Docker, and CI).
dotenv.config({ quiet: true });

const booleanFromString = (defaultValue) =>
  z.preprocess((value) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
      if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    }
    return value;
  }, z.boolean()).default(defaultValue);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),

    MONGO_URI: z
      .string()
      .min(1)
      .refine(
        (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
        'MONGO_URI must start with mongodb:// or mongodb+srv://',
      ),

    // Access token
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_EXPIRES_IN: z
      .string()
      .regex(/^\d+[smhd]$/, 'JWT_ACCESS_EXPIRES_IN must look like 15m, 1h, or 7d')
      .default('15m'),
    JWT_ISSUER: z.string().min(1).default('livetrack-api'),
    JWT_AUDIENCE: z.string().min(1).default('livetrack-clients'),

    // Refresh token + password hashing
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

    // How long GPS pings are kept before MongoDB's TTL monitor deletes them.
    LOCATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),

    // How long in-app notifications are kept (TTL index).
    NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),

    // Redis is optional: leave REDIS_URL unset to use in-memory fallbacks.
    REDIS_URL: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z
        .string()
        .refine(
          (value) => value.startsWith('redis://') || value.startsWith('rediss://'),
          'REDIS_URL must start with redis:// or rediss://',
        )
        .optional(),
    ),
    REDIS_REQUIRED: booleanFromString(false),
    REDIS_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(3000),

    // Rate limiting (Redis-backed when available, memory fallback otherwise).
    AUTH_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100000).default(20),
    LOCATION_RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    LOCATION_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100000).default(120),

    // Cache-aside TTLs. Set to 0 to disable a cache.
    ORDER_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(3600).default(30),
    LOCATION_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(3600).default(5),

    // Set true only behind a trusted reverse proxy (correct client IPs for rate limiting).
    TRUST_PROXY: booleanFromString(false),

    // HTTP / browser security
    CORS_ORIGINS: z
      .string()
      .default('http://localhost:5173,http://localhost:5174')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    COOKIE_SECURE: booleanFromString(false),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

    // Used only by `npm run seed:admin`
    ADMIN_NAME: z.string().optional(),
    ADMIN_EMAIL: z.string().optional(),
    ADMIN_PASSWORD: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.COOKIE_SAME_SITE === 'none' && !data.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true when COOKIE_SAME_SITE is "none"',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
}

export const env = Object.freeze(parsed.data);
