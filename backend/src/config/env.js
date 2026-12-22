import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';
import {
  findMissingProviderCredentials,
  PROVIDER_DEFINITIONS,
} from '../providers/definitions.js';

// Always resolve backend/.env relative to this file so the API behaves the
// same when started from the repo root (`npm run dev:backend`) or backend/.
const envFilePath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../.env',
);

// Loads variables into process.env without overriding variables that already
// exist (important for tests, Docker, and CI).
dotenv.config({ path: envFilePath, quiet: true });

const blankToUndefined = (value) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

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

const optionalString = z.preprocess(blankToUndefined, z.string().trim().optional());

const optionalHttpUrl = (label, defaultValue) =>
  z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .refine(
        (value) => /^https?:\/\//i.test(value),
        `${label} must start with http:// or https://`,
      )
      .default(defaultValue),
  );

const optionalPort = z.preprocess(
  blankToUndefined,
  z.coerce.number().int().min(1).max(65535).optional(),
);

// Provider selectors are generated from the catalog so adding a provider
// automatically adds its env var to validation.
const providerSelectionFields = Object.fromEntries(
  Object.values(PROVIDER_DEFINITIONS).map((definition) => [
    definition.envVar,
    z.preprocess(
      blankToUndefined,
      z
        .enum(Object.keys(definition.choices), {
          error: `${definition.envVar} must be one of: ${Object.keys(definition.choices).join(', ')}`,
        })
        .default(definition.defaultValue),
    ),
  ]),
);

// Every credential name referenced by a real provider is accepted as an
// optional string; the superRefine below requires the ones that matter when
// that real provider is selected.
const providerCredentialNames = new Set(
  Object.values(PROVIDER_DEFINITIONS).flatMap((definition) =>
    Object.values(definition.choices).flatMap((choice) => choice.requiredEnv || []),
  ),
);

const providerCredentialFields = Object.fromEntries(
  [...providerCredentialNames].map((name) => [name, optionalString]),
);

providerCredentialFields.SMTP_PORT = optionalPort;

export const DEV_CORS_ORIGINS = Object.freeze([
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:5175',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5174',
  'http://127.0.0.1:5175',
]);

// Matches RFC-1918 private LAN IPv4 addresses on the local Vite dev ports so
// opening any "Network:" URL printed by Vite works in development without
// failing CORS. Never enabled in production or test.
const DEV_LAN_ORIGIN_RE =
  /^http:\/\/(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}):(?:5173|5174|5175)$/;

export function isCorsOriginAllowed(origin, runtimeEnv = env) {
  if (!origin) return true;
  if (runtimeEnv.CORS_ORIGINS.includes(origin)) return true;
  if (runtimeEnv.NODE_ENV !== 'production' && DEV_CORS_ORIGINS.includes(origin)) {
    return true;
  }
  if (runtimeEnv.NODE_ENV === 'development' && DEV_LAN_ORIGIN_RE.test(origin)) {
    return true;
  }
  return false;
}

const parseCorsOrigins = (value) =>
  value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

