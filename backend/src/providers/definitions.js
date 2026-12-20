/**
 * Provider catalog.
 *
 * Every third-party integration has a mock/local implementation plus one or
 * more real implementations selected by an environment variable. This module
 * is intentionally free of runtime side effects so the Zod env schema and the
 * provider registry can both import it.
 *
 * mode:
 *  - mock  : simulated provider (same service code path, no external account)
 *  - local : local implementation bundled with the app (no account/network)
 *  - live  : real external provider (requires credentials when applicable)
 */
export const PROVIDER_DEFINITIONS = Object.freeze({
  payment: Object.freeze({
    domain: 'payment',
    label: 'Payments',
    envVar: 'PAYMENT_PROVIDER',
    defaultValue: 'mock',
    choices: Object.freeze({
      mock: Object.freeze({
        mode: 'mock',
        label: 'Mock payment gateway',
        description: 'Signed fake checkout/webhooks for local demos and tests.',
        requiredEnv: Object.freeze([]),
      }),
      razorpay: Object.freeze({
        mode: 'live',
        label: 'Razorpay',
        description: 'Razorpay Orders API + HMAC webhook verification.',
        requiredEnv: Object.freeze([
          'RAZORPAY_KEY_ID',
          'RAZORPAY_KEY_SECRET',
          'RAZORPAY_WEBHOOK_SECRET',
        ]),
        docsUrl: 'https://dashboard.razorpay.com/app/keys',
      }),
    }),
  }),

  sms: Object.freeze({
    domain: 'sms',
    label: 'SMS / OTP',
    envVar: 'SMS_PROVIDER',
    defaultValue: 'mock',
    choices: Object.freeze({
      mock: Object.freeze({
        mode: 'mock',
        label: 'Mock SMS',
        description: 'Logs OTPs and exposes them in the local demo UI.',
        requiredEnv: Object.freeze([]),
      }),
      twilio: Object.freeze({
        mode: 'live',
        label: 'Twilio SMS',
        description: 'Twilio Programmable SMS / Verify style OTP delivery.',
        requiredEnv: Object.freeze([
          'TWILIO_ACCOUNT_SID',
          'TWILIO_AUTH_TOKEN',
          'TWILIO_FROM_NUMBER',
        ]),
        docsUrl: 'https://console.twilio.com/',
      }),
      msg91: Object.freeze({
        mode: 'live',
        label: 'MSG91 SMS',
        description: 'MSG91 transactional SMS / OTP delivery for India.',
        requiredEnv: Object.freeze(['MSG91_AUTH_KEY', 'MSG91_SENDER_ID']),
        docsUrl: 'https://control.msg91.com/',
      }),
    }),
  }),

  routing: Object.freeze({
    domain: 'routing',
    label: 'Routing & ETA',
    envVar: 'ROUTING_PROVIDER',
    defaultValue: 'haversine',
    choices: Object.freeze({
      haversine: Object.freeze({
        mode: 'local',
        label: 'Haversine fallback routing',
        description: 'Great-circle distance x 1.3 with generated geometry.',
        requiredEnv: Object.freeze([]),
      }),
      osrm: Object.freeze({
        mode: 'live',
        label: 'OSRM',
        description: 'OSRM HTTP routing (public demo server or self-hosted).',
        requiredEnv: Object.freeze([]),
        docsUrl: 'https://project-osrm.org/docs/v5.24.0/api/',
      }),
    }),
  }),

  geocoder: Object.freeze({
    domain: 'geocoder',
    label: 'Geocoding & autocomplete',
    envVar: 'GEOCODER_PROVIDER',
    defaultValue: 'local',
    choices: Object.freeze({
      local: Object.freeze({
        mode: 'local',
        label: 'Bundled local places dataset',
        description: 'Offline demo-city places dataset for search and reverse geocoding.',
        requiredEnv: Object.freeze([]),
      }),
      nominatim: Object.freeze({
        mode: 'live',
        label: 'OpenStreetMap Nominatim',
        description: 'Public Nominatim with custom User-Agent, caching, and 1 req/sec limit.',
        requiredEnv: Object.freeze(['NOMINATIM_USER_AGENT']),
        docsUrl: 'https://operations.osmfoundation.org/policies/nominatim/',
      }),
    }),
  }),

  email: Object.freeze({
    domain: 'email',
    label: 'Transactional email',
    envVar: 'EMAIL_PROVIDER',
    defaultValue: 'mock',
    choices: Object.freeze({
      mock: Object.freeze({
        mode: 'mock',
        label: 'Mock outbox',
        description: 'Stores emails in a viewable outbox collection instead of sending.',
        requiredEnv: Object.freeze([]),
      }),
      smtp: Object.freeze({
        mode: 'live',
        label: 'SMTP',
        description: 'Sends mail through a standard SMTP server.',
        requiredEnv: Object.freeze([
          'SMTP_HOST',
          'SMTP_PORT',
          'SMTP_USER',
          'SMTP_PASS',
          'SMTP_FROM',
        ]),
        docsUrl: 'https://www.rfc-editor.org/rfc/rfc5321',
      }),
    }),
  }),

  storage: Object.freeze({
    domain: 'storage',
    label: 'Document & file storage',
    envVar: 'STORAGE_PROVIDER',
    defaultValue: 'local',
    choices: Object.freeze({
      local: Object.freeze({
        mode: 'local',
        label: 'Local filesystem storage',
        description: 'Stores uploaded documents under the backend uploads directory.',
        requiredEnv: Object.freeze([]),
      }),
      s3: Object.freeze({
        mode: 'live',
        label: 'S3-compatible object storage',
        description: 'AWS S3, MinIO, Cloudflare R2, or another S3-compatible endpoint.',
        requiredEnv: Object.freeze([
          'S3_ENDPOINT',
          'S3_REGION',
          'S3_BUCKET',
          'S3_ACCESS_KEY_ID',
          'S3_SECRET_ACCESS_KEY',
        ]),
        docsUrl: 'https://docs.aws.amazon.com/AmazonS3/latest/API/Welcome.html',
      }),
    }),
  }),

  push: Object.freeze({
    domain: 'push',
    label: 'Web Push notifications',
    envVar: 'PUSH_PROVIDER',
    defaultValue: 'mock',
    choices: Object.freeze({
      mock: Object.freeze({
        mode: 'mock',
        label: 'Mock push',
        description: 'Persists/logs push attempts for local demos and tests.',
        requiredEnv: Object.freeze([]),
      }),
      webpush: Object.freeze({
        mode: 'live',
        label: 'Web Push (VAPID)',
        description: 'Standards-based Web Push using a locally generated VAPID key pair.',
        requiredEnv: Object.freeze([
          'VAPID_PUBLIC_KEY',
          'VAPID_PRIVATE_KEY',
          'VAPID_SUBJECT',
        ]),
        docsUrl: 'https://www.rfc-editor.org/rfc/rfc8030',
      }),
    }),
  }),
});

export const PROVIDER_DOMAINS = Object.freeze(Object.keys(PROVIDER_DEFINITIONS));

/**
 * Returns every selected real provider credential that is missing/blank.
 * Used both by env validation (fail fast at startup) and `check:providers`.
 */
export function findMissingProviderCredentials(config = {}) {
  const missing = [];

  for (const definition of Object.values(PROVIDER_DEFINITIONS)) {
    const selected = config[definition.envVar] || definition.defaultValue;
    const choice = definition.choices[selected];
    if (!choice) continue;

    for (const envVar of choice.requiredEnv || []) {
      const value = config[envVar];
      if (value === undefined || value === null || String(value).trim() === '') {
        missing.push({
          domain: definition.domain,
          envVar: definition.envVar,
          selected,
          mode: choice.mode,
          missingEnvVar: envVar,
        });
      }
    }
  }

  return missing;
}
