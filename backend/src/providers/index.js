import { env } from '../config/env.js';
import {
  findMissingProviderCredentials,
  PROVIDER_DEFINITIONS,
} from './definitions.js';
import { createMockPaymentProvider, createRazorpayProvider } from './adapters/payment.providers.js';
import {
  createMockSmsProvider,
  createMsg91SmsProvider,
  createTwilioSmsProvider,
} from './adapters/sms.providers.js';
import {
  createHaversineRoutingProvider,
  createOsrmRoutingProvider,
} from './adapters/routing.providers.js';
import {
  createLocalGeocoderProvider,
  createNominatimGeocoderProvider,
} from './adapters/geocoder.providers.js';
import {
  createMockEmailProvider,
  createSmtpEmailProvider,
} from './adapters/email.providers.js';
import {
  createLocalStorageProvider,
  createS3StorageProvider,
} from './adapters/storage.providers.js';
import {
  createMockPushProvider,
  createWebPushProvider,
} from './adapters/push.providers.js';

const FACTORIES = Object.freeze({
  payment: {
    mock: createMockPaymentProvider,
    razorpay: createRazorpayProvider,
  },
  sms: {
    mock: createMockSmsProvider,
    twilio: createTwilioSmsProvider,
    msg91: createMsg91SmsProvider,
  },
  routing: {
    haversine: createHaversineRoutingProvider,
    osrm: createOsrmRoutingProvider,
  },
  geocoder: {
    local: createLocalGeocoderProvider,
    nominatim: createNominatimGeocoderProvider,
  },
  email: {
    mock: createMockEmailProvider,
    smtp: createSmtpEmailProvider,
  },
  storage: {
    local: createLocalStorageProvider,
    s3: createS3StorageProvider,
  },
  push: {
    mock: createMockPushProvider,
    webpush: createWebPushProvider,
  },
});

let cachedProviders = null;

function assertProviderCredentials(config) {
  const missing = findMissingProviderCredentials(config);
  if (missing.length === 0) return;

  const lines = missing.map(
    (entry) =>
      `${entry.missingEnvVar} is required when ${entry.envVar}=${entry.selected}`,
  );
  throw new Error(`Provider configuration is incomplete:\n- ${lines.join('\n- ')}`);
}

/**
 * Build the active provider set for a config object. The returned providers
 * are frozen service objects; business services should call
 * `getProvider(domain)` instead of branching on env vars directly.
 */
export function buildProviders(config = env) {
  assertProviderCredentials(config);

  const providers = {};

  for (const [domain, definition] of Object.entries(PROVIDER_DEFINITIONS)) {
    const selected = config[definition.envVar] ?? definition.defaultValue;
    const choice = definition.choices[selected];
    const factory = FACTORIES[domain]?.[selected];

    if (!choice || !factory) {
      throw new Error(
        `Unknown ${definition.envVar} provider "${selected}". Valid values: ${Object.keys(definition.choices).join(', ')}`,
      );
    }

    const adapter = factory(config);
    providers[domain] = Object.freeze({
      domain,
      envVar: definition.envVar,
      label: definition.label,
      selected,
      mode: choice.mode,
      description: choice.description,
      adapter,
      ping: () => adapter.ping(),
    });
  }

  return Object.freeze(providers);
}

export function getProviders(config = env) {
  if (config === env) {
    if (!cachedProviders) cachedProviders = buildProviders(env);
    return cachedProviders;
  }
  return buildProviders(config);
}

export function getProvider(domain, config = env) {
  const providers = getProviders(config);
  const provider = providers[domain];
  if (!provider) {
    throw new Error(
      `Unknown provider domain "${domain}". Valid domains: ${Object.keys(providers).join(', ')}`,
    );
  }
  return provider;
}

export function getActiveProviderSummary(providers = getProviders()) {
  return Object.values(providers).map((provider) => ({
    domain: provider.domain,
    envVar: provider.envVar,
    selected: provider.selected,
    mode: provider.mode,
    label: provider.label,
  }));
}

export function formatActiveProviders(providers = getProviders()) {
  return Object.values(providers)
    .map((provider) => `${provider.domain}=${provider.selected} (${provider.mode})`)
    .join(', ');
}

export function logActiveProviders(logger = console.log, providers = getProviders()) {
  logger(`[providers] ${formatActiveProviders(providers)}`);
}

function withTimeout(promise, timeoutMs, domain) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${domain} provider ping timed out after ${timeoutMs} ms`)),
      timeoutMs,
    );
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

/**
 * Ping each active provider (real providers get a harmless live check; mock
 * and local providers return immediately). Never throws: returns per-provider
 * pass/fail results for `check:providers` and tests.
 */
export async function checkProviders({
  config = env,
  providers = null,
  ping = true,
  timeoutMs = 10000,
} = {}) {
  const active = providers || getProviders(config);
  const results = [];

  for (const provider of Object.values(active)) {
    let status = 'pass';
    let detail = 'configured (ping skipped)';

    if (ping) {
      try {
        const result = await withTimeout(
          provider.ping(),
          timeoutMs,
          provider.domain,
        );
        if (result && result.ok === false) {
          throw new Error(result.detail || 'provider ping returned ok=false');
        }
        detail = result?.detail || 'ping ok';
      } catch (error) {
        status = 'fail';
        detail = error?.message || String(error);
      }
    }

    results.push({
      domain: provider.domain,
      envVar: provider.envVar,
      selected: provider.selected,
      mode: provider.mode,
      label: provider.label,
      status,
      ok: status === 'pass',
      detail,
    });
  }

  return results;
}

export { PROVIDER_DEFINITIONS, findMissingProviderCredentials };
