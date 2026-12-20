import { ExternalServiceError, requestExternal } from '../../services/externalHttp.service.js';

export function createHaversineRoutingProvider() {
  return {
    mode: 'local',
    name: 'haversine',
    async ping() {
      return {
        ok: true,
        detail: 'local haversine routing ready (no network call; deterministic fallback)',
      };
    },
  };
}

export function createOsrmRoutingProvider(config) {
  const baseUrl = String(config.OSRM_BASE_URL || 'https://router.project-osrm.org').replace(
    /\/+$/,
    '',
  );

  return {
    mode: 'live',
    name: 'osrm',
    async ping() {
      // Short demo route in Bengaluru: MG Road -> Church Street.
      const url =
        `${baseUrl}/route/v1/driving/77.5946,12.9716;77.6036,12.9756` +
        '?overview=false&alternatives=false&steps=false';

      const response = await requestExternal(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': `${config.APP_NAME || 'YOURAPP'}/1.0 (routing provider check)`,
        },
        timeoutMs: 7000,
        retries: 1,
        rateLimitKey: 'osrm',
        minIntervalMs: 1000,
        serviceName: 'OSRM',
      });

      const payload = response.json();
      const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
      if (payload?.code !== 'Ok' || !route) {
        throw new ExternalServiceError(
          `OSRM ping failed: ${payload?.message || payload?.code || 'no route returned'}`,
          { service: 'OSRM', status: response.status },
        );
      }

      return {
        ok: true,
        detail: `OSRM route ping ok (${Math.round(route.distance)} m, ${Math.round(route.duration)} s demo route)`,
      };
    },
  };
}