export function validateEnv(input) {
  const parsed = envSchema.safeParse(input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return Object.freeze(applyRuntimeDefaults(parsed.data));
}

function applyRuntimeDefaults(data) {
  const envData = { ...data };
  if (envData.CORS_ORIGINS === undefined) {
    // Localhost Vite defaults are development/test conveniences only. In
    // production an unset allow-list stays empty instead of silently trusting
    // localhost origins.
    envData.CORS_ORIGINS = envData.NODE_ENV === 'production' ? [] : [...DEV_CORS_ORIGINS];
  }
  return envData;
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),

    // Branding: the single display-name source for the backend.
    APP_NAME: z.string().trim().min(1).max(60).default('BhejoDost'),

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
    JWT_ISSUER: z.string().min(1).default('bhejodost-api'),
    JWT_AUDIENCE: z.string().min(1).default('bhejodost-clients'),

    // Refresh token + password hashing
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

    // How long GPS pings are kept before MongoDB's TTL monitor deletes them.
    LOCATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),

    // How long in-app notifications are kept (TTL index).
    NOTIFICATION_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),

    // Redis is optional: leave REDIS_URL unset to use in-memory fallbacks.
    REDIS_URL: z.preprocess(
      blankToUndefined,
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

    // Fare quotes are single-use and expire quickly so prices cannot go stale.
    QUOTE_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(900),

    // Driver dispatch: nearest-driver search radius, wave size, offer timeout,
    // timeout sweeper cadence, and how fresh a driver's GPS heartbeat must be.
    DISPATCH_RADIUS_KM: z.coerce.number().min(0.5).max(200).default(8),
    DISPATCH_OFFER_LIMIT: z.coerce.number().int().min(1).max(20).default(1),
    DISPATCH_OFFER_TIMEOUT_SECONDS: z.coerce.number().int().min(3).max(300).default(20),
    DISPATCH_SWEEP_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(60).default(5),
    DISPATCH_PRESENCE_TTL_SECONDS: z.coerce.number().int().min(10).max(600).default(90),

    // Local storage provider root. Relative paths resolve against backend/.
    UPLOAD_DIR: z.string().trim().min(1).max(300).default('uploads'),

    // OTP/geofence/safety controls (Phase 3a)
    OTP_SECRET: z.preprocess(blankToUndefined, z.string().min(16).max(200).optional()),
    GEOFENCE_RADIUS_METERS: z.coerce.number().int().min(20).max(5000).default(300),
    MAX_PLAUSIBLE_SPEED_KPH: z.coerce.number().int().min(10).max(400).default(120),

    // Payments / ledger (Phase 3b)
    PAYMENT_WEBHOOK_SECRET: z.preprocess(blankToUndefined, z.string().min(16).max(300).optional()),
    PAYMENT_CURRENCY: z.string().trim().toUpperCase().default('INR'),
    COMMISSION_PERCENT: z.coerce.number().min(0).max(100).default(20),
    CANCELLATION_FEE_RUPEES: z.coerce.number().int().min(0).max(100000).default(30),
    ALLOW_MOCK_PAYMENTS: booleanFromString(false),
    VEHICLE_TYPE_OVERRIDE_TTL_SECONDS: z.coerce.number().int().min(5).max(3600).default(30),

    // Set true only behind a trusted reverse proxy (correct client IPs for rate limiting).
    TRUST_PROXY: booleanFromString(false),

    // HTTP / browser security
    CORS_ORIGINS: z.preprocess(
      blankToUndefined,
      z.string().transform(parseCorsOrigins).optional(),
    ),
    COOKIE_SECURE: booleanFromString(false),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

    // Provider framework: selectors + credential/base-URL fields.
    ...providerSelectionFields,
    ...providerCredentialFields,
    OSRM_BASE_URL: optionalHttpUrl('OSRM_BASE_URL', 'https://router.project-osrm.org'),
    NOMINATIM_BASE_URL: optionalHttpUrl(
      'NOMINATIM_BASE_URL',
      'https://nominatim.openstreetmap.org',
    ),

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

    // A missing credential never crashes startup for mock/local providers;
    // selecting a real provider without its required variables fails fast and
    // names exactly which variable is missing.
    for (const missing of findMissingProviderCredentials(data)) {
      ctx.addIssue({
        code: 'custom',
        path: [missing.missingEnvVar],
        message: `${missing.missingEnvVar} is required when ${missing.envVar}=${missing.selected}`,
      });
    }

    if (data.NODE_ENV === 'production' && !data.OTP_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['OTP_SECRET'],
        message: 'OTP_SECRET is required in production',
      });
    }

    if (data.NODE_ENV === 'production' && !data.PAYMENT_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_WEBHOOK_SECRET'],
        message: 'PAYMENT_WEBHOOK_SECRET is required in production',
      });
    }

    if (data.NODE_ENV === 'production' && data.PAYMENT_PROVIDER === 'mock' && !data.ALLOW_MOCK_PAYMENTS) {
      ctx.addIssue({
        code: 'custom',
        path: ['ALLOW_MOCK_PAYMENTS'],
        message: 'PAYMENT_PROVIDER=mock is not allowed in production unless ALLOW_MOCK_PAYMENTS=true is explicitly set',
      });
    }
  });

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  throw new Error(`Invalid environment configuration:\n${z.prettifyError(parsed.error)}`);
}

const envData = applyRuntimeDefaults(parsed.data);
if (!envData.OTP_SECRET) {
  // Dev/test fallback only (production is blocked by schema refine).
  envData.OTP_SECRET = `dev-only-otp-secret-${envData.NODE_ENV}`;
}
if (!envData.PAYMENT_WEBHOOK_SECRET) {
  envData.PAYMENT_WEBHOOK_SECRET = `dev-only-payment-webhook-secret-${envData.NODE_ENV}`;
}

if (envData.NODE_ENV === 'production' && envData.PAYMENT_PROVIDER === 'mock' && envData.ALLOW_MOCK_PAYMENTS) {
  console.warn('[SECURITY WARNING] PAYMENT_PROVIDER=mock is enabled in production because ALLOW_MOCK_PAYMENTS=true. This should only be used for controlled demos.');
}

export const env = Object.freeze(envData);
