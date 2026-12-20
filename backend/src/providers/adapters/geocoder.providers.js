import { requestExternal } from '../../services/externalHttp.service.js';

export function createLocalGeocoderProvider() {
  return {
    mode: 'local',
    name: 'local',
    async ping() {
      return {
        ok: true,
        detail: 'bundled local places geocoder ready (no network call)',
      };
    },
  };
}

export function createNominatimGeocoderProvider(config) {
  const baseUrl = String(
    config.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org',
  ).replace(/\/+$/, '');

  return {
    mode: 'live',
    name: 'nominatim',
    async ping() {
      const params = new URLSearchParams({
        q: 'MG Road Bengaluru',
        format: 'json',
        limit: '1',
        countrycodes: 'in',
      });

      const response = await requestExternal(`${baseUrl}/search?${params.toString()}`, {
        headers: {
          'User-Agent': config.NOMINATIM_USER_AGENT,
          'Accept-Language': 'en',
          Accept: 'application/json',
        },
        timeoutMs: 8000,
        retries: 1,
        rateLimitKey: 'nominatim',
        // Respect Nominatim's public usage policy: at most 1 request/second.
        minIntervalMs: 1000,
        serviceName: 'Nominatim',
      });

      const payload = response.json();
      if (!Array.isArray(payload)) {
        throw new Error('Nominatim returned an unexpected response shape');
      }

      return {
        ok: true,
        detail: `Nominatim search reachable (${payload.length} demo result(s))`,
      };
    },
  };
}
