import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, branding } from '../src/config/branding.js';
import { env } from '../src/config/env.js';
import {
  buildProviders,
  checkProviders,
  getActiveProviderSummary,
  getProvider,
  getProviders,
} from '../src/providers/index.js';
import {
  findMissingProviderCredentials,
  PROVIDER_DOMAINS,
  PROVIDER_DEFINITIONS,
} from '../src/providers/definitions.js';
import {
  advanceAlongRoute,
  bearingDegrees,
  haversineMeters,
  interpolateCoordinates,
} from '../src/utils/geo.js';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runProviderCheck(extraEnv = {}) {
  return spawnSync(process.execPath, ['scripts/checkProviders.js'], {
    cwd: backendRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      MONGO_URI: 'mongodb://127.0.0.1:27017/bhejodost_test',
      JWT_ACCESS_SECRET: 'test-only-provider-check-secret-at-least-32-chars',
      ...extraEnv,
    },
  });
}

describe('Branding, provider framework and simulator helpers', () => {
  test('backend branding comes from APP_NAME', () => {
    expect(env.APP_NAME).toBe('BhejoDost');
    expect(APP_NAME).toBe(env.APP_NAME);
    expect(branding.appName).toBe(env.APP_NAME);
    expect(branding.adminDefaultName).toBe(`${env.APP_NAME} Admin`);
  });

  test('every provider domain defaults to a no-credential mock or local implementation', () => {
    expect(PROVIDER_DOMAINS).toEqual([
      'payment',
      'sms',
      'routing',
      'geocoder',
      'email',
      'storage',
      'push',
    ]);

    for (const definition of Object.values(PROVIDER_DEFINITIONS)) {
      const choice = definition.choices[definition.defaultValue];
      expect(choice).toBeDefined();
      expect(['mock', 'local']).toContain(choice.mode);
      expect(choice.requiredEnv).toEqual([]);
    }

    const summary = getActiveProviderSummary();
    expect(summary).toHaveLength(7);
    expect(summary.find((entry) => entry.domain === 'payment')).toMatchObject({
      envVar: 'PAYMENT_PROVIDER',
      selected: 'mock',
      mode: 'mock',
    });
    expect(summary.find((entry) => entry.domain === 'routing')).toMatchObject({
      envVar: 'ROUTING_PROVIDER',
      selected: 'haversine',
      mode: 'local',
    });
  });

  test('checkProviders passes without network calls for default mock/local providers', async () => {
    const results = await checkProviders();

    expect(results).toHaveLength(7);
    for (const result of results) {
      expect(result.ok).toBe(true);
      expect(result.status).toBe('pass');
      expect(['mock', 'local']).toContain(result.mode);
      expect(result.detail.length).toBeGreaterThan(0);
    }

    const payment = getProvider('payment');
    expect(payment.adapter.mode).toBe('mock');
    expect(await payment.ping()).toMatchObject({ ok: true });
    expect(() => getProvider('does-not-exist')).toThrow(/Unknown provider domain/);
  });

  test('missing credentials are reported only for selected real providers', () => {
    const missingRazorpay = findMissingProviderCredentials({
      PAYMENT_PROVIDER: 'razorpay',
    });
    expect(missingRazorpay.map((entry) => entry.missingEnvVar)).toEqual([
      'RAZORPAY_KEY_ID',
      'RAZORPAY_KEY_SECRET',
      'RAZORPAY_WEBHOOK_SECRET',
    ]);

    const completeRazorpay = findMissingProviderCredentials({
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: 'rzp_test_key',
      RAZORPAY_KEY_SECRET: 'secret',
      RAZORPAY_WEBHOOK_SECRET: 'webhook-secret',
    });
    expect(completeRazorpay).toEqual([]);

    const nominatim = findMissingProviderCredentials({ GEOCODER_PROVIDER: 'nominatim' });
    expect(nominatim.map((entry) => entry.missingEnvVar)).toEqual(['NOMINATIM_USER_AGENT']);

    const osrm = findMissingProviderCredentials({ ROUTING_PROVIDER: 'osrm' });
    expect(osrm).toEqual([]);

    expect(findMissingProviderCredentials({})).toEqual([]);
  });

  test('buildProviders throws a clear error naming the missing credential', () => {
    expect(() =>
      buildProviders({
        APP_NAME: 'BhejoDost',
        PAYMENT_PROVIDER: 'razorpay',
      }),
    ).toThrow(/RAZORPAY_KEY_ID is required when PAYMENT_PROVIDER=razorpay/);
  });

  test('check:providers CLI exits non-zero and names the missing variable for a real provider', () => {
    const result = runProviderCheck({
      PAYMENT_PROVIDER: 'razorpay',
      RAZORPAY_KEY_ID: '',
      RAZORPAY_KEY_SECRET: '',
      RAZORPAY_WEBHOOK_SECRET: '',
    });

    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.status).toBe(1);
    expect(output).toContain('RAZORPAY_KEY_ID');
    expect(output).toContain('PAYMENT_PROVIDER=razorpay');
  });

  test('check:providers CLI prints active selections and passes with defaults', () => {
    const result = runProviderCheck();

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('payment=mock (mock)');
    expect(result.stdout).toContain('routing=haversine (local)');
    expect(result.stdout).toContain('7/7 passed');
  });

  test('simulator geo helpers advance along a route deterministically', () => {
    const pickup = { lat: 12.9716, lng: 77.5946 };
    const dropoff = { lat: 12.9756, lng: 77.6036 };
    const total = haversineMeters(pickup, dropoff);

    expect(total).toBeGreaterThan(800);
    expect(total).toBeLessThan(1200);
    expect(haversineMeters(pickup, pickup)).toBe(0);
    expect(bearingDegrees(pickup, dropoff)).toBeGreaterThanOrEqual(0);
    expect(bearingDegrees(pickup, dropoff)).toBeLessThan(360);

    const halfway = advanceAlongRoute(pickup, dropoff, total / 2);
    expect(halfway.reached).toBe(false);
    expect(halfway.remainingMeters).toBeCloseTo(total / 2, 4);
    expect(halfway.point.lat).toBeCloseTo((pickup.lat + dropoff.lat) / 2, 5);

    const arrived = advanceAlongRoute(pickup, dropoff, total * 2);
    expect(arrived.reached).toBe(true);
    expect(arrived.point).toEqual(dropoff);
    expect(arrived.remainingMeters).toBe(0);
    expect(interpolateCoordinates(pickup, dropoff, -1)).toEqual(pickup);
  });
});
